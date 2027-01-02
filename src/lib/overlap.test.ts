import { describe, expect, it } from "vitest";
import { computeSchedule, eachChoice, type EngineParticipant } from "./overlap";

const G = 30; // granularity minutes
const S = G * 60_000; // one slot in ms

/** Build `n` contiguous slot starts beginning at `base`. */
function day(base: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => base + i * S);
}

function run(
  slots: number[],
  participants: EngineParticipant[],
  durationMin: number,
  sessionsPerWeek = 1
) {
  return computeSchedule({
    slots,
    granularityMin: G,
    participants,
    durationMin,
    sessionsPerWeek,
  });
}

describe("computeSchedule", () => {
  it("ranks actual first-week hours but returns the matching poll slots", () => {
    // After New York moves clocks forward, 9 AM UTC becomes 8 AM UTC.
    const slots = [Date.UTC(2027, 0, 4, 9), Date.UTC(2027, 0, 4, 10)];
    const firstWeekStarts = new Map(slots.map(ms => [ms, ms + 10 * 7 * 86400000 - 3600000]));
    const input = { slots, organizerTz: "America/New_York", durationMin: 30, granularityMin: G, sessionsPerWeek: 1,
      participants: [{ id: "a", selectedSlots: slots, tz: "UTC" }] };
    expect(computeSchedule(input).sessions[0].startMs).toBe(slots[0]);
    expect(computeSchedule({ ...input, firstWeekStarts }).sessions[0].startMs).toBe(slots[1]);
  });

  it("does not select two starts that collapse onto the same hour after moving a week", () => {
    const slots = [Date.UTC(2027, 2, 7, 7), Date.UTC(2027, 2, 7, 8)];
    const firstWeekStarts = new Map(slots.map(ms => [ms, Date.UTC(2027, 2, 14, 7)]));
    const result = computeSchedule({ slots, firstWeekStarts, organizerTz: "America/New_York",
      durationMin: 30, granularityMin: G, sessionsPerWeek: 2, participants: [{ id: "a", selectedSlots: slots }] });
    expect(result.sessions).toHaveLength(1);
  });

  it("spreads a continuous run across two organizer dates and keeps partial plans conflict-free", () => {
    const slots = day(Date.UTC(2027, 0, 4, 17, 30), 5); // 23:00 in Kolkata
    const input = {
      slots, organizerTz: "Asia/Kolkata", granularityMin: G, durationMin: 60, sessionsPerWeek: 2,
      participants: [{ id: "a", selectedSlots: slots }],
    };
    expect(new Set(computeSchedule(input).sessions.map(s => s.blockId)).size).toBe(2);
    const result = computeSchedule({
      ...input, participants: [{ id: "a", selectedSlots: slots.slice(1, 4) }, { id: "b", selectedSlots: [] }],
    });
    expect(result.suggestions.find(s => s.kind === "better_days")?.sessions).toHaveLength(1);
  });

  it("does not offer a longer split or label two sessions on the same date as separate days", () => {
    const slots = [...day(0, 2), ...day(5 * S, 2)];
    const input = { slots, participants: [{ id: "a", selectedSlots: slots }], granularityMin: G, sessionsPerWeek: 1 };
    const sameDay = computeSchedule({ ...input, durationMin: 120, organizerTz: "UTC" });
    expect(sameDay.suggestions.some(s => s.kind === "split")).toBe(false);
    const ninety = computeSchedule({ ...input, durationMin: 90 });
    expect(ninety.suggestions.some(s => s.kind === "split")).toBe(false);
  });

  it("checks all touched slots without rounding up the confirmed meeting length", () => {
    const slots = day(0, 3);
    const result = run(slots, [{ id: "a", selectedSlots: slots.slice(1) }], 45);
    expect(result.sessions[0]).toMatchObject({ startMs: S, endMs: S + 45 * 60000, slotCount: 2 });
  });

  it("can complete a partial schedule by using if-needed times", () => {
    const slots = day(0, 4);
    const people = [
      { id: "a", selectedSlots: slots },
      { id: "b", selectedSlots: slots.slice(0, 2), maybeSlots: slots.slice(2) },
    ];
    const result = run(slots, people, 60, 2);
    expect(result.sessions).toHaveLength(1);
    const extra = result.suggestions.find(s => s.kind === "if_needed");
    expect(extra?.sessions?.map(s => s.startMs)).toEqual([0, 2 * S]);
    expect(extra?.stretched).toEqual(["b"]);
    expect(run(slots, people, 60, 1).suggestions).toEqual([]);
  });

  it("keeps the common meeting in a plan that needs one optional absence", () => {
    const slots = day(0, 4);
    const people = [{ id: "a", selectedSlots: slots }, { id: "b", selectedSlots: slots.slice(0, 2) }];
    const result = run(slots, people, 60, 2);
    const alternative = result.suggestions.find(s => s.kind === "exclude");
    expect(alternative?.sessions?.map(s => s.count)).toEqual([2, 1]);
    expect(alternative?.excluded).toEqual(["b"]);
  });

  it("offers a shorter length that actually meets the requested frequency", () => {
    const slots = day(0, 4);
    const result = run(slots, [{ id: "a", selectedSlots: slots }], 90, 2);
    expect(result.suggestions.find(s => s.kind === "shorten")?.sessions?.map(s => s.slotCount)).toEqual([2, 2]);
  });

  it("prefers two adjacent meetings over one more comfortable middle window", () => {
    const slots = day(Date.UTC(2027, 0, 4, 8, 30), 4);
    const people = ["a", "b"].map(id => ({ id, tz: "UTC", selectedSlots: slots }));
    const result = run(slots, people, 60, 2);
    expect(result.sessions.map(s => s.startMs)).toEqual([slots[0], slots[2]]);
    expect(result.suggestions).toEqual([]);
  });

  it("finds a full-overlap window when one exists", () => {
    const slots = day(0, 4); // 0,1,2,3 (×S)
    const res = run(
      slots,
      [
        { id: "a", selectedSlots: [0, S, 2 * S] },
        { id: "b", selectedSlots: [S, 2 * S, 3 * S] },
      ],
      60 // k = 2
    );
    expect(res.kind).toBe("ok");
    expect(res.sessions).toHaveLength(1);
    const s = res.sessions[0];
    expect(s.startMs).toBe(S);
    expect(s.endMs).toBe(3 * S);
    expect(s.count).toBe(2);
    expect(s.missing).toHaveLength(0);
  });

  it("suggests shortening when the full duration doesn't fit", () => {
    const slots = day(0, 3);
    const res = run(
      slots,
      [
        { id: "a", selectedSlots: [0, S] },
        { id: "b", selectedSlots: [S, 2 * S] },
      ],
      60 // k = 2, but only slot S overlaps
    );
    expect(res.kind).toBe("none");
    const shorten = res.suggestions.find((x) => x.kind === "shorten");
    expect(shorten).toBeTruthy();
    expect(shorten!.sessions?.[0].startMs).toBe(S);
    expect(shorten!.sessions?.[0].slotCount).toBe(1);
  });

  it("suggests splitting across days when overlap only fits in short blocks", () => {
    const base2 = 50 * S; // far away → separate day/block
    const slots = [...day(0, 3), ...day(base2, 3)];
    const res = run(
      slots,
      [
        { id: "a", selectedSlots: [0, base2] },
        { id: "b", selectedSlots: [0, base2] },
      ],
      60 // k = 2; only single-slot overlaps, but on two different days
    );
    expect(res.kind).toBe("none");
    const split = res.suggestions.find((x) => x.kind === "split");
    expect(split).toBeTruthy();
    expect(split!.sessions).toHaveLength(2);
    // Two different days (blocks).
    expect(new Set(split!.sessions!.map((s) => s.blockId)).size).toBe(2);
  });

  it("suggests excluding one person when that unlocks the full window", () => {
    const slots = day(0, 4);
    const res = run(
      slots,
      [
        { id: "a", selectedSlots: [0, S, 2 * S, 3 * S] },
        { id: "b", selectedSlots: [0, S, 2 * S, 3 * S] },
        { id: "c", selectedSlots: [0] }, // only free in the first slot
      ],
      60 // k = 2
    );
    expect(res.kind).toBe("none");
    const excl = res.suggestions.find((x) => x.kind === "exclude");
    expect(excl).toBeTruthy();
    expect(excl!.excluded).toEqual(["c"]);
    expect(excl!.sessions?.[0].count).toBe(2);
  });

  it("selects multiple sessions on distinct days when requested", () => {
    const base2 = 50 * S;
    const slots = [...day(0, 4), ...day(base2, 4)];
    const everyone = [0, S, 2 * S, 3 * S, base2, base2 + S, base2 + 2 * S, base2 + 3 * S];
    const res = run(
      slots,
      [
        { id: "a", selectedSlots: everyone },
        { id: "b", selectedSlots: everyone },
      ],
      60, // k = 2
      2 // two sessions per week
    );
    expect(res.kind).toBe("ok");
    expect(res.sessions).toHaveLength(2);
    expect(new Set(res.sessions.map((s) => s.blockId)).size).toBe(2);
  });

  it("reports no responses gracefully", () => {
    const res = run(day(0, 4), [], 60);
    expect(res.kind).toBe("none");
    expect(res.total).toBe(0);
    expect(res.suggestions[0].kind).toBe("insufficient");
  });

  it("does not treat non-contiguous slots as one window", () => {
    // Two slots that are adjacent in the array but far apart in time.
    const slots = [0, 100 * S];
    const res = run(
      slots,
      [
        { id: "a", selectedSlots: [0, 100 * S] },
        { id: "b", selectedSlots: [0, 100 * S] },
      ],
      60 // k = 2 — must NOT span the gap
    );
    expect(res.kind).toBe("none");
  });
});

describe("cross-timezone preferences", () => {
  // Two 1-hour options on Wed Oct 14 2026, both with everyone free:
  // 9 AM Los Angeles (= 12 AM Shanghai) and 5 PM Los Angeles (= 8 AM Shanghai).
  const morningLA = day(Date.UTC(2026, 9, 14, 16, 0), 2);
  const eveningLA = day(Date.UTC(2026, 9, 15, 0, 0), 2);
  const slots = [...morningLA, ...eveningLA];

  it("breaks a tie in favor of hours that aren't at night for anyone", () => {
    const res = run(
      slots,
      [
        { id: "kyra", selectedSlots: slots, tz: "America/Los_Angeles" },
        { id: "mei", selectedSlots: slots, tz: "Asia/Shanghai" },
      ],
      60
    );
    expect(res.kind).toBe("ok");
    // 9 AM LA is midnight for Mei, so the 5 PM LA option wins despite being later.
    expect(res.sessions[0].startMs).toBe(eveningLA[0]);
  });

  it("suggests a time that works if someone uses their 'if needed' times", () => {
    const res = run(
      slots,
      [
        { id: "kyra", selectedSlots: morningLA, tz: "America/Los_Angeles" },
        { id: "mei", selectedSlots: [], maybeSlots: morningLA, tz: "Asia/Shanghai" },
      ],
      60
    );
    expect(res.kind).toBe("none");
    const s = res.suggestions.find((x) => x.kind === "if_needed");
    expect(s?.sessions?.[0].startMs).toBe(morningLA[0]);
    expect(s?.stretched).toEqual(["mei"]);
  });
});

describe("required participants", () => {
  const slots = day(0, 4);
  const people: EngineParticipant[] = [
    { id: "boss", selectedSlots: [slots[2], slots[3]] },
    { id: "a", selectedSlots: [slots[0], slots[1]] },
    { id: "b", selectedSlots: [slots[0], slots[1], slots[2], slots[3]] },
  ];

  it("suggests the best time that includes everyone required", () => {
    const res = computeSchedule({
      slots,
      granularityMin: G,
      participants: people,
      durationMin: 60,
      sessionsPerWeek: 1,
      required: ["boss"],
    });
    expect(res.kind).toBe("none");
    const s = res.suggestions.find((x) => x.kind === "required");
    expect(s?.sessions?.[0].startMs).toBe(slots[2]);
    expect(s?.sessions?.[0].freeIds).toContain("boss");
  });

  it("never suggests leaving out a required person", () => {
    const res = computeSchedule({
      slots,
      granularityMin: G,
      participants: people,
      durationMin: 60,
      sessionsPerWeek: 1,
      required: ["boss"],
    });
    for (const s of res.suggestions) {
      expect(s.excluded ?? []).not.toContain("boss");
      for (const w of s.sessions ?? []) {
        if (s.kind !== "shorten" && s.kind !== "split") expect(w.freeIds).toContain("boss");
      }
    }
  });
});

describe("eachChoice", () => {
  it("offers the closest times one by one, best attended first", () => {
    const slots = [...day(0, 2), ...day(48 * S, 2), ...day(96 * S, 2)];
    const result = run(slots, [
      { id: "a", selectedSlots: slots.slice(0, 2) },
      { id: "b", selectedSlots: slots.slice(2, 4) },
      { id: "c", selectedSlots: slots.slice(2, 6) },
      { id: "d", selectedSlots: [] },
    ], 60);
    const closest = result.suggestions.find((s) => s.kind === "better_days")!;
    expect(closest.sessions).toHaveLength(3);
    const choices = eachChoice(result.suggestions).filter((s) => s.kind === "better_days");
    expect(choices.map((s) => s.sessions!.length)).toEqual([1, 1, 1]);
    expect(choices[0].sessions![0]).toMatchObject({ startMs: slots[2], count: 2 });
  });
  it("keeps a plan of several meetings together", () => {
    const slots = [...day(0, 1), ...day(48 * S, 1)];
    const split = run(slots, [{ id: "a", selectedSlots: slots }], 60).suggestions;
    expect(split.find((s) => s.kind === "split")?.sessions).toHaveLength(2);
    expect(eachChoice(split)).toEqual(split);
  });
});
