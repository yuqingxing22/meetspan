import { describe, expect, it } from "vitest";
import type { ZoneRow } from "../components/TimezonePicker";
import { withLang } from "../lib/i18n";
import { allTzNames, searchTimeZones, tzInfo } from "../lib/slots";
import { placeQuery, rgbOf, zoneSections } from "./zones";

const all = allTzNames().map((n) => tzInfo(n));
const search = (q: string): ZoneRow[] => searchTimeZones(all, q).map((info) => ({ kind: "option", key: info.key, info }));
const ask = (q: string) => placeQuery(q, search(q));
const clock = () => "9:00";

describe("asking Apple Maps for a city", () => {
  it("asks for places, also ones that are only part of a name here", () => {
    for (const q of ["Irvine", "尔湾", "Nice", "Cambridge", "Ann Arbor ", "青岛"]) expect(ask(q)).toBe(q.trim());
  });
  it("sends nothing for offsets, codes and single letters", () => {
    for (const q of ["", " ", "I", "+8", "-5", "8", "utc+5:30", "GMT", "PST", "cst", "la", "NYC"]) expect(ask(q)).toBe("");
  });
});

describe("the rows of the system list", () => {
  it("keeps the groups and marks the zone in use", () => {
    const rows: ZoneRow[] = [{ kind: "header", key: "Common", label: "Common" }, ...search("Tokyo")];
    const [group] = withLang("zh", () => zoneSections(rows, clock, "Asia/Tokyo"));
    expect(group.title).toBe("常用");
    expect(group.rows[0]).toMatchObject({ tz: "Asia/Tokyo", time: "9:00", selected: true });
  });
  it("adds cities for zones that are not listed yet, and says which zone they use", () => {
    const places = [
      { name: "Portland, OR", detail: "United States", tz: "America/Los_Angeles" },
      { name: "Portland, ME", detail: "United States", tz: "America/New_York" },
      { name: "Portland, ME", detail: "United States", tz: "America/New_York" },
    ];
    const out = withLang("en", () => zoneSections(search("Portland"), clock, undefined, places));
    expect(out.map((s) => s.title)).toEqual(["", "Cities from Apple Maps"]);
    expect(out[1].rows).toHaveLength(1);
    expect(out[1].rows[0].name).toBe("Portland, ME, United States");
    expect(out[1].rows[0].detail).toBe("New York · US Eastern");
  });
  it("understands the older zone names a phone may return", () => {
    const places = [{ name: "孟买", detail: "印度", tz: "Asia/Calcutta" }];
    expect(withLang("zh", () => zoneSections(search("印度"), clock, undefined, places))).toHaveLength(1);
    expect(withLang("zh", () => zoneSections([], clock, undefined, places))[0].rows[0].name).toBe("孟买，印度");
    const irvine = [{ name: "尔湾, CA", detail: "美国", tz: "America/Los_Angeles" }];
    expect(withLang("zh", () => zoneSections([], clock, undefined, irvine))[0].rows[0]).toMatchObject({ name: "尔湾，CA，美国", detail: "美西 · 洛杉矶" });
  });
});

it("reads plain and mixed colors", () => {
  expect(rgbOf("rgb(55, 48, 163)")).toEqual([55, 48, 163]);
  expect(rgbOf("color(srgb 0.8 0.6 1)")).toEqual([204, 153, 255]);
});
