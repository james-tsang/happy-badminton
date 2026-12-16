"use client";

/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  pointerWithin,
  rectIntersection,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { createClient } from "@supabase/supabase-js";
import { announcement, canRemovePlayer, courtLabel, courtLayoutOptions, deriveBoard, describeStatus, isFull, moveCourtInOrder, type BoardMatch } from "@/lib/board/state";
import { teamSize } from "@/lib/board/suggest";
import type { BoardOp, BoardState } from "@/lib/server/board";
import { formatClock } from "@/lib/time";

type Player = BoardState["players"][number];
type SlotRef = { matchId: string; team: number; slot: number };
// 拖曳來源與目標
type Source =
  | { kind: "player"; playerId: string; from?: SlotRef }
  | { kind: "group"; matchId: string }
  | { kind: "court"; court: number }; // 場地卡片本身：調整排列順序
type Target =
  | { kind: "slot"; ref: SlotRef }
  | { kind: "pool" }
  | { kind: "newGroup" }
  | { kind: "court"; court: number }
  | { kind: "group"; matchId: string };

const enc = (x: unknown) => JSON.stringify(x);
const dec = <T,>(s: string | number | undefined): T | null => {
  try {
    return s == null ? null : (JSON.parse(String(s)) as T);
  } catch {
    return null;
  }
};

function minutesSince(ts: number, now: number) {
  return Math.max(0, Math.floor((now - ts) / 60_000));
}

// ---------- 名牌 ----------

function NameCardFace({ player, games, sub }: { player: Player; games: number; sub?: string }) {
  return (
    <>
      <span className="nc-name">{player.name}</span>
      <span className="nc-meta">
        {player.level != null ? `${player.level}級` : "—"}・{games}場{sub ? `・${sub}` : ""}
      </span>
    </>
  );
}

function NameCard({
  player,
  games,
  source,
  selected,
  canEdit,
  onTap,
  sub,
}: {
  player: Player;
  games: number;
  source: Source;
  selected: boolean;
  canEdit: boolean;
  onTap: () => void;
  sub?: string;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: enc(source), disabled: !canEdit });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={`namecard${selected ? " selected" : ""}${isDragging ? " dragging" : ""}`}
      onClick={onTap}
      {...(canEdit ? listeners : {})}
      {...(canEdit ? attributes : {})}
      aria-pressed={selected}
    >
      <NameCardFace player={player} games={games} sub={sub} />
    </button>
  );
}

function Drop({ target, className, children, onTap, active }: { target: Target; className: string; children?: React.ReactNode; onTap?: () => void; active?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: enc(target) });
  return (
    <div ref={setNodeRef} className={`${className}${isOver ? " over" : ""}${active ? " armed" : ""}`} onClick={onTap}>
      {children}
    </div>
  );
}

/** 可拖拉的把手：整組（預排）或場地卡片 */
function Handle({ source, canEdit, label }: { source: Source; canEdit: boolean; label: string }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: enc(source), disabled: !canEdit });
  return (
    <span ref={setNodeRef} className={`group-handle${isDragging ? " dragging" : ""}`} {...(canEdit ? listeners : {})} {...(canEdit ? attributes : {})}>
      {canEdit && <span aria-hidden>⠿ </span>}
      {label}
    </span>
  );
}

// ---------- 主元件 ----------

export default function Board({
  initial,
  token,
  realtime,
}: {
  initial: BoardState;
  token: string | null;
  realtime: { url: string | null; anonKey: string | null };
}) {
  const [board, setBoard] = useState(initial);
  const [selected, setSelected] = useState<Source | null>(null);
  const [dragging, setDragging] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState(false);
  const [scoring, setScoring] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const skew = useRef(initial.serverNow - Date.now());
  const id = board.sessionId;
  const canEdit = board.canEdit;

  const view = useMemo(() => deriveBoard(board.courts, board.players, board.matches), [board]);
  const byId = useMemo(() => new Map(board.players.map((p) => [p.id, p])), [board.players]);
  const games = (pid: string) => view.gamesPlayed.get(pid) ?? 0;

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/board/${id}${token ? `?t=${encodeURIComponent(token)}` : ""}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as BoardState;
      skew.current = data.serverNow - Date.now();
      setBoard(data);
    }
  }, [id, token]);

  const send = useCallback(
    async (op: BoardOp) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/board/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(op) });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "操作失敗");
          refresh();
        } else setBoard(data as BoardState);
      } catch {
        setError("網路有問題，請再試一次");
      } finally {
        setBusy(false);
        setSelected(null);
      }
    },
    [id, refresh],
  );

  const [naming, setNaming] = useState(false);
  const setCourtCols = (cols: number | null) => {
    setBoard({ ...board, courtCols: cols });
    send({ op: "courtCols", cols });
  };

  // 即時同步：Supabase Realtime 廣播通知重新抓；沒設定就定時輪詢
  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | undefined;
    if (realtime.url && realtime.anonKey) {
      const client = createClient(realtime.url, realtime.anonKey);
      const channel = client
        .channel(`board:${id}`)
        .on("broadcast", { event: "changed" }, () => refresh())
        .subscribe();
      poll = setInterval(refresh, 60_000);
      return () => {
        clearInterval(poll);
        client.removeChannel(channel);
      };
    }
    poll = setInterval(refresh, 5_000);
    return () => clearInterval(poll);
  }, [id, realtime.url, realtime.anonKey, refresh]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + skew.current), 15_000);
    return () => clearInterval(t);
  }, []);

  // 語音播報：有新的比賽上場就念出來
  const playingIds = useRef(new Set(initial.matches.filter((m) => m.status === "playing").map((m) => m.id)));
  useEffect(() => {
    const current = board.matches.filter((m) => m.status === "playing");
    const fresh = current.filter((m) => !playingIds.current.has(m.id));
    playingIds.current = new Set(current.map((m) => m.id));
    if (!voice || !fresh.length || typeof speechSynthesis === "undefined") return;
    for (const m of fresh) {
      const names = (team: number) => m.players.filter((p) => p.team === team).sort((a, b) => a.slot - b.slot).map((p) => byId.get(p.playerId)?.name ?? "");
      const u = new SpeechSynthesisUtterance(announcement(m.court!, names(1), names(2), board.courtNames));
      u.lang = "zh-TW";
      speechSynthesis.speak(u);
    }
  }, [board.matches, voice, byId]);

  function enableVoice() {
    if (typeof speechSynthesis === "undefined") return setError("這個瀏覽器不支援語音播報");
    // iOS 要在使用者點擊時先念一次才會解鎖
    const u = new SpeechSynthesisUtterance("播報已啟用");
    u.lang = "zh-TW";
    speechSynthesis.speak(u);
    setVoice(true);
  }

  // ---------- 拖曳與點選共用的動作 ----------

  function act(src: Source, tgt: Target) {
    if (src.kind === "court") {
      if (tgt.kind !== "court" || tgt.court === src.court) return setSelected(null);
      // 先在畫面上換好，再存起來（排法只影響顯示）
      const order = moveCourtInOrder(board.courtOrder, src.court, tgt.court);
      setBoard({ ...board, courtOrder: order });
      return send({ op: "courtOrder", order });
    }
    if (src.kind === "player") {
      if (tgt.kind === "slot") return send({ op: "move", playerId: src.playerId, from: src.from, to: { kind: "slot", ...tgt.ref } });
      if (tgt.kind === "pool") return src.from ? send({ op: "move", playerId: src.playerId, from: src.from, to: { kind: "pool" } }) : setSelected(null);
      if (tgt.kind === "newGroup") return send({ op: "move", playerId: src.playerId, from: src.from, to: { kind: "newGroup" } });
      return setSelected(null);
    }
    const m = board.matches.find((x) => x.id === src.matchId);
    if (!m) return;
    if (tgt.kind === "court") {
      if (m.status === "planned") return send({ op: "start", matchId: m.id, court: tgt.court });
      if (m.status === "playing") return send({ op: "moveCourt", matchId: m.id, court: tgt.court });
    }
    if (tgt.kind === "group" && m.status === "planned" && tgt.matchId !== m.id) {
      const toIndex = view.planned.findIndex((g) => g.id === tgt.matchId);
      return send({ op: "reorder", matchId: m.id, toIndex });
    }
    setSelected(null);
  }

  function tapTarget(tgt: Target) {
    if (!canEdit || !selected || busy) return;
    act(selected, tgt);
  }

  function tapPlayer(src: Extract<Source, { kind: "player" }>) {
    if (!canEdit) {
      setSelected(selected?.kind === "player" && selected.playerId === src.playerId ? null : src);
      return;
    }
    if (selected?.kind === "player" && selected.playerId !== src.playerId && src.from) {
      // 已選一個人，再點另一個在格子裡的人：互換
      return act(selected, { kind: "slot", ref: src.from });
    }
    setSelected(selected?.kind === "player" && selected.playerId === src.playerId ? null : src);
  }

  // 放下的位置看手指（游標）底下是什麼，而且只考慮這種東西能放的地方：
  // 場地卡片只能放到場地卡片、整組放到場地或其他組、名牌放到格子／名牌池／空白組。
  // 場地卡片裡有很多格子，用重疊面積判斷常會選錯。
  const collision: CollisionDetection = (args) => {
    const src = dec<Source>(args.active.id);
    const fits = (t: Target | null) =>
      !!t &&
      (src?.kind === "court"
        ? t.kind === "court"
        : src?.kind === "group"
          ? t.kind === "court" || t.kind === "group"
          : t.kind === "slot" || t.kind === "pool" || t.kind === "newGroup");
    const droppableContainers = args.droppableContainers.filter((c) => fits(dec<Target>(c.id)));
    const under = pointerWithin({ ...args, droppableContainers });
    return under.length ? under : rectIntersection({ ...args, droppableContainers });
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // 手機：手指一動就開始拖，不用先按住。名牌與「⠿」把手不會捲動畫面（CSS touch-action: none），
    // 要捲動請滑名牌以外的地方；點一下（沒移動）仍是選取
    useSensor(TouchSensor, { activationConstraint: { distance: 6 } }),
  );

  function onDragStart(e: DragStartEvent) {
    setDragging(dec<Source>(e.active.id));
    setSelected(null);
    navigator.vibrate?.(15);
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const src = dec<Source>(e.active.id);
    const tgt = dec<Target>(e.over?.id);
    if (src && tgt) act(src, tgt);
  }

  // ---------- 畫面片段 ----------

  const selectedPlayer = selected?.kind === "player" ? byId.get(selected.playerId) : undefined;
  const armed = canEdit && selected != null;

  // 一般函式而不是元件：避免每次 render 重新掛載，拖曳中途斷掉
  function slots(m: BoardMatch) {
    const size = teamSize(m.format);
    const team = (t: 1 | 2) =>
      Array.from({ length: size }, (_, slot) => {
        const mp = m.players.find((p) => p.team === t && p.slot === slot);
        const p = mp ? byId.get(mp.playerId) : undefined;
        const ref = { matchId: m.id, team: t, slot };
        return (
          <Drop key={slot} target={{ kind: "slot", ref }} className="slot" active={armed && !p} onTap={!p ? () => tapTarget({ kind: "slot", ref }) : undefined}>
            {p ? (
              <NameCard
                player={p}
                games={games(p.id)}
                source={{ kind: "player", playerId: p.id, from: ref }}
                selected={selected?.kind === "player" && selected.playerId === p.id && selected.from?.matchId === m.id}
                canEdit={canEdit}
                onTap={() => tapPlayer({ kind: "player", playerId: p.id, from: ref })}
              />
            ) : (
              <span className="slot-empty">空位</span>
            )}
          </Drop>
        );
      });
    return (
      <div className="teams">
        <div className="team">{team(1)}</div>
        <span className="vs">對</span>
        <div className="team">{team(2)}</div>
      </div>
    );
  }

  function overlay(src: Source | null) {
    if (!src) return null;
    if (src.kind === "player") {
      const p = byId.get(src.playerId);
      return p ? (
        <div className="namecard lifted">
          <NameCardFace player={p} games={games(p.id)} />
        </div>
      ) : null;
    }
    if (src.kind === "court") return <div className="drag-pill">{courtLabel(src.court, board.courtNames)}</div>;
    const i = view.planned.findIndex((g) => g.id === src.matchId);
    return <div className="drag-pill">{i >= 0 ? `第 ${i + 1} 組` : "這一組"}</div>;
  }

  const finished = board.matches.filter((m) => m.status === "finished").sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0));
  const me = board.myPlayerId ? byId.get(board.myPlayerId) : undefined;
  const checkInOpen = board.checkInOpensAt == null || now >= board.checkInOpensAt;
  const removable = (pid: string) => canRemovePlayer(board.matches, pid);

  return (
    <DndContext id="board-dnd" sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      <main className={canEdit ? "board can-drag" : "board"}>
        <header className="board-head">
          <div className="stack" style={{ gap: 2 }}>
            <Link href={`/sessions/${id}`} className="back">
              ‹ {board.groupName}
            </Link>
            <span className="small muted">
              {formatClock(new Date(board.startsAt))}–{formatClock(new Date(board.endsAt))}
            </span>
          </div>

          {/* 個人：報到、休息、離開 */}
          {(board.meCanCheckIn || me) && (
            <div className="me-box">
              {board.meCanCheckIn ? (
                checkInOpen ? (
                  <button type="button" className="btn small" onClick={() => send({ op: "checkIn" })}>
                    我到了，報到
                  </button>
                ) : (
                  <span className="small muted">{formatClock(new Date(board.checkInOpensAt!))} 開放報到</span>
                )
              ) : (
                me && (
                  <>
                    <span className="chip">{describeStatus(view.status.get(me.id) ?? { kind: "queued" }, board.courtNames)}</span>
                    <div className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                      {me.state !== "active" ? (
                        <button type="button" className="btn small" onClick={() => send({ op: "setState", playerId: me.id, state: "active" })}>
                          回來了
                        </button>
                      ) : (
                        <>
                          <button type="button" className="btn small secondary" onClick={() => send({ op: "setState", playerId: me.id, state: "resting" })}>
                            休息
                          </button>
                          <button type="button" className="btn small ghost" onClick={() => send({ op: "setState", playerId: me.id, state: "left" })}>
                            離開
                          </button>
                        </>
                      )}
                      {removable(me.id) && (
                        <button
                          type="button"
                          className="btn small ghost"
                          onClick={() => window.confirm("取消報到？") && send({ op: "removePlayer", playerId: me.id })}
                        >
                          取消報到
                        </button>
                      )}
                    </div>
                  </>
                )
              )}
            </div>
          )}
        </header>

        {canEdit && (
          <div className="row">
            <div className="segmented" role="group" aria-label="單雙打">
              <button type="button" aria-pressed={board.format === "doubles"} onClick={() => send({ op: "format", format: "doubles" })}>
                雙打
              </button>
              <button type="button" aria-pressed={board.format === "singles"} onClick={() => send({ op: "format", format: "singles" })}>
                單打
              </button>
            </div>
            <button type="button" className={voice ? "btn small" : "btn small secondary"} onClick={voice ? () => setVoice(false) : enableVoice}>
              {voice ? "播報中" : "啟用播報"}
            </button>
          </div>
        )}

        {error && (
          <p className="notice warn" role="alert" onClick={() => setError(null)}>
            {error}
          </p>
        )}

        {/* 進行中：場地卡片照球館實際位置排（拖「⠿ N 號場」調整） */}
        <section className="zone">
          <div className="spread">
            <h2>進行中</h2>
            {canEdit && <span className="small muted">拖「⠿ 場地名稱」可以照球館位置排</span>}
          </div>
          {canEdit && (
            <div className="row court-layout">
              {board.courts > 1 && <span className="small muted">排法（排×每排面數）</span>}
              {board.courts > 1 && <div className="segmented" role="group" aria-label="場地排法">
                <button type="button" aria-pressed={board.courtCols == null} onClick={() => setCourtCols(null)}>
                  自動
                </button>
                {courtLayoutOptions(board.courts).map(({ rows, cols }) => (
                  <button key={cols} type="button" aria-pressed={board.courtCols === cols} onClick={() => setCourtCols(cols)}>
                    {rows}×{cols}
                  </button>
                ))}
              </div>}
              {!naming && (
                <button type="button" className="btn small ghost" onClick={() => setNaming(true)}>
                  改場地名稱
                </button>
              )}
            </div>
          )}
          {canEdit && naming && (
            <CourtNamesForm
              courts={board.courts}
              order={board.courtOrder}
              names={board.courtNames}
              onCancel={() => setNaming(false)}
              onSave={(names) => {
                setNaming(false);
                setBoard({ ...board, courtNames: names.some((n) => n.trim()) ? names : null });
                send({ op: "courtNames", names });
              }}
            />
          )}
          <div
            className={board.courtCols ? "courts fixed-cols" : "courts"}
            style={board.courtCols ? { gridTemplateColumns: `repeat(${board.courtCols}, minmax(0, 1fr))` } : undefined}
          >
            {board.courtOrder.map((court) => {
              const m = view.courts[court - 1];
              return (
                <Drop
                  key={court}
                  target={{ kind: "court", court }}
                  className="court"
                  active={armed && selected?.kind === "group"}
                  onTap={() => tapTarget({ kind: "court", court })}
                >
                  <div className="spread">
                    <Handle source={{ kind: "court", court }} canEdit={canEdit} label={courtLabel(court, board.courtNames)} />
                    {m?.startedAt && <span className="small muted">{minutesSince(m.startedAt, now)} 分鐘</span>}
                  </div>
                  {m ? (
                    <>
                      {slots(m)}
                      {canEdit &&
                        (scoring === m.id ? (
                          <ScoreForm
                            onCancel={() => setScoring(null)}
                            onSubmit={(a, b) => {
                              setScoring(null);
                              send({ op: "finish", matchId: m.id, scoreA: a, scoreB: b });
                            }}
                          />
                        ) : (
                          <div className="row" onClick={(e) => e.stopPropagation()}>
                            <button type="button" className="btn small" onClick={() => setScoring(m.id)}>
                              結束
                            </button>
                            <button type="button" className="btn small ghost" onClick={() => send({ op: "backToQueue", matchId: m.id })}>
                              退回預排
                            </button>
                            <button type="button" className="btn small ghost" onClick={() => setSelected({ kind: "group", matchId: m.id })}>
                              換場
                            </button>
                          </div>
                        ))}
                    </>
                  ) : (
                    <p className="slot-empty" style={{ padding: 16 }}>
                      空場{armed && selected?.kind === "group" ? "・點這裡上場" : canEdit ? "・把預排組拖過來上場" : ""}
                    </p>
                  )}
                </Drop>
              );
            })}
          </div>
        </section>

        {/* 預排區 */}
        <section className="zone">
          <div className="spread">
            <h2>預排區</h2>
            <span className="small muted">建議 {board.queueSize} 組</span>
          </div>
          <div className="planned-list">
            {view.planned.map((m, i) => (
              <Drop
                key={m.id}
                target={{ kind: "group", matchId: m.id }}
                className={`planned${i >= board.queueSize ? " extra" : ""}`}
                active={armed && selected?.kind === "group" && selected.matchId !== m.id}
                onTap={() => selected?.kind === "group" && tapTarget({ kind: "group", matchId: m.id })}
              >
                <div className="spread">
                  <Handle source={{ kind: "group", matchId: m.id }} canEdit={canEdit} label={`第 ${i + 1} 組`} />
                  {canEdit && (
                    <div className="row" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="btn small" disabled={!isFull(m) || !view.courts.includes(null)} onClick={() => send({ op: "start", matchId: m.id })}>
                        上場
                      </button>
                      <button type="button" className="btn small ghost" aria-label="刪除這組" onClick={() => send({ op: "deleteGroup", matchId: m.id })}>
                        ✕
                      </button>
                    </div>
                  )}
                </div>
                {slots(m)}
              </Drop>
            ))}
          </div>
          {canEdit && (
            <div className="row">
              <button type="button" className="btn" disabled={busy} onClick={() => send({ op: "autoFill" })}>
                自動補一組
              </button>
              <Drop
                target={{ kind: "newGroup" }}
                className="newgroup"
                active={armed && selected?.kind === "player"}
                onTap={() => (selected ? tapTarget({ kind: "newGroup" }) : send({ op: "newGroup" }))}
              >
                ＋ 空白組
              </Drop>
            </div>
          )}
          {!view.planned.length && !canEdit && <p className="empty">還沒有預排</p>}
        </section>

        {/* 名牌池 */}
        <section className="zone">
          <div className="spread">
            <h2>名牌池</h2>
            <span className="small muted">{view.pool.length} 人</span>
          </div>
          <Drop target={{ kind: "pool" }} className="pool" active={armed && selected?.kind === "player" && Boolean(selected.from)} onTap={() => tapTarget({ kind: "pool" })}>
            {view.pool.map((p) => (
              <NameCard
                key={p.id}
                player={p as Player}
                games={games(p.id)}
                source={{ kind: "player", playerId: p.id }}
                selected={selected?.kind === "player" && selected.playerId === p.id && !selected.from}
                canEdit={canEdit}
                onTap={() => tapPlayer({ kind: "player", playerId: p.id })}
                sub={`等${minutesSince(p.waitingSince, now)}分`}
              />
            ))}
            {!view.pool.length && <p className="slot-empty">名牌池是空的</p>}
          </Drop>
          {(view.resting.length > 0 || view.left.length > 0) && (
            <div className="stack small">
              {view.resting.length > 0 && <p className="muted">休息：{view.resting.map((p) => p.name).join("、")}</p>}
              {view.left.length > 0 && <p className="muted">已離開：{view.left.map((p) => p.name).join("、")}</p>}
            </div>
          )}
        </section>

        {finished.length > 0 && (
          <details className="advanced">
            <summary>已結束的比賽（{finished.length}）</summary>
            <div className="stack">
              {finished.map((m) => (
                <FinishedRow key={m.id} m={m} names={(pid) => byId.get(pid)?.name ?? "?"} courtNames={board.courtNames} canEdit={canEdit} send={send} />
              ))}
            </div>
          </details>
        )}

        {/* 幹部：簽到與加人（獨立一區） */}
        {canEdit && (
          <section className="zone">
            <h2>簽到與加人</h2>
            <CheckInPanel board={board} send={send} />
          </section>
        )}

        {/* 點選名牌：看頭像與暱稱、改狀態 */}
        {selectedPlayer && (
          <div className="selection-bar" role="dialog" aria-label="已選擇">
            {selectedPlayer.avatarUrl ? <img className="avatar" src={selectedPlayer.avatarUrl} alt="" /> : <span className="avatar">{selectedPlayer.name.slice(0, 1)}</span>}
            <div className="grow">
              <b>{selectedPlayer.name}</b>
              <div className="small muted">
                {describeStatus(view.status.get(selectedPlayer.id) ?? { kind: "queued" }, board.courtNames)}・{games(selectedPlayer.id)} 場
                {canEdit && "・點目標位置移動"}
              </div>
            </div>
            {canEdit && selectedPlayer.state === "active" && (
              <button type="button" className="btn small secondary" onClick={() => send({ op: "setState", playerId: selectedPlayer.id, state: "resting" })}>
                休息
              </button>
            )}
            {canEdit && selectedPlayer.state !== "left" && (
              <button type="button" className="btn small ghost" onClick={() => send({ op: "setState", playerId: selectedPlayer.id, state: "left" })}>
                離開
              </button>
            )}
            {canEdit && removable(selectedPlayer.id) && (
              <button
                type="button"
                className="btn small ghost"
                style={{ color: "var(--danger)" }}
                onClick={() => window.confirm(`把「${selectedPlayer.name}」從名單刪除？`) && send({ op: "removePlayer", playerId: selectedPlayer.id })}
              >
                刪除
              </button>
            )}
            <button type="button" className="btn small ghost" onClick={() => setSelected(null)} aria-label="取消選擇">
              ✕
            </button>
          </div>
        )}
        {selected?.kind === "group" && (
          <div className="selection-bar">
            <div className="grow">已選擇整組：點空場上場、點另一個場地互換，或點另一組調整順序</div>
            <button type="button" className="btn small ghost" onClick={() => setSelected(null)}>
              取消
            </button>
          </div>
        )}
      </main>
      {/* 拖曳中的名牌跟著手指走 */}
      <DragOverlay dropAnimation={null}>{overlay(dragging)}</DragOverlay>
    </DndContext>
  );
}

function ScoreForm({ onSubmit, onCancel }: { onSubmit: (a: number | null, b: number | null) => void; onCancel: () => void }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const n = (s: string) => (s === "" ? null : Number(s));
  return (
    <div className="stack" onClick={(e) => e.stopPropagation()}>
      <div className="row">
        <input className="input" inputMode="numeric" aria-label="左隊比分" placeholder="左隊" value={a} onChange={(e) => setA(e.target.value.replace(/\D/g, ""))} style={{ width: 80 }} />
        <span>：</span>
        <input className="input" inputMode="numeric" aria-label="右隊比分" placeholder="右隊" value={b} onChange={(e) => setB(e.target.value.replace(/\D/g, ""))} style={{ width: 80 }} />
      </div>
      <div className="row">
        <button type="button" className="btn small" onClick={() => onSubmit(n(a), n(b))}>
          {a && b ? "記比分並結束" : "結束（比分稍後補）"}
        </button>
        <button type="button" className="btn small ghost" onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}

function FinishedRow({
  m,
  names,
  courtNames,
  canEdit,
  send,
}: {
  m: BoardMatch;
  names: (id: string) => string;
  courtNames: string[] | null;
  canEdit: boolean;
  send: (op: BoardOp) => void;
}) {
  const [edit, setEdit] = useState(false);
  const team = (t: number) => m.players.filter((p) => p.team === t).map((p) => names(p.playerId)).join("、");
  return (
    <div className="card" style={{ padding: 12 }}>
      <div className="spread small">
        <span>
          {m.court != null ? courtLabel(m.court, courtNames) : ""}：{team(1)} 對 {team(2)}
        </span>
        <b>{m.scoreA != null && m.scoreB != null ? `${m.scoreA}：${m.scoreB}` : "未記比分"}</b>
      </div>
      {canEdit &&
        (edit ? (
          <ScoreForm
            onCancel={() => setEdit(false)}
            onSubmit={(a, b) => {
              setEdit(false);
              send({ op: "score", matchId: m.id, scoreA: a, scoreB: b });
            }}
          />
        ) : (
          <button type="button" className="btn small ghost" onClick={() => setEdit(true)}>
            {m.scoreA != null ? "修改比分" : "補記比分"}
          </button>
        ))}
    </div>
  );
}

function CheckInPanel({ board, send }: { board: BoardState; send: (op: BoardOp) => Promise<void> }) {
  const [guest, setGuest] = useState("");
  const [code, setCode] = useState("");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ userId: string; name: string | null; selfLevel: number | null; groupLevel: number | null }[]>([]);
  const checked = new Set(board.players.map((p) => p.userId));

  useEffect(() => {
    if (!q.trim()) return setResults([]);
    const t = setTimeout(async () => {
      const res = await fetch(`/api/board/${board.sessionId}?q=${encodeURIComponent(q)}`);
      if (res.ok) setResults((await res.json()).results);
    }, 250);
    return () => clearTimeout(t);
  }, [q, board.sessionId]);

  const removable = board.players.filter((p) => canRemovePlayer(board.matches, p.id));
  return (
    <div className="card stack">
      {board.notCheckedIn.length > 0 && (
        <>
          <b className="small">正取未簽到（點一下代為簽到）</b>
          <div className="row">
            {board.notCheckedIn.map((p) => (
              <button key={p.userId} type="button" className="chip" style={{ minHeight: 36, border: 0, cursor: "pointer" }} onClick={() => send({ op: "checkIn", userId: p.userId })}>
                {p.name}
                {p.level != null && ` ${p.level}級`}
              </button>
            ))}
          </div>
        </>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          send({ op: "addGuest", name: guest }).then(() => setGuest(""));
        }}
      >
        <input className="input" placeholder="臨時成員名字" value={guest} onChange={(e) => setGuest(e.target.value)} style={{ flex: 1 }} maxLength={20} />
        <button className="btn small secondary" disabled={!guest.trim()}>
          新增
        </button>
      </form>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          send({ op: "addByCode", code }).then(() => setCode(""));
        }}
      >
        <input className="input" placeholder="個人代碼（6 碼）" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} style={{ flex: 1 }} maxLength={8} autoCapitalize="characters" />
        <button className="btn small secondary" disabled={code.trim().length < 6}>
          加入
        </button>
      </form>
      <input className="input" placeholder="搜尋團員暱稱" value={q} onChange={(e) => setQ(e.target.value)} />
      {results.map((r) => (
        <div key={r.userId} className="spread">
          <span>
            {r.name} <span className="muted small">{r.groupLevel ?? r.selfLevel ?? "-"} 級</span>
          </span>
          {checked.has(r.userId) ? (
            <span className="chip ok">已在名單</span>
          ) : (
            <button type="button" className="btn small secondary" onClick={() => send({ op: "checkIn", userId: r.userId })}>
              加入
            </button>
          )}
        </div>
      ))}
      {removable.length > 0 && (
        <details>
          <summary className="small" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
            加錯人了？取消簽到
          </summary>
          <div className="row">
            {removable.map((p) => (
              <button
                key={p.id}
                type="button"
                className="chip"
                style={{ minHeight: 36, border: 0, cursor: "pointer" }}
                onClick={() => window.confirm(`把「${p.name}」從名單刪除？`) && send({ op: "removePlayer", playerId: p.id })}
              >
                {p.name} ✕
              </button>
            ))}
          </div>
          <p className="small muted">打過比賽的人不能刪，請改成「離開」。</p>
        </details>
      )}
    </div>
  );
}

/** 改場地名稱：照畫面上的排列順序列出每一面場 */
function CourtNamesForm({
  courts,
  order,
  names,
  onSave,
  onCancel,
}: {
  courts: number;
  order: number[];
  names: string[] | null;
  onSave: (names: string[]) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<string[]>(() => Array.from({ length: courts }, (_, i) => names?.[i] ?? ""));
  const fillFrom = (start: string) => {
    const n = Number(start);
    if (Number.isInteger(n)) setDraft(order.reduce((d, c, i) => ((d[c - 1] = String(n + i)), d), [...draft]));
    else if (/^[a-zA-Z]$/.test(start))
      setDraft(order.reduce((d, c, i) => ((d[c - 1] = String.fromCharCode(start.toUpperCase().charCodeAt(0) + i)), d), [...draft]));
  };
  return (
    <div className="card court-names">
      <p className="small muted">
        照上面的排列順序填。填數字顯示「5 號場」，填英文顯示「A 場」，留空就是原本的「1 號場」。同一團、同一場館下次會自動沿用。
      </p>
      <div className="row">
        <span className="small muted">一鍵填入：</span>
        <button type="button" className="btn small secondary" onClick={() => fillFrom("1")}>1、2、3…</button>
        <button type="button" className="btn small secondary" onClick={() => fillFrom(String(courts + 1))}>
          {courts + 1}、{courts + 2}…
        </button>
        <button type="button" className="btn small secondary" onClick={() => fillFrom("A")}>A、B、C…</button>
      </div>
      <div className="court-names-grid">
        {order.map((c) => (
          <label key={c} className="field">
            <span className="small muted">第 {order.indexOf(c) + 1} 面</span>
            <input
              className="input"
              value={draft[c - 1]}
              maxLength={10}
              placeholder={`${c}`}
              onChange={(e) => setDraft(draft.map((v, i) => (i === c - 1 ? e.target.value : v)))}
            />
          </label>
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn small" onClick={() => onSave(draft.map((v) => v.trim()))}>
          儲存
        </button>
        <button type="button" className="btn small ghost" onClick={() => setDraft(draft.map(() => ""))}>
          全部清空
        </button>
        <button type="button" className="btn small ghost" onClick={onCancel}>
          取消
        </button>
      </div>
    </div>
  );
}
