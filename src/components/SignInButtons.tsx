import { useState } from "react";
import { signInWithApple, signInWithGoogle } from "../firebase";
import { signInOptions, tap } from "../lib/native";
import { t } from "../lib/i18n";

/** Closing the sheet or popup isn't an error worth showing. */
const QUIET = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled", "cancelled"]);

/**
 * "Continue with Apple" and "Continue with Google", whichever exist here
 * (see signInOptions). Both follow the providers' own button guidelines:
 * their logo, their wording, black or white.
 */
export default function SignInButtons({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState<"" | "apple" | "google">("");
  const [error, setError] = useState("");

  async function run(which: "apple" | "google", fn: () => Promise<void>) {
    tap();
    setBusy(which);
    setError("");
    try {
      await fn();
      onDone?.();
    } catch (e) {
      const code = (e as { code?: string }).code ?? "";
      if (!QUIET.has(code)) setError(t("Sign-in didn't finish. Please try again."));
      if (!QUIET.has(code)) console.warn("sign-in failed", code);
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="signin-buttons">
      {signInOptions.apple && (
        <button type="button" className="btn signin-btn signin-apple" disabled={busy !== ""} onClick={() => run("apple", signInWithApple)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
            <path d="M16.37 12.63c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.21 1.1-.04 1.52-.71 2.85-.71s1.71.71 2.88.69c1.19-.02 1.94-1.08 2.67-2.15.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.32-.89-2.34-3.54ZM14.2 6.13c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.7-.93 2.7.98.08 1.98-.5 2.59-1.24Z" />
          </svg>
          {busy === "apple" ? t("Signing in…") : t("Continue with Apple")}
        </button>
      )}
      {signInOptions.google && (
        <button type="button" className="btn signin-btn signin-google" disabled={busy !== ""} onClick={() => run("google", signInWithGoogle)}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.27-2.09 3.57-5.16 3.57-8.81Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.87-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.1A12 12 0 0 0 12 24Z" />
            <path fill="#FBBC05" d="M5.27 14.28a7.2 7.2 0 0 1 0-4.56v-3.1H1.27a12 12 0 0 0 0 10.76l4-3.1Z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.62l4 3.1C6.22 6.86 8.87 4.75 12 4.75Z" />
          </svg>
          {busy === "google" ? t("Signing in…") : t("Continue with Google")}
        </button>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
