import {
  collection,
  writeBatch,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { db } from "./database";
import { currentUid } from "../firebase";
import { loadParticipant, saveParticipant } from "./adminStore";
import { readDraft } from "./autosave";
import { managePoll } from "./mailer";
import { hashToken } from "./ids";
import type {
  Finalized,
  Participant,
  ParticipantEmail,
  PollMeta,
  RepeatEnd,
} from "./types";

function pollRef(pollId: string) {
  return doc(db(), "polls", pollId);
}
function participantsRef(pollId: string) {
  return collection(db(), "polls", pollId, "participants");
}
function emailsRef(pollId: string) {
  return collection(db(), "polls", pollId, "emails");
}

export async function createPoll(pollId: string, meta: PollMeta): Promise<void> {
  await setDoc(pollRef(pollId), meta);
}

export async function getPoll(pollId: string): Promise<PollMeta | null> {
  const snap = await getDoc(pollRef(pollId));
  return snap.exists() ? (snap.data() as PollMeta) : null;
}

/** Polls this uid created (any device), newest first. */
export async function listPollsByOrganizer(
  uid: string
): Promise<{ pollId: string; meta: PollMeta }[]> {
  const snap = await getDocs(
    query(collection(db(), "polls"), where("organizerUid", "==", uid))
  );
  return snap.docs
    .map((d) => ({ pollId: d.id, meta: d.data() as PollMeta }))
    .sort((a, b) => b.meta.createdAt - a.meta.createdAt);
}

/** Live subscription to the poll document. Returns an unsubscribe fn. */
export function subscribePoll(
  pollId: string,
  cb: (meta: PollMeta | null) => void,
  onError?: () => void
): () => void {
  return onSnapshot(pollRef(pollId), { includeMetadataChanges: true }, (snap) => {
    // A local, unacknowledged write must not appear as a confirmed meeting.
    if (snap.metadata.hasPendingWrites) return;
    cb(snap.exists() ? (snap.data() as PollMeta) : null);
  }, onError);
}

/** Everyone who has answered, read once (the home page's poll cards). */
export async function getParticipants(pollId: string): Promise<Participant[]> {
  const snap = await getDocs(participantsRef(pollId));
  const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Participant, "id">) }));
  return list.sort((a, b) => a.updatedAt - b.updatedAt);
}

/** Live subscription to all participants. Returns an unsubscribe fn. */
export function subscribeParticipants(
  pollId: string,
  cb: (list: Participant[]) => void,
  onError?: () => void
): () => void {
  return onSnapshot(participantsRef(pollId), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Participant, "id">) }));
    list.sort((a, b) => a.updatedAt - b.updatedAt);
    cb(list);
  }, onError);
}

/** The email is a private write in the same atomic commit, never in the public reply. */
export type ReplyDraft = Participant & { email?: string };

/** A confirmed identity always comes from a matching owner record. A more
 * recent draft can restore the grid, but must not set the saved indicator. */
export function restoreReply(
  participants: Participant[], uid: string, id: string, key: string, open: boolean
) {
  const mine = participants.find(p => p.id === id && p.ownerUid === uid)
    ?? participants.find(p => p.ownerUid === uid);
  const draft = readDraft<ReplyDraft>(key);
  const pending = open && draft?.data?.ownerUid === uid && (!mine || draft.data.updatedAt >= mine.updatedAt)
    ? draft : undefined;
  return { mine, pending, answer: pending?.data ?? mine };
}

export async function saveReply(pollId: string, draft: ReplyDraft): Promise<void> {
  const { id, email, ...data } = draft;
  const { ownerUid, codename, tz } = data;
  if (currentUid() !== ownerUid) throw new Error("Session changed");
  const batch = writeBatch(db());
  batch.set(doc(participantsRef(pollId), id), data);
  if (email !== undefined) {
    const ref = doc(emailsRef(pollId), ownerUid);
    if (email) batch.set(ref, { email, codename });
    else batch.delete(ref);
  }
  await batch.commit();
  if (currentUid() !== ownerUid) return;
  saveParticipant(pollId, { id, codename, tz, email: email ?? loadParticipant(pollId)?.email });
}

/**
 * Live subscription to collected emails. Only the organizer's uid can read
 * these (per Firestore rules); for anyone else the listener errors and we
 * simply report an empty list.
 */
export function subscribeEmails(
  pollId: string,
  cb: (list: ParticipantEmail[]) => void
): () => void {
  return onSnapshot(
    emailsRef(pollId),
    (snap) => {
      const list = snap.docs.map((d) => ({
        uid: d.id,
        ...(d.data() as Omit<ParticipantEmail, "uid">),
      }));
      cb(list);
    },
    () => cb([]) // permission-denied for non-organizers → no recipients
  );
}

async function writePoll(pollId: string, patch: Record<string, unknown>, token?: string) {
  if (token) return managePoll(pollId, token, patch);
  await updateDoc(pollRef(pollId), {
    ...Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null ? deleteField() : v])),
    lastActivityAt: Date.now(),
  });
}

export async function closePoll(pollId: string, token?: string): Promise<void> {
  await writePoll(pollId, { status: "closed" }, token);
}

export async function reopenPoll(pollId: string, token?: string): Promise<void> {
  await writePoll(pollId, { status: "open" }, token);
}

/** Update organizer-editable poll settings (required people, deadline, dates…). */
export async function updatePoll(
  pollId: string,
  patch: Partial<
    Pick<
      PollMeta,
      | "title"
      | "organizerName"
      | "organizerTz"
      | "requiredIds"
      | "deadline"
      | "expected"
      | "dates"
      | "weekdays"
      | "dailyWindow"
      | "slots"
      | "firstWeek"
    >
  > & {
    /** null removes the end (the meeting repeats with no end date). */
    repeatEnd?: RepeatEnd | null;
    /** "" removes the link. */
    meetingLink?: string;
  },
  token?: string
): Promise<void> {
  const { meetingLink, ...rest } = patch;
  await writePoll(pollId, {
    ...rest,
    ...(meetingLink === undefined ? {} : { meetingLink: meetingLink || null }),
  }, token);
}

export async function finalizePoll(
  pollId: string,
  finalized: Finalized,
  token?: string
): Promise<void> {
  await writePoll(pollId, { finalized }, token);
}

/** Verify a plaintext admin token against the stored hash. */
export async function verifyAdmin(
  meta: PollMeta,
  token: string | null
): Promise<boolean> {
  if (!token) return false;
  const h = await hashToken(token);
  return h === meta.adminTokenHash;
}
