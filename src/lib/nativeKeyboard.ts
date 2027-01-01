// WKWebView may keep reporting the entire screen even after iOS has covered
// the bottom of the form. Keep the keyboard's top edge in window coordinates.
type KeyboardFrame = { width: number; height: number; top: number };
let keyboard: KeyboardFrame | undefined;
let cold = true;
const listeners = new Set<() => void>();

export function setKeyboardHeight(height: number) {
  if (height > 0) {
    cold = false;
    // Multiple notifications can arrive as the suggestion bar changes size.
    // Don't subtract the keyboard from an already resized web view twice.
    const full = Math.max(innerHeight, keyboard?.width === innerWidth ? keyboard.height : 0);
    const top = full - height;
    if (keyboard?.width === innerWidth && keyboard.height === full && keyboard.top === top) return;
    keyboard = { width: innerWidth, height: full, top };
  } else {
    keyboard = undefined;
  }
  listeners.forEach(notify => notify());
}

export function keyboardTop() {
  return keyboard?.width === innerWidth ? keyboard.top : Infinity;
}

export function watchKeyboard(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** WebKit can wait for a synthesized label click before starting the keyboard.
 * Use the end of a real tap so an ordinary scroll never requests focus. */
export function focusTappedLabel(e: PointerEvent) {
  if (e.pointerType !== "touch" || !e.isPrimary || e.defaultPrevented || !(e.target instanceof Element)) return;
  const label = e.target.closest("label");
  if (!label || (label !== e.target && !e.target.matches("label > span"))) return;
  const field = label.control;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field instanceof HTMLInputElement && !["text", "search", "email", "url", "tel"].includes(field.type)) return;
  if (field.disabled || field.readOnly || field === document.activeElement) return;
  // A touch retains pointer capture even when the finger leaves the label.
  if (!label.contains(document.elementFromPoint(e.clientX, e.clientY)) || window.getSelection()?.isCollapsed === false) return;
  field.focus();
  if (document.activeElement !== field) return;
  // Suppress only this tap's synthesized mouse events. Otherwise WebKit
  // blurs the field and focuses it again when it dispatches the label click.
  const handled = (event: TouchEvent) => event.preventDefault();
  label.addEventListener("touchend", handled, { once: true, passive: false });
  window.setTimeout(() => label.removeEventListener("touchend", handled), 0);
}

/** Let WebKit prepare the first editing session during a direct touch.
 * Wait for the release before asking for software keys. Leave other fields
 * alone, including one with a hardware keyboard or an active composition. */
export function beginZonePress(input: HTMLInputElement) {
  if (!cold || document.activeElement !== document.body || !document.documentElement.classList.contains("native")) return;
  input.inputMode = "none";
  function restore() {
    input.removeEventListener("blur", restore);
    input.inputMode = "text";
  }
  input.addEventListener("blur", restore);
  input.focus({ preventScroll: true });
  if (document.activeElement !== input) {
    restore();
    return;
  }
  return (commit: boolean) => {
    // A blur has already restored this field if another control took focus.
    if (document.activeElement !== input) return;
    if (!commit) {
      input.blur();
      return;
    }
    // Signal the native host before WebKit processes the inputMode change.
    // Older versions have no handler and keep the standard keyboard slide.
    const host = window as Window & {
      webkit?: { messageHandlers?: { firstZoneKeyboard?: { postMessage(value: null): void } } };
    };
    try {
      if (cold) host.webkit?.messageHandlers?.firstZoneKeyboard?.postMessage(null);
    } catch {
      // A detached bridge must not leave software input disabled.
    }
    restore();
  };
}

/** The first system keyboard can stall WebKit's next paint. Keep focus and
 * hardware input live, but let the city list paint before starting it. */
export function prepareZoneKeyboard(input: HTMLInputElement) {
  if (!cold || !document.documentElement.classList.contains("native")) return;
  cold = false;
  input.inputMode = "none";
  // A paste or hardware keystroke can land in the same frame that starts
  // the keyboard. Give the latest result its own paint before handing off.
  let task = 0;
  // Start from the first menu frame, or the most recent edit if later.
  let frame = requestAnimationFrame(scheduleAfterEdit);
  function scheduleAfterEdit() {
    window.clearTimeout(task);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        // Later callbacks in this same frame may still deliver input.
        task = window.setTimeout(restore, 0);
      });
    });
  }
  // On a busy first focus, WebKit can deliver the next frame and its
  // input after 80 ms. Use a single deadline for stalled frames. Typing
  // reschedules the paint but must never extend this fallback.
  const timeout = window.setTimeout(restore, 160);
  input.addEventListener("input", scheduleAfterEdit);
  input.addEventListener("blur", restore, { once: true });
  function restore() {
    window.clearTimeout(timeout);
    window.clearTimeout(task);
    cancelAnimationFrame(frame);
    input.removeEventListener("blur", restore);
    input.removeEventListener("input", scheduleAfterEdit);
    input.inputMode = "text";
  }
}
