import { useState } from "react";
import Icon from "./Icon";
import { createGoogleCalendarEvents, type CreatedMeeting } from "../lib/gcal";
import { toFirstWeek, weeklyRRule } from "../lib/repeat";
import { meetingService } from "../lib/meetingLink";
import { success } from "../lib/native";
import { t } from "../lib/i18n";
import type { PollMeta } from "../lib/types";

interface Props {
  meta: PollMeta;
  meetingName: string;
  sessions: { startMs: number; endMs: number }[];
  /** Guests who left an email address; Google sends them the invitation. */
  emails: string[];
  /** Called with the new Meet link, to save it on the poll for the guests' page. */
  onMeetLink?: (link: string) => Promise<void>;
}

/**
 * "Create in Google Calendar": one click puts the confirmed meeting in the
 * organizer's Google Calendar with a Meet link, and Google invites the guests
 * who left an email. A poll that already has its own link (Zoom, say) keeps
 * that link instead.
 */
export default function GoogleMeetBox({ meta, meetingName, sessions, emails, onMeetLink }: Props) {
  const ownLink = meta.meetingLink ?? "";
  const [withMeet, setWithMeet] = useState(!ownLink);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<CreatedMeeting | null>(null);
  const weekly = meta.dateMode === "weekly";

  async function run() {
    setBusy(true);
    setError("");
    try {
      const description = [
        meta.organizerName
          ? t("Scheduled with MeetSpan by {name}.", { name: meta.organizerName })
          : t("Scheduled with MeetSpan."),
        !withMeet && ownLink ? ownLink : "",
      ]
        .filter(Boolean)
        .join("\n");
      const made = await createGoogleCalendarEvents(
        sessions.map((s) => ({
          title: meetingName,
          description,
          tz: meta.organizerTz,
          startMs: toFirstWeek(meta, s.startMs),
          endMs: toFirstWeek(meta, s.endMs),
          attendees: emails,
          ...(weekly ? { recur: weeklyRRule(meta) } : {}),
          ...(!withMeet && ownLink ? { location: ownLink } : {}),
        })),
        withMeet
      );
      if (made.meetLink && onMeetLink) {
        try {
          await onMeetLink(made.meetLink);
        } catch {
          setError(t("The event was created, but we couldn’t save its Meet link. Add the link in Poll settings."));
        }
      }
      setDone(made);
      success();
    } catch (e) {
      const code = (e as { code?: string }).code;
      // Closing Google's window isn't an error worth showing.
      if (code !== "popup_closed") setError(t("Couldn't create the event in Google Calendar. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="notice notice-ok gcal-done" role="status">
        <Icon name="check" strokeWidth={2.6} />
        <span>
          <b>{t("It's in your Google Calendar.")}</b>{" "}
          {emails.length > 0
            ? t(emails.length === 1 ? "Google emailed the invitation to 1 guest." : "Google emailed the invitation to {n} guests.", {
                n: emails.length,
              })
            : t("Nobody left an email address, so no invitations went out.")}{" "}
          {error && <span role="alert" className="error-text">{error}</span>}
          {!error && done.meetLink && onMeetLink && t("The Meet link is saved on this poll: guests see it on the invite page.")}
          {done.eventLinks[0] && (
            <>
              {" "}
              <a href={done.eventLinks[0]} target="_blank" rel="noopener noreferrer">
                {t("Open in Google Calendar")}
              </a>
            </>
          )}
        </span>
      </div>
    );
  }

  return (
    <div className="gcal-box">
      <div className="field-label">{t("Google Calendar and Meet")}</div>
      <label className="check-row">
        <input type="checkbox" checked={withMeet} onChange={(e) => setWithMeet(e.target.checked)} />
        <span>
          {t("Add a Google Meet link")}
          {ownLink && (
            <span className="muted small">
              {" "}
              {t(withMeet ? "(replaces your {service} link)" : "(keeps your {service} link)", { service: meetingService(ownLink) })}
            </span>
          )}
        </span>
      </label>
      <button type="button" className="btn btn-block" disabled={busy} onClick={() => void run()}>
        <Icon name="calendar" />
        {busy
          ? t("Creating the event…")
          : emails.length > 0
          ? t(emails.length === 1 ? "Create the event and invite 1 guest" : "Create the event and invite {n} guests", {
              n: emails.length,
            })
          : t("Create the event in my Google Calendar")}
      </button>
      {error && <p className="error-text">{error}</p>}
      <p className="hint" style={{ marginTop: 8, marginBottom: 0 }}>
        {t("MeetSpan adds this one meeting to your own Google Calendar. Google sends the invitation to guests who left an email address. MeetSpan doesn't read your other events.")}
      </p>
    </div>
  );
}
