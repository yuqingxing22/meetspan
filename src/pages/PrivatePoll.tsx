import { useCallback, useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Gate, Identity } from "../components/PersonalSettings";
import { later, localTime, replyLabel } from "../components/Inbox";
import { say, reason, useSocial } from "../lib/social";
import { accountKey } from "../lib/accountStorage";
import { usePrefs } from "../lib/prefs";
import { getLang, uses24h } from "../lib/i18n";
import { useToast, copyText } from "../lib/useToast";
import { addToCalendar, isNative, SITE_URL, shareLink, canShare } from "../lib/native";
import { buildICS, downloadICS } from "../lib/ics";
import type { PrivateMeeting, Command, Reply } from "../lib/socialTypes";

export default function PrivatePoll() {
  const { id = "" } = useParams();
  return (
    <Gate title={say("受邀排期", "Private poll")} icon="bell">
      <Detail key={id} id={id} />
    </Gate>
  );
}
function Detail({ id }: { id: string }) {
  const { run, data } = useSocial();
  const [meeting, setMeeting] = useState<PrivateMeeting>(),
    [error, setError] = useState("");
  const latest = useRef(0);
  const load = useCallback(async () => {
    const seq = ++latest.current;
    try {
      const { meeting: m } = await run({ op: "detail", id });
      if (latest.current !== seq || !m) return;
      setError("");
      setMeeting(m);
      if (m.changed > m.seen) void run({ op: "seen", id }).catch(() => {});
    } catch (e) {
      if (latest.current !== seq) return;
      if (e instanceof Error && e.message === "denied") setMeeting(undefined);
      setError(reason(e));
    }
  }, [run, id]);
  useEffect(() => {
    void load();
    return () => {
      latest.current++;
    };
  }, [load, data]);
  return (
    <>
      {!!error && (
        <p className="notice notice-warn" role="alert">
          {error}
        </p>
      )}
      {meeting ? (
        <Meeting key={meeting.revision} m={meeting} reload={load} />
      ) : (
        !error && <p>{say("正在加载…", "Loading…")}</p>
      )}
      <Link to="/notifications">{say("查看所有通知", "All notifications")}</Link>
    </>
  );
}
async function calendar(m: PrivateMeeting, zone: string) {
  const startMs = m.start,
    endMs = startMs + m.minutes * 60000;
  if (isNative) return addToCalendar([{ title: m.title, startMs, endMs, location: m.link }]);
  const meta = {
    title: m.title,
    createdAt: m.changed,
    status: "closed" as const,
    adminTokenHash: "",
    organizerUid: m.owner,
    organizerName: m.host,
    organizerTz: zone,
    granularityMin: 30,
    dailyWindow: { startHour: 0, endHour: 24 },
    dateMode: "specific" as const,
    dates: [],
    weekdays: [],
    slots: [startMs],
    meetingLink: m.link,
  };
  downloadICS(
    "MeetSpan.ics",
    buildICS(
      {
        meta,
        meetingName: m.title,
        recurring: false,
        participants: [],
        sessions: [{ startMs, endMs, slotCount: 1, count: 0, freeIds: [], missing: [], blockId: 0 }],
      },
      Date.now(),
    ),
  );
}
function Meeting({ m, reload }: { m: PrivateMeeting; reload: () => Promise<void> }) {
  const { run } = useSocial(),
    nav = useNavigate(),
    { node, show } = useToast();
  const zone = usePrefs().tz || DateTime.local().zoneName;
  const { id, revision } = m;
  const key = accountKey("reply." + id + "." + revision);
  const [chosen, choose] = useState<number[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null") ?? m.selection;
    } catch {
      return m.selection;
    }
  });
  const [saved, setSaved] = useState(() => {
    try {
      return !!localStorage.getItem(key);
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false),
    [edit, setEdit] = useState(false),
    [extra, setExtra] = useState("");
  const [revised, setRevised] = useState(() => m.options.filter((t) => t > Date.now()));
  const host = m.status === "host",
    confirmed = m.state === "confirmed",
    cancelled = m.state === "cancelled";
  const ended = cancelled || (confirmed && m.start + m.minutes * 60000 <= Date.now());
  const closed =
    ended || confirmed || !!(m.deadline && m.deadline <= Date.now()) || !m.options.some((t) => t > Date.now());
  const link = SITE_URL + "#/private/" + id;
  const counts = new Map<number, number>();
  for (const p of m.members) for (const t of p.selection) counts.set(t, (counts.get(t) || 0) + 1);
  const visible = (edit ? revised : m.options).filter((t) => t > Date.now());
  const best = Math.max(0, ...visible.map((t) => counts.get(t) || 0));
  const group = new Map<string, number[]>();
  for (const t of visible) {
    const label = DateTime.fromMillis(t, { zone })
      .setLocale(getLang() === "zh" ? "zh-CN" : "en")
      .toFormat(getLang() === "zh" ? "M月d日 ccc" : "ccc, LLL d");
    if (!group.has(label)) group.set(label, []);
    group.get(label)!.push(t);
  }
  async function submit(c: Command, notice = say("已更新", "Updated"), confirm = "") {
    if (busy || (confirm && !window.confirm(confirm))) return;
    setBusy(true);
    try {
      await run(c);
      if (c.op === "reply") {
        try {
          localStorage.removeItem(key);
        } catch {
          /* optional */
        }
        setSaved(false);
        choose(c.selection);
      }
      if (c.op === "delete" || c.op === "block") {
        nav("/notifications", { replace: true });
        return;
      }
      show(notice);
    } catch (e) {
      show(reason(e));
      if (e instanceof Error && e.message === "stale") await reload();
    } finally {
      setBusy(false);
    }
  }
  const reply = (r: Reply) =>
    void submit(
      { op: "reply", id, revision, reply: r, selection: r === "available" ? chosen : [] },
      say("已回复", "Reply sent"),
    );
  function select(t: number) {
    if (edit) {
      setRevised(revised.filter((x) => x !== t));
      return;
    }
    if (host) {
      void submit(
        { op: "confirm", id, revision, start: t },
        say("已确认", "Confirmed"),
        say("确认会议时间？", "Confirm this time?") + "\n" + localTime(t, zone),
      );
      return;
    }
    const list = chosen.includes(t) ? chosen.filter((x) => x !== t) : [...chosen, t];
    choose(list);
    setSaved(true);
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch {
      show(say("请保持此页面打开", "Keep this page open"));
    }
  }
  return (
    <fieldset disabled={busy} className="ms-body ms-stack">
      <section className="card ms-stack">
        <div className="ms-between">
          <span className="ms-tag">
            {cancelled
              ? say("已取消", "Cancelled")
              : confirmed
                ? say("已确认", "Confirmed")
                : closed
                  ? say("已截止", "Closed")
                  : say("征集中", "Open")}
          </span>
          <span className="ms-hint">
            {m.minutes}
            {say(" 分钟", " min")} · {zone}
          </span>
        </div>
        <h2 className="ms-title">{m.title}</h2>
        <p className="ms-hint">
          {m.host} · {replyLabel(m.status)}
          {host && !confirmed ? " · " + m.available + "/" + m.total : ""}
        </p>
        {m.deadline > 0 && m.state === "open" && (
          <p className="ms-hint">
            {say("回复截止 ", "Reply by ")}
            {localTime(m.deadline)}
          </p>
        )}
        {confirmed && (
          <>
            <strong>
              {localTime(m.start)} – {DateTime.fromMillis(m.start + m.minutes * 60000, { zone }).toFormat("HH:mm")}
            </strong>
            {m.status !== "declined" && (
              <div className="ms-actions">
                {m.link && (
                  <a className="btn btn-primary" target="_blank" rel="noopener noreferrer" href={m.link}>
                    {say("加入会议", "Join meeting")}
                  </a>
                )}
                <button
                  className="btn"
                  onClick={() =>
                    void calendar(m, zone).catch(() => show(say("无法打开日历", "Calendar unavailable")))
                  }
                >
                  {say("加入日历", "Add to calendar")}
                </button>
                {!host && !ended && m.status !== "ack" && (
                  <button className="btn" onClick={() => reply("ack")}>
                    {say("已收到", "Got it")}
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {host && !ended && (
          <div className="ms-actions">
            <button
              className="btn btn-sm"
              onClick={async () =>
                show(
                  (await copyText(link))
                    ? say("已复制，仅受邀账号可打开", "Copied. Invited accounts only.")
                    : say("复制失败", "Copy failed"),
                )
              }
            >
              {say("复制私密链接", "Copy private link")}
            </button>
            {canShare && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  void shareLink({
                    title: "MeetSpan",
                    text: say("仅受邀账号可打开", "Invited accounts only"),
                    url: link,
                  })
                }
              >
                {say("分享", "Share")}
              </button>
            )}
          </div>
        )}
      </section>
      {(edit || (!ended && !confirmed && (!closed || host))) && (
        <section className="card ms-stack">
          <h2>
            {edit
              ? say("调整候选时间", "Edit times")
              : host
                ? say("确认会议时间", "Confirm a time")
                : say("选择可参加的时间", "Select all times that work")}
          </h2>
          <p className="ms-hint">
            {edit
              ? say(
                  "点选已有时段可移除它。重新征集会清除上一轮选择和截止日期。",
                  "Tap times to remove them. Reopening clears votes and the deadline.",
                )
              : host
                ? say(
                    "数字表示可参加人数。优先考虑标有星号的时段。",
                    "Numbers show availability. Stars mark the best turnout.",
                  )
                : say("所有时间按你的时区显示，可多选。", "Choose multiple start times in your time zone.")}
          </p>
          {edit && (
            <div className="ms-actions">
              <input
                aria-label={say("增加时段", "Add time")}
                type="datetime-local"
                step={900}
                value={extra}
                onChange={(e) => setExtra(e.target.value)}
              />
              <button
                className="btn"
                onClick={() => {
                  const value = DateTime.fromISO(extra, { zone }).toMillis();
                  if (!(value > Date.now()) || value % 900000) {
                    show(say("请选未来的整刻钟时间", "Choose a future quarter hour"));
                    return;
                  }
                  setRevised([...new Set([...revised, value])].sort((a, b) => a - b));
                  setExtra("");
                }}
              >
                {say("增加", "Add")}
              </button>
            </div>
          )}
          {Array.from(group).map(([date, times]) => (
            <div key={date} className="ms-stack">
              <strong>{date}</strong>
              <div className="ms-times">
                {times.map((t) => {
                  const count = counts.get(t) || 0,
                    when = DateTime.fromMillis(t, { zone });
                  return (
                    <button
                      key={t}
                      className="btn"
                      aria-pressed={host ? undefined : chosen.includes(t)}
                      onClick={() => select(t)}
                    >
                      {host && !edit && best > 0 && count === best ? "★ " : ""}
                      {when.toFormat(uses24h() ? "HH:mm" : "h:mm a")}
                      {when.getPossibleOffsets().length > 1 ? " " + when.toFormat("ZZ") : ""}
                      {edit ? " ×" : host ? " · " + count : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {edit && (
            <button
              className="btn btn-primary"
              disabled={!revised.length}
              onClick={() =>
                void submit(
                  { op: "reopen", id, revision, options: revised },
                  say("已重新征集", "Reopened"),
                  say("清除上一轮选择并通知受邀人？", "Clear previous votes and notify guests?"),
                )
              }
            >
              {say("重新征集", "Reopen poll")}
            </button>
          )}
          {!host && (
            <>
              {saved && <small role="status">{say("本地草稿 · 未发送", "Local draft · Not sent")}</small>}
              <button className="btn btn-primary" disabled={!chosen.length} onClick={() => reply("available")}>
                {say("提交选择", "Submit times")} · {chosen.length}
              </button>
              <div className="ms-actions">
                {(["none", "more", "declined"] as const).map((r) => (
                  <button className="btn" key={r} onClick={() => reply(r)}>
                    {replyLabel(r)}
                  </button>
                ))}
                <button
                  className="btn"
                  onClick={() => {
                    if (later(m)) nav("/");
                    else show(say("无法保存", "Unable to save"));
                  }}
                >
                  {say("1 小时后再处理", "Snooze 1 hour")}
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {host && (
        <section className="card ms-stack">
          <h2>
            {say("受邀人", "Guests")} · {m.total}
          </h2>
          {m.members.map((p) => (
            <div key={p.id} className="ms-row ms-between">
              <Identity
                person={p}
                sub={replyLabel(p.status) + (p.zone ? " · " + localTime(m.start || m.first, p.zone) : "")}
              />
              {!ended && (
                <div className="ms-actions">
                  {p.status === "waiting" && !closed && (
                    <button
                      className="btn btn-sm"
                      onClick={() =>
                        void submit({ op: "remind", id, revision, peer: p.id }, say("已提醒", "Reminder sent"))
                      }
                    >
                      {say("提醒", "Remind")}
                    </button>
                  )}
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      void submit(
                        { op: "revoke", id, revision, peer: p.id },
                        say("已撤销", "Revoked"),
                        say("撤销这位联系人的访问权限？", "Revoke access for this guest?"),
                      )
                    }
                  >
                    {say("撤销", "Revoke")}
                  </button>
                </div>
              )}
            </div>
          ))}
          <div className="ms-actions">
            {!ended && (
              <>
                <button className="btn" onClick={() => setEdit(!edit)}>
                  {edit ? say("放弃修改", "Discard changes") : say("调整时段", "Change times")}
                </button>
                <button
                  className="btn btn-danger-ghost"
                  onClick={() =>
                    void submit(
                      { op: "cancel", id, revision },
                      say("已取消", "Cancelled"),
                      say("取消这场排期并通知受邀人？", "Cancel and notify guests?"),
                    )
                  }
                >
                  {say("取消排期", "Cancel poll")}
                </button>
              </>
            )}
            {cancelled && (
              <button
                className="btn btn-danger-ghost"
                onClick={() =>
                  void submit(
                    { op: "delete", id, revision },
                    "",
                    say("为所有人永久删除此排期？", "Permanently delete for everyone?"),
                  )
                }
              >
                {say("删除排期", "Delete poll")}
              </button>
            )}
          </div>
        </section>
      )}
      {!host && (
        <div className="ms-actions">
          <button
            className="btn btn-sm"
            onClick={() =>
              void submit(
                { op: "report", peer: m.owner },
                say("举报已提交", "Report submitted"),
                say("举报发起人？", "Report organizer?"),
              )
            }
          >
            {say("举报", "Report")}
          </button>
          <button
            className="btn btn-sm"
            onClick={() =>
              void submit(
                { op: "block", peer: m.owner },
                "",
                say("屏蔽发起人并移除双方邀请？", "Block organizer and remove mutual invitations?"),
              )
            }
          >
            {say("屏蔽", "Block")}
          </button>
        </div>
      )}
      {node}
    </fieldset>
  );
}
