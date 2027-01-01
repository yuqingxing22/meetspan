import {
  deleteAuthUser,
  deleteDocPath,
  listDocNames,
  pollIdsByOrganizer,
  replyPathsByOwner,
} from "./google";

/** Remove a poll with its replies and collected emails. Used by the owner's delete button and the daily cleanup. */
export async function deletePollAndChildren(project: string, token: string, pollId: string): Promise<void> {
  for (const sub of ["participants", "emails"]) {
    for (let round = 0; ; round++) {
      const names = await listDocNames(project, token, `polls/${pollId}/${sub}`);
      if (names.length === 0) break;
      if (round >= 20) throw new Error("Poll deletion requires another pass");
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
  complete: true;
}

/** Never remove authentication until both owner queries have been exhausted.
 * Each remaining document acts as a retry checkpoint if a request fails. */
export async function deleteAccount(
  project: string,
  token: string,
  uid: string,
  knownPollIds: string[],
  purgePrivate?: () => Promise<void>
): Promise<AccountDeletion> {
  let polls = 0;
  let replies = 0;
  const known = new Set(knownPollIds.filter(id => /^[\w-]{1,64}$/.test(id)));
  // Require the collection-group index even when this device remembers no replies.
  for (let round = 0; ; round++) {
    const paths = await replyPathsByOwner(project, token, uid);
    if (!paths.length) break;
    if (round >= 20) throw new Error("Reply deletion requires another pass");
    for (const path of paths) {
      const pollId = pollIdOfReply(path);
      if (!pollId) throw new Error("Unexpected reply path");
      // Preserve the discoverable reply until its private email has gone.
      await deleteDocPath(project, token, `polls/${pollId}/emails/${uid}`);
      known.delete(pollId);
      await deleteDocPath(project, token, path);
      replies++;
    }
  }
  // Older clients wrote emails separately. Clean up any known orphan as well.
  for (const id of known) await deleteDocPath(project, token, `polls/${id}/emails/${uid}`);
  for (let round = 0; ; round++) {
    const ids = await pollIdsByOrganizer(project, token, uid);
    if (!ids.length) break;
    if (round >= 20) throw new Error("Account deletion requires another pass");
    for (const id of ids) {
      await deletePollAndChildren(project, token, id);
      polls++;
    }
  }
  await deleteDocPath(project, token, `schedules/${uid}`);
  await deleteDocPath(project, token, `prefs/${uid}`);
  await purgePrivate?.();
  await deleteAuthUser(project, token, uid);
  return { polls, replies, complete: true };
}
