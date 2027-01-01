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
    keyboard = { width: innerWidth, height: full, top: full - height };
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

/** The first system keyboard can stall WebKit's next paint. Keep focus and
 * hardware input live, but let the city list paint before starting it. */
export function prepareZoneKeyboard(input: HTMLInputElement) {
  if (!cold || !document.documentElement.classList.contains("native")) return;
  cold = false;
  input.inputMode = "none";
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(restore);
  });
  // Frames can be paused during app transitions.
  const timeout = window.setTimeout(restore, 80);
  input.addEventListener("blur", restore, { once: true });
  function restore() {
    window.clearTimeout(timeout);
    cancelAnimationFrame(frame);
    input.removeEventListener("blur", restore);
    input.inputMode = "text";
  }
}
