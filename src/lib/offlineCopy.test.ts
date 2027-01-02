import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Overview, PrivateMeeting } from "./socialTypes";
import type { Participant, PollMeta } from "./types";

const native = vi.hoisted(() => ({ isNative: true }));
vi.mock("./native", () => native);

const meta = (title: string) => ({ title, slots: [1], status: "open" }) as unknown as PollMeta;
const people = [{ id: "p", codename: "苏念", selectedSlots: [1] }] as unknown as Participant[];
let c: typeof import("./offlineCopy");

beforeEach(async () => {
  const kept = new Map<string, string>();
  // Object.keys() has to list what was stored, as it does in a browser.
  vi.stubGlobal("localStorage", new Proxy({
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  }, {
    ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  }));
  native.isNative = true;
  c = await import("./offlineCopy");
});

describe("the copy the app keeps for when there is no connection", () => {
  it("gives back what was last shown, and whose it is", () => {
    c.keepHome("me", [{ pollId: "a", role: "organizer", fresh: 2, meta: meta("组会"), participants: people }], true);
    expect(c.copyOwner()).toBe("me");
    expect(c.pollCopy("a", "me")).toMatchObject({ role: "organizer", fresh: 2, meta: { title: "组会" }, participants: people });
    expect(c.pollCopy("a", "someone else")).toBeUndefined();
  });
  it("forgets polls that left the list, but only once the whole list has loaded", () => {
    const card = (pollId: string) => ({ pollId, role: "guest" as const, meta: meta(pollId), participants: people });
    c.keepHome("me", [card("a"), card("b")], true);
    c.keepHome("me", [card("b")], false);
    expect(c.pollCopy("a", "me")).toBeDefined();
    c.keepHome("me", [card("b")], true);
    expect(c.pollCopy("a", "me")).toBeUndefined();
  });
  it("keeps a poll's place on the list when its own page is opened", () => {
    c.keepHome("me", [{ pollId: "a", role: "organizer", fresh: 1, meta: meta("旧"), participants: [] }], true);
    c.keepPoll("a", "me", meta("新"), people);
    expect(c.pollCopy("a", "me")).toMatchObject({ role: "organizer", fresh: 1, meta: { title: "新" } });
    c.keepPoll("seen", "me", meta("只看过"), people);
    expect(c.pollCopy("seen", "me")?.role).toBeUndefined();
  });
  it("leaves room for everything else on the phone", () => {
    for (let i = 0; i < 40; i++) c.keepPoll("p" + i, "me", meta("投票" + i), people);
    expect(c.pollCopies("me").length).toBeLessThanOrEqual(24);
    c.keepPoll("huge", "me", meta("x".repeat(200_000)), people);
    expect(c.pollCopy("huge", "me")).toBeUndefined();
  });
  it("leaves nothing readable after signing out or when another account takes over", () => {
    localStorage.setItem("meetspan.user.me/draft.reply", "keep");
    c.keepPoll("a", "me", meta("组会"), people);
    c.keepOverview("me", { cards: [{ id: "m" }], requests: [], code: { code: "SECRET" } } as unknown as Overview);
    c.keepPrivate("me", { id: "m", link: "https://zoom.us/j/1" } as PrivateMeeting);
    expect(JSON.stringify(c.overviewCopy("me"))).not.toContain("SECRET");
    c.claimCopies("me");
    expect(c.privateCopy("m", "me")?.link).toContain("zoom");
    c.claimCopies("other");
    expect(c.copyOwner()).toBeNull();
    expect(Object.keys(localStorage)).toEqual(["meetspan.user.me/draft.reply"]);
  });
  it("drops an invite-only poll that is no longer shared with this account", () => {
    c.keepPrivate("me", { id: "m" } as PrivateMeeting);
    c.keepOverview("me", { cards: [], requests: [] } as unknown as Overview);
    expect(c.privateCopy("m", "me")).toBeUndefined();
  });
  it("is never kept by the website", () => {
    native.isNative = false;
    c.keepPoll("a", "me", meta("组会"), people);
    c.keepHome("me", [{ pollId: "a", role: "guest", meta: meta("组会"), participants: people }], true);
    c.keepPrivate("me", { id: "m" } as PrivateMeeting);
    expect(Object.keys(localStorage)).toEqual([]);
  });
});
