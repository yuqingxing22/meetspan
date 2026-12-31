import { sha256Hex } from "./logic";

const editable = new Set([
  "status", "title", "organizerName", "organizerTz", "requiredIds", "deadline",
  "expected", "dates", "weekdays", "dailyWindow", "slots", "firstWeek",
  "repeatEnd", "meetingLink", "finalized",
]);

function valueOf(v: unknown): unknown {
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "number" && Number.isSafeInteger(v)) return { integerValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(valueOf) } };
  if (v && typeof v === "object") {
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, valueOf(x)])) } };
  }
  throw new Error("Invalid field value");
}

/** A management link grants only the same editable fields as the creator.
 * Check the document version at commit so a replaced poll cannot inherit a grant. */
export async function managePoll(
  project: string, access: string, uid: string,
  body: { pollId?: string; token?: string; patch?: Record<string, unknown> }
): Promise<number> {
  const { pollId, token, patch } = body;
  if (typeof pollId !== "string" || !/^[\w-]{1,64}$/.test(pollId) ||
      !patch || typeof patch !== "object" || Array.isArray(patch)) return 400;
  const keys = Object.keys(patch);
  if (!keys.length || keys.some(k => !editable.has(k))) return 400;
  if ("status" in patch && patch.status !== "open" && patch.status !== "closed") return 400;

  const root = `projects/${project}/databases/(default)/documents`;
  const name = `${root}/polls/${pollId}`;
  const api = "https://firestore.googleapis.com/v1/";
  const headers = { authorization: `Bearer ${access}`, "content-type": "application/json" };
  const res = await fetch(api + name, { headers });
  if (!res.ok) return res.status === 404 ? 404 : 502;
  const { fields: poll, updateTime } = await res.json() as {
    fields: Record<string, { stringValue?: string }>; updateTime: string;
  };
  if (poll.organizerUid?.stringValue !== uid &&
      (!token || typeof token !== "string" || await sha256Hex(token) !== poll.adminTokenHash?.stringValue)) return 403;
  if (!updateTime) return 502;
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries({ ...patch, lastActivityAt: Date.now() })) {
    if (value === null && (key === "meetingLink" || key === "repeatEnd")) continue;
    try { fields[key] = valueOf(value); } catch { return 400; }
  }
  const write = await fetch(api + root + ":commit", {
    method: "POST", headers,
    body: JSON.stringify({ writes: [{
      update: { name, fields },
      updateMask: { fieldPaths: [...keys, "lastActivityAt"] },
      currentDocument: { updateTime },
    }] }),
  });
  if (write.ok) return 200;
  return write.status === 400 || write.status === 409 ? 409 : 502;
}
