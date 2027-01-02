import { DateTime } from "luxon";
import { seriesLines, type EmailInput } from "./email";
import { withLang, type Lang } from "./i18n";
import { mergeSessions } from "./ranges";
import { sessionsInFirstWeek } from "./repeat";
import { localRange, tzInfo } from "./slots";

/**
 * What people paste into a chat once a time is set, or to let others choose:
 * the name, the time on everyone's clock, and the links. The email draft says
 * more; this fits in one message. The poll's link comes last, on its own line.
 */
export function meetingMessage(input: EmailInput, url: string, lang: Lang): string {
  return withLang(lang, () => {
    const zh = lang === "zh";
    const { meta, meetingName: name, options } = input;
    const weekly = meta.dateMode === "weekly";
    const sessions = sessionsInFirstWeek(meta, input.sessions);
    const blocks = options ? mergeSessions(sessions, meta.granularityMin * 60_000) : sessions;
    const many = blocks.length > 1;
    const lines = [options
      ? many
        ? zh ? `“${name}”有几个时间可以选，你哪个方便？` : `A few times could work for “${name}”. Which suits you?`
        : zh ? `“${name}”定在这个时间可以吗？` : `Would this time work for “${name}”?`
      : zh ? `“${name}”的时间定好了。` : `“${name}” is set.`];
    blocks.forEach((b, i) => {
      const zones = zonesAt(input, b.startMs);
      const starts = "sessions" in b && Array.isArray(b.sessions) ? b.sessions.length : 1;
      const any = starts > 1 ? zh ? `（任选 ${input.durationMin} 分钟）` : ` (any ${input.durationMin} min)` : "";
      // One line should fit one clock on a phone, so the dot between the day and the hour goes.
      const time = (tz: string) => localRange(b.startMs, b.endMs, tz, weekly).replace(/ · /g, " ");
      lines.push("");
      if (many) lines.push(`${i + 1}. ${time(meta.organizerTz)}${any}`);
      if (zones.length < 2) {
        const where = tzInfo(zones[0] ?? meta.organizerTz).city;
        if (many) lines[lines.length - 1] += zh ? `（${where}）` : ` (${where})`;
        else lines.push(time(zones[0] ?? meta.organizerTz) + any, zh ? `（${where}时间）` : `(${where} time)`);
      } else {
        for (const tz of zones) lines.push(`${tzInfo(tz).city}${zh ? "：" : ": "}${time(tz)}${many ? "" : any}`);
      }
    });
    const series = seriesLines({ ...input, sessions }, lang).filter(Boolean);
    if (series.length) lines.push("", ...series);
    if (!options && meta.meetingLink) lines.push("", zh ? "会议链接：" : "Join here:", meta.meetingLink);
    lines.push("", options
      ? zh ? "在这里填你有空的时间：" : "Add the times you’re free:"
      : zh ? "查看详情、添加到日历：" : "Details and calendar:", url);
    return lines.join("\n");
  });
}

/** One zone per clock, the organizer's first, then from west to east. */
function zonesAt({ meta, participants }: EmailInput, at: number): string[] {
  const offset = (tz: string) => DateTime.fromMillis(at, { zone: tz }).offset;
  const seen = new Map([[offset(meta.organizerTz), meta.organizerTz]]);
  for (const p of participants) if (!seen.has(offset(p.tz))) seen.set(offset(p.tz), p.tz);
  const [first, ...rest] = [...seen];
  return [first, ...rest.sort((a, b) => a[0] - b[0])].map(([, tz]) => tz);
}
