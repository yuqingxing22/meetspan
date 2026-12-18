/**
 * The organizer's own meeting link (a Zoom personal room, a Meet or Teams
 * link, Tencent Meeting…), pasted once and carried into the confirmation
 * email, the calendar invite and the guests' page. MeetSpan doesn't create
 * meetings on any of these services; it only passes the link along.
 */

export const MAX_LINK_LENGTH = 500;

/**
 * Tidy what someone pasted into a link field. Returns "" for an empty field
 * and null for something that isn't a usable web link. Only http(s) links are
 * accepted, so a pasted "javascript:" address can never end up behind a button.
 */
export function cleanMeetingLink(raw: string): string | null {
  // A pasted invitation often has text around the link: take the first address in it.
  const text = raw.trim();
  if (!text) return "";
  const found = text.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text) ? `https://${text}` : null);
  if (!found) return null;
  try {
    const url = new URL(found.replace(/[.,;，。；)）]+$/, ""));
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!url.hostname.includes(".")) return null;
    const out = url.toString();
    return out.length <= MAX_LINK_LENGTH ? out : null;
  } catch {
    return null;
  }
}

const SERVICES: [RegExp, string][] = [
  [/(^|\.)zoom\.us$|(^|\.)zoom\.com$|(^|\.)zoom\.com\.cn$|(^|\.)zoomgov\.com$/, "Zoom"],
  [/^meet\.google\.com$/, "Google Meet"],
  [/^teams\.microsoft\.com$|^teams\.live\.com$/, "Microsoft Teams"],
  [/(^|\.)meeting\.tencent\.com$|^voovmeeting\.com$|(^|\.)voovmeeting\.com$/, "Tencent Meeting"],
  [/(^|\.)webex\.com$/, "Webex"],
  [/(^|\.)feishu\.cn$|(^|\.)larksuite\.com$/, "Feishu"],
  [/(^|\.)dingtalk\.com$/, "DingTalk"],
  [/(^|\.)whereby\.com$/, "Whereby"],
];

/** "Zoom", "Google Meet"… for a link we recognize, else its host name ("example.org"). */
export function meetingService(link: string): string {
  try {
    const host = new URL(link).hostname.toLowerCase();
    return SERVICES.find(([re]) => re.test(host))?.[1] ?? host.replace(/^www\./, "");
  } catch {
    return "";
  }
}
