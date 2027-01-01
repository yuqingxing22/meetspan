import { DateTime } from "luxon";
import { cleanMeetingLink } from "./meetingLink";

export interface RecognizedEntry {
  title: string;
  dates: string[];
  windows: { start: number; end: number }[];
  /** Start times given without an end. The user picks a length; none is assumed. */
  starts: number[];
  zone: string;
  explicitZone: boolean;
  link: string;
  minutes?: number;
  warnings: string[];
}

const MAX_INPUT = 16000;
export const LENGTHS = [30, 60, 90, 120];

// Abbreviations are matched in capitals only, so "et" or "pt" in a sentence is not a zone.
const ZONES: [RegExp, string][] = [
  [/(?:北京|上海|中国标准|中国)时间|(?:Beijing|Shanghai|China(?: Standard)?) time/i, "Asia/Shanghai"],
  [/香港时间|Hong Kong time/i, "Asia/Hong_Kong"],
  [/(?:台北|台湾)时间|Taipei time/i, "Asia/Taipei"],
  [/新加坡时间|Singapore(?: Standard)? time/i, "Asia/Singapore"],
  [/(?:东京|日本)(?:标准)?时间|(?:Tokyo|Japan(?: Standard)?) time/i, "Asia/Tokyo"],
  [/(?:首尔|韩国)(?:标准)?时间|(?:Seoul|Korea(?: Standard)?) time/i, "Asia/Seoul"],
  [/印度(?:标准)?时间|India(?: Standard)? time/i, "Asia/Kolkata"],
  [/(?:洛杉矶|太平洋|美西|加州)(?:标准|夏令)?时间|Los Angeles|Pacific(?: Standard| Daylight)? time/i, "America/Los_Angeles"],
  [/(?:丹佛|美国山地|山地)(?:标准|夏令)?时间|Mountain(?: Standard| Daylight)? time/i, "America/Denver"],
  [/(?:芝加哥|美中|美国中部)(?:标准|夏令)?时间|Central(?: Standard| Daylight)? time/i, "America/Chicago"],
  [/(?:纽约|美东|美国东部)(?:标准|夏令)?时间|New York|Eastern(?: Standard| Daylight)? time/i, "America/New_York"],
  [/(?:伦敦|英国)时间|London|UK time|British Summer time/i, "Europe/London"],
  [/(?:巴黎|法国)时间|Paris time/i, "Europe/Paris"],
  [/(?:柏林|德国)时间|Berlin time/i, "Europe/Berlin"],
  [/悉尼时间|Sydney time/i, "Australia/Sydney"],
  [/协调世界时/, "UTC"],
  [/\bP[DS]?T\b/, "America/Los_Angeles"],
  [/\bM[DS]?T\b/, "America/Denver"],
  [/\bC(?:D)?T\b/, "America/Chicago"],
  [/\bE[DS]?T\b/, "America/New_York"],
  [/\bBST\b/, "Europe/London"],
  [/\bCES?T\b/, "Europe/Berlin"],
  [/\bJST\b/, "Asia/Tokyo"],
  [/\bKST\b/, "Asia/Seoul"],
  [/\bSGT\b/, "Asia/Singapore"],
  [/\bHKT\b/, "Asia/Hong_Kong"],
  [/\bAE[DS]T\b/, "Australia/Sydney"],
];
/** Offsets with one usual reading in invitations. Others need a choice from the user. */
const OFFSETS: Record<number, string> = { 0: "UTC", 480: "Asia/Shanghai", 540: "Asia/Tokyo" };

const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DASH = "[-–—~]";
const NUMERALS: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12,
};

const PERIOD = "(凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|今晚|明晚|明早)?\\s*";
const HOUR = "(\\d{1,2}|十[一二]?|[一二两三四五六七八九])";
const MINUTE = "(?:(:|点|时(?!间|区|长|段))\\s*(\\d{2}(?!\\d)|半|一刻|三刻)?分?)?";
const HALF = "(?:\\s*([ap])\\.?m\\b\\.?)?";
const TIME = PERIOD + HOUR + MINUTE + HALF;
// A captured edge, because Safari before 16.4 cannot parse lookbehind.
const START = "(^|[^\\d:/.])";
const RANGE = new RegExp(START + TIME + "\\s*(?:-|–|—|~|至|到|to|until|till)\\s*" + TIME + "(?![\\d/])", "gi");
const SINGLE = new RegExp(START + TIME + "(?![\\d/])", "gi");

interface Clock {
  hour: number;
  /** "am", "pm", or empty when the message does not say. */
  half: "" | "am" | "pm";
  padded: boolean;
}

// "3:" is not a time, while "3点" is.
const isAnchored = (period = "", half = "", mark = "", minute = "") =>
  !!period || !!half || (mark === ":" ? !!minute : !!mark);

function readClock([period = "", hour, , minute = "", half = ""]: (string | undefined)[]): Clock | null {
  const h = NUMERALS[hour!] ?? Number(hour);
  const m = minute === "半" ? 30 : minute === "一刻" ? 15 : minute === "三刻" ? 45 : Number(minute || 0);
  if (h > 24 || m >= 60 || (h === 24 && m)) return null;
  const late = /下午|傍晚|晚/.test(period) || half.toLowerCase() === "p" || (period === "中午" && h < 11);
  const early = /凌晨|早|上午/.test(period) || half.toLowerCase() === "a";
  let value = h;
  if (late && h < 12) value += 12;
  if (early && h === 12) value = 0;
  // Midnight at the end of an evening, written as 晚上12点.
  if (/晚/.test(period) && h === 12) value = 24;
  return { hour: value + m / 60, half: late || period === "中午" ? "pm" : early ? "am" : "", padded: /^0/.test(hour!) };
}

/** Fill in the half of the day from the other end of a range, as people do when reading "2–3 pm". */
function readRange(a: Clock, b: Clock): { start: number; end: number; guessed: boolean } {
  let start = a.hour;
  let end = b.hour;
  if (!a.half && b.half && start <= 12) {
    const base = start % 12;
    const same = b.half === "pm" ? base + 12 : base;
    start = same < end ? same : b.half === "pm" ? start : same;
  }
  if (a.half && !b.half && end <= 12) {
    if (a.half === "pm" && end < 12) end += 12;
    else if (end <= start) end += 12;
  }
  let guessed = false;
  if (!a.half && !b.half) {
    if (end <= start && end <= 12) end += 12;
    // Nobody writes 03:00 for the afternoon, but "3点到4点" usually means it.
    if (!a.padded && start >= 1 && start < 7 && end <= 12) {
      start += 12;
      if (end < 12) end += 12;
      guessed = true;
    }
  }
  return { start, end, guessed };
}

function guessTitle(lines: string[]): string {
  for (const line of lines) {
    const head = line.split("\u0001")[0].replace(/^[\s,;:.·|)\]–—-]+/, "").replace(/[\s,，;；:：。.·|（(【[–—-]+$/, "").trim();
    if (!head) continue;
    const talk = /^(?:hi|hello|hey|dear|all|大家|各位|您好|你好)|[你您我请吗]|大家|有空|时间|改到|改成|改为|推迟|提前|\b(?:we|you|can|let|please|invited?|when|where|on|at|from)\b|邀请|https?:|[在于]$/i;
    return head.length >= 2 && head.length <= 40 && !talk.test(head) && !/\d{3}/.test(head) ? head : "";
  }
  return "";
}

export function recognizeEntry(
  source: string,
  fallbackZone: string,
  now = Date.now()
): RecognizedEntry {
  const original = source
    .slice(0, MAX_INPUT)
    .normalize("NFKC")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n");
  const warnings = new Set<string>();
  // Work clause by clause: one search per clause stays fast on long messages.
  const without = (value: string, separators: RegExp, pattern: RegExp) =>
    value.split(separators).filter((part) => !pattern.test(part)).join("");
  const withoutDeadline = without(
    without(original, /([\n;。])/, /截止|deadline|RSVP\s+by/i),
    /([\n;。,!?])/,
    /[前]\s*(?:请|麻烦|务必)?(?:给我|向我)?(?:回复|回我|告诉|告知|确认|反馈|填|投票|通知|选)|\b(?:reply|respond|answer|let (?:me|us) know|confirm|vote|fill (?:it|this) (?:in|out))\b.*\bby\b/i
  );
  if (withoutDeadline !== original) warnings.add("deadline");

  const links = new Set<string>();
  // Every recognized part is replaced by a marker, so one pattern cannot reread
  // another's digits: an offset is not a time, and a meeting ID is not a date.
  let text = withoutDeadline.replace(/https?:\/\/[^\s<>"'，。；）)]+/g, (url) => {
    const link = cleanMeetingLink(url);
    if (link) links.add(link);
    return " ";
  });
  text = text.replace(
    /^.*(?:会议\s*(?:号|ID|密码)|入会密码|#腾讯会议|Meeting ID|Pass\s?code|Password|One tap|Dial|电话|手机).*$/gim,
    ""
  );
  text = text
    .replace(/\b(?:to|until|till|-|–)\s*midnight\b/gi, "to 24:00")
    .replace(/\bmidnight\b/gi, "12:00 am")
    .replace(/\b(?:12 )?noon\b/gi, "12:00 pm");
  // "Moved to Wednesday, it was Tuesday": the old time is not an option.
  text = text.replace(/原(?:来|定|本)(?:(?!改|推迟|延|调)[^\n;。,])*|\b(?:instead of|rather than)\s+\w+/gi, " ");
  const take = (pattern: RegExp, read: (match: string[]) => void) => {
    text = text.replace(pattern, (...args) => {
      read(args as string[]);
      return "\u0001";
    });
  };
  /** As above, for a pattern whose first group is the character before it. */
  const takeAfter = (pattern: RegExp, read: (match: string[]) => void) => {
    text = text.replace(pattern, (match, edge, ...args) => {
      read([match, ...args] as string[]);
      return edge + "\u0001";
    });
  };

  // Time zone: a place name wins over a bare offset.
  const offsets = new Set<number>();
  take(/\(?\b(?:GMT|UTC)\s*([+-])\s*(\d{1,2})(?::?([0-5]\d))?(?!\d)\)?/gi, ([, sign, h, m]) =>
    offsets.add((sign === "-" ? -1 : 1) * (Number(h) * 60 + Number(m || 0)))
  );
  take(/\(?\b(?:GMT|UTC)\b\)?/g, () => offsets.add(0));
  const found = new Set(ZONES.filter(([re]) => re.test(text)).map(([, zone]) => zone));
  for (const name of text.match(/\b[A-Z][A-Za-z_]+\/[A-Z][A-Za-z_]+(?:\/[A-Z][A-Za-z_]+)?\b/g) ?? [])
    if (DateTime.fromMillis(now, { zone: name }).isValid) found.add(name);
  let zone = fallbackZone;
  let explicitZone = false;
  if (found.size > 1) warnings.add("zones");
  else if (found.size) {
    zone = [...found][0];
    explicitZone = true;
  } else if (/\bCST\b|\bIST\b/.test(text)) warnings.add("zoneAmbiguous");
  else if (offsets.size) {
    const offset = [...offsets][0];
    // Winter and summer offsets both count here; the meeting date settles it below.
    const year = DateTime.fromMillis(now, { zone: fallbackZone }).year;
    const fits = offsets.size === 1 &&
      [1, 7].some((month) => DateTime.fromObject({ year, month }, { zone: fallbackZone }).offset === offset);
    if (fits) explicitZone = true;
    else if (offsets.size === 1 && OFFSETS[offset]) {
      zone = OFFSETS[offset];
      explicitZone = true;
    } else warnings.add("zoneAmbiguous");
  }

  const today = DateTime.fromMillis(now, { zone }).startOf("day");
  const dates = new Set<string>();
  const addDate = (date: DateTime) => {
    if (!date.isValid) warnings.add("dateInvalid");
    else if (date < today) warnings.add("datePast");
    else dates.add(date.toISODate()!);
  };
  const addCalendar = (year: string | undefined, month: number, day: number, last = day) => {
    const at = (d: number, y: number) => DateTime.fromObject({ year: y, month, day: d }, { zone });
    const given = year ? Number(year.length === 2 ? "20" + year : year) : today.year;
    // In December, "January 5" is next month, not last winter.
    const rolls = !year && at(day, given) < today.minus({ days: 180 });
    if (rolls) warnings.add("yearGuessed");
    if (last - day > 31) return;
    for (let d = day; d <= Math.max(day, last); d++) addDate(at(d, rolls ? given + 1 : given));
  };
  takeAfter(/(^|\D)(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g, ([, y, m, d]) => addCalendar(y, +m, +d));
  takeAfter(
    /(^|\D)(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})(?![\d:点时])\s*[日号]?((?:\s*(?:[、,和及或]|-|–|—|~|至|到)\s*\d{1,2}\s*[日号])*)/g,
    ([, y, m, d, rest = ""]) => {
      addCalendar(y, +m, +d);
      let previous = +d;
      for (const [, join, next] of rest.matchAll(/([、,和及或]|-|–|—|~|至|到)\s*(\d{1,2})/g)) {
        if (/[、,和及或]/.test(join)) addCalendar(y, +m, +next);
        else if (+next > previous) addCalendar(y, +m, previous + 1, +next);
        previous = +next;
      }
    }
  );
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
  const notTime = "(?![\\d:]|\\s*[ap]\\.?m\\b)";
  take(
    new RegExp(`\\b${MONTH}\\s+(\\d{1,2}(?:st|nd|rd|th)?(?:,\\s*\\d{1,2}(?:st|nd|rd|th)?){1,9},?\\s*(?:and|&)\\s*\\d{1,2})${notTime}(?:st|nd|rd|th)?(?:,?\\s+(20\\d{2}))?`, "gi"),
    ([, name, days, y]) => {
      for (const day of days.match(/\d+/g)!) addCalendar(y, month(name), +day);
    }
  );
  take(
    new RegExp(`\\b${MONTH}\\s+(\\d{1,2})${notTime}(?:st|nd|rd|th)?(?:\\s*(${DASH}|&|and)\\s*(\\d{1,2})${notTime}(?:st|nd|rd|th)?)?(?:,?\\s+(20\\d{2}))?`, "gi"),
    ([, name, d, join, next, y]) => {
      if (next && join !== "&" && join.toLowerCase() !== "and") addCalendar(y, month(name), +d, +next);
      else {
        addCalendar(y, month(name), +d);
        if (next) addCalendar(y, month(name), +next);
      }
    }
  );
  takeAfter(new RegExp(`(^|[^\\d:])(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?![a-z])(?:,?\\s+(20\\d{2}))?`, "gi"), ([, d, name, y]) =>
    addCalendar(y, month(name), +d)
  );
  takeAfter(/(^|[^\d/])(?!24\/7)(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?(?![\d/])/g, ([, a, b, y]) => {
    if (+a > 12) return addCalendar(y, +b, +a);
    if (+b <= 12 && a !== b && /^(Europe|Africa|Australia|Pacific)\//.test(zone)) warnings.add("dateOrder");
    addCalendar(y, +a, +b);
  });
  // Keep 今晚 and 明早 in place: they also carry the half of the day.
  for (const [word] of text.matchAll(/大后天|后天|今天|今日|今晚|明天|明日|明早|明晚|\btoday\b|\btonight\b|\btomorrow\b/gi))
    addDate(today.plus({ days: /大后天/.test(word) ? 3 : /后天/.test(word) ? 2 : /明|tomorrow/i.test(word) ? 1 : 0 }));

  // Beside a calendar date, a weekday only confirms it: "January 15 (Friday)".
  const named: { day: number; weeks: number | null }[] = [];
  take(/(下下|下|本|这)?个?(?:周|星期|礼拜)([一二三四五六日天])/g, ([, which, day]) =>
    named.push({ day: "一二三四五六日".indexOf(day === "天" ? "日" : day) + 1, weeks: which ? which.length * +which.startsWith("下") : null })
  );
  const weekday = (which: string | undefined, name: string) =>
    named.push({ day: DAYS.indexOf(name.slice(0, 3).toLowerCase()) + 1, weeks: which ? +/next/i.test(which) : null });
  take(/\b(next\s+|this\s+)?(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b/gi, ([, which, name]) => weekday(which, name));
  take(/\b([Nn]ext\s+|[Tt]his\s+)?(Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat|Sun)\b\.?/g, ([, which, name]) => weekday(which, name));
  if (dates.size) {
    const held = new Set([...dates].map((iso) => DateTime.fromISO(iso).weekday));
    if (named.some(({ day }) => !held.has(day))) warnings.add("weekday");
  } else if (!warnings.has("dateInvalid") && !warnings.has("datePast")) {
    for (const { day, weeks } of named)
      addDate(today.startOf("week").plus({ days: day - 1, weeks: weeks ?? +(day < today.weekday) }));
  }

  // "Remind me 10 minutes before" is not a meeting length.
  const spoken = [...text.matchAll(
    /(^|[^\d.:])(\d{1,3}(?:\.\d)?|一个半|半个?|一个?|两个?)[\s-]*(分钟|min(?:ute)?s?\b|小时|hours?\b|hrs?\b)(?!\s*(?:前|后|内|之|before|early|earlier|late|later|after|in advance|notice|ago))/gi
  )].find((m) => !/(?:提前|早|晚)\s*$/.test(text.slice(0, m.index! + m[1].length)));
  let minutes: number | undefined;
  if (spoken) {
    const [match, edge, amount, unit] = spoken;
    const value = amount === "一个半" ? 1.5 : /^半/.test(amount) ? 0.5 : /^一/.test(amount) ? 1 : /^两/.test(amount) ? 2 : +amount;
    minutes = Math.round(value * (/小时|^h/i.test(unit) ? 60 : 1)) || undefined;
    text = text.replace(match, () => edge + "\u0001");
  }

  const windows: RecognizedEntry["windows"] = [];
  const addWindow = (start: number, end: number) => {
    if (start >= end || end > 24) return void warnings.add("timeInvalid");
    if ((start * 60) % 30 || (end * 60) % 30) return void warnings.add("halfHour");
    if (!windows.some((w) => w.start === start && w.end === end)) windows.push({ start, end });
    return;
  };
  const starts = new Set<number>();
  let ranges = 0;
  text = text.replace(RANGE, (match, edge, ...args) => {
    const a = readClock(args.slice(0, 5));
    const b = readClock(args.slice(5, 10));
    const written = [0, 5].some((i) => isAnchored(args[i], args[i + 4], args[i + 2], args[i + 3]));
    if (!written) return match;
    ranges++;
    if (!a || !b) warnings.add("timeInvalid");
    else {
      const { start, end, guessed } = readRange(a, b);
      if (guessed) warnings.add("timeGuessed");
      addWindow(start, end);
    }
    return edge + "\u0001";
  });
  // Beside a full range, a lone time is usually a check-in or a reminder.
  if (!ranges) {
    text = text.replace(SINGLE, (match, edge, ...args) => {
      if (!isAnchored(args[0], args[4], args[2], args[3])) return match;
      const at = readClock(args.slice(0, 5));
      if (!at) warnings.add("timeInvalid");
      else {
        let start = at.hour;
        if (!at.half && !at.padded && start >= 1 && start < 7) {
          start += 12;
          warnings.add("timeGuessed");
        }
        if (minutes && minutes % 30 === 0) addWindow(start, start + minutes / 60);
        else if (start >= 24) warnings.add("timeInvalid");
        else if ((start * 60) % 30) warnings.add("halfHour");
        else {
          starts.add(start);
          warnings.add(minutes ? "halfHour" : "endMissing");
        }
      }
      return edge + "\u0001";
    });
  }
  if (!minutes && windows.length === 1) {
    const length = (windows[0].end - windows[0].start) * 60;
    if (LENGTHS.includes(length)) minutes = length;
  }
  // An offset such as GMT-8 only matches a place in one half of the year.
  if (!found.size && explicitZone && offsets.size) {
    const at = (dates.size ? DateTime.fromISO([...dates][0], { zone }) : today).offset;
    if (!offsets.has(at)) {
      explicitZone = false;
      warnings.add("zoneAmbiguous");
    }
  }
  if (dates.size > 1 && windows.length > 1) warnings.add("multiple");
  if (links.size > 1) warnings.add("links");

  const lines = text.split(/\n/).map((line) => line.trim());
  const label = /^(?:会议)?(?:主题|名称|标题)\s*[:：]|^(?:会议名?|活动|日程|topic|subject|title|event|meeting(?: name| title)?|what)\s*[:：]/i;
  const labelled = withoutDeadline.split(/\n/).map((line) => line.trim()).find((line) => label.test(line));
  const title = (labelled ? labelled.replace(label, "").trim() : guessTitle(lines)).slice(0, 60);
  return {
    title,
    dates: [...dates].sort(),
    windows,
    starts: [...starts].sort((a, b) => a - b),
    zone,
    explicitZone,
    link: links.size === 1 ? [...links][0] : "",
    minutes,
    warnings: [...warnings],
  };
}
