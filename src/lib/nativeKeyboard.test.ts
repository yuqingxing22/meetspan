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
    vi.advanceTimersByTime(32);
    // Allow input from later callbacks in the final frame.
    expect(input.inputMode).toBe("none");
    vi.advanceTimersToNextTimer();
    expect(input.inputMode).toBe("text");
    prepareZoneKeyboard(input);
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("paints a query received on the keyboard handoff frame before enabling keys", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    vi.advanceTimersByTime(48);
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(32);
    expect(input.inputMode).toBe("none");
    vi.advanceTimersToNextTimer();
    expect(input.inputMode).toBe("text");
    input.dispatchEvent(new Event("input"));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses the latest input when the search changes between frames", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(16);
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(31);
    expect(input.inputMode).toBe("none");
    vi.advanceTimersByTime(2);
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets an early edit render when two frames take longer than 80 ms", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 48));
    prepareZoneKeyboard(input);
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(96);
    expect(input.inputMode).toBe("none");
    vi.advanceTimersToNextTimer();
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start the keyboard before WebKit delivers a delayed second frame", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    const delays = [8, 84];
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, delays.shift() ?? 16));
    prepareZoneKeyboard(input);
    vi.advanceTimersByTime(92);
    expect(input.inputMode).toBe("none");
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(32);
    expect(input.inputMode).toBe("none");
    vi.advanceTimersToNextTimer();
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds the wait when frames stop and the user keeps typing", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 42);
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    for (let i = 0; i < 8; i++) {
      expect(input.inputMode).toBe("none");
      input.dispatchEvent(new Event("input"));
      vi.advanceTimersByTime(20);
    }
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels pending work if the user moves to a different field", async () => {
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    input.dispatchEvent(new Event("input"));
    vi.advanceTimersByTime(32);
    input.dispatchEvent(new Event("blur"));
    expect(input.inputMode).toBe("text");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("restores the keyboard even if frame callbacks are paused", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 42);
    const { prepareZoneKeyboard } = await import("./nativeKeyboard");
    const input = field();
    prepareZoneKeyboard(input);
    vi.advanceTimersByTime(160);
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

  it("coalesces repeated iOS show events without losing a height change", async () => {
    const { setKeyboardHeight, watchKeyboard, keyboardTop } = await import("./nativeKeyboard");
    const changed = vi.fn();
    const stop = watchKeyboard(changed);
    setKeyboardHeight(329);
    vi.stubGlobal("innerHeight", 545);
    setKeyboardHeight(329);
    expect(changed).toHaveBeenCalledTimes(1);
    setKeyboardHeight(345);
    expect(keyboardTop()).toBe(529);
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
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

describe("native label taps", () => {
  it("focuses text fields on release and leaves other gestures to WebKit", async () => {
    const { focusTappedLabel } = await import("./nativeKeyboard");
    class Input {
      type = "text";
      readOnly = false;
      focus = vi.fn();
    }
    const input = new Input();
    class Label extends EventTarget {
      control = input;
      closest() { return this; }
      contains(hit: unknown) { return hit === this; }
    }
    const target = new Label();
    vi.stubGlobal("Element", Label);
    vi.stubGlobal("HTMLInputElement", Input);
    const hit = vi.fn((): Label | null => target);
    vi.stubGlobal("document", { elementFromPoint: hit });
    vi.stubGlobal("window", { getSelection: () => null, setTimeout });
    input.focus.mockImplementation(() => Object.assign(document, { activeElement: input }));
    const tap = (overrides = {}) =>
      focusTappedLabel({ target, pointerType: "touch", isPrimary: true, ...overrides } as unknown as PointerEvent);
    tap();
    expect(input.focus).toHaveBeenCalledOnce();
    expect(target.dispatchEvent(new Event("touchend", { cancelable: true }))).toBe(false);
    expect(target.dispatchEvent(new Event("touchend", { cancelable: true }))).toBe(true);
    Object.assign(document, { activeElement: null });

    tap({ pointerType: "mouse" });
    tap({ defaultPrevented: true });
    tap({ isPrimary: false });
    hit.mockReturnValueOnce(null);
    tap();
    input.readOnly = true;
    tap();
    input.readOnly = false;
    input.type = "checkbox";
    tap();
    expect(input.focus).toHaveBeenCalledOnce();
  });
});

describe("direct presses on a cold iOS picker", () => {
  function picker() {
    const body = {};
    Object.assign(document, { body, activeElement: body });
    const input = field();
    input.focus = vi.fn(() => { Object.assign(document, { activeElement: input }); });
    input.blur = vi.fn(() => {
      Object.assign(document, { activeElement: body });
      input.dispatchEvent(new Event("blur"));
    });
    return input;
  }

  it("starts editing without moving the page and waits for release even on a long press", async () => {
    const { beginZonePress } = await import("./nativeKeyboard");
    const input = picker();
    const finish = beginZonePress(input);
    expect(input.focus).toHaveBeenCalledWith({ preventScroll: true });
    vi.advanceTimersByTime(1000);
    expect(input.inputMode).toBe("none");
    finish?.(true);
    expect(input.inputMode).toBe("text");
    expect(document.activeElement).toBe(input);
    expect(input.focus).toHaveBeenCalledOnce();
  });

  it("only signals iOS on release of a confirmed cold tap, before enabling text", async () => {
    const { beginZonePress, setKeyboardHeight } = await import("./nativeKeyboard");
    const input = picker();
    const postMessage = vi.fn(() => input.inputMode);
    Object.assign(window, { webkit: { messageHandlers: { firstZoneKeyboard: { postMessage } } } });
    beginZonePress(input)?.(false);
    const interrupted = beginZonePress(input);
    input.blur();
    interrupted?.(true);
    const tap = beginZonePress(input);
    expect(postMessage).not.toHaveBeenCalled();
    tap?.(true);
    expect(postMessage).toHaveReturnedWith("none");
    expect(input.inputMode).toBe("text");
    setKeyboardHeight(329);
    input.blur();
    setKeyboardHeight(0);
    expect(beginZonePress(input)).toBeUndefined();
    expect(postMessage).toHaveBeenCalledOnce();
  });

  it("enables typing even if the native bridge has gone away", async () => {
    const { beginZonePress } = await import("./nativeKeyboard");
    const input = picker();
    const postMessage = () => { throw new Error("Detached web view"); };
    Object.assign(window, { webkit: { messageHandlers: { firstZoneKeyboard: { postMessage } } } });
    beginZonePress(input)?.(true);
    expect(input.inputMode).toBe("text");
    expect(document.activeElement).toBe(input);
  });

  it("blurs before enabling software input on a swipe and allows the next tap", async () => {
    const { beginZonePress } = await import("./nativeKeyboard");
    const input = picker();
    const modes: string[] = [];
    input.addEventListener("blur", () => modes.push(input.inputMode));
    beginZonePress(input)?.(false);
    expect(modes).toEqual(["none"]);
    expect(input.inputMode).toBe("text");
    expect(document.activeElement).toBe(document.body);
    const retry = beginZonePress(input);
    expect(input.inputMode).toBe("none");
    retry?.(true);
    expect(input.inputMode).toBe("text");
  });

  it("recovers from a refused focus and from blur without a pointerup", async () => {
    const { beginZonePress } = await import("./nativeKeyboard");
    const input = picker();
    vi.mocked(input.focus).mockImplementationOnce(() => {});
    expect(beginZonePress(input)).toBeUndefined();
    expect(input.inputMode).toBe("text");
    beginZonePress(input);
    input.blur();
    expect(input.inputMode).toBe("text");
  });

  it("leaves browsers, other active fields and warm keyboards alone", async () => {
    const { beginZonePress, setKeyboardHeight } = await import("./nativeKeyboard");
    const input = picker();
    document.documentElement.classList.remove("native");
    expect(beginZonePress(input)).toBeUndefined();
    document.documentElement.classList.add("native");
    Object.assign(document, { activeElement: field() });
    expect(beginZonePress(input)).toBeUndefined();
    Object.assign(document, { activeElement: document.body });
    setKeyboardHeight(329);
    setKeyboardHeight(0);
    expect(beginZonePress(input)).toBeUndefined();
    expect(input.focus).not.toHaveBeenCalled();
  });
});
