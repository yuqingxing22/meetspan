import type { ReactNode } from "react";
import { getLang, t } from "../lib/i18n";
import Icon from "./Icon";

/** Share the first paint with the interactive page, including the primary action. */
export default function LandingCopy({ children }: { children?: ReactNode }) {
  return (
    <div className="landing-copy">
      <span className="landing-intro">
        <Icon name="globe" size={17} />
        {t("Free to use · No sign-up required")}
      </span>
      <h1 className="display">
        {getLang() === "zh" ? (
          <>跨时区开会，<br /><em>几点最合适？</em></>
        ) : (
          <>Find a time that works <em>for everyone</em></>
        )}
      </h1>
      <p className="lede">
        {t("Share a poll and let everyone choose when they’re free in their own time zone. MeetSpan shows you which times work best.")}
      </p>
      <div className="landing-cta">
        {children ?? (
          <a href="#/new" className="btn btn-primary btn-xl">
            {t("Create a poll")} <Icon name="arrowRight" size={18} />
          </a>
        )}
      </div>
    </div>
  );
}
