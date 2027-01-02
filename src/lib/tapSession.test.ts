import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TapSession, type TapFriends } from "./tapSession";
import type { TapCard } from "./tapCard";

const NOW = Date.UTC(2027, 0, 4, 9);
const at = (h: number) => NOW + h * 3600_000;
beforeEach(() => void vi.useFakeTimers({ now: NOW }));
afterEach(() => void vi.useRealTimers());

const cards: Record<string, TapCard> = {
  ana: { name: "Ana", zone: "Europe/Madrid", account: "account-ana", free: [{ startMs: at(1), endMs: at(5) }], polls: [] },
  lin: { name: "小林", zone: "Asia/Tokyo", account: "account-lin", free: [{ startMs: at(3), endMs: at(8) }], polls: [{ id: "poll-123", title: "读书会" }] },
  bo: { name: "Bo", zone: "UTC", polls: [] },
};

/** Phones in one room. Messages take a moment, in order, and are really written out and read again. */
function room(names: string[], friends: Partial<Record<string, TapFriends>> = {}) {
  const phones = new Map<string, TapSession>();
  const sent: [string, string, string][] = [];
  const felt: Record<string, string[]> = {};
  const cut = new Set<string>();
  const gone = (a: string, b: string) => cut.has([a, b].sort().join());
  const part = (a: string, b: string) => {
    cut.add([a, b].sort().join());
    phones.get(a)!.leave(b);
    phones.get(b)!.leave(a);
  };
  for (const me of names) {
    felt[me] = [];
    phones.set(me, new TapSession({
      send: (to, text) => {
        sent.push([me, to, JSON.parse(text).t]);
        setTimeout(() => gone(me, to) || phones.get(to)!.hear(me, text), 20);
      },
      keep: (peer) => names.filter((n) => n !== me && n !== peer && !gone(me, n)).forEach((n) => part(me, n)),
    }, () => cards[me], friends[me], (what) => felt[me].push(what)));
  }
  for (const a of names) for (const b of names) if (a !== b) phones.get(a)!.join(b, cards[b].name, true);
  const settle = (ms = 200) => vi.advanceTimersByTimeAsync(ms);
  return { ...Object.fromEntries(phones) as Record<"ana" | "lin" | "bo", TapSession>, sent, felt, part, settle };
}

describe("two phones that meet", () => {
  it("swap cards at once when both notice", async () => {
    const { ana, lin, settle, sent, felt } = room(["ana", "lin"]);
    ana.met("lin"); lin.met("ana");
    expect(ana.state.phase).toBe("swapping");
    await settle();
    expect(ana.state).toMatchObject({ phase: "done", linked: true, theirs: { name: "小林", polls: [{ title: "读书会" }] } });
    expect(lin.state).toMatchObject({ phase: "done", theirs: { name: "Ana" } });
    expect(sent.filter(([, , t]) => t === "card")).toHaveLength(2);
    expect(felt.ana).toEqual(["met", "done"]);
    expect(ana.shared()).toEqual([{ startMs: at(3), endMs: at(5) }]);
    expect(lin.shared()).toEqual(ana.shared());
  });

  it("ask first on the phone that noticed nothing, and give nothing away before the answer", async () => {
    const { ana, lin, settle, sent } = room(["ana", "lin"]);
    ana.met("lin");
    await settle();
    expect(lin.state).toMatchObject({ phase: "asked", peer: { name: "Ana" } });
    expect(sent.some(([from, , t]) => from === "lin" && t === "card")).toBe(false);
    lin.answer(true);
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
  });

  it("that phone may also decline", async () => {
    const { ana, lin, settle, sent } = room(["ana", "lin"]);
    ana.met("lin");
    await settle();
    lin.answer(false);
    await settle();
    expect(lin.state).toMatchObject({ phase: "waiting", miss: undefined });
    expect(ana.state).toMatchObject({ phase: "waiting", miss: { why: "declined", name: "小林" } });
    expect(sent.some(([from, , t]) => from === "lin" && t === "card")).toBe(false);
    // And they can still change their mind.
    ana.met("lin"); lin.met("ana");
    await settle();
    expect(lin.state.phase).toBe("done");
  });

  it("noticing late still works", async () => {
    const { ana, lin, settle } = room(["ana", "lin"]);
    ana.met("lin");
    await settle();
    lin.met("ana");
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
  });

  it("give up after a while when nothing comes back", async () => {
    const { ana, part, settle } = room(["ana", "lin"]);
    ana.met("lin");
    await settle(7100);
    expect(ana.state).toMatchObject({ phase: "waiting", miss: { why: "silent" } });
    ana.met("lin");
    part("ana", "lin");
    expect(ana.state).toMatchObject({ phase: "waiting", peers: [], miss: { why: "left" } });
  });
});

describe("asking by name", () => {
  it("waits for a yes", async () => {
    const { ana, lin, settle, sent } = room(["ana", "lin"]);
    ana.ask("lin");
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["asking", "asked"]);
    expect(sent.some(([, , t]) => t === "card")).toBe(false);
    lin.answer(true);
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
  });
  it("is settled when both ask each other", async () => {
    const { ana, lin, settle } = room(["ana", "lin"]);
    ana.ask("lin"); lin.ask("ana");
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
  });
  it("can be taken back, and runs out", async () => {
    const { ana, lin, settle } = room(["ana", "lin"]);
    ana.ask("lin");
    await settle();
    ana.cancel();
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["waiting", "waiting"]);
    lin.answer(true);
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["waiting", "waiting"]);
    ana.ask("lin");
    await settle(31_000);
    expect(ana.state).toMatchObject({ phase: "waiting", miss: { why: "silent" } });
    expect(lin.state.phase).toBe("waiting");
  });
});

describe("a knock, which may be chance", () => {
  it("asks both, and sends nothing before each has said yes", async () => {
    const { ana, lin, settle, sent } = room(["ana", "lin"]);
    ana.knocked("lin"); lin.knocked("ana");
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["asked", "asked"]);
    ana.answer(true);
    await settle(3000);
    expect(ana.state.phase).toBe("asking");
    expect(lin.state.phase).toBe("asked");
    expect(sent.some(([, , t]) => t === "card")).toBe(false);
    lin.answer(true);
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
    expect(sent.filter(([, , t]) => t === "card")).toHaveLength(2);
  });
  it("works when both say yes at the same moment", async () => {
    const { ana, lin, settle } = room(["ana", "lin"]);
    ana.knocked("lin"); lin.knocked("ana");
    ana.answer(true); lin.answer(true);
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
  });
  it("is over for both when one says no", async () => {
    const { ana, lin, settle, sent } = room(["ana", "lin"]);
    ana.knocked("lin"); lin.knocked("ana");
    lin.answer(false);
    await settle();
    expect(ana.state).toMatchObject({ phase: "waiting", miss: { why: "declined" } });
    expect(sent.some(([, , t]) => t === "card")).toBe(false);
  });
  it("gives nothing to someone who only claims it, and who can’t keep asking", async () => {
    const { ana, lin, settle, sent } = room(["ana", "lin"]);
    for (const t of ["ask", "card"]) {
      lin.hear("ana", JSON.stringify({ t, card: { name: "Ana", zone: "UTC", polls: [] } }));
      expect(lin.state.phase).toBe("asked");
      lin.answer(false);
      await settle();
    }
    lin.hear("ana", JSON.stringify({ t: "ask" })); lin.knocked("ana");
    expect(lin.state.phase).toBe("waiting");
    expect(sent.some(([from, , t]) => from === "lin" && t === "card")).toBe(false);
    // Unless it is lin who wants to.
    lin.ask("ana");
    await settle();
    ana.answer(true);
    await settle();
    expect(lin.state.phase).toBe("done");
  });
  it("is settled by the distance while the question is up", async () => {
    const { ana, lin, settle } = room(["ana", "lin"]);
    ana.knocked("lin"); lin.knocked("ana");
    ana.met("lin"); lin.met("ana");
    await settle();
    expect([ana.state.phase, lin.state.phase]).toEqual(["done", "done"]);
  });
});

it("a screen that takes over a session decides what the next person gets", async () => {
  const { ana, lin, settle } = room(["ana", "lin"]);
  ana.met("lin"); lin.met("ana");
  await settle();
  expect(lin.state.theirs?.free).toHaveLength(1);
  ana.use(() => ({ name: "Ana M.", zone: "UTC", polls: [] }));
  ana.restart(); lin.restart();
  ana.join("lin", "小林", true); lin.join("ana", "Ana", true);
  ana.met("lin"); lin.met("ana");
  await settle();
  expect(lin.state.theirs).toMatchObject({ name: "Ana M.", free: undefined, polls: [] });
});

it("a third phone in the room gets nothing and can’t interrupt", async () => {
  const { ana, lin, bo, settle, sent } = room(["ana", "lin", "bo"]);
  ana.met("lin"); lin.met("ana");
  bo.ask("ana");
  await settle();
  expect([ana.state.phase, lin.state.phase, bo.state.phase]).toEqual(["done", "done", "waiting"]);
  expect(sent.some(([, to, t]) => to === "bo" && t === "card")).toBe(false);
  expect(bo.state.peers).toEqual([]);
  ana.hear("bo", JSON.stringify({ t: "plan", id: "x", at: [at(3), at(4)], title: "!" }));
  expect(ana.state.asks).toBeUndefined();
});

it("switching to someone else lets the first one go", async () => {
  const { ana, lin, bo, settle } = room(["ana", "lin", "bo"]);
  ana.ask("lin");
  await settle();
  ana.met("bo"); bo.met("ana");
  await settle();
  expect(ana.state).toMatchObject({ phase: "done", peer: { name: "Bo" } });
  expect(lin.state.phase).toBe("waiting");
  expect(ana.shared()).toBeUndefined();
});

describe("agreeing on a time", () => {
  const meet = async () => {
    const r = room(["ana", "lin"]);
    r.ana.met("lin"); r.lin.met("ana");
    await r.settle();
    return r;
  };
  it("is set once the other says yes, and is no longer free", async () => {
    const { ana, lin, settle } = await meet();
    ana.propose(at(3), 60, "  咖啡\n ");
    await settle();
    expect(ana.state.plans).toEqual([]);
    expect(lin.state.asks).toMatchObject({ startMs: at(3), endMs: at(4), title: "咖啡" });
    lin.reply(true);
    await settle();
    expect(ana.state).toMatchObject({ sent: undefined, plans: [{ startMs: at(3), title: "咖啡" }] });
    expect(lin.state.plans).toEqual(ana.state.plans);
    expect(ana.shared()).toEqual([{ startMs: at(4), endMs: at(5) }]);
  });
  it("can be refused, or taken back", async () => {
    const { ana, lin, settle } = await meet();
    ana.propose(at(3), 60, "A");
    await settle();
    lin.reply(false);
    await settle();
    expect(ana.state).toMatchObject({ sent: undefined, refused: true, plans: [] });
    ana.propose(at(4), 30, "B");
    expect(ana.state.refused).toBe(false);
    ana.withdraw();
    await settle();
    expect(lin.state.asks).toBeUndefined();
  });
  it("is settled under one name when both ask for the same time", async () => {
    const { ana, lin, settle } = await meet();
    ana.propose(at(3), 60, "From Ana"); lin.propose(at(3), 60, "From Lin");
    await settle();
    expect(ana.state.plans).toHaveLength(1);
    expect(lin.state.plans).toEqual(ana.state.plans);
    expect([ana.state.asks, ana.state.sent, lin.state.asks, lin.state.sent]).toEqual([undefined, undefined, undefined, undefined]);
  });
  it("keeps what was agreed after the phones part, and says nothing more can be sent", async () => {
    const { ana, lin, part, settle } = await meet();
    ana.propose(at(3), 60, "A");
    await settle();
    lin.reply(true);
    await settle();
    part("ana", "lin");
    expect(ana.state).toMatchObject({ phase: "done", linked: false, plans: [{ title: "A" }], theirs: { name: "小林" } });
    ana.propose(at(4), 30, "B");
    expect(ana.state.sent).toBeUndefined();
  });
  it("isn’t called set on one phone only", async () => {
    // The line breaks just as lin says yes.
    const one = await meet();
    one.ana.propose(at(3), 60, "A");
    await one.settle();
    one.lin.reply(true);
    one.part("ana", "lin");
    await one.settle(10_000);
    expect(one.ana.state.plans).toEqual([]);
    expect(one.lin.state).toMatchObject({ plans: [], unsure: { title: "A" }, settling: undefined });
    // Ana takes it back at the same moment.
    const two = await meet();
    two.ana.propose(at(3), 60, "A");
    await two.settle();
    two.ana.withdraw(); two.lin.reply(true);
    await two.settle();
    expect(two.ana.state.plans).toEqual([]);
    expect(two.lin.state).toMatchObject({ plans: [], unsure: { title: "A" } });
    // A new question clears that up.
    two.ana.propose(at(3), 60, "A");
    await two.settle();
    expect(two.lin.state.unsure).toBeUndefined();
    two.lin.reply(true);
    await two.settle(10_000);
    expect(two.lin.state).toMatchObject({ plans: [{ title: "A" }], unsure: undefined });
    expect(two.ana.state.plans).toEqual(two.lin.state.plans);
  });
  it("ignores times that make no sense", async () => {
    const { ana, settle } = await meet();
    for (const time of [[at(-1), at(1)], [at(3), at(3)], [at(3), at(30)], [at(24 * 90), at(24 * 90 + 1)], ["3", 4], [NaN, 1], null, [at(3)]])
      ana.hear("lin", JSON.stringify({ t: "plan", id: "abc", at: time, title: "x" }));
    ana.hear("lin", JSON.stringify({ t: "plan", id: "<b>", at: [at(3), at(4)], title: "x" }));
    await settle();
    expect(ana.state.asks).toBeUndefined();
  });
});

describe("becoming friends", () => {
  const service = () => {
    const log: string[] = [];
    const mine = (who: string): TapFriends => ({
      code: async () => { log.push(who + " code"); return "ABCDEFGH23"; },
      request: async (code) => void log.push(who + " request " + code),
      accept: async (account) => void log.push(who + " accept " + account),
    });
    return { log, mine };
  };
  const meet = async (friends: Partial<Record<string, TapFriends>>) => {
    const r = room(["ana", "lin"], friends);
    r.ana.met("lin"); r.lin.met("ana");
    await r.settle();
    return r;
  };
  it("takes one question and one yes", async () => {
    const { log, mine } = service();
    const { ana, lin, settle } = await meet({ ana: mine("ana"), lin: mine("lin") });
    ana.befriend();
    await settle();
    expect(lin.state.friend).toBe("asked");
    expect(log).toEqual([]);
    lin.welcome(true);
    await settle();
    expect(log).toEqual(["lin code", "ana request ABCDEFGH23", "lin accept account-ana"]);
    expect([ana.state.friend, lin.state.friend]).toEqual(["yes", "yes"]);
  });
  it("works when both ask at once", async () => {
    const { log, mine } = service();
    const { ana, lin, settle } = await meet({ ana: mine("ana"), lin: mine("lin") });
    ana.befriend(); lin.befriend();
    await settle();
    expect([ana.state.friend, lin.state.friend]).toEqual(["yes", "yes"]);
    expect(log).toEqual(["ana code", "lin request ABCDEFGH23", "ana accept account-lin"]);
  });
  it("makes nothing when refused", async () => {
    const { log, mine } = service();
    const { ana, lin, settle } = await meet({ ana: mine("ana"), lin: mine("lin") });
    ana.befriend();
    await settle();
    lin.welcome(false);
    await settle();
    expect([ana.state.friend, lin.state.friend, log.length]).toEqual(["no", "no", 0]);
  });
  it("says so on both phones when the service can’t be reached, and can be tried again", async () => {
    const { mine } = service();
    let down = true;
    const shaky = { ...mine("ana"), request: async () => { if (down) throw new Error("offline"); } };
    const { ana, lin, settle } = await meet({ ana: shaky, lin: mine("lin") });
    ana.befriend();
    await settle();
    lin.welcome(true);
    await settle();
    expect([ana.state.friend, lin.state.friend]).toEqual(["failed", "failed"]);
    down = false;
    ana.befriend();
    await settle();
    lin.welcome(true);
    await settle();
    expect([ana.state.friend, lin.state.friend]).toEqual(["yes", "yes"]);
  });
  it("a code nobody asked for is not used", async () => {
    const { log, mine } = service();
    const { ana, settle } = await meet({ ana: mine("ana"), lin: mine("lin") });
    ana.hear("lin", JSON.stringify({ t: "friend code", code: "ABCDEFGH23" }));
    ana.hear("lin", JSON.stringify({ t: "friend sent" }));
    await settle();
    expect(log).toEqual([]);
  });
});

it("survives anything that isn’t a message", () => {
  const { ana } = room(["ana", "lin"]);
  for (const text of ["", "null", "[]", "1", "{", "{\"t\":5}", "{\"t\":\"card\"}", "{\"t\":\"card\",\"card\":{\"name\":\"\"}}", "{\"t\":\"__proto__\"}"]) ana.hear("lin", text);
  ana.hear("nobody", "{\"t\":\"ask\"}");
  ana.met("nobody");
  ana.ask("nobody");
  expect(ana.state.phase).toBe("waiting");
});

it("the background ends a search but keeps a result", async () => {
  const { ana, lin, settle } = room(["ana", "lin"]);
  ana.met("lin"); lin.met("ana");
  await settle();
  ana.paused();
  expect(ana.state).toMatchObject({ phase: "done", linked: false, theirs: { name: "小林" } });
  ana.restart();
  expect(ana.state).toMatchObject({ phase: "waiting", peers: [] });
});
