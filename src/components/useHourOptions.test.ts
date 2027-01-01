import { afterEach, describe, expect, it } from "vitest";
import { Settings } from "luxon";
import { setLang } from "../lib/i18n";
import { setPrefs } from "../lib/prefs";
import { hourLabel } from "./useHourOptions";

const originalZone = Settings.defaultZone;
const originalNow = Settings.now;

afterEach(() => {
  Settings.now = originalNow;
  Settings.defaultZone = originalZone;
  setLang("en");
  setPrefs({ clock: "auto" });
});

describe("poll hour choices", () => {
  it("keeps midnight on the next day in the selected language and clock format", () => {
    setLang("en");
    expect(hourLabel(24)).toBe("12:00 AM (next day)");
    setPrefs({ clock: "24" });
    expect(hourLabel(24, true)).toBe("0:00 (next day)");
    setLang("zh");
    expect(hourLabel(24)).toBe("0:00（次日）");
    setPrefs({ clock: "12" });
    expect(hourLabel(24)).toBe("上午12:00（次日）");
  });

  it("still offers 24 distinct hours when the device skips a local hour today", () => {
    Settings.defaultZone = "America/Los_Angeles";
    Settings.now = () => Date.UTC(2026, 2, 8, 16);
    const labels = Array.from({ length: 24 }, (_, h) => hourLabel(h));
    expect(new Set(labels).size).toBe(24);
  });
});
