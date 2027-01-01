import { it, expect } from "vitest";
import { privateCalendar } from "./privateCalendar";

it("exports one stable event without a private invitation link or member identifier", async () => {
  const m = {
    id: "private-invitation-123",
    state: "confirmed" as const,
    title: "设计评审",
    host: "Alex",
    link: "",
    start: Date.UTC(2027, 3, 10, 18, 0),
    minutes: 60,
    revision: 2,
    changed: Date.UTC(2027, 2, 5),
  };
  const a = await privateCalendar(m);
  const b = await privateCalendar({ ...m, start: m.start + 86400000, revision: 4 });
  expect(a).toContain("DTSTART:20270410T180000Z");
  expect(a).toContain("DTEND:20270410T190000Z");
  expect(a).not.toContain(m.id);
  expect(a).not.toContain("#/private/");
  expect(a.match(/^UID:.+$/gm)).toHaveLength(1);
  expect(a.match(/^UID:.+$/gm)).toEqual(b.match(/^UID:.+$/gm));
  expect(b.match(/^SEQUENCE:.+$/gm)).toEqual(["SEQUENCE:4"]);
  await expect(privateCalendar({ ...m, state: "cancelled" })).rejects.toThrow("Unconfirmed");
});
