import { useState } from "react";
import { connect } from "../firebase";
import { t } from "../lib/i18n";

export default function ConnectionNotice({ draft = false, guest = false, onRetry }: { draft?: boolean; guest?: boolean; onRetry?: () => void }) {
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="notice notice-warn connection-notice">
      <span role="alert">
        <b>{t("Couldn’t connect to MeetSpan")}</b>{" "}
        {draft
          ? t("Check your connection and try again. Your draft will stay on this page.")
          : guest
          ? t("Check your connection and try again. If the problem continues, contact the organizer.")
          : t("Check your connection and try again. If the problem continues, contact support.")}
      </span>
      <button
        className="btn btn-sm"
        type="button"
        disabled={retrying}
        onClick={async () => {
          if (onRetry) return onRetry();
          setRetrying(true);
          await connect();
          setRetrying(false);
        }}
      >
        {retrying ? t("Connecting…") : t("Try again")}
      </button>
    </div>
  );
}
