import { describe, expect, it } from "vitest";
import { gmailLink, mailtoLink, outlookLink } from "./email";

const email = { subject: "Sync — proposed time", body: "Hi all,\n\nMeeting: Sync" };

describe("email compose links", () => {
  it("mailto encodes spaces as %20 (not +) so clients don't show literal pluses", () => {
    const url = mailtoLink(email);
    expect(url.startsWith("mailto:?")).toBe(true);
    expect(url).toContain("subject=Sync%20%E2%80%94%20proposed%20time");
    expect(url).toContain("%0A"); // newlines preserved
    expect(url).not.toContain("+"); // no "+"-as-space encoding
  });

  it("builds a Gmail compose URL with subject + body", () => {
    const url = gmailLink(email);
    expect(url.startsWith("https://mail.google.com/mail/?")).toBe(true);
    expect(url).toContain("view=cm");
    expect(url).toContain("su=Sync%20%E2%80%94%20proposed%20time");
    expect(url).toContain("body=Hi%20all%2C%0A");
  });

  it("builds an Outlook web compose URL", () => {
    const url = outlookLink(email);
    expect(url.startsWith("https://outlook.office.com/mail/deeplink/compose?")).toBe(
      true
    );
    expect(url).toContain("subject=Sync%20%E2%80%94%20proposed%20time");
  });

  it("prefills recipients when emails are provided", () => {
    const to = "ada@x.com,ben@y.com";
    expect(mailtoLink(email, to).startsWith("mailto:ada@x.com,ben@y.com?")).toBe(
      true
    );
    expect(gmailLink(email, to)).toContain("to=ada%40x.com%2Cben%40y.com");
    expect(outlookLink(email, to)).toContain("to=ada%40x.com%2Cben%40y.com");
  });
});

describe("generateEmail languages", () => {
  const meta = {
    title: "Sync",
    organizerName: "Kyra",
    organizerTz: "America/Los_Angeles",
  } as unknown as import("./types").PollMeta;
  const start = Date.UTC(2026, 9, 14, 16, 0);
  const sessions = [
    { startMs: start, endMs: start + 3600_000, slotCount: 2, count: 1, freeIds: ["k"], missing: [], blockId: 0 },
  ];
  const participants = [
    { id: "k", codename: "Kyra", tz: "America/Los_Angeles", ownerUid: "u", selectedSlots: [], updatedAt: 0 },
  ];
  const base = { meta, meetingName: "Sync", durationMin: 60, sessionsPerWeek: 1, type: "team" as const, sessions, participants };

  it("puts the poll's meeting link where the blank was, in both languages", async () => {
    const { generateEmail } = await import("./email");
    const linked = { ...base, meta: { ...meta, meetingLink: "https://zoom.us/j/42" } };
    expect(generateEmail({ ...base, lang: "en" }).body).not.toContain("[add");
    expect(generateEmail({ ...linked, lang: "en" }).body).toContain("Meeting link: https://zoom.us/j/42");
    expect(generateEmail({ ...linked, lang: "zh" }).body).toContain("会议链接：https://zoom.us/j/42");
    expect(generateEmail({ ...linked, type: "study", lang: "en" }).body).toContain("Location / link: https://zoom.us/j/42");
  });

  it("writes a Chinese email with Chinese dates", async () => {
    const { generateEmail } = await import("./email");
    const e = generateEmail({ ...base, lang: "zh" });
    expect(e.subject).toBe("Sync：时间已确定");
    expect(e.body).toContain("大家好，");
    expect(e.body).toContain("时间：10月14日 周三 · 9:00 – 10:00");
  });

  it("keeps English dates in an English email", async () => {
    const { generateEmail } = await import("./email");
    const e = generateEmail({ ...base, lang: "en" });
    expect(e.body).toContain("Hi all,");
    expect(e.body).toContain("Time: Wed, Oct 14 · 9:00 AM – 10:00 AM");
  });
});

describe("Chinese one-on-one email tone", () => {
  it("stays polite and neutral in both directions", async () => {
    const { generateEmail } = await import("./email");
    const start = Date.UTC(2026, 9, 14, 16, 0);
    const e = generateEmail({
      meta: { title: "Meeting", organizerName: "老王", organizerTz: "America/Los_Angeles" } as unknown as import("./types").PollMeta,
      meetingName: "Meeting",
      durationMin: 30,
      sessionsPerWeek: 1,
      type: "one_on_one",
      sessions: [{ startMs: start, endMs: start + 1800_000, slotCount: 1, count: 1, freeIds: [], missing: [], blockId: 0 }],
      participants: [],
      lang: "zh",
    });
    expect(e.body.startsWith("您好，")).toBe(true);
    expect(e.body).not.toContain("我们俩");
    expect(e.body).not.toContain("聊聊");
    expect(e.body.trimEnd().endsWith("谢谢！\n老王")).toBe(true);
  });
});

describe("generateEmail options", () => {
  const meta = {
    title: "Sync",
    organizerName: "Kyra",
    organizerTz: "America/Los_Angeles",
    dateMode: "weekly",
    granularityMin: 30,
  } as unknown as import("./types").PollMeta;
  const start = Date.UTC(2026, 9, 14, 16, 0);
  const s = (ms: number) => ({ startMs: ms, endMs: ms + 3600_000, slotCount: 2, count: 1, freeIds: ["k"], missing: [], blockId: 0 });
  const sessions = [s(start), s(start + 86_400_000), s(start + 2 * 86_400_000)];
  const participants = [
    { id: "k", codename: "Kyra", tz: "America/Los_Angeles", ownerUid: "u", selectedSlots: [], updatedAt: 0 },
  ];
  const base = { meta, meetingName: "Sync", durationMin: 60, sessionsPerWeek: 1, type: "team" as const, sessions, participants, options: true };

  it("uses a choice subject for both starter languages and keeps custom subjects", async () => {
    const { generateEmail, starterTemplate } = await import("./email");
    const template = { id: "sample", name: "Lab", en: starterTemplate("en"), zh: starterTemplate("zh") };
    expect(generateEmail({ ...base, template, lang: "en" }).subject).toBe("Sync — choose a time");
    expect(generateEmail({ ...base, template, lang: "zh" }).subject).toBe("Sync：请选择时间");
    template.en.subject = "Pick a slot for {meeting}";
    expect(generateEmail({ ...base, template, lang: "en" }).subject).toBe("Pick a slot for Sync");
  });

  it("labels options after Z without punctuation", async () => {
    const { generateEmail } = await import("./email");
    const options = Array.from({ length: 28 }, (_, i) => s(start + i * 86400000));
    const body = generateEmail({ ...base, meta: { ...meta, dateMode: "specific" }, sessions: options, lang: "en" }).body;
    expect(body).toContain("Option Z:");
    expect(body).toContain("Option AA:");
    expect(body).toContain("Option AB:");
  });

  it("does not describe multiple one-off meetings as a weekly series", async () => {
    const { generateEmail } = await import("./email");
    const input = { ...base, options: false, meta: { ...meta, dateMode: "specific" as const } };
    expect(generateEmail({ ...input, lang: "en" }).body).not.toContain("a week");
    expect(generateEmail({ ...input, lang: "zh" }).body).not.toContain("每周");
  });

  it("mentions DST only when a listed session actually shifts before the series ends", async () => {
    const { generateEmail } = await import("./email");
    const body = (repeatEnd: import("./types").RepeatEnd) => generateEmail({
      ...base, options: false, sessions: [s(start)], lang: "en", meta: { ...meta, repeatEnd },
      participants: [{ ...participants[0], tz: "Asia/Shanghai" }],
    }).body;
    expect(body({ count: 1 })).not.toContain("daylight-saving");
    expect(body({ count: 3 })).not.toContain("daylight-saving");
    expect(body({ until: "2026-11-03" })).not.toContain("daylight-saving");
    expect(body({ until: "2026-11-04" })).toContain("daylight-saving");
    expect(body({ count: 4 })).toContain("America/Los_Angeles");
  });

  it("lists times as choices, not as several meetings", async () => {
    const { generateEmail } = await import("./email");
    const en = generateEmail({ ...base, lang: "en" });
    expect(en.subject).toBe("Sync — time options (Team meeting)");
    expect(en.body).toContain("All 3 times below work for everyone");
    expect(en.body).toContain("Option A:");
    expect(en.body).toContain("Option C:");
    expect(en.body).toContain("We'll meet once a week, 60 min each time.");
    expect(en.body).toContain("Option A: Wednesdays · 9:00 AM – 10:00 AM PDT");
    expect(en.body).toContain("Starting the week of Oct 12.");
    expect(en.body).not.toContain("Oct 14");
    expect(en.body).not.toContain("Session 1");
    const zh = generateEmail({ ...base, lang: "zh" });
    expect(zh.body).toContain("以下 3 个时间所有人都可以");
    expect(zh.body).toContain("选项 A：");
    expect(zh.body).toContain("我们每周开一次会，每次 60 分钟。");
    expect(zh.body).toContain("选项 A：每周三 · 9:00 – 10:00 PDT");
    expect(zh.body).toContain("从 10月12日 那周开始。");
    expect(zh.body).not.toContain("10月14日");
    expect(zh.body).not.toContain("第 1 次");
  });

  it("sends back-to-back start times as one window", async () => {
    const { generateEmail } = await import("./email");
    // 9:00, 9:30, 10:00 and 10:30 AM PDT starts, each 1 hr: any hour from 9 to 11:30.
    const run = [0, 1, 2, 3].map((i) => s(start + i * 1800_000));
    const en = generateEmail({ ...base, meta: { ...meta, dateMode: "specific" }, sessions: [...run, s(start + 86_400_000)], lang: "en" });
    expect(en.body).toContain("All 2 times below work for everyone");
    expect(en.body).toContain("Option A: Wed, Oct 14 · 9:00 AM – 11:30 AM PDT (any 60 min in this window)");
    expect(en.body).toContain("Option B: Thu, Oct 15 · 9:00 AM – 10:00 AM PDT");
    expect(en.body).not.toContain("Option C:");
    const zh = generateEmail({ ...base, meta: { ...meta, dateMode: "specific" }, sessions: run, lang: "zh" });
    expect(zh.body).toContain("以下时间段所有人都可以");
    expect(zh.body).toContain("（这段时间内任选 60 分钟）");
  });

  it("offers only the starts that were picked", async () => {
    const { generateEmail } = await import("./email");
    // 9:00 and 10:00, with 9:30 left out.
    const zh = generateEmail({ ...base, meta: { ...meta, dateMode: "specific" }, sessions: [s(start), s(start + 3600_000)], lang: "zh" });
    expect(zh.body).toContain("以下 2 个时间所有人都可以");
    expect(zh.body).toContain("9:00 – 10:00 PDT");
    expect(zh.body).toContain("10:00 – 11:00 PDT");
    expect(zh.body).not.toContain("任选");
  });
});

describe("weekly emails show weekdays, not dates", () => {
  it("formats a confirmed weekly time with the weekday and start week", async () => {
    const { generateEmail } = await import("./email");
    const meta = { title: "Sync", organizerName: "Kyra", organizerTz: "America/Los_Angeles", dateMode: "weekly" } as unknown as import("./types").PollMeta;
    const start = Date.UTC(2026, 9, 14, 16, 0);
    const sessions = [{ startMs: start, endMs: start + 3600_000, slotCount: 2, count: 2, freeIds: ["k", "m"], missing: [], blockId: 0 }];
    const participants = [
      { id: "k", codename: "Kyra", tz: "America/Los_Angeles", ownerUid: "u", selectedSlots: [], updatedAt: 0 },
      { id: "m", codename: "Mei", tz: "Asia/Shanghai", ownerUid: "v", selectedSlots: [], updatedAt: 0 },
    ];
    const zh = generateEmail({ meta, meetingName: "Sync", durationMin: 60, sessionsPerWeek: 1, type: "team", sessions, participants, lang: "zh" });
    expect(zh.body).toContain("Mei — 每周四 · 0:00 – 1:00");
    expect(zh.body).toContain("从 10月12日 那周开始。");
    expect(zh.body).not.toContain("10月14日");
    // LA leaves daylight time in November, Shanghai doesn't.
    expect(zh.body).toContain("夏令时切换后");
  });
});

describe("custom email templates", () => {
  const values = {
    meeting: "Lab meeting",
    times: "  Time: Wed 9–10",
    duration: "60 min",
    frequency: "",
    start: "",
    organizer: "Kyra",
    link: "https://zoom.us/j/1",
  };

  it("fills English and Chinese placeholders and leaves unknown ones", async () => {
    const { fillTemplate } = await import("./email");
    expect(fillTemplate("{meeting} / {会议} / {Meeting} / {room}", values)).toBe("Lab meeting / Lab meeting / Lab meeting / {room}");
  });

  it("collapses lines left empty by an empty value", async () => {
    const { fillTemplate } = await import("./email");
    expect(fillTemplate("Hi\n\n{times}\n\n{start}\n\nBye {organizer}", values)).toBe("Hi\n\n  Time: Wed 9–10\n\nBye Kyra");
  });

  it("uses the template instead of the built-in text, and the options version for options", async () => {
    const { generateEmail } = await import("./email");
    const meta = { title: "Lab", organizerName: "Kyra", organizerTz: "America/Los_Angeles", dateMode: "specific" } as unknown as import("./types").PollMeta;
    const start = Date.UTC(2026, 9, 14, 16, 0);
    const s = (ms: number) => ({ startMs: ms, endMs: ms + 3600_000, slotCount: 2, count: 1, freeIds: ["k"], missing: [], blockId: 0 });
    const participants = [{ id: "k", codename: "Kyra", tz: "America/Los_Angeles", ownerUid: "u", selectedSlots: [], updatedAt: 0 }];
    const en = { subject: "{meeting}\nconfirmed", body: "Hello lab,\n{times}\n— {organizer}", optionsBody: "" };
    const empty = { subject: "", body: "", optionsBody: "" };
    const template = { id: "t1", name: "Lab", en, zh: empty };
    const base = { meta, meetingName: "Lab meeting", durationMin: 60, sessionsPerWeek: 1, type: "team" as const, participants, template, lang: "en" as const };
    const one = generateEmail({ ...base, sessions: [s(start)] });
    expect(one.subject).toBe("Lab meeting confirmed");
    expect(one.body).toContain("Hello lab,\n  Time: Wed, Oct 14 · 9:00 AM – 10:00 AM PDT");
    expect(one.body.endsWith("— Kyra")).toBe(true);
    // No options version written: the same body, with the times listed as options.
    const opts = generateEmail({ ...base, sessions: [s(start), s(start + 86_400_000)], options: true });
    expect(opts.body).toContain("Option B:");
    const own = generateEmail({ ...base, sessions: [s(start), s(start + 86_400_000)], options: true, template: { ...template, en: { ...en, optionsBody: "Pick one:\n{times}" } } });
    expect(own.body.startsWith("Pick one:\n  Option A:")).toBe(true);
  });
});

describe("built-in categories as templates", () => {
  it("fill in to the same email the app writes for one time", async () => {
    const { builtinTemplate, generateEmail } = await import("./email");
    const meta = { title: "Sync", organizerName: "Kyra", organizerTz: "America/Los_Angeles", dateMode: "specific" } as unknown as import("./types").PollMeta;
    const start = Date.UTC(2026, 9, 14, 16, 0);
    const sessions = [{ startMs: start, endMs: start + 3600_000, slotCount: 2, count: 1, freeIds: ["k"], missing: [], blockId: 0 }];
    const participants = [{ id: "k", codename: "Kyra", tz: "America/Los_Angeles", ownerUid: "u", selectedSlots: [], updatedAt: 0 }];
    for (const lang of ["en", "zh"] as const) {
      for (const type of ["team", "one_on_one", "study", "interview"] as const) {
        const base = { meta, meetingName: "Sync", durationMin: 60, sessionsPerWeek: 1, type, sessions, participants, lang };
        const builtIn = generateEmail(base);
        const asTemplate = generateEmail({ ...base, template: { id: "x", name: "", en: builtinTemplate(type, "en"), zh: builtinTemplate(type, "zh") } });
        expect(asTemplate).toEqual(builtIn);
      }
    }
  });
});

describe("English and Chinese versions of a template", () => {
  const meta = { title: "Lab", organizerName: "Kyra", organizerTz: "America/Los_Angeles", dateMode: "specific" } as unknown as import("./types").PollMeta;
  const start = Date.UTC(2026, 9, 14, 16, 0);
  const sessions = [{ startMs: start, endMs: start + 3600_000, slotCount: 2, count: 1, freeIds: ["k"], missing: [], blockId: 0 }];
  const participants = [{ id: "k", codename: "Kyra", tz: "America/Los_Angeles", ownerUid: "u", selectedSlots: [], updatedAt: 0 }];
  const base = { meta, meetingName: "Lab", durationMin: 60, sessionsPerWeek: 1, type: "team" as const, sessions, participants };
  const empty = { subject: "", body: "", optionsBody: "" };
  const en = { subject: "EN {meeting}", body: "English body", optionsBody: "" };
  const zh = { subject: "中 {会议}", body: "中文正文", optionsBody: "" };

  it("uses the version in the email's language", async () => {
    const { generateEmail } = await import("./email");
    const template = { id: "t", name: "Lab", en, zh };
    expect(generateEmail({ ...base, template, lang: "en" }).body).toBe("English body");
    expect(generateEmail({ ...base, template, lang: "zh" }).body).toBe("中文正文");
  });

  it("falls back to the other version for the user's own category", async () => {
    const { generateEmail, templateTextFor } = await import("./email");
    const template = { id: "t", name: "Lab", en: empty, zh };
    expect(generateEmail({ ...base, template, lang: "en" }).body).toBe("中文正文");
    expect(templateTextFor(template, "en")?.lang).toBe("zh");
  });

  it("keeps the built-in wording for an edited built-in category's unedited version", async () => {
    const { generateEmail } = await import("./email");
    const template = { id: "b", builtin: "team" as const, name: "", en: empty, zh };
    expect(generateEmail({ ...base, template, lang: "zh" }).body).toBe("中文正文");
    expect(generateEmail({ ...base, template, lang: "en" })).toEqual(generateEmail({ ...base, lang: "en" }));
  });
});
