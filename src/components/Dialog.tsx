import { useLayoutEffect, useRef, type ReactNode } from "react";
import Icon from "./Icon";
import { t } from "../lib/i18n";
import { nativeUI } from "../lib/nativeUI";

interface Props {
  title: string;
  onClose: () => void;
  busy?: boolean;
  alert?: boolean;
  className?: string;
  children: ReactNode;
}

// The native top layer keeps the page inert and restores the opener on close.
// One scroll area lets the heading and actions stay reachable on short screens.
export default function Dialog({ title, onClose, busy, alert, className = "", children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // The browser focuses the close button, which draws a ring around it.
    // Start on the sheet itself; the first Tab still reaches that button.
    if (document.activeElement?.closest(".modal-head")) sheet.current?.focus({ preventScroll: true });
    const release = nativeUI.sheet?.(dialog);
    return () => {
      release?.();
      dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal-backdrop"
      role={alert ? "alertdialog" : "dialog"}
      aria-label={title}
      aria-modal="true"
      aria-busy={busy}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (!busy && e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={sheet} tabIndex={-1} className={`modal ${className}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="btn btn-ghost btn-sm icon-only" aria-label={t("Close")} disabled={busy} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
          {nativeUI.sheet && !alert && (
            <button type="button" className="sheet-done" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>{t("Done")}</button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  );
}
