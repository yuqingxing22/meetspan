import type { ReactNode } from "react";
import { getLang, t } from "../lib/i18n";
import Icon from "./Icon";

/** Share the first paint with the interactive page, including the primary action. */
export default function LandingCopy({ children, native = false }: { children?: ReactNode; native?: boolean }) {
  const zh = getLang() === "zh";
  return (
    <div className="landing-copy">
      <span className="landing-intro">
        <Icon name="globe" size={17} />
        {t("Free to use · No sign-up required")}
      </span>
      {native ? (
        <h1 className="display">
          {zh ? <>跨时区开会，<br /><em>几点最合适？</em></> : <>Find a time that works <em>for everyone</em></>}
        </h1>
      ) : (
        <hgroup className="landing-heading">
          <h1 className="display">{t("MeetSpan")}</h1>
          <p>{zh ? <>跨时区开会，<em>几点最合适？</em></> : <>Find a time that works <em>for everyone</em></>}</p>
        </hgroup>
      )}
      <p className="lede">
        {t("Share a poll and let everyone choose when they’re free in their own time zone. MeetSpan shows you which times work best.")}
      </p>
      <div className="landing-cta">
        {children ?? (
          <>
            <a href="#/new" className="btn btn-primary btn-xl">
              {t("Create a poll")} <Icon name="arrowRight" size={18} />
            </a>
            <a href="#/new?tour=1" className="btn btn-ghost btn-xl">
              <Icon name="help" size={18} /> {t("Take a tour")}
            </a>
          </>
        )}
      </div>
    </div>
  );
}

/** Static home page only. Reserve the preview's space without guessing a visitor's clock. */
export function LandingPreview() {
  return (
    <div className="landing-demo" aria-hidden="true">
      <div className="card heroband hero-pending">
        <div className="heroband-head">
          <h2><Icon name="globe" size={17} />{t("Time zone preview")}</h2>
        </div>
        <div className="heroband-time"><span /></div>
        <div className="heroband-axis"><div className="dayband"><div className="dayband-track" /></div></div>
        <p className="heroband-guide">{t("Loading…")}</p>
        <ul className="heroband-people">
          {[0, 1, 2].map((n) => <li key={n}><span /><span /><span /></li>)}
        </ul>
      </div>
    </div>
  );
}
