import { useState } from "react";
import Icon from "./Icon";
import { cleanMeetingLink, meetingService } from "../lib/meetingLink";
import { t } from "../lib/i18n";

interface Props {
  id: string;
  labelledBy?: string;
  /** The saved link ("" for none). */
  value: string;
  /** Called with a tidy link, or "" when the field is emptied. Not called while the text isn't a link. */
  onChange: (link: string) => void;
  /** Tells the parent whether the text is usable, so it can block saving. */
  onValidity?: (ok: boolean) => void;
  className?: string;
}

/**
 * Where an organizer pastes their own meeting link. It accepts a whole pasted
 * invitation and keeps just the link, names the service it recognizes, and
 * refuses text that isn't a web link.
 */
export default function MeetingLinkField({ id, labelledBy, value, onChange, onValidity, className }: Props) {
  // Keep an in-progress paste intact, but show a new link loaded from a template.
  const [draft, setDraft] = useState<{ text: string; link: string } | null>(null);
  const text = draft?.link === value ? draft.text : value;
  const cleaned = cleanMeetingLink(text);
  const bad = cleaned === null;
  const service = cleaned ? t(meetingService(cleaned)) : "";

  function update(next: string) {
    const c = cleanMeetingLink(next);
    setDraft({ text: next, link: c ?? value });
    onValidity?.(c !== null);
    if (c !== null) onChange(c);
  }

  return (
    <div className={`link-field${className ? ` ${className}` : ""}`}>
      <div className={`link-input${bad ? " bad" : ""}`}>
        <Icon name="video" />
        <input
          id={id}
          aria-labelledby={labelledBy}
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={text}
          placeholder={t("Paste a meeting link or invitation")}
          aria-invalid={bad}
          aria-describedby={`${id}-note`}
          onChange={(e) => update(e.target.value)}
          onBlur={() => !bad && setDraft(null)}
        />
        {cleaned && <span className="badge badge-brand link-service">{service}</span>}
        {text && (
          <button type="button" className="icon-btn icon-btn-quiet" aria-label={t("Clear")} onClick={() => update("")}>
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
      <p id={`${id}-note`} className={bad ? "error-text" : "field-note"}>
        {bad
          ? t("Enter a full meeting link starting with https://")
          : t("Once you confirm a time, guests will see the link on the poll, in the email draft and in the calendar invite.")}
      </p>
    </div>
  );
}
