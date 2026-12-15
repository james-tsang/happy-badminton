import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import {
  groupMembers,
  groups,
  matchPlayers,
  matches,
  registrations,
  sessionPlayers,
  sessions,
  users,
  type Session,
} from "@/db/schema";
import {
  autoStartCandidate,
  canRemovePlayer,
  checkInOpensAt,
  deriveBoard,
  isFull,
  normalizeCourtCols,
  normalizeCourtNames,
  normalizeCourtOrder,
  pastMatches,
  type BoardMatch,
  type BoardPlayer,
} from "@/lib/board/state";
import { suggestGroup, teamSize } from "@/lib/board/suggest";
import { UserError } from "@/lib/errors";
import { effectiveLevel } from "@/lib/level";
import { PermissionError, boardLinkValid, can, canViewBoard, type Membership } from "@/lib/permissions";
import { normalizePersonalCode } from "@/lib/personal-code";
import { formatClock } from "@/lib/time";

export class BoardError extends UserError {}

// ---------- 讀取 ----------

export interface BoardAccess {
  canView: boolean;
  canEdit: boolean;
  meId: string | null;
}

export async function boardAccess(sessionId: string, userId: string | null, token?: string | null): Promise<BoardAccess & { session: Session | null }> {
  const session = (await db.query.sessions.findFirst({ where: eq(sessions.id, sessionId) })) ?? null;
  if (!session) return { canView: false, canEdit: false, meId: userId, session };
  let membership: Membership | null = null;
  let confirmed = false;
  if (userId) {
    const m = await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, session.groupId), eq(groupMembers.userId, userId)) });
    membership = m ? { role: m.role, permissions: m.permissions } : null;
    const r = await db.query.registrations.findFirst({
      where: and(eq(registrations.sessionId, sessionId), eq(registrations.userId, userId), eq(registrations.status, "confirmed")),
    });
    confirmed = Boolean(r);
  }
  const viaToken = Boolean(token && session.boardToken && token === session.boardToken && boardLinkValid(session.endsAt));
  return {
    session,
    meId: userId,
    canView: canViewBoard(membership, confirmed) || viaToken,
    canEdit: can(membership, "run_board") && session.status === "scheduled",
  };
}

export interface BoardState {
  sessionId: string;
  groupId: string;
  groupName: string;
  courts: number;
  format: "doubles" | "singles";
  queueSize: number;
  startsAt: number;
  endsAt: number;
  status: Session["status"];
  players: (BoardPlayer & { gamesPlayed: number })[];
  matches: BoardMatch[];
  canEdit: boolean;
  myPlayerId: string | null;
  meCanCheckIn: boolean;
  // 成員自己報到的開放時間（ms）；null 表示隨時
  checkInOpensAt: number | null;
  // 場地卡片排列順序（場號），照球館實際位置
  courtOrder: number[];
  courtCols: number | null; // 每排幾面；null 表示依螢幕寬度自動
  courtNames: string[] | null; // 各場地名稱（依場號）；null 表示都用「N 號場」
  // 幹部：已正取但還沒簽到的人
  notCheckedIn: { userId: string; name: string; level: number | null }[];
  serverNow: number;
}

export async function loadBoard(sessionId: string, access: BoardAccess): Promise<BoardState> {
  const [row] = await db
    .select({ s: sessions, g: groups })
    .from(sessions)
    .innerJoin(groups, eq(groups.id, sessions.groupId))
    .where(eq(sessions.id, sessionId));
  if (!row) throw new BoardError("找不到場次");
  const { s, g } = row;

  const playerRows = await db
    .select({
      p: sessionPlayers,
      nickname: users.nickname,
      avatarUrl: users.avatarUrl,
      selfLevel: users.selfLevel,
      deletedAt: users.deletedAt,
      groupLevel: groupMembers.groupLevel,
    })
    .from(sessionPlayers)
    .leftJoin(users, eq(users.id, sessionPlayers.userId))
    .leftJoin(groupMembers, and(eq(groupMembers.userId, sessionPlayers.userId), eq(groupMembers.groupId, g.id)))
    .where(eq(sessionPlayers.sessionId, sessionId));

  const players: BoardPlayer[] = playerRows.map((r) => ({
    id: r.p.id,
    userId: r.p.userId,
    name: r.p.guestName ?? (r.deletedAt ? "已刪除的使用者" : (r.nickname ?? "?")),
    avatarUrl: r.avatarUrl,
    level: r.p.userId ? effectiveLevel(r.groupLevel, r.selfLevel) : null,
    state: r.p.state,
    waitingSince: r.p.waitingSince.getTime(),
  }));

  const matchRows = await db.select().from(matches).where(eq(matches.sessionId, sessionId));
  const mpRows = matchRows.length
    ? await db
        .select()
        .from(matchPlayers)
        .where(
          inArray(
            matchPlayers.matchId,
            matchRows.map((m) => m.id),
          ),
        )
    : [];
  const boardMatches: BoardMatch[] = matchRows.map((m) => ({
    id: m.id,
    status: m.status,
    format: m.format,
    court: m.court,
    queueOrder: m.queueOrder,
    startedAt: m.startedAt?.getTime() ?? null,
    autoStarted: m.autoStarted,
    scoreA: m.scoreA,
    scoreB: m.scoreB,
    players: mpRows
      .filter((mp) => mp.matchId === m.id)
      .map((mp) => ({ playerId: mp.sessionPlayerId, team: mp.team as 1 | 2, slot: mp.slot })),
  }));

  const view = deriveBoard(s.courts, players, boardMatches);
  const myPlayer = access.meId ? players.find((p) => p.userId === access.meId) : undefined;
  const myReg = access.meId
    ? await db.query.registrations.findFirst({
        where: and(eq(registrations.sessionId, sessionId), eq(registrations.userId, access.meId), eq(registrations.status, "confirmed")),
      })
    : undefined;

  let notCheckedIn: BoardState["notCheckedIn"] = [];
  if (access.canEdit) {
    const checked = new Set(players.map((p) => p.userId).filter(Boolean));
    const regs = await db
      .select({ userId: registrations.userId, nickname: users.nickname, selfLevel: users.selfLevel, groupLevel: groupMembers.groupLevel })
      .from(registrations)
      .innerJoin(users, eq(users.id, registrations.userId))
      .leftJoin(groupMembers, and(eq(groupMembers.userId, registrations.userId), eq(groupMembers.groupId, g.id)))
      .where(and(eq(registrations.sessionId, sessionId), eq(registrations.status, "confirmed")))
      .orderBy(asc(users.nickname));
    notCheckedIn = regs
      .filter((r) => r.userId && !checked.has(r.userId))
      .map((r) => ({ userId: r.userId!, name: r.nickname ?? "?", level: effectiveLevel(r.groupLevel, r.selfLevel) }));
  }

  const prevLayout = s.courtOrder == null || s.courtCols == null || s.courtNames == null ? await previousCourtLayout(s) : null;

  return {
    sessionId: s.id,
    groupId: g.id,
    groupName: g.name,
    courts: s.courts,
    format: s.boardFormat,
    queueSize: g.boardQueueSize,
    startsAt: s.startsAt.getTime(),
    endsAt: s.endsAt.getTime(),
    status: s.status,
    players: players.map((p) => ({ ...p, gamesPlayed: view.gamesPlayed.get(p.id) ?? 0 })),
    // 已結束的比賽只保留最近的，用來算場數與避免重複搭檔（場數已在 players 裡）
    matches: boardMatches,
    canEdit: access.canEdit,
    myPlayerId: myPlayer?.id ?? null,
    meCanCheckIn: Boolean(myReg) && !myPlayer && s.status === "scheduled",
    checkInOpensAt: checkInOpensAt(s.startsAt.getTime(), g.checkInOpensMinutes),
    courtOrder: normalizeCourtOrder(s.courtOrder ?? prevLayout?.order, s.courts),
    courtCols: normalizeCourtCols(s.courtCols ?? prevLayout?.cols, s.courts),
    courtNames: normalizeCourtNames(s.courtNames ?? prevLayout?.names, s.courts),
    notCheckedIn,
    serverNow: Date.now(),
  };
}

/** 同一團、同一場館、同樣場數的上一場排法：球館的場地位置不會變，沿用就好 */
async function previousCourtLayout(
  s: Session,
): Promise<{ order: number[] | null; cols: number | null; names: string[] | null } | null> {
  const [prev] = await db
    .select({ order: sessions.courtOrder, cols: sessions.courtCols, names: sessions.courtNames })
    .from(sessions)
    .where(
      and(
        eq(sessions.groupId, s.groupId),
        eq(sessions.venueId, s.venueId),
        eq(sessions.courts, s.courts),
        ne(sessions.id, s.id),
        sql`(${sessions.courtOrder} is not null or ${sessions.courtCols} is not null or ${sessions.courtNames} is not null)`,
      ),
    )
    .orderBy(desc(sessions.startsAt))
    .limit(1);
  return prev ?? null;
}

// ---------- 即時同步 ----------

/** 通知所有看這塊白板的人重新抓資料（payload 不含資料，避免外洩） */
export async function broadcastBoardChanged(sessionId: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: `board:${sessionId}`, event: "changed", payload: { at: Date.now() } }] }),
    });
  } catch (e) {
    console.error("[realtime] broadcast failed", e);
  }
}

// ---------- 寫入 ----------

async function lock(tx: Tx, sessionId: string) {
  const [s] = await tx.select().from(sessions).where(eq(sessions.id, sessionId)).for("update");
  if (!s) throw new BoardError("找不到場次");
  if (s.status !== "scheduled") throw new BoardError("場次已結束");
  return s;
}

async function requireEditor(tx: Tx, session: Session, userId: string) {
  const [m] = await tx
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, session.groupId), eq(groupMembers.userId, userId)));
  if (!can(m ?? null, "run_board")) throw new PermissionError("沒有排點權限");
}

/** 在交易中讀出目前白板（給規則判斷用） */
async function snapshot(tx: Tx, session: Session) {
  const ps = await tx.select().from(sessionPlayers).where(eq(sessionPlayers.sessionId, session.id));
  const ms = await tx.select().from(matches).where(eq(matches.sessionId, session.id));
  const mps = ms.length
    ? await tx
        .select()
        .from(matchPlayers)
        .where(
          inArray(
            matchPlayers.matchId,
            ms.map((m) => m.id),
          ),
        )
    : [];
  const players: BoardPlayer[] = ps.map((p) => ({
    id: p.id,
    userId: p.userId,
    name: p.guestName ?? "",
    level: null,
    state: p.state,
    waitingSince: p.waitingSince.getTime(),
  }));
  const bm: BoardMatch[] = ms.map((m) => ({
    id: m.id,
    status: m.status,
    format: m.format,
    court: m.court,
    queueOrder: m.queueOrder,
    startedAt: m.startedAt?.getTime() ?? null,
    autoStarted: m.autoStarted,
    scoreA: m.scoreA,
    scoreB: m.scoreB,
    players: mps.filter((x) => x.matchId === m.id).map((x) => ({ playerId: x.sessionPlayerId, team: x.team as 1 | 2, slot: x.slot })),
  }));
  return { view: deriveBoard(session.courts, players, bm), matches: bm, rows: ps };
}

export type BoardOp =
  | { op: "checkIn"; userId?: string }
  | { op: "addGuest"; name: string }
  | { op: "addByCode"; code: string }
  | { op: "setState"; playerId: string; state: "active" | "resting" | "left" }
  | { op: "move"; playerId: string; from?: { matchId: string; team: number; slot: number }; to: { kind: "slot"; matchId: string; team: number; slot: number } | { kind: "pool" } | { kind: "newGroup" } }
  | { op: "newGroup" }
  | { op: "deleteGroup"; matchId: string }
  | { op: "reorder"; matchId: string; toIndex: number }
  | { op: "start"; matchId: string; court?: number }
  | { op: "moveCourt"; matchId: string; court: number }
  | { op: "undoAutoStart"; matchId: string } // 舊名稱，等同 backToQueue
  | { op: "backToQueue"; matchId: string }
  | { op: "finish"; matchId: string; scoreA?: number | null; scoreB?: number | null }
  | { op: "score"; matchId: string; scoreA: number | null; scoreB: number | null }
  | { op: "autoFill" }
  | { op: "format"; format: "doubles" | "singles" }
  | { op: "removePlayer"; playerId: string }
  | { op: "courtOrder"; order: number[] }
  | { op: "courtCols"; cols: number | null }
  | { op: "courtNames"; names: string[] };

const SELF_OPS = new Set(["checkIn", "setState", "removePlayer"]);

async function nextQueueOrder(tx: Tx, sessionId: string) {
  const [r] = await tx
    .select({ max: sql<number>`coalesce(max(${matches.queueOrder}), 0)::int` })
    .from(matches)
    .where(and(eq(matches.sessionId, sessionId), eq(matches.status, "planned")));
  return (r?.max ?? 0) + 1;
}

async function checkInUser(tx: Tx, session: Session, userId: string) {
  const [created] = await tx
    .insert(sessionPlayers)
    .values({ sessionId: session.id, userId })
    .onConflictDoNothing({ target: [sessionPlayers.sessionId, sessionPlayers.userId] })
    .returning();
  // 出席次數以簽到計算
  if (created)
    await tx
      .update(groupMembers)
      .set({ attendanceCount: sql`${groupMembers.attendanceCount} + 1` })
      .where(and(eq(groupMembers.groupId, session.groupId), eq(groupMembers.userId, userId)));
  return created;
}

async function clearSlot(tx: Tx, matchId: string, team: number, slot: number) {
  await tx.delete(matchPlayers).where(and(eq(matchPlayers.matchId, matchId), eq(matchPlayers.team, team), eq(matchPlayers.slot, slot)));
}

/** 場地空出來：預排第 1 組自動上場（坐滿且沒人在別的場上） */
async function maybeAutoStart(tx: Tx, session: Session) {
  const { view } = await snapshot(tx, session);
  const c = autoStartCandidate(view);
  if (!c) return;
  await tx
    .update(matches)
    .set({ status: "playing", court: c.court, startedAt: new Date(), autoStarted: true })
    .where(eq(matches.id, c.matchId));
}

export async function applyBoardOp(sessionId: string, actorId: string, op: BoardOp) {
  await db.transaction(async (tx) => {
    const session = await lock(tx, sessionId);
    const selfOnly = SELF_OPS.has(op.op);
    let isEditor = true;
    try {
      await requireEditor(tx, session, actorId);
    } catch (e) {
      if (!selfOnly) throw e;
      isEditor = false;
    }

    switch (op.op) {
      case "checkIn": {
        const target = op.userId && isEditor ? op.userId : actorId;
        if (!isEditor) {
          // 成員自己報到：必須是這場的正取
          const r = await tx.query.registrations.findFirst({
            where: and(eq(registrations.sessionId, sessionId), eq(registrations.userId, target), eq(registrations.status, "confirmed")),
          });
          if (!r) throw new PermissionError("你不是這一場的正取");
          const [g] = await tx.select().from(groups).where(eq(groups.id, session.groupId));
          const opensAt = checkInOpensAt(session.startsAt.getTime(), g.checkInOpensMinutes);
          if (opensAt != null && Date.now() < opensAt) throw new BoardError(`報到在 ${formatClock(new Date(opensAt))} 開放`);
        }
        await checkInUser(tx, session, target);
        break;
      }
      case "addGuest": {
        const name = op.name.trim().slice(0, 20);
        if (!name) throw new BoardError("請輸入名字");
        await tx.insert(sessionPlayers).values({ sessionId, guestName: name });
        break;
      }
      case "addByCode": {
        const code = normalizePersonalCode(op.code);
        if (!code) throw new BoardError("代碼是 6 碼英數字");
        const [u] = await tx.select().from(users).where(and(eq(users.personalCode, code), isNull(users.deletedAt)));
        if (!u) throw new BoardError("找不到這個代碼");
        if (!(await checkInUser(tx, session, u.id))) throw new BoardError(`${u.nickname} 已經在名單裡`);
        break;
      }
      case "setState": {
        const [p] = await tx.select().from(sessionPlayers).where(and(eq(sessionPlayers.id, op.playerId), eq(sessionPlayers.sessionId, sessionId)));
        if (!p) throw new BoardError("找不到這個人");
        if (!isEditor && p.userId !== actorId) throw new PermissionError("只能改自己的狀態");
        if (op.state !== "active") {
          // 休息或離開：從預排組拿掉（場上的比賽不動）
          const planned = await tx
            .select({ id: matches.id })
            .from(matches)
            .where(and(eq(matches.sessionId, sessionId), eq(matches.status, "planned")));
          if (planned.length)
            await tx.delete(matchPlayers).where(
              and(
                eq(matchPlayers.sessionPlayerId, p.id),
                inArray(
                  matchPlayers.matchId,
                  planned.map((m) => m.id),
                ),
              ),
            );
        }
        await tx
          .update(sessionPlayers)
          .set({ state: op.state, ...(op.state === "active" && p.state !== "active" ? { waitingSince: new Date() } : {}) })
          .where(eq(sessionPlayers.id, p.id));
        break;
      }
      case "newGroup": {
        await tx.insert(matches).values({ sessionId, status: "planned", format: session.boardFormat, queueOrder: await nextQueueOrder(tx, sessionId) });
        break;
      }
      case "move": {
        const { view, matches: ms } = await snapshot(tx, session);
        if (!view.status.has(op.playerId)) throw new BoardError("找不到這個人");
        const from = op.from ? ms.find((m) => m.id === op.from!.matchId) : undefined;
        if (op.from && !from?.players.some((p) => p.playerId === op.playerId && p.team === op.from!.team && p.slot === op.from!.slot))
          throw new BoardError("畫面已更新，請再試一次");

        if (op.to.kind === "pool") {
          if (op.from) await clearSlot(tx, op.from.matchId, op.from.team, op.from.slot);
          break;
        }
        if (op.to.kind === "newGroup") {
          const [m] = await tx
            .insert(matches)
            .values({ sessionId, status: "planned", format: session.boardFormat, queueOrder: await nextQueueOrder(tx, sessionId) })
            .returning();
          if (op.from && from?.status === "planned") await clearSlot(tx, op.from.matchId, op.from.team, op.from.slot);
          await tx.insert(matchPlayers).values({ matchId: m.id, sessionPlayerId: op.playerId, team: 1, slot: 0 });
          break;
        }

        const to = op.to;
        const target = ms.find((m) => m.id === to.matchId);
        if (!target || target.status === "finished") throw new BoardError("這組已經結束");
        if (to.team !== 1 && to.team !== 2) throw new BoardError("位置不正確");
        if (to.slot < 0 || to.slot >= teamSize(target.format)) throw new BoardError("位置不正確");
        if (op.from && op.from.matchId === to.matchId && op.from.team === to.team && op.from.slot === to.slot) break;

        const occupant = target.players.find((p) => p.team === to.team && p.slot === to.slot);
        const alreadyInTarget = target.players.find((p) => p.playerId === op.playerId);
        if (alreadyInTarget && !(op.from && op.from.matchId === target.id)) throw new BoardError("這個人已經在這一組");
        if (target.status === "playing" && view.status.get(op.playerId)?.kind === "playing" && from?.id !== target.id)
          throw new BoardError("這個人正在別的場上");

        // 從場上拖到預排：視為預排下一場，不把人從場上拿掉
        const keepSource = from?.status === "playing" && target.status === "planned";
        if (op.from && !keepSource) await clearSlot(tx, op.from.matchId, op.from.team, op.from.slot);
        if (!op.from && target.status === "planned") {
          // 從名牌池或其他地方來：如果已在其他預排組，移過來
          const otherPlanned = ms.filter((m) => m.status === "planned" && m.id !== target.id && m.players.some((p) => p.playerId === op.playerId));
          for (const m of otherPlanned) await tx.delete(matchPlayers).where(and(eq(matchPlayers.matchId, m.id), eq(matchPlayers.sessionPlayerId, op.playerId)));
        }
        if (occupant) {
          await clearSlot(tx, target.id, to.team, to.slot);
          // 互換：原本的人放回拖曳來源的位置；從名牌池拖來的話，原本的人回名牌池
          if (op.from && !keepSource)
            await tx.insert(matchPlayers).values({ matchId: op.from.matchId, sessionPlayerId: occupant.playerId, team: op.from.team, slot: op.from.slot });
        }
        await tx.insert(matchPlayers).values({ matchId: target.id, sessionPlayerId: op.playerId, team: to.team, slot: to.slot });
        break;
      }
      case "deleteGroup": {
        await tx.delete(matches).where(and(eq(matches.id, op.matchId), eq(matches.sessionId, sessionId), eq(matches.status, "planned")));
        break;
      }
      case "reorder": {
        const planned = await tx
          .select({ id: matches.id })
          .from(matches)
          .where(and(eq(matches.sessionId, sessionId), eq(matches.status, "planned")))
          .orderBy(asc(matches.queueOrder), asc(matches.createdAt));
        const ids = planned.map((p) => p.id).filter((id) => id !== op.matchId);
        if (ids.length === planned.length) throw new BoardError("找不到這一組");
        ids.splice(Math.max(0, Math.min(op.toIndex, ids.length)), 0, op.matchId);
        for (let i = 0; i < ids.length; i++) await tx.update(matches).set({ queueOrder: i + 1 }).where(eq(matches.id, ids[i]));
        break;
      }
      case "start": {
        const { view, matches: ms } = await snapshot(tx, session);
        const m = ms.find((x) => x.id === op.matchId);
        if (!m || m.status !== "planned") throw new BoardError("這組不在預排區");
        if (!isFull(m)) throw new BoardError("這組還沒排滿");
        if (m.players.some((p) => view.status.get(p.playerId)?.kind === "playing")) throw new BoardError("組內有人還在場上");
        const court = op.court ?? view.courts.findIndex((c) => c === null) + 1;
        if (court < 1 || court > session.courts || view.courts[court - 1]) throw new BoardError("沒有空的場地");
        await tx.update(matches).set({ status: "playing", court, startedAt: new Date(), autoStarted: false }).where(eq(matches.id, m.id));
        break;
      }
      case "moveCourt": {
        // 場地互換：把進行中的比賽換到另一個場（對方場上有比賽就互換）
        const [m] = await tx.select().from(matches).where(and(eq(matches.id, op.matchId), eq(matches.sessionId, sessionId)));
        if (!m || m.status !== "playing" || m.court == null) throw new BoardError("這組不在場上");
        if (op.court < 1 || op.court > session.courts) throw new BoardError("場號不正確");
        const [other] = await tx
          .select()
          .from(matches)
          .where(and(eq(matches.sessionId, sessionId), eq(matches.status, "playing"), eq(matches.court, op.court), ne(matches.id, m.id)));
        if (other) await tx.update(matches).set({ court: m.court }).where(eq(matches.id, other.id));
        await tx.update(matches).set({ court: op.court }).where(eq(matches.id, m.id));
        break;
      }
      // 不小心按到上場、或自動上場的組還沒要打：退回預排區第 1 組
      case "undoAutoStart":
      case "backToQueue": {
        const [m] = await tx.select().from(matches).where(and(eq(matches.id, op.matchId), eq(matches.sessionId, sessionId)));
        if (!m || m.status !== "playing") throw new BoardError("這組不在場上");
        const [first] = await tx
          .select({ min: sql<number>`coalesce(min(${matches.queueOrder}), 1)::int` })
          .from(matches)
          .where(and(eq(matches.sessionId, sessionId), eq(matches.status, "planned")));
        await tx
          .update(matches)
          .set({ status: "planned", court: null, startedAt: null, autoStarted: false, queueOrder: (first?.min ?? 1) - 1 })
          .where(eq(matches.id, m.id));
        break;
      }
      case "finish": {
        const [m] = await tx.select().from(matches).where(and(eq(matches.id, op.matchId), eq(matches.sessionId, sessionId)));
        if (!m || m.status !== "playing") throw new BoardError("這組不在場上");
        await tx
          .update(matches)
          .set({ status: "finished", endedAt: new Date(), scoreA: op.scoreA ?? null, scoreB: op.scoreB ?? null })
          .where(eq(matches.id, m.id));
        // 下場的人回到名牌池，從現在開始算等待時間
        const ids = (await tx.select().from(matchPlayers).where(eq(matchPlayers.matchId, m.id))).map((x) => x.sessionPlayerId);
        if (ids.length) await tx.update(sessionPlayers).set({ waitingSince: new Date() }).where(inArray(sessionPlayers.id, ids));
        await maybeAutoStart(tx, session);
        break;
      }
      case "score": {
        const valid = (n: number | null) => n == null || (Number.isInteger(n) && n >= 0 && n <= 99);
        if (!valid(op.scoreA) || !valid(op.scoreB)) throw new BoardError("比分不正確");
        await tx
          .update(matches)
          .set({ scoreA: op.scoreA, scoreB: op.scoreB })
          .where(and(eq(matches.id, op.matchId), eq(matches.sessionId, sessionId), eq(matches.status, "finished")));
        break;
      }
      case "autoFill": {
        const [g] = await tx.select().from(groups).where(eq(groups.id, session.groupId));
        const { view, matches: ms } = await snapshot(tx, session);
        const levels = await playerLevels(tx, session);
        const suggestion = suggestGroup(
          view.pool.map((p) => ({ id: p.id, level: levels.get(p.id) ?? null, waitingSince: p.waitingSince, gamesPlayed: view.gamesPlayed.get(p.id) ?? 0 })),
          { format: session.boardFormat, mode: g.suggestionMode, past: pastMatches(ms) },
        );
        if (!suggestion) throw new BoardError("名牌池人數不夠");
        const [m] = await tx
          .insert(matches)
          .values({ sessionId, status: "planned", format: session.boardFormat, queueOrder: await nextQueueOrder(tx, sessionId) })
          .returning();
        await tx.insert(matchPlayers).values([
          ...suggestion.team1.map((id, i) => ({ matchId: m.id, sessionPlayerId: id, team: 1, slot: i })),
          ...suggestion.team2.map((id, i) => ({ matchId: m.id, sessionPlayerId: id, team: 2, slot: i })),
        ]);
        break;
      }
      case "removePlayer": {
        // 取消簽到：避免誤加人。打過比賽的人要保留紀錄，只能改成已離開
        const [p] = await tx.select().from(sessionPlayers).where(and(eq(sessionPlayers.id, op.playerId), eq(sessionPlayers.sessionId, sessionId)));
        if (!p) throw new BoardError("找不到這個人");
        if (!isEditor && p.userId !== actorId) throw new PermissionError("只能取消自己的報到");
        const { matches: ms } = await snapshot(tx, session);
        if (!canRemovePlayer(ms, p.id)) throw new BoardError("已經打過比賽，不能刪除；請改成「離開」");
        await tx.delete(sessionPlayers).where(eq(sessionPlayers.id, p.id)); // 預排組裡的位置會一併刪除
        if (p.userId)
          await tx
            .update(groupMembers)
            .set({ attendanceCount: sql`greatest(${groupMembers.attendanceCount} - 1, 0)` })
            .where(and(eq(groupMembers.groupId, session.groupId), eq(groupMembers.userId, p.userId)));
        break;
      }
      case "courtOrder": {
        await tx.update(sessions).set({ courtOrder: normalizeCourtOrder(op.order, session.courts) }).where(eq(sessions.id, sessionId));
        break;
      }
      case "courtNames": {
        // 全部清空時存空陣列（不是 null），才不會又沿用上一場的名稱
        await tx
          .update(sessions)
          .set({ courtNames: normalizeCourtNames(op.names, session.courts) ?? [] })
          .where(eq(sessions.id, sessionId));
        break;
      }
      case "courtCols": {
        await tx.update(sessions).set({ courtCols: normalizeCourtCols(op.cols, session.courts) }).where(eq(sessions.id, sessionId));
        break;
      }
      case "format": {
        await tx.update(sessions).set({ boardFormat: op.format }).where(eq(sessions.id, sessionId));
        break;
      }
    }
  });
  await broadcastBoardChanged(sessionId);
}

async function playerLevels(tx: Tx, session: Session) {
  const rows = await tx
    .select({ id: sessionPlayers.id, selfLevel: users.selfLevel, groupLevel: groupMembers.groupLevel })
    .from(sessionPlayers)
    .leftJoin(users, eq(users.id, sessionPlayers.userId))
    .leftJoin(groupMembers, and(eq(groupMembers.userId, sessionPlayers.userId), eq(groupMembers.groupId, session.groupId)))
    .where(eq(sessionPlayers.sessionId, session.id));
  return new Map(rows.map((r) => [r.id, effectiveLevel(r.groupLevel, r.selfLevel)]));
}

/** 團內成員用暱稱模糊搜尋（平台上其他人只能用代碼） */
export async function searchGroupMembers(sessionId: string, actorId: string, q: string) {
  const session = await db.query.sessions.findFirst({ where: eq(sessions.id, sessionId) });
  if (!session) return [];
  const m = await db.query.groupMembers.findFirst({ where: and(eq(groupMembers.groupId, session.groupId), eq(groupMembers.userId, actorId)) });
  if (!can(m ?? null, "run_board")) throw new PermissionError();
  const term = q.trim();
  if (!term) return [];
  return db
    .select({ userId: users.id, name: users.nickname, selfLevel: users.selfLevel, groupLevel: groupMembers.groupLevel })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, session.groupId), ilike(users.nickname, `%${term}%`), isNull(users.deletedAt)))
    .limit(10);
}
