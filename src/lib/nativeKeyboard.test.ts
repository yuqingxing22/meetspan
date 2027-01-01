import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function field() {
  return Object.assign(new EventTarget(), { inputMode: "text" }) as HTMLInputElement;
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("innerWidth", 402);
  vi.stubGlobal("innerHeight", 874);
  const classes = new Set(["native"]);
  vi.stubGlobal("document", { documentElement: { classList: {
    contains: (name: string) => classes.has(name),
    remove: (name: string) => classes.delete(name),
    add: (name: string) => classes.add(name),
  } } });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 16));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("native time zone input", () => {
  it("gives the first menu a paint and restores text input without another tap", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    vi.advanceTimersByTime(16);
    expect(input.inputMode).toBe("none");
    vi.advanceTimersByTime(16);
    expect(input.inputMode).toBe("text");
    prepareZoneKeyboard(input);
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels pending work if the user moves to a different field", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    input.dispatchEvent(new Event("blur"));
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("restores the keyboard even if frame callbacks are paused", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 42);
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    vi.advanceTimersByTime(80);
    expect(input.inputMode).toBe("text");
  });

  it("leaves ordinary browsers and an already used keyboard alone", async () => {
    const { prepareZoneKeyboard, setKeyboardHeight } = await import("./nativeKeyboard");
    const input = field();
    document.documentElement.classList.remove("native");
    prepareZoneKeyboard(input);
    expect(input.inputMode).toBe("text");
    document.documentElement.classList.add("native");
    setKeyboardHeight(329);
    setKeyboardHeight(0);
    prepareZoneKeyboard(input);
    expect(input.inputMode).toBe("text");
  });

  it("handles an unchanged viewport, a native resize, rotation and dismissal", async () => {
    const { keyboardTop, setKeyboardHeight, watchKeyboard } = await import("./nativeKeyboard");
    const changed = vi.fn();
    const stop = watchKeyboard(changed);
    setKeyboardHeight(329);
    expect(keyboardTop()).toBe(545);
    vi.stubGlobal("innerHeight", 545);
    setKeyboardHeight(345);
    expect(keyboardTop()).toBe(529);
    vi.stubGlobal("innerWidth", 874);
    expect(keyboardTop()).toBe(Infinity);
    vi.stubGlobal("innerHeight", 402);
    setKeyboardHeight(180);
    expect(keyboardTop()).toBe(222);
    stop();
    setKeyboardHeight(0);
    expect(keyboardTop()).toBe(Infinity);
    expect(changed).toHaveBeenCalledTimes(3);
  });
});
