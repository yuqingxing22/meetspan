import { afterEach, describe, expect, it, vi } from "vitest";
import { getParticipants, getPoll, listPollsByOrganizer, ownReply, replyId, restoreReply, saveReply } from "./poll";
import type { Participant } from "./types";

const mocks = vi.hoisted(() => ({
  getDoc: vi.fn(), getDocs: vi.fn(), set: vi.fn(), delete: vi.fn(), commit: vi.fn(),
}));
vi.mock("../firebase", () => ({ currentUid: () => "me" }));
vi.mock("./database", () => ({ db: () => "db" }));
vi.mock("firebase/firestore", () => ({
  collection: (...parts: string[]) => parts.join("/"),
  doc: (...parts: string[]) => parts.join("/"),
  where: vi.fn(), query: vi.fn(),
  getDoc: mocks.getDoc, getDocs: mocks.getDocs, writeBatch: () => mocks,
}));

const person: Participant = {
  id: "old-id", ownerUid: "me", codename: "Jo", tz: "UTC", selectedSlots: [100], updatedAt: 3,
};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("poll lists", () => {
  it("retains full metadata and identifies an incomplete offline query", async () => {
    const meta = { title: "Updated", status: "closed", organizerUid: "me", slots: [100] };
    mocks.getDocs.mockResolvedValueOnce({ metadata: { fromCache: true }, docs: [{ id: "p", data: () => meta }] });
    const result = await listPollsByOrganizer("me");
    expect(result.fromCache).toBe(true);
    expect(result.polls.get("p")).toEqual(meta);
    expect(mocks.getDoc).not.toHaveBeenCalled();
  });

  it("distinguishes an offline cache miss from a deleted poll or zero replies", async () => {
    for (const fromCache of [true, false]) {
      mocks.getDoc.mockResolvedValueOnce({ metadata: { fromCache }, exists: () => false });
      mocks.getDocs.mockResolvedValueOnce({ metadata: { fromCache }, docs: [] });
    }
    await expect(getPoll("p")).rejects.toThrow("offline");
    await expect(getParticipants("p")).rejects.toThrow("offline");
    await expect(getPoll("p")).resolves.toBeNull();
    await expect(getParticipants("p")).resolves.toEqual([]);
  });

  it("uses the document ID even when saved fields contain an obsolete ID", async () => {
    mocks.getDocs.mockResolvedValueOnce({ metadata: {}, docs: [{ id: "real", data: () => person }] });
    expect((await getParticipants("p"))[0].id).toBe("real");
  });
});

describe("reply identity and drafts", () => {
  it("uses the same document for a first reply from either device", () => {
    expect(replyId([], "me", "")).toBe(replyId([], "me", ""));
    expect(replyId([], "me", "")).not.toBe(replyId([], "someone-else", ""));
  });

  it("keeps legacy reply references and never adopts another person's ID", () => {
    const other = { ...person, id: "other-id", ownerUid: "other" };
    expect(ownReply([other, person], "me", other.id)).toEqual(person);
    expect(replyId([other, person], "me", other.id)).toBe(person.id);
    expect(replyId([other], "me", other.id)).not.toBe(other.id);
  });

  it("restores a newer draft onto the existing record without replaying an acknowledged save", () => {
    const data = { ...person, id: "local", updatedAt: 4, selectedSlots: [200] };
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ data, failed: true }) });
    const result = restoreReply(person, "me", "key", true);
    expect(result.answer).toEqual({ ...data, id: person.id });
    expect(result.pending?.failed).toBe(true);
    expect(restoreReply({ ...person, updatedAt: 4 }, "me", "key", true).pending).toBeUndefined();
    expect(restoreReply(undefined, "other", "key", true).pending).toBeUndefined();
    expect(restoreReply(person, "me", "key", false).pending).toBeUndefined();
  });

  it("only changes private email when explicitly provided and commits it with the reply", async () => {
    await saveReply("p", person);
    expect(mocks.set).toHaveBeenCalledTimes(1);
    expect(mocks.delete).not.toHaveBeenCalled();
    await saveReply("p", { ...person, email: "new@example.invalid" });
    expect(mocks.set).toHaveBeenLastCalledWith("db/polls/p/emails/me", { email: "new@example.invalid", codename: "Jo" });
    await saveReply("p", { ...person, email: "" });
    expect(mocks.delete).toHaveBeenCalledWith("db/polls/p/emails/me");
    expect(mocks.commit).toHaveBeenCalledTimes(3);
    await expect(saveReply("p", { ...person, ownerUid: "other" })).rejects.toThrow("Session changed");
    expect(mocks.commit).toHaveBeenCalledTimes(3);
  });
});
