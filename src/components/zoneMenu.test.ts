import { describe, expect, it, vi } from "vitest";
import { canonicalTz, earlyCityMatches, tzInfo } from "../lib/slots";
import { setKeyboardHeight } from "../lib/nativeKeyboard";
import { positionZoneMenu, menuPosition, menuRevealDelta, zoneClock, zoneShortcuts } from "./zoneMenu";

describe("time zone shortcuts", () => {
  it("finds cities and bilingual aliases before the offset index is ready", () => {
    const ready = new Map([["Europe/London", tzInfo("Europe/London")]]);
    expect(earlyCityMatches("Auck", ready)[0].key).toBe("Pacific/Auckland");
    expect(earlyCityMatches("tok", ready)[0].key).toBe("Asia/Tokyo");
    expect(earlyCityMatches("北京", ready)[0].key).toBe("Asia/Shanghai");
    expect(earlyCityMatches("sao paulo", ready)[0].key).toBe("America/Sao_Paulo");
    expect(earlyCityMatches("London", ready)).toEqual([...ready.values()]);
    expect(earlyCityMatches("UTC+05:45", ready)).toEqual([]);
    expect(ready.size).toBe(1);
  });
  it("keeps the device first and preserves recent order without repeating common cities", () => {
    const { sections, seen } = zoneShortcuts("America/Los_Angeles", [
      "Europe/London", "America/Los_Angeles", "Pacific/Auckland", "Europe/London",
    ]);
    expect(sections[0].ids).toEqual(["America/Los_Angeles"]);
    expect(sections[1].ids).toEqual(["Europe/London", "Pacific/Auckland"]);
    expect(sections[2].ids).toContain("Asia/Tokyo");
    expect(sections.flatMap((s) => s.ids)).toHaveLength(seen.size);
  });

  it("counts legacy spellings as the same city, keeping the device's ID", () => {
    const { sections, seen } = zoneShortcuts("Asia/Calcutta", ["Asia/Kolkata", "Etc/UTC"]);
    expect(sections[0].ids).toEqual(["Asia/Calcutta"]);
    expect(sections[1].ids).toEqual(["Etc/UTC"]);
    expect(sections.flatMap((s) => s.ids.map(canonicalTz))).toEqual([...seen]);
  });
});

describe("time zone menu placement", () => {
  it.each(["none", "text"])("respects WebKit's scroll behavior after focus in %s mode", (mode) => {
    const scrollBy = vi.fn();
    const input = Object.assign(new EventTarget(), {
      inputMode: mode,
      closest: () => null,
      getBoundingClientRect: () => ({ top: 517, bottom: 563 }),
    }) as unknown as HTMLInputElement;
    const list = { classList: { toggle: vi.fn() }, style: {} } as unknown as HTMLUListElement;
    const doc = { querySelector: () => null, activeElement: null as HTMLInputElement | null };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", Object.assign(new EventTarget(), { scrollBy }));
    vi.stubGlobal("innerWidth", 402);
    vi.stubGlobal("innerHeight", 874);
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { fn(); return 0; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const stop = positionZoneMenu(input, list);
    try {
      doc.activeElement = input;
      input.dispatchEvent(new Event("focus"));
      input.inputMode = "text";
      setKeyboardHeight(329);
      if (mode === "none") expect(scrollBy).toHaveBeenCalledWith({ top: 50, behavior: "instant" });
      else expect(scrollBy).not.toHaveBeenCalled();
    } finally {
      stop();
      setKeyboardHeight(0);
      vi.unstubAllGlobals();
    }
  });

  it("moves a field covered by the keyboard just far enough to show it", () => {
    const delta = menuRevealDelta({ top: 517, bottom: 563 }, 125, 537);
    expect(delta).toBe(50);
    expect(menuPosition({ top: 517 - delta, bottom: 563 - delta }, 125, 537))
      .toEqual({ up: true, height: 300 });
  });
  it("keeps visible fields in place and handles the sticky header and short viewports", () => {
    expect(menuRevealDelta({ top: 414, bottom: 460 }, 125, 537)).toBe(0);
    expect(menuRevealDelta({ top: 92, bottom: 138 }, 125, 537)).toBe(-57);
    expect(menuRevealDelta({ top: 160, bottom: 206 }, 125, 155)).toBe(0);
  });
  it("prefers the bottom if the entire menu fits", () => {
    expect(menuPosition({ top: 505, bottom: 550 }, 60, 900)).toEqual({ up: false, height: 300 });
  });
  it("opens above a field close to the bottom tabs", () => {
    expect(menuPosition({ top: 259, bottom: 305 }, 63, 498)).toEqual({ up: true, height: 190 });
  });
  it("fits the visible gap between the field and the keyboard after a resize", () => {
    expect(menuPosition({ top: 87, bottom: 133 }, 63, 245)).toEqual({ up: false, height: 106 });
  });
});

describe("local clocks in the time zone menu", () => {
  it("keeps minute precision across midnight and fractional offsets", () => {
    expect(zoneClock(-15, "zh", true)).toBe("23:45");
    expect(zoneClock(1440 + 8, "en", true)).toBe("0:08");
    expect(zoneClock(345, "en", true)).toBe("5:45");
  });

  it("honors both 12-hour formats at midnight, noon and after noon", () => {
    expect(zoneClock(0, "en", false)).toBe("12:00 AM");
    expect(zoneClock(720, "en", false)).toBe("12:00 PM");
    expect(zoneClock(1441, "zh", false)).toBe("上午12:01");
    expect(zoneClock(720, "zh", false)).toBe("下午12:00");
    expect(zoneClock(785, "zh", false)).toBe("下午1:05");
  });
});
