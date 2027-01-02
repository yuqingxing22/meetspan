import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshAll, setTextSize } from "./system";

const css = readFileSync("src/ios/system.css", "utf8");

describe("iOS system settings", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("follows the iOS text size within the range the layouts support", () => {
    const root = { style: { fontSize: "" }, dataset: {} as Record<string, string> };
    vi.stubGlobal("document", { documentElement: root });
    setTextSize(17);
    expect(root.style.fontSize).toBe("17px");
    expect(root.dataset.type).not.toBe("large");
    setTextSize(53);
    expect(root.style.fontSize).toBe("34px");
    expect(root.dataset.type).toBe("large");
    setTextSize(10);
    expect(root.style.fontSize).toBe("14px");
    expect(root.dataset.type).not.toBe("large");
  });

  it("keeps the refresh spinner up long enough to be seen", async () => {
    vi.useFakeTimers();
    let done = false;
    void refreshAll().then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });

  it("does not tint the Apple and Google sign-in buttons", () => {
    expect(css).toMatch(/\.btn:where\(:not\(\.signin-btn,/);
  });

  it("leaves as much room for the spinner as the script takes back", () => {
    const room = readFileSync("src/ios/system.ts", "utf8").match(/const ROOM = (\d+)/)?.[1];
    expect(css).toContain(`.refreshing .ios-app .ios-page { margin-top: ${room}px; }`);
  });
});
