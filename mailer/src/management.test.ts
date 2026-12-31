import { afterEach, expect, it, vi } from "vitest";
import { managePoll } from "./management";
import { sha256Hex } from "./logic";

afterEach(() => { vi.unstubAllGlobals(); });

it("guards portable writes and preserves the version, types and delete mask", async () => {
  const poll = { updateTime: "2027-01-01T00:00:00Z", fields: {
    organizerUid: { stringValue: "creator" }, adminTokenHash: { stringValue: await sha256Hex("private") },
  } };
  const request = vi.fn(async (_url: string, _options: RequestInit) => Response.json(poll));
  vi.stubGlobal("fetch", request);
  const send = (token: string, patch: Record<string, unknown>, uid = "visitor") =>
    managePoll("demo", "access", uid, { token, pollId: "abc", patch });
  expect(await send("private", { adminTokenHash: "bad" })).toBe(400);
  expect(await send("private", { organizerUid: "other" })).toBe(400);
  expect(await send("wrong", { status: "closed" })).toBe(403);
  expect(request).toHaveBeenCalledTimes(1);
  expect(await send("private", { meetingLink: null, finalized: { chosenSlots: [1234] } })).toBe(200);
  const [url, options] = request.mock.calls[request.mock.calls.length - 1];
  expect(options.method).toBe("POST");
  expect(url).toMatch(/documents:commit$/);
  const [write] = JSON.parse(String(options.body)).writes;
  expect(write.currentDocument.updateTime).toBe(poll.updateTime);
  expect(write.updateMask.fieldPaths).toEqual(["meetingLink", "finalized", "lastActivityAt"]);
  const fields = write.update.fields;
  expect(fields.meetingLink).toBeUndefined();
  expect(fields.finalized.mapValue.fields.chosenSlots.arrayValue.values[0]).toEqual({ integerValue: "1234" });
  expect(await send("", { status: "open" }, "creator")).toBe(200);
});
