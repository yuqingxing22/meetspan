import { useState } from "react";
import { DateTime } from "luxon";
import { useNavigate } from "react-router-dom";
import Icon from "../components/Icon";
import { ask } from "../lib/ask";
import { t } from "../lib/i18n";
import { mailerEnabled } from "../lib/mailer";
import { tick } from "../lib/native";
import { say } from "../lib/social";
import { closePolls, deletePolls, useMyPolls, type MyPollEntry } from "../lib/useMyPolls";
import { useToast } from "../lib/useToast";
import { BottomBar, NavBar } from "./kit";

/** Every poll on this account. Tap to open one, or select several to close or delete together. */
export default function ManagePolls({ title }: { title: string }) {
  const { polls, refresh, loading, failed } = useMyPolls();
  const { show, node } = useToast();
  const navigate = useNavigate();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const chosen = polls.filter((p) => picked.includes(p.pollId));
  const open = chosen.filter((p) => p.status !== "closed");
  const all = polls.length > 0 && chosen.length === polls.length;

  function stop() {
    setSelecting(false);
    setPicked([]);
  }
  function tap(p: MyPollEntry) {
    tick();
    if (!selecting) return navigate(p.token ? `/o/${p.pollId}?k=${p.token}` : `/o/${p.pollId}`, { state: { listed: true } });
    setPicked((now) => now.includes(p.pollId) ? now.filter((id) => id !== p.pollId) : [...now, p.pollId]);
  }
  async function act(remove: boolean) {
    const list = remove ? chosen : open;
    const n = list.length;
    const yes = await ask(remove ? {
      title: n === 1 ? say("删除这个投票？", "Delete this poll?") : say(`删除这 ${n} 个投票？`, `Delete ${n} polls?`),
      body: say("所有回复会一起删除，无法恢复。", "All replies go with it. This can’t be undone."),
      yes: t("Delete"), danger: true,
    } : {
      title: n === 1 ? say("关闭这个投票？", "Close this poll?") : say(`关闭这 ${n} 个投票？`, `Close ${n} polls?`),
      body: say("重新开放前，大家不能填写或修改时间。", "Nobody can add or change times until you reopen it."),
      yes: t("Close"),
    });
    if (!yes) return;
    setBusy(true);
    try {
      const r = await (remove ? deletePolls(list) : closePolls(list));
      const done = remove ? t(r.done === 1 ? "Deleted 1 poll" : "Deleted {n} polls", { n: r.done })
        : t(r.done === 1 ? "Closed 1 poll" : "Closed {n} polls", { n: r.done });
      show(r.failed ? done + " · " + t("{n} couldn't be changed. Please try again.", { n: r.failed }) : done);
      stop();
      refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ios-me ios-detail" data-panel="polls">
      <NavBar title={title} back="/settings" stacked>
        {polls.length > 0 && (
          <button type="button" className="bar-text" onClick={() => { tick(); selecting ? stop() : setSelecting(true); }}>
            {selecting ? t("Done") : say("选择", "Select")}
          </button>
        )}
      </NavBar>
      <h1 className="page-title">{title}</h1>
      {failed && (
        <div className="notice notice-warn connection-notice">
          <span role="alert">{t("Couldn’t refresh your polls.")}</span>
          <button type="button" className="btn btn-sm" onClick={refresh}>{t("Try again")}</button>
        </div>
      )}
      {loading && !polls.length && <p role="status">{t("Loading…")}</p>}
      {!failed && !loading && !polls.length && (
        <section className="ios-blank">
          <span className="ms-symbol"><Icon name="layers" size={26} /></span>
          <h2>{say("还没有投票", "No polls yet")}</h2>
          <p>{t("No polls yet. Polls you create show up here.")}</p>
        </section>
      )}
      {polls.length > 0 && (
        <div className="ios-rows">
          {polls.map((p) => {
            const on = picked.includes(p.pollId);
            return (
              <button type="button" className="ios-line" key={p.pollId} aria-pressed={selecting ? on : undefined} disabled={busy} onClick={() => tap(p)}>
                {selecting && <span className="pick-dot" data-on={on || undefined}>{on && <Icon name="check" size={15} />}</span>}
                <span className="ios-line-label">{p.title || t("Untitled poll")}<small>{say("创建于 ", "Created ")}{DateTime.fromMillis(p.createdAt).toFormat("LLL d, yyyy")}</small></span>
                {p.status === "closed" && <span className="poll-badge" data-tone="quiet">{t("Closed")}</span>}
                {!selecting && <Icon name="chevronRight" size={16} className="ios-line-chevron" />}
              </button>
            );
          })}
        </div>
      )}
      {selecting && (
        <BottomBar note={<>
          <span role="status">{chosen.length ? t("{n} selected", { n: chosen.length }) : say("选择要处理的投票", "Select polls to change")}</span>
          <button type="button" onClick={() => setPicked(all ? [] : polls.map((p) => p.pollId))}>{all ? say("全不选", "Select none") : t("Select all")}</button>
        </>}>
          <div className="bar-pair">
            <button type="button" className="btn" disabled={busy || !open.length} onClick={() => void act(false)}><Icon name="lock" size={18} /> {t("Close")}</button>
            {mailerEnabled && (
              <button type="button" className="btn btn-danger-ghost" disabled={busy || !chosen.length} onClick={() => void act(true)}><Icon name="trash" size={18} /> {t("Delete")}</button>
            )}
          </div>
        </BottomBar>
      )}
      {node}
    </div>
  );
}
