import { useState, type ComponentProps } from "react";
import Dialog from "../components/Dialog";
import EmailModal from "../components/EmailModal";
import Icon from "../components/Icon";
import { getLang, t, type Lang } from "../lib/i18n";
import { meetingMessage } from "../lib/message";
import { inviteLink, shareMessage, tick } from "../lib/native";
import { addSessionsToCalendar } from "../lib/nativeCalendar";
import { invitationError, sessionsInFirstWeek } from "../lib/repeat";
import { say } from "../lib/social";
import { copyText, useToast } from "../lib/useToast";
import { RowButton, Segments } from "./kit";

interface Props extends ComponentProps<typeof EmailModal> {
  /** Opens the poll's settings, where a missing meeting link can be added. */
  onAddLink?: () => void;
}

/** Tell everyone the time, or send a few to choose from: a message for any chat first, an email if that suits better. */
export default function Tell({ onAddLink, ...props }: Props) {
  const { pollId, meta, meetingName, sessions, options = false, recipientEmails, onClose } = props;
  const [lang, setLang] = useState<Lang>(getLang());
  const [edits, setEdits] = useState<Partial<Record<Lang, string>>>({});
  const [email, setEmail] = useState(false);
  const { node, show } = useToast();
  const url = inviteLink(pollId);
  if (email) return <EmailModal {...props} />;
  const title = options ? say("发给大家挑", "Let everyone choose") : say("通知大家", "Notify all");
  const error = invitationError(meta, sessionsInFirstWeek(meta, sessions), options);
  if (error) return (
    <Dialog title={title} onClose={onClose}>
      <p role="alert" className="error-text">{error}</p>
    </Dialog>
  );
  const text = edits[lang] ?? meetingMessage(props, url, lang);
  const addresses = new Set(recipientEmails.map((e) => e.trim()).filter((e) => e.includes("@"))).size;
  return (
    <Dialog title={title} onClose={onClose} className="tell">
      <Segments<Lang> label={say("消息语言", "Message language")} value={lang} onChange={setLang}
        options={[{ id: "zh", label: "中文" }, { id: "en", label: "English" }]} />
      <textarea
        className="tell-text"
        aria-label={say("要发送的消息", "Message to send")}
        rows={Math.min(14, Math.max(7, text.split("\n").length + 1))}
        value={text}
        onChange={(e) => setEdits((old) => ({ ...old, [lang]: e.target.value }))}
      />
      <div className="tell-send">
        <button type="button" className="btn" onClick={async () => {
          const ok = await copyText(text);
          tick();
          show(ok ? say("已复制，去聊天里粘贴", "Copied. Paste it into a chat") : t("Couldn’t copy. Select the text and copy it manually."));
        }}>
          <Icon name="copy" size={18} /> {say("复制", "Copy")}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => void shareMessage(meetingName, text, url)}>
          <Icon name="share" size={18} /> {say("分享", "Share")}
        </button>
      </div>
      <div className="ios-rows sheet-rows">
        {onAddLink && !options && !meta.meetingLink && (
          <RowButton icon="video" label={say("会议链接", "Meeting link")} value={say("还没有，去添加", "None yet")} onClick={onAddLink} />
        )}
        <RowButton icon="mail" label={say("写成邮件", "Write an email")}
          value={addresses ? say(addresses + " 个邮箱", addresses + (addresses === 1 ? " address" : " addresses")) : undefined}
          onClick={() => setEmail(true)} />
        {!options && (
          <RowButton icon="calendar" label={say("添加到我的日历", "Add to my calendar")} onClick={() =>
            void addSessionsToCalendar(meta, meetingName, sessions)
              .then((n) => { if (n > 0) show(t("Added to your calendar")); })
              .catch(() => show(t("Couldn’t open Calendar. Try again.")))} />
        )}
      </div>
      {options && <p className="ios-footnote">{say("这些时间只供大家挑选，还没有定下来。", "These are only suggestions. Nothing is confirmed yet.")}</p>}
      {node}
    </Dialog>
  );
}
