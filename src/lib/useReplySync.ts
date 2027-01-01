import { useEffect, useMemo, useRef } from "react";
import { ownReply, restoreReply } from "./poll";
import type { Participant } from "./types";

interface ReplyEditor {
  uid: string | null;
  id: string;
  key: string;
  ready: boolean;
  open: boolean;
  editing: boolean;
}

/** Restore a draft once. Later snapshots may update an idle editor but must
 * never replace typing, an in-flight save, or a failed edit waiting for retry. */
export function useReplySync(
  participants: Participant[],
  { uid, id, key, ready, open, editing }: ReplyEditor,
  apply: (reply: ReturnType<typeof restoreReply>) => void
) {
  const seen = useRef<string | null>();
  const mine = useMemo(() => uid ? ownReply(participants, uid, id) : undefined, [participants, uid, id]);
  useEffect(() => {
    if (!ready || !uid) return;
    const version = mine ? mine.id + ":" + mine.updatedAt : null;
    if (seen.current === version) return;
    const initial = seen.current === undefined;
    // Even while editing, remember this snapshot so finishing a save cannot
    // re-apply it before Firestore delivers the new value.
    seen.current = version;
    if (initial) apply(restoreReply(mine, uid, key, open));
    else if (!editing && mine) apply({ mine, answer: mine, pending: undefined });
  }, [mine, uid, key, ready, open, editing, apply]);
}
