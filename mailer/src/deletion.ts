import {
  deleteAuthUser,
  deleteDocPath,
  getDoc,
  listDocNames,
  pollIdsByOrganizer,
  replyPathsByOwner,
} from "./google";

/** Remove a poll with its replies and collected emails. Used by the owner's delete button and the daily cleanup. */
export async function deletePollAndChildren(project: string, token: string, pollId: string): Promise<void> {
  for (const sub of ["participants", "emails"]) {
    // Pages of up to 300 documents; a few rounds covers any real poll.
    for (let round = 0; round < 20; round++) {
      const names = await listDocNames(project, token, `polls/${pollId}/${sub}`);
      if (names.length === 0) break;
      for (const name of names) await deleteDocPath(project, token, name);
    }
  }
  await deleteDocPath(project, token, `polls/${pollId}`);
}

/** "polls/<pollId>/participants/<id>" → pollId, or null for any other path. */
export function pollIdOfReply(path: string): string | null {
  return path.match(/^polls\/([^/]+)\/participants\/[^/]+$/)?.[1] ?? null;
}

export interface AccountDeletion {
  polls: number;
  replies: number;
  /** False when replies in other people's polls could only be found from the ids the device sent. */
  complete: boolean;
}

/**
 * Delete everything tied to one account: the polls they organized (with all
 * replies and emails), their own replies and email addresses in other people's
 * polls, their saved weekly schedule and settings, and finally the sign-in
 * account itself.
 *
 * `knownPollIds` are polls the device remembers answering. They are the
 * fallback when the database can't yet search replies by owner (the index on
 * participants.ownerUid is missing); each is checked to really be this user's
 * before anything is removed.
 */
export async function deleteAccount(
  project: string,
  token: string,
  uid: string,
  knownPollIds: string[]
): Promise<AccountDeletion> {
  let polls = 0;
  for (let round = 0; round < 20; round++) {
    const ids = await pollIdsByOrganizer(project, token, uid);
    if (ids.length === 0) break;
    for (const id of ids) {
      await deletePollAndChildren(project, token, id);
      polls++;
    }
  }

  let replies = 0;
  let complete = true;
  try {
    for (let round = 0; round < 20; round++) {
      const paths = await replyPathsByOwner(project, token, uid);
      if (paths.length === 0) break;
      for (const path of paths) {
        const pollId = pollIdOfReply(path);
        await deleteDocPath(project, token, path);
        if (pollId) await deleteDocPath(project, token, `polls/${pollId}/emails/${uid}`);
        replies++;
      }
    }
  } catch (e) {
    console.error("reply search by owner unavailable, using the device's list", e);
    complete = false;
    for (const pollId of knownPollIds.slice(0, 200)) {
      if (!/^[\w-]{1,64}$/.test(pollId)) continue;
      for (const path of await listDocNames(project, token, `polls/${pollId}/participants`)) {
        const doc = await getDoc(project, token, path);
        if (doc?.ownerUid !== uid) continue;
        await deleteDocPath(project, token, path);
        replies++;
      }
      await deleteDocPath(project, token, `polls/${pollId}/emails/${uid}`);
    }
  }

  await deleteDocPath(project, token, `schedules/${uid}`);
  await deleteDocPath(project, token, `prefs/${uid}`);
  await deleteAuthUser(project, token, uid);
  return { polls, replies, complete };
}

