import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { say, useSocial } from "../lib/social";
import { getLang, uses24h } from "../lib/i18n";
import { getPrefs } from "../lib/prefs";
import { accountKey } from "../lib/accountStorage";
import type { Card } from "../lib/socialTypes";
import Icon from "./Icon";
import { nativeUI } from "../lib/nativeUI";

export function localTime(t: number, zone = getPrefs().tz || undefined) {
  return new Intl.DateTimeFormat(getLang() === "zh" ? "zh-CN" : "en", {
    month: "short",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: !uses24h(),
    timeZone: zone,
  }).format(t);
}
const part = (t: number, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(getLang() === "zh" ? "zh-CN" : "en", { ...options, timeZone: getPrefs().tz || undefined }).format(t);
export const localDay = (t: number) => part(t, { month: "short", day: "numeric", weekday: "short" });
export const localClock = (t: number) => part(t, { hour: "numeric", minute: "2-digit", hour12: !uses24h() });
export function replyLabel(status: Card["status"]) {
  return {
    waiting: say("待回复", "Awaiting reply"),
    available: say("已选时间", "Times selected"),
    none: say("都不合适", "No times work"),
    more: say("希望增加时段", "More times requested"),
    declined: say("无法参加", "Declined"),
    ack: say("已收到", "Acknowledged"),
    host: say("我发起的", "Organizer"),
  }[status];
}
export function later(c: Card) {
  try {
    localStorage.setItem(accountKey("later." + c.id), String(Date.now() + 3600000));
  } catch {
    return false;
  }
  return true;
}
function postponed(c: Card) {
  try {
    const until = Number(localStorage.getItem(accountKey("later." + c.id)));
    return until > Date.now() && until - 3600000 >= c.changed;
  } catch {
    return false;
  }
}
export function Inbox({ compact = false }: { compact?: boolean }) {
  const { data } = useSocial();
  const [params] = useSearchParams();
  const [filter, setFilter] = useState(params.get("filter") === "all" ? 3 : 0);
  if (!data) return null;
  const incoming = data.requests.filter((p) => p.incoming).length;
  const groups = [
    say("待处理", "Pending"),
    say("我发起的", "Hosting"),
    say("已确认", "Confirmed"),
    say("全部", "All"),
  ];
  const selected = data.cards.filter((c) => {
    if (compact) return true;
    if (filter === 1) return c.status === "host";
    if (filter === 2) return c.state === "confirmed" && c.status !== "declined";
    if (filter === 3) return true;
    if (c.state === "cancelled" || c.status === "declined" || postponed(c)) return false;
    if (c.state === "confirmed")
      return c.status !== "host" && c.status !== "ack" && c.start + c.minutes * 60000 > Date.now();
    return c.status === "host"
      ? c.changed > c.seen
      : c.status === "waiting" && (!c.deadline || c.deadline > Date.now()) && c.last > Date.now();
  });
  if (nativeUI.Notices) return <nativeUI.Notices view={{ filters: groups, filter, setFilter, cards: selected }} />;
  return (
    <section className={"card ms-stack ms-inbox" + (compact ? " ms-banner" : "")}>
      <div className="ms-between">
        <h2>{compact ? say("受邀排期", "Private polls") : say("排期动态", "Poll activity")}</h2>
        {compact && <Link to="/notifications?filter=all">{say("查看全部", "View all")}</Link>}
      </div>
      {!!incoming && (
        <Link to="/contacts?tab=friends&requests=1" className="ms-item">
          <span className="ms-glyph"><Icon name="userCheck" size={20} /></span>
          <span className="ms-item-text">{say("待确认的好友申请", "Friend requests")}</span>
          <b className="group-count">{incoming}</b>
          <Icon name="chevronRight" />
        </Link>
      )}
      {!compact && <div className="ms-switch">
        {groups.map((g, i) => (
          <button key={g} aria-pressed={i === filter} onClick={() => setFilter(i)}>
            {g}
          </button>
        ))}
      </div>}
      {!compact && !selected.length && (
        <div className="ms-quiet">
          <span className="ms-symbol"><Icon name={filter === 0 ? "check" : "calendar"} size={26} /></span>
          <p>
            {filter === 0
              ? say("暂时没有待处理的邀请", "You’re all caught up")
              : say("这里还没有排期", "No polls here yet")}
          </p>
          {filter === 0 && <small>{say("新邀请、改期和确认结果会出现在这里。", "New invitations, changes and confirmed times appear here.")}</small>}
        </div>
      )}
      {selected.slice(0, compact ? 3 : undefined).map((c) => (
        <Link key={c.id} className="ms-cardlink" to={"/private/" + c.id}>
          <div>
            <strong>
              {c.changed > c.seen && <i />}
              {c.title}
            </strong>
            <small>
              {c.host} · {c.minutes}
              {say(" 分钟", " min")}
            </small>
            {c.state === "confirmed" && <small>{localTime(c.start)}</small>}
          </div>
          <span>
            {c.state === "cancelled"
              ? say("已取消", "Cancelled")
              : c.status === "declined"
                ? replyLabel(c.status)
                : c.state === "confirmed"
                  ? groups[2]
                  : c.status === "host"
                    ? c.available + "/" + c.total
                    : replyLabel(c.status)}
          </span>
        </Link>
      ))}
    </section>
  );
}
