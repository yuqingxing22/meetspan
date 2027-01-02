import Icon from "./Icon";
import Dialog from "./Dialog";
import { useMemo, useState } from "react";
import { generateEmail, gmailLink, mailtoLink, outlookLink, templateTextFor } from "../lib/email";
import { invitationError, sessionsInFirstWeek } from "../lib/repeat";
import { downloadICS } from "../lib/ics";
import { copyText, useToast } from "../lib/useToast";
import { MEETING_TYPES } from "../lib/types";
import type { Session } from "../lib/overlap";
import type { MeetingType, Participant, PollMeta } from "../lib/types";
import { getLang, t as tr, type Lang } from "../lib/i18n";
import { usePrefs } from "../lib/prefs";
import { canAddToCalendar, isNative } from "../lib/native";
import { isMeetConfigured } from "../lib/gcal";
import GoogleMeetBox from "./GoogleMeetBox";
import { addSessionsToCalendar } from "../lib/nativeCalendar";

interface Props {
  pollId: string;
  meta: PollMeta;
  meetingName: string;
  durationMin: number;
  sessionsPerWeek: number;
  type: MeetingType;
  sessions: Session[];
  participants: Participant[];
  /** Emails collected from participants (organizer-only), for the "To" field. */
  recipientEmails: string[];
  /** The sessions are candidates for people to choose from, not a confirmed time. */
  options?: boolean;
  /** One of the organizer's own templates to start with (Settings → Email templates). */
  templateId?: string | null;
  /** Save a Meet link made here onto the poll. */
  onMeetLink?: (link: string) => Promise<void>;
  onClose: () => void;
}

// A short, OS-appropriate tip for enabling the system mail handler. Guarded so
// server render (no navigator) and unknown platforms degrade gracefully.
function defaultMailTip(): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Macintosh|Mac OS X/i.test(ua))
    return tr("on a Mac, set one in Mail → Settings → General → “Default email reader.”");
  if (/Windows/i.test(ua))
    return tr("on Windows, set one in Settings → Apps → Default apps → Email.");
  if (/iPhone|iPad|iPod/i.test(ua))
    return tr("on iPhone/iPad, set a default in Settings → Apps → Mail → Default Mail App.");
  if (/Android/i.test(ua))
    return tr("on Android, pick a default in Settings → Apps → Default apps.");
  return tr("set a default email app in your system settings.");
}

export default function EmailModal({
  pollId,
  meta,
  meetingName,
  durationMin,
  sessionsPerWeek,
  type: initialType,
  sessions,
  participants,
  recipientEmails,
  options = false,
  templateId = null,
  onMeetLink,
  onClose,
}: Props) {
  const { show, node } = useToast();
  const { templates: allTemplates } = usePrefs();
  // The user's own categories; edited built-in ones replace the built-in text below.
  const templates = allTemplates.filter((x) => !x.builtin);
  const [type, setType] = useState<MeetingType>(initialType);
  // A built-in type, or "custom:<id>" for one of the organizer's templates.
  const [choice, setChoice] = useState<string>(templateId ? `custom:${templateId}` : initialType);
  const custom = choice.startsWith("custom:") ? templates.find((x) => `custom:${x.id}` === choice) : undefined;
  const template = custom ?? allTemplates.find((x) => x.builtin === type);
  const [emailLang, setEmailLang] = useState<Lang>(getLang());
  // Which version of it this email uses (null: the built-in wording).
  const used = template ? templateTextFor(template, emailLang) : null;
  const mailTip = defaultMailTip();

  const generated = useMemo(
    () =>
      generateEmail({
        meta,
        meetingName,
        durationMin,
        sessionsPerWeek,
        type,
        sessions,
        participants,
        lang: emailLang,
        options,
        template,
      }),
    [meta, meetingName, durationMin, sessionsPerWeek, type, sessions, participants, emailLang, options, template]
  );

  // Keep edits separate when previewing another language or template.
  type Draft = Partial<typeof generated>;
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const key = `${choice}:${emailLang}`;
  const email = { ...generated, ...drafts[key] };
  function editDraft(changes: Draft) {
    setDrafts((old) => ({ ...old, [key]: { ...old[key], ...changes } }));
  }
  const edited = email.subject !== generated.subject || email.body !== generated.body;

  // Recipients collected from participants who shared an email (organizer-only).
  const emails = useMemo(
    () =>
      Array.from(
        new Set(recipientEmails.map((e) => e.trim()).filter((e) => e.includes("@")))
      ),
    [recipientEmails]
  );
  const to = emails.join(",");

  const error = invitationError(meta, sessionsInFirstWeek(meta, sessions), options);
  if (error) return (
    <Dialog title={tr("Draft email")} onClose={onClose} className="modal-narrow">
      <p role="alert" className="error-text">{error}</p>
      <button type="button" className="btn btn-ghost" onClick={onClose}>{tr("Back")}</button>
    </Dialog>
  );

  async function saveIcs() {
    try {
      await downloadICS(pollId, meta, meetingName, sessions, participants);
      show(tr("Calendar file downloaded"));
    } catch {
      show(tr("Couldn’t download the calendar file. Try again."));
    }
  }

  return (
    <Dialog title={tr("Draft email")} onClose={onClose} className="draft-modal">

        <div className="email-lang">
          <span className="field-label">{tr("Email language")}</span>
          <div className="seg seg-sm" role="group" aria-label={tr("Email language")}>
            <button
              type="button"
              className={emailLang === "en" ? "active" : ""}
              aria-pressed={emailLang === "en"}
              onClick={() => setEmailLang("en")}
            >
              English
            </button>
            <button
              type="button"
              className={emailLang === "zh" ? "active" : ""}
              aria-pressed={emailLang === "zh"}
              onClick={() => setEmailLang("zh")}
            >
              中文
            </button>
          </div>
        </div>

        <div className="field">
          <div className="field-label-row">
            <label className="field-label" htmlFor="email-template">{tr("Template (by meeting type)")}</label>
            <a className="link-btn" href="#/settings?tab=templates" target="_blank" rel="noopener">
              {templates.length ? tr("Manage my templates") : tr("Make your own template")}
            </a>
          </div>
          <select
            id="email-template"
            value={custom ? choice : type}
            onChange={(e) => {
              const v = e.target.value;
              setChoice(v);
              if (!v.startsWith("custom:")) setType(v as MeetingType);
            }}
          >
            <optgroup label={tr("Built in")}>
              {MEETING_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {allTemplates.find((x) => x.builtin === t.value)?.name || tr(t.label)}
                </option>
              ))}
            </optgroup>
            {templates.length > 0 && (
              <optgroup label={tr("My templates")}>
                {templates.map((x) => (
                  <option key={x.id} value={`custom:${x.id}`}>
                    {x.name || tr("Untitled template")}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {used && (
            <p className="hint">
              {used.lang !== emailLang
                ? tr("This template has no {lang} version yet, so the {other} one is used. You can add it in Settings → Email templates.", {
                    lang: emailLang === "zh" ? "中文" : "English",
                    other: used.lang === "zh" ? "中文" : "English",
                  })
                : tr(
                    custom
                      ? "Your template is used as written, in the version for this email's language."
                      : "You edited this category in Settings, so your version for this language is used as written."
                  )}
            </p>
          )}
        </div>

        <div className="field">
          <div className="field-label-row">
            <label className="field-label" htmlFor="draft-subject">{tr("Subject")}</label>
            <button type="button" className="link-btn" onClick={async () => {
              const ok = await copyText(email.subject);
              show(ok ? tr("Subject copied") : tr("Couldn’t copy. Select the text and copy it manually."));
            }}>{tr("Copy subject")}</button>
          </div>
          <textarea id="draft-subject" rows={2} value={email.subject}
            onChange={(e) => editDraft({ subject: e.target.value.replace(/[\r\n]+/g, " ") })} />
        </div>

        <div className="field">
          <div className="field-label-row">
            <label className="field-label" htmlFor="draft-body">{tr("Body")}</label>
            <button type="button" className="link-btn" onClick={async () => {
              const ok = await copyText(email.body);
              show(ok ? tr("Message copied") : tr("Couldn’t copy. Select the text and copy it manually."));
            }}>{tr("Copy message")}</button>
          </div>
          <textarea id="draft-body" className="email-preview" rows={10} value={email.body}
            onChange={(e) => editDraft({ body: e.target.value })} />
          {edited && <p className="hint">{tr("Copy or open this draft before closing. Edits won’t change your template.")}</p>}
          {edited && meta.meetingLink && !email.body.includes(meta.meetingLink) && (
            <button type="button" className="link-btn" onClick={() => editDraft({ body: email.body.trimEnd() + "\n\n" + meta.meetingLink })}>
              {tr("Add meeting link to message")}
            </button>
          )}
        </div>

        <button
          type="button"
          className={`btn btn-block draft-copy${isNative ? "" : " btn-primary"}`}
          onClick={async () => {
            const ok = await copyText(`${email.subject}\n\n${email.body}`);
            show(ok ? tr("Subject and message copied") : tr("Couldn’t copy. Select the text and copy it manually."));
          }}
        >
          <Icon name="copy" />{tr("Copy subject and message")}
        </button>
        <div className="divider" />
        <div className="field-label">{tr("Open draft in")}</div>
        <div className="compose-links">
          <a
            className="btn"
            href={gmailLink(email, to)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Gmail
          </a>
          <a
            className="btn"
            href={outlookLink(email, to)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Outlook
          </a>
          <a
            className={isNative ? "btn btn-primary" : "btn"}
            href={mailtoLink(email, to)}
            onClick={() =>
              show(
                tr("Opening your email app… if nothing happens, no default email app is set — copy the email or use Gmail/Outlook instead.")
              )
            }
          >
            {tr("Mail app")}
          </a>
        </div>
        {emails.length > 0 ? (
          <details className="draft-details">
            <summary>{tr(emails.length === 1 ? "1 recipient" : "{n} recipients", { n: emails.length })}</summary>
            <p>{emails.join(", ")}</p>
            {emails.length > 1 && <p>{tr("Addresses appear in To. Move them to Bcc in your email app to keep them private.")}</p>}
          </details>
        ) : (
          <p className="hint">{tr("Add recipients in your email app. No addresses were shared.")}</p>
        )}
        <details className="draft-details">
          <summary>{tr("Email app won’t open?")}</summary>
          <p>{tr("Copy the draft above or open Gmail or Outlook in your browser.")}</p>
          <p>{mailTip}</p>
        </details>

        {!options && isMeetConfigured && (
          <>
            <div className="divider" />
            <GoogleMeetBox
              meta={meta}
              meetingName={meetingName || meta.title || tr("Meeting")}
              sessions={sessions}
              emails={emails}
              onMeetLink={onMeetLink}
            />
          </>
        )}
        <div className="divider" />
        {options ? (
          <p className="hint" style={{ margin: 0 }}>
            {tr("These are options, so nothing is locked in yet. Once people reply, tick the winning time and pick it to get a calendar file.")}
          </p>
        ) : (
          canAddToCalendar ? (
            <>
              <div className="field-label">{tr("Add to your calendar")}</div>
              <button
                className="btn btn-block"
                onClick={() =>
                  void addSessionsToCalendar(meta, meetingName || meta.title || tr("Meeting"), sessions)
                    .then((n) => n > 0 && show(tr("Added to your calendar")))
                    .catch(() => show(tr("Couldn’t open Calendar. Try again.")))
                }
              >
                {tr("Add to Calendar")}
              </button>
              <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
                {tr("Guests get their own “Add to Calendar” button when they open the invite link.")}
              </p>
            </>
          ) : (
          <>
          <div className="field-label">{tr("Share a calendar file")}</div>
          <button className="btn btn-block" onClick={saveIcs}>
            <Icon name="download" /> {tr("Download calendar file (.ics)")}
          </button>
          <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
            {tr(
              meta.dateMode === "weekly"
                ? "Attach this file so guests can add the weekly meeting to Apple Calendar, Google Calendar or Outlook. Times appear in each guest’s time zone."
                : "Attach this file so guests can add the meeting to Apple Calendar, Google Calendar or Outlook. Times appear in each guest’s time zone."
            )}
          </p>
          </>
          )
        )}
        {node}
    </Dialog>
  );
}
