import { DateTime } from "luxon";
import { selectWindows } from "./selectWindows";
import { windowPenalty } from "./comfort";
import { t } from "./i18n";

/**
 * Pure scheduling engine. Given the poll's absolute slots and each
 * participant's selected slots, find meeting windows that satisfy the
 * requested duration — and when none exist, explain why and offer concrete
 * alternatives (shorten, split across days, exclude someone, better days).
 *
 * Coverage is on the absolute timeline. The organizer’s local date controls
 * how sessions are spread out, including when a poll spans midnight.
 */

export interface EngineParticipant {
  id: string;
  selectedSlots: number[];
  /** Slots marked "if needed": usable only when nothing works otherwise. */
  maybeSlots?: number[];
  /** Their timezone, used to prefer times that aren't at night for anyone. */
  tz?: string;
}

export interface ComputeInput {
  slots: number[];
  granularityMin: number;
  participants: EngineParticipant[];
  durationMin: number;
  sessionsPerWeek: number;
  organizerTz?: string;
  /** Moved recurring starts. Availability and saved selections still use the original slots. */
  firstWeekStarts?: ReadonlyMap<number, number>;
  /** Participant ids who must be free in every suggested time. */
  required?: string[];
}

export interface Session {
  startMs: number;
  endMs: number;
  slotCount: number;
  /** How many participants are free for the WHOLE window. */
  count: number;
  freeIds: string[];
  /** Can attend using at least one "if needed" slot. */
  flexibleIds?: string[];
  /** Participant ids not free for the whole window. */
  missing: string[];
  /** Organizer-local day, or a contiguous block when no zone is known. */
  blockId: number;
}

export type ResultKind = "ok" | "none";

export interface Suggestion {
  kind:
    | "if_needed"
    | "required"
    | "shorten"
    | "split"
    | "exclude"
    | "better_days"
    | "insufficient";
  title: string;
  detail: string;
  sessions?: Session[];
  excluded?: string[];
  /** People who'd be using their "if needed" times. */
  stretched?: string[];
}

export interface ComputeResult {
  kind: ResultKind;
  total: number;
  /** Slots required to cover the duration (k = ceil(D / granularity)). */
  requestedSlots: number;
  /** Chosen sessions when a full-overlap schedule was found. */
  sessions: Session[];
  suggestions: Suggestion[];
  /** Per-slot availability, for the heatmap / debugging. */
  stats: { ms: number; count: number; available: string[] }[];
}

const MS_PER_MIN = 60_000;

function intersectInto(a: Set<string>, b: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const x of a) if (b.has(x)) out.add(x);
  return out;
}

/** Per-slot availability sets, plus a local day id per slot. */
function buildSlotIndex(input: ComputeInput) {
  const { slots, granularityMin, participants } = input;
  const step = granularityMin * MS_PER_MIN;
  const memberships: Set<string>[] = slots.map(() => new Set<string>());
  const slotPos = new Map<number, number>();
  slots.forEach((ms, i) => slotPos.set(ms, i));
  for (const p of participants) {
    for (const ms of p.selectedSlots) {
      const i = slotPos.get(ms);
      if (i !== undefined) memberships[i].add(p.id);
    }
  }
  const blockId: number[] = new Array(slots.length);
  let block = 0;
  for (let i = 0; i < slots.length; i++) {
    if (input.organizerTz) {
      const dt = DateTime.fromMillis(slots[i], { zone: input.organizerTz });
      block = dt.year * 1000 + dt.ordinal;
    } else if (i > 0 && slots[i] - slots[i - 1] !== step) block++;
    blockId[i] = block;
  }
  return { step, memberships, blockId };
}

/** All contiguous windows of `k` slots whose whole-window coverage >= minCount. */
function windowsOfSize(
  input: ComputeInput,
  index: ReturnType<typeof buildSlotIndex>,
  allIds: string[],
  k: number,
  minCount: number
): Session[] {
  const { slots } = input;
  const { step, memberships, blockId } = index;
  const out: Session[] = [];
  for (let i = 0; i + k <= slots.length; i++) {
    let contiguous = true;
    for (let j = i; j < i + k - 1; j++) {
      if (slots[j + 1] - slots[j] !== step) {
        contiguous = false;
        break;
      }
    }
    if (!contiguous) continue;

    let free = new Set(memberships[i]);
    for (let j = i + 1; j < i + k && free.size >= minCount; j++) {
      free = intersectInto(free, memberships[j]);
    }
    if (free.size < minCount) continue;

    const freeIds = [...free];
    const missing = allIds.filter((id) => !free.has(id));
    out.push({
      startMs: slots[i],
      endMs: slots[i] + Math.min(k * step, input.durationMin * MS_PER_MIN),
      slotCount: k,
      count: free.size,
      freeIds,
      missing,
      blockId: blockId[i],
    });
  }
  return out;
}

export function computeSchedule(input: ComputeInput): ComputeResult {
  const { slots, granularityMin, participants, durationMin, sessionsPerWeek } =
    input;
  const total = participants.length;
  const F = Math.max(1, sessionsPerWeek);
  const k = Math.max(1, Math.ceil(durationMin / granularityMin));
  const index = buildSlotIndex(input);
  const allIds = participants.map((p) => p.id);
  const tzById = new Map(participants.map((p) => [p.id, p.tz]));
  // Only required ids that actually responded count.
  const required = (input.required ?? []).filter((id) => allIds.includes(id));
  const hasRequired = (s: Session) => required.every((id) => s.freeIds.includes(id));
  const moved = input.firstWeekStarts;
  function penalty(s: Session) {
    const start = moved?.get(s.startMs) ?? s.startMs;
    return windowPenalty(start, start + (s.endMs - s.startMs), s.freeIds.map(id => tzById.get(id)));
  }
  function selectSessions(windows: Session[], n: number, coverage = (s: Session) => s.count) {
    const rank = (s: Session) => ({ day: s.blockId, coverage: coverage(s), cost: penalty(s) });
    if (!moved) return selectWindows(windows, n, rank);
    // Moving a rolling week can reorder the dates. DST can even merge two starts.
    const actual = windows.map(source => {
      const startMs = moved.get(source.startMs) ?? source.startMs;
      return { source, startMs, endMs: startMs + (source.endMs - source.startMs) };
    }).sort((a, b) => a.startMs - b.startMs);
    return selectWindows(actual, n, w => rank(w.source)).map(w => w.source);
  }

  const stats = slots.map((ms, i) => ({
    ms,
    count: index.memberships[i].size,
    available: [...index.memberships[i]],
  }));

  const suggestions: Suggestion[] = [];

  if (total === 0) {
    return {
      kind: "none",
      total,
      requestedSlots: k,
      sessions: [],
      suggestions: [
        {
          kind: "insufficient",
          title: t("No responses yet"),
          detail: t("Wait for participants to submit their availability first."),
        },
      ],
      stats,
    };
  }

  // 1) Try full overlap at the requested duration.
  const fullWindows = windowsOfSize(input, index, allIds, k, total);
  const chosen = selectSessions(fullWindows, F);
  const result: ComputeResult = {
    kind: chosen.length ? "ok" : "none", total, requestedSlots: k, sessions: chosen, suggestions, stats,
  };
  if (chosen.length === F) return result;
  if (chosen.length) {
    suggestions.push({
      kind: "better_days",
      title: t("Only {n} of {total} sessions fit with everyone free", { n: chosen.length, total: F }),
      detail: t("There aren’t enough times when everyone is free. Try fewer meetings per week, a shorter meeting or one of the alternatives below."),
    });
  }

  // A partial schedule can still benefit from the same alternatives as an
  // empty one. Only present a fallback if it adds another meeting.
  if (participants.some((p) => p.maybeSlots?.length)) {
    const stretchedInput: ComputeInput = {
      ...input,
      participants: participants.map((p) => ({
        ...p,
        selectedSlots: [...p.selectedSlots, ...(p.maybeSlots ?? [])],
      })),
    };
    const sIndex = buildSlotIndex(stretchedInput);
    const sWindows = windowsOfSize(stretchedInput, sIndex, allIds, k, total);
    const fullyFree = new Set(fullWindows.map(w => w.startMs));
    const picked = selectSessions(sWindows, F, w => Number(fullyFree.has(w.startMs)));
    if (picked.length > chosen.length) {
      // Who relies on an "if needed" slot in the picked windows?
      const yes = new Map(participants.map((p) => [p.id, new Set(p.selectedSlots)]));
      const step = granularityMin * MS_PER_MIN;
      const stretched = participants
        .filter((p) =>
          picked.some((w) => {
            for (let t = w.startMs; t < w.endMs; t += step) if (!yes.get(p.id)!.has(t)) return true;
            return false;
          })
        )
        .map((p) => p.id);
      suggestions.push({
        kind: "if_needed",
        title: t("Everyone fits with “if needed” times"),
        detail: chosen.length
          ? t("Including backup times makes {n} meetings possible.", { n: picked.length })
          : t(
              stretched.length === 1
                ? "No {d}-min window has everyone fully free, but it works if one person uses times they marked “if needed”."
                : "No {d}-min window has everyone fully free, but it works if {n} people use times they marked “if needed”.",
              { d: durationMin, n: stretched.length }
            ),
        sessions: picked,
        stretched,
      });
    }
  }

  // Include all required people, letting optional people miss.
  if (required.length && required.length < total) {
    const withRequired = windowsOfSize(input, index, allIds, k, required.length).filter(hasRequired);
    const picked = selectSessions(withRequired, F);
    if (picked.length > chosen.length) {
      const best = Math.min(...picked.map((w) => w.count));
      suggestions.push({
        kind: "required",
        title: t("Works for everyone required"),
        detail: t(
          required.length === 1
            ? "The required person is free; {best} of {total} overall."
            : "All {n} required people are free; {best} of {total} overall.",
          { n: required.length, best, total }
        ),
        sessions: picked,
      });
    }
  }

  // Find the longest shorter meeting that improves the number of sessions.
  // A split must preserve the requested total duration and use distinct days.
  let shorter: Session[] = [];
  let split: Session[] = [];
  for (let size = Math.min(k - 1, slots.length); size >= 1; size--) {
    const windows = windowsOfSize(input, index, allIds, size, total);
    if (!windows.length) continue;
    if (shorter.length < F) {
      const candidate = selectSessions(windows, F);
      if (candidate.length > Math.max(chosen.length, shorter.length)) shorter = candidate;
    }
    const parts = durationMin / (size * granularityMin);
    if (F === 1 && Number.isInteger(parts) && parts >= 2 && parts <= windows.length) {
      const candidate = selectSessions(windows, parts);
      if (new Set(candidate.map(w => w.blockId)).size === parts) split = candidate;
    }
    if (shorter.length === F && (F > 1 || split.length)) break;
  }
  if (shorter.length) {
    const mins = shorter[0].slotCount * granularityMin;
    suggestions.push({
      kind: "shorten",
      title: t("Shorten to {m} min — everyone can make it", { m: mins }),
      detail: chosen.length
        ? t("Everyone can attend {n} meetings of {m} minutes each.", { n: shorter.length, m: mins })
        : t("No {d}-min window works for all {total}, but a {m}-min window does.", {
            d: durationMin, total, m: mins,
          }),
      sessions: shorter,
    });
  }
  if (split.length) {
    suggestions.push({
      kind: "split",
      title: t("Split into {n} shorter sessions across days", { n: split.length }),
      detail: t(
        "Instead of one {d}-min meeting, run {n} sessions of {m} min on different days — everyone is free for each.",
        { d: durationMin, n: split.length, m: durationMin / split.length }
      ),
      sessions: split,
    });
  }

  // Keep fully attended sessions available when one person cannot make
  // every meeting. Never suggest dropping someone marked required.
  if (total >= 2) {
    const near = windowsOfSize(input, index, allIds, k, total - 1);
    const optional = new Set(near.flatMap(w => w.missing).filter(id => !required.includes(id)));
    let best: Session[] = [];
    for (const id of optional) {
      const candidates = near.filter(w => !w.missing.length || w.missing[0] === id);
      const picked = selectSessions(candidates, F);
      if (picked.length > Math.max(chosen.length, best.length)) best = picked;
    }
    if (best.length) {
      suggestions.push({
        kind: "exclude",
        title: t("Works if one person steps out"),
        detail: t("Excluding one participant opens up the full-length window."),
        sessions: best,
        excluded: best.find(w => w.missing.length)!.missing,
      });
    }
  }
  if (chosen.length) return result;

  // The best partial windows on consecutive dates may overlap at midnight.
  const anyWindows = windowsOfSize(input, index, allIds, k, 1).filter(hasRequired);
  if (anyWindows.length) {
    const bestPerBlock = new Map<number, Session>();
    for (const w of anyWindows) {
      const cur = bestPerBlock.get(w.blockId);
      if (!cur || w.count > cur.count || (w.count === cur.count && penalty(w) < penalty(cur))) {
        bestPerBlock.set(w.blockId, w);
      }
    }
    const top = selectSessions([...bestPerBlock.values()], 3);
    suggestions.push({
      kind: "better_days",
      title: t("Best partial overlaps"),
      detail: t("The strongest {d}-min windows cover {counts} participants.", {
        d: durationMin,
        counts: top.map((s) => `${s.count}/${total}`).join(", "),
      }),
      sessions: top,
    });
  }

  if (suggestions.length === 0) {
    suggestions.push({
      kind: "insufficient",
      title: t("Not enough shared availability"),
      detail: t(
        "No window fits even a shortened meeting. Ask participants to add more available slots, or widen the candidate dates/hours."
      ),
    });
  }

  return result;
}

/**
 * Suggestions as a person picks them. The best partial times are alternatives
 * to each other, so each is a choice of its own (and the sentence about all of
 * them goes); every other suggestion is one plan, however many meetings it has.
 */
export function eachChoice(suggestions: Suggestion[]): Suggestion[] {
  return suggestions.flatMap((s) => s.kind !== "better_days" || !s.sessions || s.sessions.length < 2 ? [s]
    : [...s.sessions].sort((a, b) => b.count - a.count || a.startMs - b.startMs)
        .map((session) => ({ ...s, detail: "", sessions: [session] })));
}
