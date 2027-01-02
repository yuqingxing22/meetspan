import { useRef, useState } from "react";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { tick } from "../lib/native";
import { say } from "../lib/social";

/** Three cards to swipe through: how a poll goes from a few dates to one time. */
export default function Guide({ onClose }: { onClose: () => void }) {
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const cards = [
    {
      title: say("选几天，定个时段", "Pick days and hours"),
      body: say("一次性会议选具体日期，例会选每周几。", "Choose dates for one meeting, or weekdays for a weekly one."),
      art: (
        <div className="step-art art-days">
          {Array.from({ length: 14 }, (_, i) => <span key={i} className={[3, 4, 5, 9, 10].includes(i) ? "on" : ""} />)}
        </div>
      ),
    },
    {
      title: say("把邀请发出去", "Send the invitation"),
      body: say("发链接或直接邀请好友。对方按自己的时区选时间，不用注册。", "Share a link or invite friends. Guests answer in their own time zone, no account needed."),
      art: (
        <div className="step-art art-link">
          <span className="art-link-pill"><Icon name="share" size={14} /> meetspan.app/…</span>
          <span className="art-link-ava a1">M</span>
          <span className="art-link-ava a2">A</span>
          <span className="art-link-ava a3">P</span>
        </div>
      ),
    },
    {
      title: say("选一个大家都行的时间", "Choose what works for everyone"),
      body: say("几时见会算出最合适的时间。你来确认，再加进日历。", "MeetSpan finds the best times. Confirm one and add it to your calendar."),
      art: (
        <div className="step-art art-heat">
          {[1, 2, 2, 1, 0, 2, 4, 5, 3, 1, 1, 3, 5, 4, 2, 0, 1, 3, 2, 1].map((l, i) => (
            <span key={i} className={`h${l}${l === 5 ? " best" : ""}`} />
          ))}
        </div>
      ),
    },
  ];
  const last = at === cards.length - 1;
  return (
    <Dialog title={say("三步约好时间", "How it works")} className="guide" onClose={onClose}>
      <div
        className="guide-strip"
        ref={strip}
        onScroll={(e) => setAt(Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth))}
      >
        {cards.map((c, i) => (
          <section key={c.title} aria-label={`${i + 1} / ${cards.length}`}>
            <div aria-hidden="true">{c.art}</div>
            <h3>{c.title}</h3>
            <p>{c.body}</p>
          </section>
        ))}
      </div>
      <div className="guide-dots" aria-hidden="true">
        {cards.map((c, i) => <i key={c.title} data-on={i === at || undefined} />)}
      </div>
      <div className="btn-row modal-actions">
        <button type="button" className="btn btn-primary" onClick={() => {
          tick();
          if (last) onClose();
          else strip.current?.scrollTo({ left: strip.current.clientWidth * (at + 1), behavior: "smooth" });
        }}>
          {last ? say("开始选日期", "Pick dates") : say("下一步", "Next")}
        </button>
      </div>
    </Dialog>
  );
}
