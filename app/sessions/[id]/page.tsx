import Link from "next/link";
import { notFound } from "next/navigation";
import ActionForm from "@/components/ActionForm";
import Avatar from "@/components/Avatar";
import CopyButton from "@/components/CopyButton";
import FeeFields from "@/components/FeeFields";
import { RegChip } from "@/components/SessionRow";
import SubmitButton from "@/components/SubmitButton";
import { effectiveLevel, formatLevelRange } from "@/lib/level";
import { can, canViewBoard, isStaffOrOwner, tierOf } from "@/lib/permissions";
import { describeFee, feeFor, splitPerPerson, tierOpensAt } from "@/lib/schedule";
import { asMembership, getCurrentUser, membershipOf, profileComplete } from "@/lib/server/current-user";
import { displayName, sessionDetail } from "@/lib/server/queries";
import { formatClock, formatDate, formatDateTime, taipeiDateString } from "@/lib/time";
import {
  adjustAction,
  approvalAction,
  cancelAction,
  cancelLeaveAction,
  cancelSessionAction,
  leaveAction,
  promoteAction,
  registerAction,
  removeAction,
  rescheduleAction,
  sessionFeeAction,
} from "../actions";

type Detail = NonNullable<Awaited<ReturnType<typeof sessionDetail>>>;

function Person({ r, right }: { r: Detail["regs"][number]; right?: React.ReactNode }) {
  const level = r.role === "external" ? r.selfLevel : effectiveLevel(r.groupLevel, r.selfLevel);
  return (
    <div>
      <Avatar name={displayName(r)} url={r.deletedAt ? null : r.avatarUrl} size={36} />
      <div className="grow">
        <span style={{ fontWeight: 500 }}>{displayName(r)}</span>
        {r.isFixed && (
          <span className="chip" style={{ marginLeft: 6 }}>
            固定
          </span>
        )}
      </div>
      {level != null && <span className="small muted">{level} 級</span>}
      {right}
    </div>
  );
}

function Btn({
  action,
  sessionId,
  regId,
  label,
  extra,
  cls = "btn small secondary",
  confirm,
}: {
  action: Parameters<typeof ActionForm>[0]["action"];
  sessionId: string;
  regId?: string;
  label: string;
  extra?: Record<string, string>;
  cls?: string;
  confirm?: string;
}) {
  return (
    <ActionForm action={action} className="">
      <input type="hidden" name="sessionId" value={sessionId} />
      {regId && <input type="hidden" name="regId" value={regId} />}
      {Object.entries(extra ?? {}).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton className={cls} confirm={confirm}>
        {label}
      </SubmitButton>
    </ActionForm>
  );
}

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await sessionDetail(id);
  if (!detail) notFound();
  const { session: s, group, venue, regs } = detail;
  const me = await getCurrentUser();
  const m = await membershipOf(group.id, me?.id);
  const membership = asMembership(m);

  if (group.visibility === "private" && !m) notFound();

  const now = new Date();
  const mine = regs.find((r) => r.userId === me?.id && r.status !== "cancelled");
  const confirmed = regs.filter((r) => r.status === "confirmed");
  const waitlisted = regs.filter((r) => r.status === "waitlisted");
  const pending = regs.filter((r) => r.status === "pending_approval");
  const onLeave = regs.filter((r) => r.status === "on_leave");
  const myOpen = tierOpensAt(s.registrationOpensAt, s.batchOffsets, tierOf(m?.role));
  const notOpenYet = myOpen != null && myOpen > now;
  const live = s.status === "scheduled" && s.startsAt > now;
  const myFee = feeFor(s, me?.sex);
  const splitEach = splitPerPerson(s, confirmed.length);
  const showBoard = canViewBoard(membership, mine?.status === "confirmed");
  const staff = isStaffOrOwner(membership);

  return (
    <main className="page has-split">
      <Link href={`/groups/${group.id}`} className="back">
        ‹ {group.name}
      </Link>

      <div className="split">
        <div className="col">
          <section className="card accent">
            <div className="spread">
              <h1 style={{ fontSize: 22 }}>{formatDate(s.startsAt)}</h1>
              {s.status === "cancelled" && <span className="chip warn">已取消</span>}
              {s.status === "finished" && <span className="chip">已結束</span>}
            </div>
            <p style={{ fontWeight: 700 }}>
              {formatClock(s.startsAt)}–{formatClock(s.endsAt)}・{venue.name}
            </p>
            {venue.address && <p className="small">{venue.address}</p>}
            <div className="row">
              <span className="chip">
                {s.courts} 面場・{s.capacity} 人
              </span>
              <span className="chip">程度：{formatLevelRange(s.levelMin, s.levelMax)}</span>
              <span className="chip">{describeFee(s)}</span>
              {myFee != null && s.feeType === "by_sex" && <span className="chip">我：${myFee}</span>}
              {splitEach != null && <span className="chip">目前每人約 ${splitEach}</span>}
            </div>
            {s.cancelDeadlineAt && <p className="small">取消截止：{formatDateTime(s.cancelDeadlineAt)}</p>}
          </section>

          {/* 我的報名 */}
          {live && (
            <section className="card">
              {!me ? (
                <Link href={`/login?next=/sessions/${id}`} className="btn block">
                  登入後報名
                </Link>
              ) : mine ? (
                <div className="stack">
                  <div className="spread">
                    <span>我的報名</span>
                    <RegChip status={mine.status} />
                  </div>
                  {mine.status === "waitlisted" && (
                    <p className="small muted">候補第 {waitlisted.findIndex((r) => r.id === mine.id) + 1} 位，有人取消時會通知你</p>
                  )}
                  {mine.status === "pending_approval" && <p className="small muted">程度不符，等幹部核准中</p>}
                  {mine.status === "on_leave" ? (
                    <Btn action={cancelLeaveAction} sessionId={id} label="取消請假" cls="btn block" />
                  ) : mine.isFixed && mine.status === "confirmed" ? (
                    <Btn
                      action={leaveAction}
                      sessionId={id}
                      label="請假"
                      cls="btn block secondary"
                      confirm="請假後名額會釋出給候補，確定？"
                    />
                  ) : (
                    <Btn
                      action={cancelAction}
                      sessionId={id}
                      label="取消報名"
                      cls="btn block secondary"
                      confirm={
                        s.cancelDeadlineAt && now > s.cancelDeadlineAt && mine.status === "confirmed"
                          ? "已經過了取消截止時間，取消會被記錄。確定取消？"
                          : "確定取消報名？"
                      }
                    />
                  )}
                </div>
              ) : notOpenYet ? (
                <p className="muted" style={{ textAlign: "center" }}>
                  {formatDateTime(myOpen!)} 開放報名
                </p>
              ) : (
                <div className="stack">
                  {!profileComplete(me) && <p className="small muted">報名前需要先填完暱稱、生理性別、自評等級。</p>}
                  <Btn action={registerAction} sessionId={id} label={confirmed.length < s.capacity ? "報名" : "報名候補"} cls="btn block" />
                </div>
              )}
            </section>
          )}

          {showBoard && s.status !== "cancelled" && (
            <section className="card soft">
              <div className="spread">
                <h2>排點</h2>
                <Link href={`/sessions/${id}/board`} className="btn small">
                  打開排點
                </Link>
              </div>
              {can(membership, "run_board") && s.boardToken && (
                <div className="spread small">
                  <span className="muted">分享給沒帳號的人（只能看，場次結束 24 小時後失效）</span>
                  <CopyButton text={`/sessions/${id}/board?t=${s.boardToken}`} label="複製連結" />
                </div>
              )}
            </section>
          )}

          {/* 幹部工具 */}
          {live && can(membership, "adjust_session") && (
            <ActionForm action={adjustAction}>
              <h2>調整這一場</h2>
              <input type="hidden" name="sessionId" value={id} />
              <div className="grid-2">
                <label className="field">
                  <span>場數</span>
                  <input className="input" type="number" name="courts" min={1} defaultValue={s.courts} />
                </label>
                <label className="field">
                  <span>人數</span>
                  <input className="input" type="number" name="capacity" min={1} defaultValue={s.capacity} />
                </label>
              </div>
              <p className="small muted">只影響這一場。人數調高會自動遞補候補；調低不會把已正取的人降回候補。</p>
              <SubmitButton className="btn secondary">儲存</SubmitButton>
            </ActionForm>
          )}

          {live && can(membership, "edit_schedules") && (
            <details className="advanced">
              <summary>改這一場的收費{s.feeCustomized ? "（已單獨設定）" : ""}</summary>
              <div className="stack">
                <ActionForm action={sessionFeeAction} className="stack">
                  <input type="hidden" name="sessionId" value={id} />
                  <FeeFields d={s} />
                  <p className="small muted">只改這一場。改過之後，固定時段再改收費也不會蓋掉這一場。</p>
                  <SubmitButton className="btn secondary">儲存這一場的收費</SubmitButton>
                </ActionForm>
                {s.feeCustomized && s.scheduleId && (
                  <Btn action={sessionFeeAction} sessionId={id} extra={{ reset: "1" }} label="改回跟固定時段一樣" cls="btn ghost" />
                )}
              </div>
            </details>
          )}

          {live && can(membership, "edit_schedules") && (
            <details className="advanced">
              <summary>變更時間或取消場次</summary>
              <div className="stack">
                <ActionForm action={rescheduleAction} className="stack">
                  <input type="hidden" name="sessionId" value={id} />
                  <input className="input" type="date" name="date" defaultValue={taipeiDateString(s.startsAt)} required />
                  <div className="grid-2">
                    <input className="input" type="time" name="startTime" defaultValue={formatClock(s.startsAt)} required />
                    <input className="input" type="time" name="endTime" defaultValue={formatClock(s.endsAt)} required />
                  </div>
                  <SubmitButton className="btn secondary" confirm="會通知所有報名者，確定變更？">
                    變更時間
                  </SubmitButton>
                </ActionForm>
                <Btn
                  action={cancelSessionAction}
                  sessionId={id}
                  label="取消這一場"
                  cls="btn danger"
                  confirm="會通知所有報名者，確定取消這一場？"
                />
              </div>
            </details>
          )}
        </div>
        <div className="col">
          {/* 名單（公開） */}
          <section className="stack">
            <div className="spread">
              <h2>正取</h2>
              <span className="muted">
                {confirmed.length}／{s.capacity}
              </span>
            </div>
            <div className="list">
              {confirmed.map((r) => (
                <Person
                  key={r.id}
                  r={r}
                  right={
                    live && can(membership, "manage_registrations") ? (
                      <Btn
                        action={removeAction}
                        sessionId={id}
                        regId={r.id}
                        label="移除"
                        cls="btn small ghost"
                        confirm="確定從名單移除？"
                      />
                    ) : undefined
                  }
                />
              ))}
              {!confirmed.length && <p className="empty">還沒有人報名</p>}
            </div>

            {waitlisted.length > 0 && (
              <>
                <h2>候補</h2>
                <div className="list">
                  {waitlisted.map((r, i) => (
                    <Person
                      key={r.id}
                      r={r}
                      right={
                        <>
                          <span className="chip warn">#{i + 1}</span>
                          {live && can(membership, "manage_registrations") && (
                            <>
                              <Btn action={promoteAction} sessionId={id} regId={r.id} label="轉正" />
                              <Btn
                                action={removeAction}
                                sessionId={id}
                                regId={r.id}
                                label="移除"
                                cls="btn small ghost"
                                confirm="確定從名單移除？"
                              />
                            </>
                          )}
                        </>
                      }
                    />
                  ))}
                </div>
              </>
            )}

            {pending.length > 0 && (
              <>
                <h2>待核准（程度不符）</h2>
                <div className="list">
                  {pending.map((r) => (
                    <Person
                      key={r.id}
                      r={r}
                      right={
                        live && can(membership, "approve_level") ? (
                          <>
                            <Btn
                              action={approvalAction}
                              sessionId={id}
                              regId={r.id}
                              label="核准"
                              extra={{ approve: "1" }}
                              cls="btn small"
                            />
                            <Btn
                              action={approvalAction}
                              sessionId={id}
                              regId={r.id}
                              label="拒絕"
                              extra={{ approve: "0" }}
                              cls="btn small ghost"
                            />
                          </>
                        ) : undefined
                      }
                    />
                  ))}
                </div>
              </>
            )}

            {staff && onLeave.length > 0 && (
              <>
                <h2>請假</h2>
                <div className="list">
                  {onLeave.map((r) => (
                    <Person key={r.id} r={r} />
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
