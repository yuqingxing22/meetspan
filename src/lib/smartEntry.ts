import { DateTime } from "luxon";
import { cleanMeetingLink } from "./meetingLink";
export interface RecognizedEntry {
  title: string;
  dates: string[];
  windows: { start: number; end: number }[];
  zone: string;
  explicitZone: boolean;
  link: string;
  minutes?: number;
  warnings: string[];
}
const zones: [RegExp, string][] = [
  [/北京时间|中国时间|上海时间|Beijing time|China time/i, "Asia/Shanghai"],
  [/东京时间|日本时间|Tokyo time|Japan time|\bJST\b/i, "Asia/Tokyo"],
  [
    /洛杉矶时间|太平洋时间|Los Angeles|Pacific time|\bP[DS]T\b/i,
    "America/Los_Angeles",
  ],
  [/纽约时间|美东时间|New York|Eastern time|\bE[DS]T\b/i, "America/New_York"],
  [/伦敦时间|London time/i, "Europe/London"],
  [/\bUTC\b|协调世界时/i, "UTC"],
];
export function recognizeEntry(
  source: string,
  fallbackZone: string,
  now = Date.now()
): RecognizedEntry {
  const original = source.slice(0, 16000).normalize("NFKC");
  const text = original.replace(
    /(?:请)?(?:在|于)?[^\n;；。]*(?:截止|deadline|RSVP\s+by)[^\n;；。]*/gi,
    ""
  );
  const warnings: string[] = [];
  if (text !== original) warnings.push("deadline");
  const foundZones = zones
    .filter(([re]) => re.test(text))
    .map(([, zone]) => zone);
  const namedZones =
    text.match(/\b[A-Z][a-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?\b/g) || [];
  for (const zone of namedZones)
    if (DateTime.now().setZone(zone).isValid) foundZones.push(zone);
  const distinctZones = [...new Set(foundZones)];
  if (distinctZones.length > 1) warnings.push("zones");
  if (/\bCST\b|\bIST\b/i.test(text)) warnings.push("zoneAmbiguous");
  const zone = distinctZones.length === 1 ? distinctZones[0] : fallbackZone;
  const today = DateTime.fromMillis(now).setZone(zone).startOf("day");
  const dates = new Set<string>();
  const addDate = (date: DateTime) => {
    if (!date.isValid) {
      warnings.push("dateInvalid");
      return;
    }
    if (date < today) {
      warnings.push("datePast");
      return;
    }
    dates.add(date.toISODate()!);
  };
  for (const match of text.matchAll(
    /\b(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/g
  )) {
    addDate(
      DateTime.fromObject(
        { year: +match[1], month: +match[2], day: +match[3] },
        { zone }
      )
    );
  }
  for (const match of text.matchAll(/(?<![\d年])(\d{1,2})月(\d{1,2})[日号]/g)) {
    addDate(
      DateTime.fromObject(
        { year: today.year, month: +match[1], day: +match[2] },
        { zone }
      )
    );
  }
  const months = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  for (const match of text.matchAll(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?/gi
  )) {
    addDate(
      DateTime.fromObject(
        {
          year: match[3] ? +match[3] : today.year,
          month:
            months.findIndex((m) => m.startsWith(match[1].toLowerCase())) + 1,
          day: +match[2],
        },
        { zone }
      )
    );
  }
  for (const match of text.matchAll(
    /今天|明天|后天|\btoday\b|\btomorrow\b/gi
  )) {
    addDate(
      today.plus({
        days: /后天/.test(match[0])
          ? 2
          : /明天|tomorrow/i.test(match[0])
          ? 1
          : 0,
      })
    );
  }
  const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
  for (const match of text.matchAll(
    /(下|本|这)?(?:周|星期)([一二三四五六日天])/g
  )) {
    const day = weekdays.indexOf(match[2] === "天" ? "日" : match[2]) + 1;
    const offset =
      match[1] === "下" ? 7 : !match[1] && day < today.weekday ? 7 : 0;
    addDate(today.startOf("week").plus({ days: day - 1 + offset }));
  }
  const englishWeekdays = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ];
  for (const match of text.matchAll(
    /\b(next\s+|this\s+)?(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/gi
  )) {
    const day = englishWeekdays.indexOf(match[2].toLowerCase()) + 1;
    const offset = /next/i.test(match[1] || "")
      ? 7
      : !match[1] && day < today.weekday
      ? 7
      : 0;
    addDate(today.startOf("week").plus({ days: day - 1 + offset }));
  }
  const times: { hour: number; meridiem: string }[] = [];
  const numbers: Record<string, number> = {
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10,
    十一: 11,
    十二: 12,
  };
  for (const m of text.matchAll(
    /(上午|下午|晚上|中午|早上)?\s*(\d{1,2}|十二|十一|[一二两三四五六七八九十])(?:[:点时](\d{1,2}|半)?|\s*(am|pm)\b)/gi
  )) {
    let hour = numbers[m[2]] || +m[2];
    const minute = m[3] === "半" ? 30 : +(m[3] || 0);
    const meridiem = m[1] || m[4] || "";
    if (hour > 24 || minute >= 60 || (hour === 24 && minute)) {
      warnings.push("timeInvalid");
      continue;
    }
    if (/下午|晚上|中午|pm/i.test(meridiem) && hour < 12) hour += 12;
    if (/上午|早上|am/i.test(meridiem) && hour === 12) hour = 0;
    times.push({ hour: hour + minute / 60, meridiem });
  }
  const duration = text.match(
    /(?:时长|持续|duration\s*:?|for)\s*(\d+)\s*(分钟|分|min(?:utes)?|小时|hours?)/i
  );
  const minutes = duration
    ? +duration[1] * (/小时|hour/i.test(duration[2]) ? 60 : 1)
    : undefined;
  const windows: RecognizedEntry["windows"] = [];
  for (let i = 0; i < times.length; i += 2) {
    const start = times[i].hour;
    let end = times[i + 1]?.hour;
    if (end === undefined && minutes) end = start + minutes / 60;
    if (
      end !== undefined &&
      end < start &&
      !times[i + 1]?.meridiem &&
      /下午|晚上|中午|pm/i.test(times[i].meridiem)
    )
      end += 12;
    if (end === undefined) {
      warnings.push("endMissing");
      continue;
    }
    if (start >= end || end > 24) {
      warnings.push("timeInvalid");
      continue;
    }
    if ((start * 60) % 30 || (end * 60) % 30) {
      warnings.push("halfHour");
      continue;
    }
    if (!windows.some((w) => w.start === start && w.end === end))
      windows.push({ start, end });
  }
  if (dates.size > 1 && windows.length > 1) warnings.push("multiple");
  const links = [...text.matchAll(/https?:\/\/[^\s<>"'，。；）)]+/g)]
    .map((m) => cleanMeetingLink(m[0]))
    .filter((link): link is string => !!link);
  if (links.length > 1) warnings.push("links");
  const titleLine = text
    .split(/\n/)
    .find((line) =>
      /^(?:主题|会议(?:名称)?|标题|topic|subject|title)\s*[:：]/i.test(
        line.trim()
      )
    );
  const title =
    titleLine
      ?.replace(/^[^:：]+[:：]\s*/, "")
      .trim()
      .slice(0, 60) || "";
  return {
    title,
    dates: [...dates].sort(),
    windows,
    zone,
    explicitZone: distinctZones.length === 1,
    link: links.length === 1 ? links[0] : "",
    minutes,
    warnings: [...new Set(warnings)],
  };
}
