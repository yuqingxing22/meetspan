import { Link } from "react-router-dom";
import { GroupAvatar } from "../components/Avatar";
import Icon from "../components/Icon";
import { localTime, replyLabel } from "../components/Inbox";
import { say, useSocial } from "../lib/social";
import type { Card } from "../lib/socialTypes";
import { Segments } from "./kit";

export interface NoticesView {
  filters: string[];
  filter: number;
  setFilter: (i: number) => void;
  cards: Card[];
}

function badge(c: Card): { text: string; tone: string } {
  if (c.state === "cancelled") return { text: say("已取消", "Cancelled"), tone: "quiet" };
  if (c.status === "declined") return { text: replyLabel(c.status), tone: "quiet" };
  if (c.state === "confirmed" && c.status !== "host" && c.status !== "ack" && c.start + c.minutes * 60000 > Date.now())
    return { text: say("待确认", "To confirm"), tone: "new" };
  if (c.state === "confirmed") return { text: say("已确认", "Confirmed"), tone: "set" };
  if (c.status === "host") return { text: c.available + "/" + c.total, tone: "quiet" };
  if (c.status === "waiting") return { text: say("待回复", "Reply"), tone: "new" };
  return { text: replyLabel(c.status), tone: "quiet" };
}

/** Everything that needs an answer, in one flat list. */
export default function Notices({ view: v }: { view: NoticesView }) {
  const { data, uid } = useSocial();
  const requests = data?.requests.filter((p) => p.incoming).length ?? 0;
  const groups = data?.groups?.filter((g) => g.status === "invited" || g.unread > 0) ?? [];
  const people = v.filter === 0 && (requests > 0 || groups.length > 0);
  return (
    <div className="ios-notices">
      <Segments
        label={say("筛选", "Filter")}
        value={String(v.filter)}
        options={v.filters.map((label, i) => ({ id: String(i), label }))}
        onChange={(i) => v.setFilter(Number(i))}
      />
      {people && (
        <div className="ios-rows">
          {requests > 0 && (
            <Link className="poll-row" to="/contacts?tab=friends&requests=1">
              <span className="poll-date" data-icon><Icon name="userCheck" size={22} /></span>
              <span className="poll-text"><strong>{say("好友申请", "Friend requests")}</strong><small>{say("确认后可以互发邀请", "Accept to invite each other")}</small></span>
              <b className="poll-badge" data-tone="new">{requests}</b>
              <Icon name="chevronRight" size={16} className="ios-line-chevron" />
            </Link>
          )}
          {groups.map((g) => (
            <Link className="poll-row" key={g.id} to={g.status === "invited" ? "/contacts" : "/contacts?group=" + g.id}>
              <GroupAvatar people={g.members.filter((p) => p.id !== uid)} />
              <span className="poll-text"><strong>{g.name}</strong><small>{g.status === "invited" ? say("邀请你加入小组", "Invited you to join") : say("小组有新回复", "New replies in this group")}</small></span>
              {g.unread > 0 && <b className="poll-badge" data-tone="new">{g.unread}</b>}
              <Icon name="chevronRight" size={16} className="ios-line-chevron" />
            </Link>
          ))}
        </div>
      )}
      {v.cards.length > 0 && (
        <div className="ios-rows">
          {v.cards.map((c) => {
            const b = badge(c);
            return (
              <Link className="poll-row" key={c.id} to={"/private/" + c.id}>
                <span className="poll-date" data-icon data-new={c.changed > c.seen || undefined}><Icon name="calendar" size={22} /></span>
                <span className="poll-text">
                  <strong>{c.changed > c.seen && <span className="sr-only">{say("有更新：", "Updated: ")}</span>}{c.title}</strong>
                  <small>{c.status === "host" ? say("我发起的", "You’re the organizer") : c.host} · {c.minutes}{say(" 分钟", " min")}</small>
                  {c.state === "confirmed" ? <small>{localTime(c.start)}</small>
                    : c.state === "open" && c.deadline > Date.now() && <small>{localTime(c.deadline)}{say(" 截止", " deadline")}</small>}
                </span>
                <b className="poll-badge" data-tone={b.tone}>{b.text}</b>
                <Icon name="chevronRight" size={16} className="ios-line-chevron" />
              </Link>
            );
          })}
        </div>
      )}
      {!people && !v.cards.length && (
        <section className="ios-blank">
          <span className="ms-symbol"><Icon name={v.filter === 0 ? "check" : "calendar"} size={26} /></span>
          <h2>{v.filter === 0 ? say("都处理好了", "You’re all caught up") : say("这里还没有排期", "No polls here yet")}</h2>
          {v.filter === 0 && <p>{say("新邀请、改期和确认结果会出现在这里。", "New invitations, changes and confirmed times appear here.")}</p>}
        </section>
      )}
    </div>
  );
}
