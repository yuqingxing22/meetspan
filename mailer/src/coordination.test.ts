import { afterEach, describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
import { Coordination, initialize, type Database } from "./coordination";
import type { Command } from "../../src/lib/socialTypes";
import { quiet } from "./room";
import worker, { CoordinationRoom, type Env } from "./index";
import * as google from "./google";

const day = 86400000,
  now = Date.UTC(2027, 1, 1);
const profile: Command = {
  op: "profile",
  name: "小雪",
  zone: "Asia/Shanghai",
  shareZone: false,
  avatar: 2,
  quietStart: 22,
  quietEnd: 7,
  duration: 60,
};
const create: Command = {
  op: "create",
  recipients: ["b"],
  minutes: 60,
  title: "Reading group",
  options: [now + day, now + day * 2],
  link: "https://meet.google.com/abc-defg-hij",
  deadline: 0,
  key: "idempotent-new-1",
};
function memoryDB() {
  const conn = new DatabaseSync(":memory:");
  const db: Database = {
    exec(sql, ...args) {
      if (sql.startsWith("CREATE")) {
        conn.exec(sql);
        return [];
      }
      return conn.prepare(sql).all(...args);
    },
    transactionSync(fn) {
      conn.exec("BEGIN");
      try {
        const value = fn();
        conn.exec("COMMIT");
        return value;
      } catch (e) {
        conn.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return db;
}
function fixture() {
  const db = memoryDB();
  initialize(db);
  const s = new Coordination(db);
  const run = (uid: string, cmd: Command, at = now) => s.run(uid, cmd, at).result;
  const get = (uid: string) => run(uid, { op: "overview" }).overview!;
  for (const u of ["a", "b", "c"]) run(u, { ...profile, name: "User " + u });
  const issue = () => {
    run("a", { op: "issue" });
    return get("a").code!.code;
  };
  const connect = () => {
    run("b", { op: "request", code: issue() });
    run("a", { op: "accept", peer: "b" });
    return run("a", create).id!;
  };
  return { run, get, issue, connect, s };
}
describe("invitation service", () => {
  it("expires and consumes codes, requires mutual approval and limits guesses", () => {
    const { run, issue, get } = fixture();
    const code = issue();
    expect(() => run("c", { op: "lookup", code }, now + day)).toThrow("code");
    expect(run("b", { op: "lookup", code }).peer?.zone).toBe("");
    run("b", { op: "request", code });
    expect(() => run("c", { op: "request", code })).toThrow("code");
    expect(() => run("a", create)).toThrow("contact");
    expect(() => run("b", { op: "accept", peer: "a" })).toThrow("denied");
    run("a", { op: "reject", peer: "b" });
    expect(get("b").requests).toHaveLength(0);
    for (let i = 0; i < 19; i++) expect(() => run("c", { op: "lookup", code })).toThrow("code");
    expect(() => run("c", { op: "lookup", code })).toThrow("rate");
  });
  it("never trusts the link alone, keeps guest votes and meeting URLs private", () => {
    const { run, connect, get } = fixture(),
      id = connect();
    expect(run("a", create).id).toBe(id);
    expect(get("b").cards).toHaveLength(1);
    expect(() => run("c", { op: "detail", id })).toThrow("denied");
    expect(run("b", { op: "detail", id }).meeting).toMatchObject({ members: [], link: "" });
    const reply: Command = { op: "reply", id, revision: 1, selection: [now + day], reply: "available" };
    expect(() => run("b", { ...reply, text: "hello" } as Command)).toThrow("invalid");
    expect(() => run("b", { ...reply, selection: [now + day * 3] })).toThrow("times");
    expect(() => run("b", { op: "cancel", id, revision: 1 })).toThrow("denied");
    run("b", reply);
    run("b", reply);
    expect(get("a").cards[0].available).toBe(1);
    run("a", { op: "confirm", id, revision: 1, start: now + day });
    expect(run("b", { op: "detail", id }).meeting?.link).toBe(create.link);
    expect(() => run("b", reply)).toThrow("stale");
    run("b", { ...reply, selection: [], revision: 2, reply: "ack" });
    run("a", { op: "reopen", id, revision: 2, options: [now + day * 3] });
    expect(get("b").cards[0].status).toBe("waiting");
    run("a", { op: "cancel", id, revision: 3 });
    expect(() => run("b", { ...reply, revision: 4 })).toThrow("closed");
  });
  it("prevents reminders after decline and revokes access", () => {
    const { run, connect } = fixture(),
      id = connect();
    const remind: Command = { op: "remind", id, revision: 1, peer: "b" };
    run("a", remind);
    expect(() => run("a", remind)).toThrow("reminded");
    run("b", { op: "reply", reply: "declined", id, revision: 1, selection: [] });
    expect(() => run("a", remind)).toThrow("closed");
    run("a", { ...remind, op: "revoke" });
    expect(() => run("b", { op: "detail", id })).toThrow("denied");
  });
  it("blocks both directions, keeps labels private and clears account data", () => {
    const { run, connect, s, get } = fixture(),
      id = connect();
    run("a", { op: "label", peer: "b", favorite: true, alias: "Jane", groupName: "Lab" });
    expect(get("b").contacts[0].alias).toBe("");
    run("b", { op: "report", peer: "a" });
    run("b", { op: "block", peer: "a" });
    expect(() => run("b", { op: "detail", id })).toThrow("denied");
    expect(get("a").contacts).toHaveLength(0);
    s.purge("a", now);
    expect(get("b").blocked).toHaveLength(0);
    expect(() => get("a")).toThrow("denied");
  });
  it("validates meeting domains and local quiet hours", () => {
    const { run, connect } = fixture();
    connect();
    expect(() => run("a", { ...create, key: "bad-link-test", link: "https://zoom.us.example.com/j/123" })).toThrow(
      "link",
    );
    const d = { ...profile, token: "", sandbox: 1, lang: "zh" as const };
    expect(quiet(d, now)).toBe(false);
    expect(quiet(d, now - 3600000 * 2)).toBe(true);
    expect(quiet({ ...d, quietStart: 7 }, now)).toBe(false);
  });
  it("keeps access to existing invitations after removal but stops new ones and reminders", () => {
    const { run, connect } = fixture(),
      id = connect();
    run("a", { op: "remove", peer: "b" });
    expect(run("b", { op: "detail", id }).meeting?.id).toBe(id);
    expect(() => run("a", { ...create, key: "another-poll-2" })).toThrow("contact");
    expect(() => run("a", { op: "remind", peer: "b", id, revision: 1 })).toThrow("closed");
  });
  it("expires requests and removes inactive polls and device subscriptions on deletion", () => {
    const { run, issue, s, connect, get } = fixture();
    run("c", { op: "request", code: issue() });
    expect(() => run("a", { op: "accept", peer: "c" }, now + day)).toThrow("denied");
    const id = connect();
    const registration: Command = { op: "register", token: "ab".repeat(32), sandbox: true, lang: "en" };
    run("a", registration);
    run("b", registration);
    expect(s.devices("a")).toHaveLength(0);
    expect(s.devices("b")).toHaveLength(1);
    s.cleanup(now + 366 * day);
    expect(get("a").requests).toHaveLength(0);
    expect(() => run("b", { op: "detail", id })).toThrow("denied");
    s.purge("b", now + 366 * day);
    expect(s.devices("b")).toHaveLength(0);
    expect(get("a").contacts).toHaveLength(0);
  });
  it("rejects an expired deadline even if the invitation was opened earlier", () => {
    const { run, connect } = fixture();
    connect();
    const id = run("a", { ...create, key: "time-bound-1", deadline: now + day / 2 }).id!;
    expect(() => run("b", { op: "reply", id, revision: 1, reply: "none", selection: [] }, now + day / 2)).toThrow(
      "closed",
    );
    expect(() => run("a", { op: "confirm", id, revision: 1, start: now + day }, now + day)).toThrow("times");
  });
});

describe("private invitation HTTP service", () => {
  afterEach(() => vi.restoreAllMocks());

  function service() {
    const db = memoryDB();
    const web = "https://meetspan.app";
    const env = {
      ALLOWED_ORIGINS: web + ",capacitor://localhost",
      FIREBASE_PROJECT_ID: "test",
    } as Env;
    const storage = { sql: db, transactionSync: db.transactionSync };
    const room = new CoordinationRoom({ storage } as unknown as DurableObjectState, env);
    const send = vi.fn((url: string, init: RequestInit) => room.fetch(new Request(url, init)));
    env.COORDINATION = {
      idFromName: () => "local",
      get: () => ({ fetch: send }),
    } as unknown as Env["COORDINATION"];
    function post(path: string, body: unknown, origin = web) {
      const req = new Request("https://mail-api.meetspan.app/" + path, {
        method: "POST",
        headers: { origin, authorization: "Bearer fixture" },
        body: JSON.stringify(body),
      });
      return worker.fetch(req, env);
    }
    return { db, post, send };
  }

  it("checks SQLite, ignores commands sent to status and fails closed on missing tables", async () => {
    const { db, post } = service();
    const status = () => post("coordination/status", profile, "capacitor://localhost");
    const res = await status();
    expect(res.headers.get("access-control-allow-origin")).toBe("capacitor://localhost");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ready: true, push: false });
    expect(Array.from(db.exec("SELECT id FROM people"))).toHaveLength(0);
    db.exec("DROP TABLE members");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unavailable = await status();
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ ready: false, push: false });
  });

  it("rejects invalid sessions, anonymous accounts, untrusted origins and non-moderators before storage", async () => {
    const { post, send } = service();
    const verify = vi.spyOn(google, "verifyIdToken").mockResolvedValue(null);
    expect((await post("coordination", profile)).status).toBe(401);
    verify.mockResolvedValue({ sub: "guest", firebase: { sign_in_provider: "anonymous" } });
    expect((await post("coordination", profile)).status).toBe(403);
    verify.mockResolvedValue({ sub: "a", firebase: { sign_in_provider: "apple.com" } });
    expect((await post("coordination", profile, "https://unknown.test")).status).toBe(403);
    expect((await post("moderation", { action: "list" })).status).toBe(403);
    expect((await post("coordination", null)).status).toBe(400);
    expect((await post("coordination", { ...profile, name: "雪".repeat(11000) })).status).toBe(413);
    expect(send).not.toHaveBeenCalled();
  });

  it("binds commands to the verified account and keeps private results out of caches", async () => {
    const { post } = service();
    const verify = vi.spyOn(google, "verifyIdToken").mockResolvedValue({
      sub: "a",
      email: "a@example.test",
      email_verified: true,
      firebase: { sign_in_provider: "google.com" },
    });
    expect((await post("coordination", { ...profile, uid: "b" })).status).toBe(200);
    const me = await post("coordination", { op: "overview" });
    expect(me.headers.get("cache-control")).toBe("no-store");
    expect(await me.json()).toMatchObject({ overview: { me: { id: "a", name: profile.name } } });
    verify.mockResolvedValue({ sub: "b", firebase: { sign_in_provider: "apple.com" } });
    const other = await post("coordination", { op: "overview", uid: "a" });
    expect(await other.json()).toMatchObject({ overview: { me: null } });
  });
});
