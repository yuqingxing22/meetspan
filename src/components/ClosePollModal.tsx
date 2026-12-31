import Dialog from "./Dialog";
import { t } from "../lib/i18n";

interface Props {
  title: string;
  busy: boolean;
  failed: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks the organizer to confirm before a poll stops taking answers. */
export default function ClosePollModal({ title, busy, failed, onCancel, onConfirm }: Props) {
  return (
    <Dialog title={t("Close this poll?")} onClose={onCancel} busy={busy} alert className="modal-narrow">
        <p className="modal-text">
          {t("“{title}” will stop taking answers: guests can still see it, but can't add or change their times.", {
            title: title || t("Untitled poll"),
          })}
        </p>
        <p className="hint">{t("Nothing is deleted. You can reopen the poll any time.")}</p>
        {failed && <p role="alert" className="error-text">{t("Couldn’t close this poll. It’s still open. Try again.")}</p>}
        <div className="btn-row modal-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={onCancel}>
            {t("Cancel")}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onConfirm}>
            {busy ? t("Closing…") : t("Close poll")}
          </button>
        </div>
    </Dialog>
  );
}
