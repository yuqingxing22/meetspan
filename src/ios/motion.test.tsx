import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withLang } from "../lib/i18n";
import { keepPoll } from "../lib/offlineCopy";
import type { Participant, PollMeta } from "../lib/types";
import { Opening } from "./Saved";
import { BOUNCE, play, SPRING } from "./spring";
import { depthOf, isRoot, screenOf } from "./stack";
import SwipeRow from "./SwipeRow";

vi.mock("../firebase", () => ({
  isFirebaseConfigured: false,
  currentUid: () => null,
  authReady: Promise.resolve(null),
}));

// Copies are only kept in the app.
vi.mock("../lib/native", async (original) => ({ ...(await original<typeof import("../lib/native")>()), isNative: true }));

const html = (node: JSX.Element) => withLang("zh", () => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>));

describe("the stack of screens", () => {
  it("takes the parts of a page that look like screens for screens of their own", () => {
    expect(screenOf("/settings?tab=appearance")).toBe("/settings?appearance");
    expect(screenOf("/contacts?group=g1")).toBe("/contacts?g1");
    expect(screenOf("/o/abc?view=times")).toBe("/o/abc?times");
  });
  it("leaves alone what only changes something on the same screen", () => {
    expect(screenOf("/settings?tab=tour")).toBe("/settings");
    expect(screenOf("/contacts?tab=friends")).toBe("/contacts");
    expect(screenOf("/contacts?requests=1")).toBe("/contacts");
    expect(screenOf("/o/abc?section=people")).toBe("/o/abc");
    expect(screenOf("/")).toBe("/");
  });
  it("knows how deep a screen lies, which decides the way it slides", () => {
    for (const tab of ["/", "/contacts", "/notifications", "/settings"]) {
      expect(isRoot(tab)).toBe(true);
      expect(depthOf(tab)).toBe(0);
    }
    expect(depthOf("/settings?appearance")).toBe(1);
    expect(depthOf("/o/abc")).toBe(1);
    expect(depthOf("/o/abc?times")).toBe(2);
  });
});

describe("springs", () => {
  it("has a curve every system can play, and is over at once where nothing can", () => {
    for (const curve of [SPRING, BOUNCE]) expect(curve).toMatch(/^(linear|cubic-bezier)\(/);
    expect(play({} as Element, [], {})).toBeUndefined();
    expect(play(null, [], {})).toBeUndefined();
  });
});

describe("a row that can be swiped or held", () => {
  it("keeps its hidden actions away from the keyboard and VoiceOver", () => {
    const nothing = () => {};
    const out = html(
      <SwipeRow id="p1" open={{ label: "打开", icon: "calendar", onSelect: nothing }}
        actions={[{ label: "分享", icon: "share", onSelect: nothing }, { label: "删除", icon: "trash", danger: true, onSelect: nothing }]}>
        <a href="#/o/p1">组会</a>
      </SwipeRow>,
    );
    expect(out).toContain('data-row="p1"');
    expect(out).toMatch(/slip-actions" aria-hidden="true"/);
    expect(out.match(/tabindex="-1"/g)).toHaveLength(2);
    expect(out).not.toContain("<dialog");
  });
});

describe("a poll that is still loading", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
      key: (i: number) => [...kept.keys()][i] ?? null,
      get length() { return kept.size; },
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  const meta = { title: "新学期讨论", status: "open", organizerTz: "Asia/Shanghai", dateMode: "specific", granularityMin: 30, slots: [], dates: ["2027-01-05"], weekdays: [],
    dailyWindow: { startHour: 9, endHour: 12 } } as unknown as PollMeta;
  it("already shows its name when this phone has seen it before", () => {
    keepPoll("abc", "u1", meta, [] as Participant[]);
    const out = html(<Opening pollId="abc" uid="u1" />);
    expect(out).toContain("新学期讨论");
    expect(out).toContain('role="status"');
  });
  it("shows nobody else's, and still has a way back", () => {
    keepPoll("abc", "u1", meta, [] as Participant[]);
    const out = html(<Opening pollId="abc" uid="u2" />);
    expect(out).not.toContain("新学期讨论");
    expect(out).toContain("返回");
  });
});
