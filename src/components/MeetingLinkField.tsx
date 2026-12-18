import { useState } from "react";
import Icon from "./Icon";
import { cleanMeetingLink, meetingService } from "../lib/meetingLink";
import { t } from "../lib/i18n";

interface Props {
  id: string;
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
export default function MeetingLinkField({ id, value, onChange, onValidity, className }: Props) {
  const [text, setText] = useState(value);
  const cleaned = cleanMeetingLink(text);
  const bad = cleaned === null;
  const service = cleaned ? meetingService(cleaned) : "";

  function update(next: string) {
    setText(next);
    const c = cleanMeetingLink(next);
    onValidity?.(c !== null);
    if (c !== null) onChange(c);
  }

  return (
    <div className={`link-field${className ? ` ${className}` : ""}`}>
      <div className={`link-input${bad ? " bad" : ""}`}>
        <Icon name="video" />
        <input
          id={id}
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={text}
          placeholder={t("Paste a Zoom, Meet, Teams or other link")}
          aria-invalid={bad}
          aria-describedby={`${id}-note`}
          onChange={(e) => update(e.target.value)}
          onBlur={() => cleaned && cleaned !== text && setText(cleaned)}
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
          ? t("That doesn't look like a link. Paste the full address, starting with https://")
          : t("Guests see it once you confirm a time. It goes into the email and the calendar invite.")}
      </p>
    </div>
  );
}
