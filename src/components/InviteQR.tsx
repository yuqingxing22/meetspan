import { useEffect, useRef, useState } from "react";
import { isLocalPreview } from "../lib/native";
import Icon from "./Icon";
import { t } from "../lib/i18n";

/**
 * QR code for the invite link, e.g. to show on a slide or let someone across
 * the table scan it. Rendered to a canvas so it can be saved as a PNG.
 */
export default function InviteQR({ url, title, compact }: { url: string; title?: string; compact?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [qr, setQr] = useState<typeof import("qrcode.react") | null | undefined>();

  // Only fetch the encoder once a code is actually requested. Keep the invite
  // link and the rest of the page usable on a slow or interrupted connection.
  useEffect(() => {
    let live = true;
    import("qrcode.react").then(
      (module) => { if (live) setQr(module); },
      () => { if (live) setQr(null); }
    );
    return () => { live = false; };
  }, []);

  function download() {
    const canvas = wrap.current?.querySelector("canvas");
    if (!canvas) return;
    const a = document.createElement("a");
    const base = (title || "meetspan-invite")
      .replace(/[^\w-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase();
    a.download = `${base || "meetspan-invite"}-qr.png`;
    a.href = canvas.toDataURL("image/png");
    a.click();
  }

  const size = compact ? 104 : 204;
  const code = (
    <div className="qr-code" ref={wrap} style={{ width: size, aspectRatio: "1" }}>
      {qr ? (
        <qr.QRCodeCanvas
          value={url}
          size={640}
          style={{ width: size, height: size }}
          marginSize={4}
          fgColor="#14151A"
          bgColor="#FFFFFF"
          level="M"
          title={t("QR code for the invite link")}
        />
      ) : (
        <span className="hint" role="status">
          {qr === null ? t("QR code unavailable. Share the invite link instead.") : t("Loading…")}
        </span>
      )}
    </div>
  );

  if (compact) {
    return (
      <div className="qr-compact">
        {code}
        <button type="button" className="qr-download" onClick={download} disabled={!qr}>
          <Icon name="download" size={14} /> {t("Download QR code")}
        </button>
      </div>
    );
  }

  return (
    <div className="qr-box">
      {code}
      <div className="qr-side">
        <p>{t(isLocalPreview() ? "Local preview only. This link and QR code work on this computer only." : "Scan the code to open the poll, or download it to share.")}</p>
        <button type="button" className="btn btn-sm" onClick={download} disabled={!qr}>
          <Icon name="download" /> {t("Download PNG")}
        </button>
      </div>
    </div>
  );
}
