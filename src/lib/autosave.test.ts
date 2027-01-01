import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearAccountStorage, migrateLegacyStorage, selectAccount } from "./accountStorage";
import {
  addMyPoll, isPollStorageKey, listAnsweredPolls, listMyPolls, loadAdminToken, loadSeenReplies,
  mergeMyPolls, removeMyPoll, saveAdminToken, saveParticipant, saveSeenReplies,
} from "./adminStore";
import type { PollMeta } from "./types";
import { draftKey, flush, queueSave, readDraft } from "./autosave";
import { getPrefs, setPrefs } from "./prefs";

beforeEach(() => {
  vi.useFakeTimers();
  const data: Record<string, string> = {};
  const store = Object.defineProperties(data, {
    getItem: { value: (k: string) => data[k] ?? null },
    setItem: { value: (k: string, v: string) => { data[k] = v; } },
    removeItem: { value: (k: string) => { delete data[k]; } },
    key: { value: (i: number) => Object.keys(data)[i] },
    length: { get: () => Object.keys(data).length },
  });
  vi.stubGlobal("localStorage", store);
});
afterEach(() => {
  selectAccount(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("uses current poll metadata without losing local organizer links", () => {
  const local = [
    { pollId: "a", token: "private", createdAt: 1, title: "Old title" },
    { pollId: "c", token: "guest", createdAt: 3, title: "Local only" },
  ];
  const updated = { createdAt: 2, title: "Edited", status: "closed" } as PollMeta;
  const other = { createdAt: 4, title: "New", status: "open" } as PollMeta;
  const polls = mergeMyPolls(local, new Map([["a", updated], ["b", other]]));
  expect(polls.map(p => p.pollId)).toEqual(["b", "c", "a"]);
  expect(polls[0]).toMatchObject({ token: "", meta: other });
  expect(polls[1]).toEqual(local[1]);
  expect(polls[2]).toMatchObject({ token: "private", meta: updated, title: "Edited", status: "closed" });
});

it("lists recent replies first and tolerates legacy or damaged invitation records", () => {
  selectAccount("u");
  const person = { id: "1", codename: "Jo", tz: "UTC" };
  saveParticipant("legacy", person);
  localStorage.setItem("meetspan.user.u/meetspan.participant.bad", "{");
  for (let i = 0; i < 14; i++) saveParticipant("g" + i, { ...person, updatedAt: i + 1 });
  const invites = listAnsweredPolls().map(p => p.pollId);
  expect(invites).toHaveLength(15);
  expect(invites.slice(0, 3)).toEqual(["g13", "g12", "g11"]);
  expect(invites.slice(12)).toEqual(["g1", "g0", "legacy"]);
});

it("only listens for this account's poll and reply storage changes", () => {
  selectAccount("u");
  expect(isPollStorageKey("meetspan.user.u/meetspan.mypolls")).toBe(true);
  expect(isPollStorageKey("meetspan.user.u/meetspan.participant.abc")).toBe(true);
  expect(isPollStorageKey("meetspan.user.other/meetspan.mypolls")).toBe(false);
  expect(isPollStorageKey(draftKey("u", "reply.abc"))).toBe(false);
});

it("clears private local data only for the deleted poll on the active account", () => {
  for (const uid of ["first", "second"]) {
    selectAccount(uid);
    saveAdminToken("p", uid);
    addMyPoll({ pollId: "p", token: uid, createdAt: 1, title: "Private" });
    saveParticipant("p", { id: uid, codename: "Jo", tz: "UTC" });
    saveSeenReplies("p", 2);
    localStorage.setItem(draftKey(uid, "reply.p"), "pending");
  }
  saveAdminToken("q", "other");
  removeMyPoll("p");
  expect(listMyPolls()).toEqual([]);
  expect(listAnsweredPolls()).toEqual([]);
  expect(loadAdminToken("p")).toBeNull();
  expect(loadAdminToken("q")).toBe("other");
  expect(loadSeenReplies("p")).toBe(-1);
  expect(localStorage.getItem(draftKey("second", "reply.p"))).toBeNull();
  selectAccount("first");
  expect(loadAdminToken("p")).toBe("first");
  expect(listAnsweredPolls()).toHaveLength(1);
  expect(localStorage.getItem(draftKey("first", "reply.p"))).toBe("pending");
});

it("does not hand unscoped browser credentials to a newly created session", () => {
  localStorage.setItem("meetspan.admin.p", "old");
  migrateLegacyStorage(null);
  migrateLegacyStorage("new");
  selectAccount("new", true);
  expect(loadAdminToken("p")).toBeNull();
});

it("migrates the restored user's legacy data once", () => {
  localStorage.setItem("meetspan.admin.p", "old");
  migrateLegacyStorage("restored");
  selectAccount("restored");
  expect(loadAdminToken("p")).toBe("old");
  expect(localStorage.getItem("meetspan.admin.p")).toBeNull();
});

it("isolates credentials, identities and preferences and keeps an independent guest", () => {
  selectAccount("guest");
  saveAdminToken("g", "guest-key");
  selectAccount("member");
  saveAdminToken("p", "private");
  addMyPoll({ pollId: "p", title: "Secret", token: "private", createdAt: 1 });
  saveParticipant("p", { id: "me", codename: "Name", tz: "UTC" });
  setPrefs({ meetingLink: "https://example.invalid/call" });
  selectAccount(null);
  selectAccount("guest");
  expect(listMyPolls()).toEqual([]);
  expect(listAnsweredPolls()).toEqual([]);
  expect(loadAdminToken("p")).toBeNull();
  expect(getPrefs().meetingLink).toBe("");
  expect(loadAdminToken("g")).toBe("guest-key");
  selectAccount("member");
  expect(getPrefs().meetingLink).toBe("https://example.invalid/call");
  expect(listAnsweredPolls()).toEqual([{ pollId: "p", codename: "Name" }]);
  clearAccountStorage("member");
  expect(loadAdminToken("p")).toBeNull();
  selectAccount("guest");
  expect(loadAdminToken("g")).toBe("guest-key");
});

it("keeps independent guest links, but retires them when the same guest links an account", () => {
  selectAccount("old-guest", true);
  saveAdminToken("g", "guest-link");
  addMyPoll({ pollId: "g", title: "Guest", createdAt: 1, token: "guest-link" });
  selectAccount("account");
  expect(loadAdminToken("g")).toBeNull();
  saveAdminToken("private", "account-key");
  selectAccount(null);
  selectAccount("fresh-guest", true);
  expect(listMyPolls().map(p => p.pollId)).toEqual(["g"]);
  expect(loadAdminToken("private")).toBeNull();
  selectAccount("fresh-guest", false);
  selectAccount(null);
  selectAccount("newer-guest", true);
  expect(listMyPolls()).toEqual([]);
  expect(loadAdminToken("g")).toBeNull();
});

it("flushes the last edit on leave, serializes slow saves and only acknowledges the newest draft", async () => {
  const key = draftKey("guest", "schedule");
  const writes: number[] = [];
  const done = vi.fn();
  let release!: () => void;
  const write = async (n: number) => {
    writes.push(n);
    if (n === 2) await new Promise<void>(resolve => { release = resolve; });
  };
  queueSave(key, 1, write, done);
  queueSave(key, 2, write, done);
  flush(key);
  await vi.advanceTimersByTimeAsync(1);
  queueSave(key, 3, write, done);
  await vi.advanceTimersByTimeAsync(801);
  expect(writes).toEqual([2]);
  expect(readDraft(key)?.data).toBe(3);
  release();
  await vi.advanceTimersByTimeAsync(1);
  expect(writes).toEqual([2, 3]);
  expect(done).toHaveBeenCalledTimes(1);
  expect(readDraft(key)).toBeUndefined();
});

it("keeps failed replies retryable without a success marker or another account seeing them", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const key = draftKey("guest", "reply.p");
  const done = vi.fn();
  queueSave(key, [1, 2], async () => { throw new Error("offline"); }, done);
  await vi.advanceTimersByTimeAsync(800);
  expect(done).toHaveBeenCalledWith(false);
  expect(readDraft(key)).toEqual({ data: [1, 2], failed: true });
  expect(readDraft(draftKey("other", "reply.p"))).toBeUndefined();
  queueSave(key, [1, 2], async () => {}, done);
  flush(key);
  await vi.advanceTimersByTimeAsync(1);
  expect(readDraft(key)).toBeUndefined();
  expect(done).toHaveBeenLastCalledWith(true);
});
