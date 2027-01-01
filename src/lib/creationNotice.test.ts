import { describe, expect, it } from "vitest";
import { creationNotice } from "./creationNotice";
import { ZH } from "./zh";

const idle = { busy: false, slow: false, offline: false, failed: false };

describe("poll creation feedback", () => {
  it("distinguishes an offline draft from a pending write and a failed request", () => {
    const offline = { ...idle, offline: true };
    expect(creationNotice(offline)).toContain("draft");
    expect(creationNotice({ ...offline, busy: true })).toContain("whether");
    expect(creationNotice({ ...idle, failed: true })).toContain("try again");
    expect(creationNotice(idle)).toBeNull();
  });

  it("never asks someone to retry an unconfirmed write, even after reconnecting", () => {
    const pending = { ...idle, busy: true, failed: true };
    expect(creationNotice(pending)).toBeNull();
    expect(creationNotice({ ...pending, slow: true })).toContain("waiting");
    expect(creationNotice({ ...pending, slow: true, offline: true })).toContain("Connection lost");
    expect(creationNotice({ ...idle, slow: true })).toBeNull();
  });

  it("provides Chinese text in every state with a message", () => {
    for (const state of [{ offline: true }, { busy: true, offline: true }, { busy: true, slow: true }, { failed: true }]) {
      const message = creationNotice({ ...idle, ...state });
      expect(ZH[message!]).toMatch(/[\u4e00-\u9fff]/);
    }
  });
});
