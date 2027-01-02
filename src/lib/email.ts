import { DateTime } from "luxon";
import { formatRange } from "./slots";
import { getLang, withLang, type Lang } from "./i18n";
import type { Session } from "./overlap";
import type { MeetingType, Participant, PollMeta } from "./types";
import { MAX_REPEAT_WEEKS, repeatEndLabel, sessionsInFirstWeek } from "./repeat";
import { mergeSessions } from "./ranges";
import type { EmailTemplate, TemplateText } from "./prefs";

export interface EmailInput {
  meta: PollMeta;
  meetingName: string;
  durationMin: number;
  sessionsPerWeek: number;
  type: MeetingType;
  sessions: Session[];
  participants: Participant[];
  /** Email language; defaults to the interface language. */
  lang?: Lang;
  /** The sessions are candidates to choose from, not a confirmed schedule. */
  options?: boolean;
  /** The user's own template; replaces the built-in text for `type`. */
  template?: EmailTemplate;
}

export interface GeneratedEmail {
  subject: string;
  body: string;
}

function freqLabel(f: number, lang: Lang): string {
  if (lang === "zh") return `每周 ${Math.max(1, f)} 次`;
  if (f <= 1) return "once a week";
  if (f === 2) return "twice a week";
  return `${f}× a week`;
}

/**
 * Back-to-back start times from one free stretch are sent as one option, "any 60 min between 9:00 and 12:00", so a
 * long list of start times doesn't fill the email.
 */
function optionBlocks(input: EmailInput) {
  return mergeSessions(input.sessions, input.meta.granularityMin * 60_000);
}

function optionLabel(index: number): string {
  let label = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label;
  }
  return label;
}

/** Sessions listed in the organizer's timezone, with each attendee's local time. */
function sessionBlock(input: EmailInput, lang: Lang): string {
  const { meta, sessions, participants } = input;
  const weekly = meta.dateMode === "weekly";
  const lines: string[] = [];
  if (input.options) {
    optionBlocks(input).forEach((b, i) => {
      const letter = optionLabel(i);
      const range = b.sessions.length > 1;
      const any = range
        ? lang === "zh"
          ? `（这段时间内任选 ${input.durationMin} 分钟）`
          : ` (any ${input.durationMin} min in this window)`
        : "";
      lines.push(
        `  ${lang === "zh" ? `选项 ${letter}：` : `Option ${letter}: `}${formatRange(b.startMs, b.endMs, meta.organizerTz, weekly)}${any}`
      );
      const free = participants.filter((p) => b.sessions[0].freeIds.includes(p.id));
      for (const p of free.length ? free : participants) {
        lines.push(`      • ${p.codename} — ${formatRange(b.startMs, b.endMs, p.tz, weekly)}`);
      }
      lines.push("");
    });
    return lines.join("\n").trimEnd();
  }
  sessions.forEach((s, i) => {
    const label = lang === "zh"
        ? sessions.length > 1
          ? `第 ${i + 1} 次`
          : "时间"
        : sessions.length > 1
        ? `Session ${i + 1}`
        : "Time";
    lines.push(`  ${label}${lang === "zh" ? "：" : ": "}${formatRange(s.startMs, s.endMs, meta.organizerTz, weekly)}`);
    for (const p of participants) {
      const flexible = s.flexibleIds?.includes(p.id);
      if (!flexible && !s.freeIds.includes(p.id)) continue;
      const note = flexible ? lang === "zh" ? "（备选）" : " (if needed)" : "";
      lines.push(`      • ${p.codename} — ${formatRange(s.startMs, s.endMs, p.tz, weekly)}${note}`);
    }
    lines.push("");
  });
  return lines.join("\n").trimEnd();
}

/** "Starting the week of Oct 12, for 10 weeks." for weekly meetings; empty otherwise. */
function startLine(input: EmailInput, lang: Lang): string {
  if (input.meta.dateMode !== "weekly" || input.sessions.length === 0) return "";
  // Sessions are already moved to the start week (see generateEmail).
  const first = Math.min(...input.sessions.map((s) => s.startMs));
  const monday = DateTime.fromMillis(first, { zone: input.meta.organizerTz }).startOf("week").toFormat("LLL d");
  const end = repeatEndLabel(input.meta.repeatEnd);
  return lang === "zh"
    ? `从 ${monday} 那周开始${end ? `，${end}` : ""}。`
    : `Starting the week of ${monday}${end ? `, ${end}` : ""}.`;
}

/** Check actual weekly occurrences in the organizer's zone, including the end day.
 * Limit open-ended series to one year and long dated ones to two years. */
function dstLine(input: EmailInput, lang: Lang): string {
  const { meta, sessions, participants } = input;
  if (meta.dateMode !== "weekly" || !sessions.length) return "";
  const { repeatEnd: end, organizerTz: zone } = meta;
  const count = !end ? 53 : "count" in end ? Math.min(end.count, MAX_REPEAT_WEEKS) : MAX_REPEAT_WEEKS;
  if (count <= 1 || participants.every(p => p.tz === zone)) return "";
  const until = end && "until" in end ? DateTime.fromISO(end.until, { zone }).endOf("day").toMillis() : Infinity;
  const shifts = sessions.some(s => {
    const attending = new Set([...s.freeIds, ...(s.flexibleIds ?? [])]);
    const zones = new Set(participants.filter(p => attending.has(p.id)).map(p => p.tz));
    zones.delete(zone);
    if (!zones.size) return false;
    const first = DateTime.fromMillis(s.startMs, { zone });
    const gap = (time: DateTime, tz: string) => time.setZone(tz).offset - time.offset;
    const initial = [...zones].map(tz => ({ tz, offset: gap(first, tz) }));
    for (let week = 1; week < count; week++) {
      const next = first.plus({ weeks: week });
      if (next.toMillis() > until) break;
      if (initial.some(({ tz, offset }) => gap(next, tz) !== offset)) return true;
    }
    return false;
  });
  if (!shifts) return "";
  return lang === "zh"
    ? `会议时间以 ${zone} 为准。夏令时切换后，部分地区的当地时间会变化，请以日历邀请为准。`
    : `Meetings follow ${zone} time. Some local times change after a daylight-saving transition. Check the calendar invite for each date.`;
}

export function seriesLines(input: EmailInput, lang: Lang): string[] {
  const start = startLine(input, lang);
  if (!start) return [];
  const dst = dstLine(input, lang);
  return dst ? ["", start, dst] : ["", start];
}

interface Flavor {
  subjectTag: string;
  intro: string;
  outro: string;
  extra: string;
}

function flavorZh(type: MeetingType): Flavor {
  switch (type) {
    case "team":
      return {
        subjectTag: "团队例会",
        intro: "谢谢大家填写空闲时间。会议时间已确定，安排如下。",
        extra: "会议链接：[填写视频会议链接]",
        outro: "到时见，",
      };
    case "one_on_one":
      return {
        // Neutral and polite either way (student ↔ advisor, colleague ↔ colleague).
        subjectTag: "一对一",
        intro: "感谢您提供空闲时间。以下是确认后的会议安排。",
        extra: "会议链接：[填写视频会议链接]",
        outro: "谢谢！",
      };
    case "study":
      return {
        subjectTag: "学习小组",
        intro: "谢谢大家填写空闲时间。以下是本次学习小组的安排。",
        extra: "会议链接：[填写视频会议链接]",
        outro: "期待与大家一起讨论，",
      };
    case "interview":
      return {
        subjectTag: "面试",
        intro: "感谢您的配合。现确认通话时间如下：",
        extra: "会议链接：[填写视频会议链接]",
        outro: "期待与您交流，谢谢！",
      };
  }
}

function flavor(type: MeetingType): Flavor {
  switch (type) {
    case "team":
      return {
        subjectTag: "Team meeting",
        intro:
          "Thanks for sharing your availability. Here’s our confirmed meeting schedule.",
        extra: "Meeting link: [add video call link]",
        outro: "See you there,",
      };
    case "one_on_one":
      return {
        subjectTag: "1:1",
        intro:
          "Thanks for sharing your availability. Here are the details for our meeting.",
        extra: "Meeting link: [add video call link]",
        outro: "Looking forward to catching up,",
      };
    case "study":
      return {
        subjectTag: "Study group",
        intro:
          "Thanks for sharing your availability. Here’s when our study group will meet.",
        extra: "Location / link: [add room or video link]",
        outro: "Happy studying,",
      };
    case "interview":
      return {
        subjectTag: "Interview",
        intro:
          "Thank you for your flexibility. I'd like to confirm the following time for our call:",
        extra: "Meeting link: [add video call link]",
        outro: "Best regards,",
      };
  }
}

export function generateEmail(input: EmailInput): GeneratedEmail {
  const lang = input.lang ?? getLang();
  // Weekly meetings start in the chosen week, which can differ from the poll's own week.
  if (input.meta.dateMode === "weekly")
    input = { ...input, sessions: sessionsInFirstWeek(input.meta, input.sessions) };
  // Dates in the email follow the email's language, not the interface's.
  const text = input.template && templateTextFor(input.template, lang);
  const email = text
    ? withLang(text.lang, () => fromTemplate(input, text.text, text.lang))
    : withLang(lang, () => (lang === "zh" ? generateZh(input) : generateEn(input)));
  return withMeetingLink(email, input.meta.meetingLink);
}

/** The "[add video call link]" blanks the built-in emails (and starter templates) leave for the organizer. */
const LINK_BLANK =
  /\[(add video call link|add room or video link|add link|填写视频会议链接|填写教室或视频会议链接|填写链接)\]/g;

/** Fill those blanks with the poll's meeting link, when it has one. */
function withMeetingLink(email: GeneratedEmail, link: string | undefined): GeneratedEmail {
  // Never send a blank meeting-link prompt in an otherwise ready-to-send email.
  const body = email.body.replace(LINK_BLANK, () => link ?? "")
    .replace(/^(?:Meeting link:|Location \/ link:|会议链接：|地点 \/ 链接：)[ \t]*$/gm, "")
    .replace(/\n{3,}/g, "\n\n").trimEnd();
  return { ...email, body };
}

// ---- The user's own templates ----------------------------------------------

/** Placeholders a template can use; each has an English and a Chinese spelling. */
export const TEMPLATE_FIELDS = [
  { key: "meeting", zh: "会议", label: "Meeting name" },
  { key: "times", zh: "时间", label: "Times, with everyone's local time" },
  { key: "duration", zh: "时长", label: "Length" },
  { key: "frequency", zh: "频率", label: "How often (weekly meetings)" },
  { key: "start", zh: "开始", label: "Start week and time-change note (weekly meetings)" },
  { key: "organizer", zh: "称呼", label: "Your name" },
  { key: "link", zh: "链接", label: "Meeting link (from the poll's settings)" },
] as const;

export type TemplateValues = Record<(typeof TEMPLATE_FIELDS)[number]["key"], string>;

/**
 * Replace {meeting}, {times}… (or {会议}, {时间}…) in `text`. Unknown
 * placeholders stay as typed; lines left empty by an empty value collapse.
 */
export function fillTemplate(text: string, values: TemplateValues): string {
  const byName = new Map<string, string>();
  for (const f of TEMPLATE_FIELDS) {
    byName.set(f.key, values[f.key]);
    byName.set(f.zh, values[f.key]);
  }
  return text
    .replace(/\{([^{}\s]+)\}/g, (m, k: string) => byName.get(k) ?? byName.get(k.toLowerCase()) ?? m)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function templateValues(input: EmailInput, lang: Lang): TemplateValues {
  const weekly = input.meta.dateMode === "weekly";
  return {
    meeting: input.meetingName,
    times: sessionBlock(input, lang),
    duration: lang === "zh" ? `${input.durationMin} 分钟` : `${input.durationMin} min`,
    frequency: weekly ? freqLabel(input.sessionsPerWeek, lang) : "",
    start: [startLine(input, lang), dstLine(input, lang)].filter(Boolean).join("\n"),
    organizer: input.meta.organizerName || "",
    link: input.meta.meetingLink || (lang === "zh" ? "[填写链接]" : "[add link]"),
  };
}

/**
 * The version of `tpl` an email in `lang` uses: that language's, else (for the
 * user's own categories) the other one. Null means "use the built-in text":
 * an edited built-in category whose version in this language wasn't changed.
 */
export function templateTextFor(tpl: EmailTemplate, lang: Lang): { text: TemplateText; lang: Lang } | null {
  if (tpl[lang].body.trim()) return { text: tpl[lang], lang };
  if (tpl.builtin) return null;
  const other: Lang = lang === "zh" ? "en" : "zh";
  return tpl[other].body.trim() ? { text: tpl[other], lang: other } : null;
}

function fromTemplate(input: EmailInput, tpl: TemplateText, lang: Lang): GeneratedEmail {
  const values = templateValues(input, lang);
  const body = input.options && tpl.optionsBody.trim() ? tpl.optionsBody : tpl.body;
  // A customized built-in template may still share its original confirmation subject.
  const confirmation = tpl.subject === builtinTemplate(input.type, lang).subject
    || tpl.subject === starterTemplate(lang).subject;
  const subject = input.options && confirmation
    ? (lang === "zh" ? "{会议}：请选择时间" : "{meeting} — choose a time")
    : tpl.subject;
  return {
    subject: fillTemplate(subject, values).replace(/\s*\n\s*/g, " "),
    body: fillTemplate(body, values),
  };
}

/** Starting text for a new template in `lang`. */
export function starterTemplate(lang: Lang): TemplateText {
  return lang === "zh"
    ? {
        subject: "{会议}：时间确认",
        body: "大家好，\n\n{会议}的时间定好了，每次 {时长}：\n\n{时间}\n\n{开始}\n\n会议链接：[填写链接]\n\n谢谢！\n{称呼}",
        optionsBody: "大家好，\n\n下面这些时间大家都有空，请回复你方便的选项（可多选）：\n\n{时间}\n\n谢谢！\n{称呼}",
      }
    : {
        subject: "{meeting}: time confirmed",
        body: "Hi all,\n\nHere's the time for {meeting} ({duration}):\n\n{times}\n\n{start}\n\nMeeting link: [add link]\n\nThanks,\n{organizer}",
        optionsBody: "Hi all,\n\nThese times work for everyone. Please reply with the ones that suit you (more than one is fine):\n\n{times}\n\nThanks,\n{organizer}",
      };
}

/**
 * A built-in category as an editable template: the same wording the app
 * writes for it, with placeholders where the details go. Settings opens this
 * when someone edits a built-in category.
 */
export function builtinTemplate(type: MeetingType, lang: Lang): TemplateText {
  const personal = isPersonal(type);
  if (lang === "zh") {
    const f = flavorZh(type);
    return {
      subject: "{会议}：时间已确定",
      body: [
        personal ? "您好，" : "大家好，",
        "",
        f.intro,
        "",
        "会议：{会议}",
        "时长：{时长}",
        "",
        "{时间}",
        "",
        "{开始}",
        "",
        f.extra,
        "",
        personal ? "如需调整时间，请提前告知。" : "如需调整时间，请提前告诉我。",
        "",
        f.outro,
        "{称呼}",
      ].join("\n"),
      optionsBody: [
        personal ? "您好，" : "大家好，",
        "",
        personal
          ? "感谢您提供空闲时间。以下时间我们都方便，请您选择最合适的一个："
          : "感谢大家提供空闲时间。以下时间所有人都可以，请选出你方便的：",
        "",
        "会议：{会议}",
        "时长：{时长}",
        "",
        "{时间}",
        "",
        "{开始}",
        "",
        personal ? "请回复您选择的选项，确认后我会发送日历邀请。" : "请回复你方便的选项（可多选），收齐大家的回复后我会确定最终时间。",
        "",
        personal ? "谢谢！" : "谢谢大家！",
        "{称呼}",
      ].join("\n"),
    };
  }
  const f = flavor(type);
  return {
    subject: "{meeting} — time confirmed",
    body: [
      "Hi all,",
      "",
      f.intro,
      "",
      "Meeting: {meeting}",
      "Duration: {duration}",
      "",
      "{times}",
      "",
      "{start}",
      "",
      f.extra,
      "",
      "Please let me know if you need to reschedule.",
      "",
      f.outro,
      "{organizer}",
    ].join("\n"),
    optionsBody: [
      personal ? "Hi," : "Hi all,",
      "",
      personal
        ? "Thanks for sharing your availability. The times below work for both of us. Which one suits you best?"
        : "Thanks everyone for sharing your availability. The times below work for everyone, so please pick the one(s) you prefer:",
      "",
      "Meeting: {meeting}",
      "Duration: {duration}",
      "",
      "{times}",
      "",
      "{start}",
      "",
      personal
        ? "Just reply with the option that works best for you, and I'll send a calendar invite."
        : "Reply with the option(s) that suit you (more than one is fine). I'll confirm the final time once I've heard from everyone.",
      "",
      "Thanks,",
      "{organizer}",
    ].join("\n"),
  };
}

/** Made-up values to preview a template in Settings. */
export function sampleTemplateValues(lang: Lang): TemplateValues {
  return lang === "zh"
    ? {
        meeting: "每周研究例会",
        times: "  时间：10月21日 周三 · 9:00 – 10:00 PDT\n      • Alex — 10月21日 周三 · 9:00 – 10:00 PDT\n      • Mei — 10月22日 周四 · 0:00 – 1:00 GMT+8",
        duration: "60 分钟",
        frequency: "每周 1 次",
        start: "从 10月19日 那周开始。",
        organizer: "Alex",
        link: "https://zoom.us/j/1234567890",
      }
    : {
        meeting: "Weekly research sync",
        times: "  Time: Wed, Oct 21 · 9:00 AM – 10:00 AM PDT\n      • Alex — Wed, Oct 21 · 9:00 AM – 10:00 AM PDT\n      • Mei — Thu, Oct 22 · 12:00 AM – 1:00 AM GMT+8",
        duration: "60 min",
        frequency: "once a week",
        start: "Starting the week of Oct 19.",
        organizer: "Alex",
        link: "https://zoom.us/j/1234567890",
      };
}

function generateEn(input: EmailInput): GeneratedEmail {
  const { meetingName, durationMin, sessionsPerWeek, type, meta, sessions } =
    input;
  const f = flavor(type);
  if (input.options) return optionsEn(input, f);
  const cadence =
    sessions.length > 1
      ? `${durationMin} min each` + (meta.dateMode === "weekly" ? `, ${freqLabel(sessionsPerWeek, "en")}` : "")
      : `${durationMin} min`;

  const subject = `${meetingName} — time confirmed`;

  const body = [
    "Hi all,",
    "",
    f.intro,
    "",
    `Meeting: ${meetingName}`,
    `Duration: ${cadence}`,
    "",
    sessionBlock(input, "en"),
    ...seriesLines(input, "en"),
    "",
    f.extra,
    "",
    "Please let me know if you need to reschedule.",
    "",
    f.outro,
    meta.organizerName || "",
  ].join("\n");

  return { subject, body };
}

function generateZh(input: EmailInput): GeneratedEmail {
  const { meetingName, durationMin, sessionsPerWeek, type, meta, sessions } = input;
  const f = flavorZh(type);
  if (input.options) return optionsZh(input, f);
  const cadence =
    sessions.length > 1
      ? `每次 ${durationMin} 分钟` + (meta.dateMode === "weekly" ? `，${freqLabel(sessionsPerWeek, "zh")}` : "")
      : `${durationMin} 分钟`;

  const subject = `${meetingName}：时间已确定`;

  const body = [
    type === "one_on_one" || type === "interview" ? "您好，" : "大家好，",
    "",
    f.intro,
    "",
    `会议：${meetingName}`,
    `时长：${cadence}`,
    "",
    sessionBlock(input, "zh"),
    ...seriesLines(input, "zh"),
    "",
    f.extra,
    "",
    type === "one_on_one" || type === "interview"
      ? "如需调整时间，请提前告知。"
      : "如需调整时间，请提前告诉我。",
    "",
    f.outro,
    meta.organizerName || "",
  ].join("\n");

  return { subject, body };
}

/** One-on-one and interview emails go to one person; the rest to a group. */
function isPersonal(type: MeetingType): boolean {
  return type === "one_on_one" || type === "interview";
}

/**
 * Several times that all work, sent so people can say which they prefer.
 * Nothing is confirmed yet, so there's no agenda block and the sign-off is neutral.
 */
function optionsEn(input: EmailInput, f: Flavor): GeneratedEmail {
  const { meetingName, durationMin, sessionsPerWeek, type, meta } = input;
  const personal = isPersonal(type);
  const weekly = meta.dateMode === "weekly";
  const n = optionBlocks(input).length;
  const per = Math.max(1, sessionsPerWeek);
  const choose =
    n === 1
      ? personal
        ? "The time window below works for both of us. Which part of it suits you best?"
        : "The time window below works for everyone. Please say which part of it suits you:"
      : personal
      ? `All ${n} times below work for both of us. Which one suits you best?`
      : `All ${n} times below work for everyone, so please pick the one(s) you prefer:`;
  const intro = weekly
    ? `Thanks${personal ? "" : " everyone"} for sharing your availability. We'll meet ${freqLabel(per, "en")}, ${durationMin} min each time. ${choose}`
    : `Thanks${personal ? "" : " everyone"} for sharing your availability. ${choose}`;
  const next = weekly
    ? personal
      ? "Just reply with the option that works best for you, and I'll send a calendar invite that repeats every week."
      : per > 1
      ? `Reply with the option(s) that suit you (more than one is fine). I'll pick the ${per} times that work for the most people and send a calendar invite that repeats every week.`
      : "Reply with the option(s) that suit you (more than one is fine). Once I've heard from everyone, I'll confirm the regular time and send a calendar invite that repeats every week."
    : personal
    ? "Just reply with the option that works best for you, and I'll send a calendar invite."
    : "Reply with the option(s) that suit you (more than one is fine). I'll confirm the final time once I've heard from everyone.";
  const body = [
    personal ? "Hi," : "Hi all,",
    "",
    intro,
    "",
    `Meeting: ${meetingName}`,
    ...(weekly ? [] : [`Duration: ${durationMin} min`]),
    "",
    sessionBlock(input, "en"),
    ...seriesLines(input, "en"),
    "",
    next,
    "",
    "Thanks,",
    meta.organizerName || "",
  ].join("\n");
  return { subject: `${meetingName} — time options (${f.subjectTag})`, body };
}

function optionsZh(input: EmailInput, f: Flavor): GeneratedEmail {
  const { meetingName, durationMin, sessionsPerWeek, type, meta } = input;
  const personal = isPersonal(type);
  const weekly = meta.dateMode === "weekly";
  const n = optionBlocks(input).length;
  const per = Math.max(1, sessionsPerWeek);
  const times = per === 1 ? "一次" : ` ${per} 次`;
  const choose =
    n === 1
      ? personal
        ? "以下时间段我们都方便，请告诉我其中哪段时间最适合您："
        : "以下时间段所有人都可以，请告诉我其中哪段时间你最方便："
      : personal
      ? `以下 ${n} 个时间我们都方便，请您选择最合适的一个：`
      : `以下 ${n} 个时间所有人都可以，请选出你方便的：`;
  const intro = weekly
    ? personal
      ? `感谢您提供空闲时间。我们每周见${times}，每次 ${durationMin} 分钟。${choose}`
      : `感谢大家提供空闲时间。我们每周开${times}会，每次 ${durationMin} 分钟。${choose}`
    : personal
    ? `感谢您提供空闲时间。${choose}`
    : `感谢大家提供空闲时间。${choose}`;
  const next = weekly
    ? personal
      ? "请回复您选择的选项，确认后我会发送每周重复的日历邀请。"
      : per > 1
      ? `请回复你方便的选项（可多选）。我会选出最多人方便的 ${per} 个时间，并发送每周重复的日历邀请。`
      : "请回复你方便的选项（可多选）。收齐大家的回复后，我会确定固定时间，并发送每周重复的日历邀请。"
    : personal
    ? "请回复您选择的选项，确认后我会发送日历邀请。"
    : "请回复你方便的选项（可多选），收齐大家的回复后我会确定最终时间。";
  const body = [
    personal ? "您好，" : "大家好，",
    "",
    intro,
    "",
    `会议：${meetingName}`,
    ...(weekly ? [] : [`时长：${durationMin} 分钟`]),
    "",
    sessionBlock(input, "zh"),
    ...seriesLines(input, "zh"),
    "",
    next,
    "",
    personal ? "谢谢！" : "谢谢大家！",
    meta.organizerName || "",
  ].join("\n");
  return { subject: `${meetingName}：时间选项（${f.subjectTag}）`, body };
}

// Encode a query string with %20 for spaces and %0A for newlines. We can't use
// URLSearchParams here: it encodes spaces as "+", which mailto: clients render
// as literal plus signs rather than spaces.
function qs(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
}

/** mailto: link — opens whatever desktop mail client the OS has registered. */
export function mailtoLink(email: GeneratedEmail, to = ""): string {
  // Email addresses need no percent-encoding in the mailto target; commas
  // separate multiple recipients.
  const params = qs({ subject: email.subject, body: email.body });
  return `mailto:${to}?${params}`;
}

/** Gmail compose URL — opens a prefilled draft in the browser (no OS handler needed). */
export function gmailLink(email: GeneratedEmail, to = ""): string {
  return `https://mail.google.com/mail/?${qs({
    view: "cm",
    fs: "1",
    to,
    su: email.subject,
    body: email.body,
  })}`;
}

/** Outlook (web) compose URL — prefilled draft in the browser. */
export function outlookLink(email: GeneratedEmail, to = ""): string {
  return `https://outlook.office.com/mail/deeplink/compose?${qs({
    to,
    subject: email.subject,
    body: email.body,
  })}`;
}
