interface CreationState {
  busy: boolean;
  slow: boolean;
  failed: boolean;
  offline: boolean;
}

// A queued write can still succeed after reconnecting. Only a rejected
// request should offer a retry that would generate another poll ID.
export function creationNotice({ busy, slow, offline, failed }: CreationState) {
  if (offline) {
    return busy
      ? "Connection lost. Keep this page open while we check whether your poll was created."
      : "You’re offline. Reconnect to create this poll. Your draft is still on this page.";
  }
  if (busy) return slow ? "Still waiting for confirmation. Keep this page open to get your links." : null;
  return failed ? "Couldn’t create the poll. Check your connection and try again." : null;
}
