import { useState } from "react";
import Icon from "./Icon";
import SignInButtons from "./SignInButtons";
import { deleteMyAccount, isFirebaseConfigured, signInProvider, signOutToAnonymous } from "../firebase";
import { listAnsweredPolls } from "../lib/adminStore";
import { mailerEnabled } from "../lib/mailer";
import { canSignIn } from "../lib/native";
import { useUser } from "../lib/useUser";
import { getLang, t } from "../lib/i18n";

/**
 * Settings → Account. An account is optional: it only carries your polls,
 * weekly schedule and settings to your other devices. Signed in, this is also
 * where you sign out or delete the account with everything in it.
 */
export default function AccountCard() {
  const user = useUser();
  const [deleting, setDeleting] = useState(false);
  if (!isFirebaseConfigured || !user) return null;
  const signedIn = !user.isAnonymous;
  if (!signedIn && !canSignIn) return null;

  const provider = signInProvider(user);
  const name = user.displayName || user.email || t("Signed in");
  // Apple can hide the real address behind a relay one; show it as what it is.
  const relay = !!user.email && /@privaterelay\.appleid\.com$/i.test(user.email);

  return (
    <section className="card settings-card account-card" id="account">
      <h2>{t("Account")}</h2>
      {!signedIn ? (
        <>
          <p className="hint">
            {t("Optional. Signing in keeps your polls, weekly schedule and settings on all your devices. Everything else works the same without an account.")}
          </p>
          <SignInButtons />
        </>
      ) : (
        <>
          <div className="account-who">
            {user.photoURL ? (
              <img className="account-photo" src={user.photoURL} alt="" width={44} height={44} referrerPolicy="no-referrer" />
            ) : (
              <span className="avatar account-avatar" aria-hidden="true">
                {name.charAt(0).toUpperCase()}
              </span>
            )}
            <div className="account-lines">
              <b>{name}</b>
              <span>
                {provider === "apple.com" ? t("Signed in with Apple") : provider === "google.com" ? t("Signed in with Google") : t("Signed in")}
                {user.email && !relay ? ` · ${user.email}` : ""}
                {relay ? ` · ${t("email hidden by Apple")}` : ""}
              </span>
            </div>
          </div>
          <div className="btn-row">
            <button type="button" className="btn btn-sm" onClick={() => void signOutToAnonymous()}>
              {t("Sign out")}
            </button>
            {mailerEnabled && (
              <button type="button" className="btn btn-sm btn-danger-ghost" onClick={() => setDeleting(true)}>
                <Icon name="trash" size={14} /> {t("Delete account…")}
              </button>
            )}
          </div>
          <p className="setting-note account-note">
            {t("Signing out keeps your polls safe in your account; this device goes back to a fresh, signed-out state.")}
          </p>
        </>
      )}
      {deleting && <DeleteAccountModal onClose={() => setDeleting(false)} />}
    </section>
  );
}

function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const word = getLang() === "zh" ? "删除" : "delete";
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmed = typed.trim().toLowerCase() === word;

  async function run() {
    setBusy(true);
    setError("");
    try {
      await deleteMyAccount(listAnsweredPolls().map((p) => p.pollId));
      // Nothing of the old account may linger on this device either (the language choice stays).
      try {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("meetspan.") && key !== "meetspan.lang") localStorage.removeItem(key);
        }
      } catch {
        /* private mode */
      }
      window.location.hash = "#/";
      window.location.reload();
    } catch (e) {
      console.error("account deletion failed", e);
      setError(t("Couldn't delete the account. Please try again, or write to privacy@meetspan.app."));
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal modal-narrow" role="alertdialog" aria-label={t("Delete your account?")} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{t("Delete your account?")}</h2>
        </div>
        <p className="modal-text">{t("This deletes, for good:")}</p>
        <ul className="delete-list">
          <li>{t("every poll you created, with everyone's replies and email addresses")}</li>
          <li>{t("your own replies in other people's polls")}</li>
          <li>{t("your weekly schedule, settings and email templates")}</li>
          <li>{t("the account itself")}</li>
        </ul>
        <p className="hint">{t("It can't be undone, and we can't restore anything afterwards.")}</p>
        <label className="field delete-confirm">
          <span className="field-label">{t("To confirm, type “{word}” below", { word })}</span>
          <input
            type="text"
            value={typed}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && confirmed && !busy) void run();
            }}
          />
        </label>
        {error && <p className="error-text">{error}</p>}
        <div className="btn-row modal-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn btn-danger" disabled={busy || !confirmed} onClick={() => void run()}>
            {busy ? t("Deleting…") : t("Delete account")}
          </button>
        </div>
      </div>
    </div>
  );
}
