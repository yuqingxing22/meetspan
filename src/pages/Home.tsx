import { useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { DateTime } from "luxon";
import DayBand from "../components/DayBand";
import HeroBand from "../components/HeroBand";
import Icon from "../components/Icon";
import Instruction from "../components/Instruction";
import { avatarColor, initial } from "../lib/avatar";
import { sessionsInFirstWeek } from "../lib/repeat";
import { finalizedSessions } from "../lib/finalized";
import { detectTz, formatRange } from "../lib/slots";
import { pollDatesLabel } from "../lib/pollLabel";
import { CARD_LIMIT, usePollCards, type PollCard } from "../lib/usePollCards";
import { usePrefs } from "../lib/prefs";
import { googleFirstName, useUser } from "../lib/useUser";
import { copyText, useToast } from "../lib/useToast";
import { inviteLink, isNative, tap } from "../lib/native";
import { t } from "../lib/i18n";
import LandingCopy from "../components/LandingCopy";

/**
 * The front door. A first-time visitor gets the pitch and a live demo; anyone
 * who has created or answered a poll gets their polls instead, with the
 * create button one tap away.
 */
export default function Home() {
  const state = usePollCards();
  return (
    <>
      {state.failed && (
        <div className="notice notice-warn connection-notice">
          <span role="alert">{t("Some polls or replies couldn’t be loaded.")}</span>
          <button type="button" className="btn btn-sm" onClick={state.retry}>{t("Try again")}</button>
        </div>
      )}
      {state.cards.length ? <Hub {...state} /> : <Landing />}
    </>
  );
}

function Landing() {
  const content = useOutletContext<{ emptyHome?: React.ReactElement } | undefined>();
  if (content?.emptyHome) return content.emptyHome;
  return (
    <div className="landing">
      <section className="landing-hero">
        <LandingCopy native={isNative}>
          <Link to="/new" className="btn btn-primary btn-xl" onClick={tap}>
            {t("Create a poll")} <Icon name="arrowRight" size={18} />
          </Link>
          <Link to="/new?tour=1" className="btn btn-ghost btn-xl">
            <Icon name="help" size={18} /> {t("Take a tour")}
          </Link>
        </LandingCopy>
        <div className="landing-demo">
          <HeroBand />
        </div>
      </section>

      <section className="steps stagger" aria-label={t("How it works")}>
        <article className="step-card">
          <div className="step-art art-days" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => (
              <span key={i} className={[3, 4, 5, 9, 10].includes(i) ? "on" : ""} />
            ))}
          </div>
          <h2><span className="step-kicker">1</span>{t("Pick the days")}</h2>
          <p><Instruction>{t("Choose dates and hours for a one-time meeting or a weekly series.")}</Instruction></p>
        </article>
        <article className="step-card">
          <div className="step-art art-link" aria-hidden="true">
            <span className="art-link-pill">
              <Icon name="share" size={14} /> meetspan.app/…
            </span>
            <span className="art-link-ava a1">M</span>
            <span className="art-link-ava a2">A</span>
            <span className="art-link-ava a3">P</span>
          </div>
          <h2><span className="step-kicker">2</span>{t("Share the invite link")}</h2>
          <p><Instruction>{t("Guests mark when they’re free in their own time zone. No account needed.")}</Instruction></p>
        </article>
        <article className="step-card">
          <div className="step-art art-heat" aria-hidden="true">
            {[1, 2, 2, 1, 0, 2, 4, 5, 3, 1, 1, 3, 5, 4, 2, 0, 1, 3, 2, 1].map((l, i) => (
              <span key={i} className={`h${l}${l === 5 ? " best" : ""}`} />
            ))}
          </div>
          <h2><span className="step-kicker">3</span>{t("Choose a time")}</h2>
          <p><Instruction>{t("Compare the suggested times, then confirm one and send a calendar invite.")}</Instruction></p>
        </article>
      </section>

      <section className="perks stagger">
        {(
          [
            ["globe", "Automatic time conversion", "Everyone sees local times, including daylight saving changes."],
            ["moon", "Late-night alerts", "See who would have to meet late at night or early in the morning."],
            ["sparkles", "Flexible availability", "Mark a time as “If needed” when you can make it but prefer another slot."],
            ["calendar", "Calendar invites", "Add the confirmed time to your calendar or share a calendar file."],
          ] as const
        ).map(([icon, title, body]) => (
          <div key={title} className="perk">
            <span className="perk-icon">
              <Icon name={icon} size={18} />
            </span>
            <h3>{t(title)}</h3>
            <p>{t(body)}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

function greeting(): string {
  const h = DateTime.now().hour;
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Hub({ cards, loading, total, more, showMore }: ReturnType<typeof usePollCards>) {
  const prefs = usePrefs();
  const user = useUser();
  const { show, node } = useToast();
  const name = prefs.name || googleFirstName(user);
  const mine = cards.filter((c) => c.role === "organizer");
  const guest = cards.filter((c) => c.role === "guest");
  const active = mine.filter((c) => !c.meta || (c.meta.status === "open" && !c.meta.finalized));
  const settled = mine.filter((c) => c.meta && (c.meta.status === "closed" || c.meta.finalized));
  const fresh = mine.reduce((n, c) => n + c.fresh, 0);

  return (
    <div className="hub">
      {isNative ? (
        fresh > 0 && <p className="ios-replies" role="status">
          {t(fresh === 1 ? "1 new reply since your last visit" : "{n} new replies since your last visit", { n: fresh })}
        </p>
      ) : <header className="hub-head">
        <div>
          <p className="hub-hello">{name ? t(`${greeting()}, {name}`, { name }) : t(greeting())}</p>
          <h1 className="page-title">
            {fresh > 0
              ? t(fresh === 1 ? "1 new reply since your last visit" : "{n} new replies since your last visit", { n: fresh })
              : t("Your polls")}
          </h1>
        </div>
        <Link to="/new" className="btn btn-primary btn-lg hub-new" onClick={tap}>
          <Icon name="plus" size={18} /> {t("New poll")}
        </Link>
      </header>}

      {active.length > 0 && (
        <Section title={t("Collecting replies")} count={active.length}>
          {active.map((c) => (
            <Card key={c.pollId} card={c} onMessage={show} />
          ))}
        </Section>
      )}
      {guest.length > 0 && (
        <Section title={t("Invitations")} count={guest.length}>
          {guest.map((c) => (
            <Card key={c.pollId} card={c} onMessage={show} />
          ))}
        </Section>
      )}
      {more && (
        <button type="button" className="btn btn-sm" onClick={showMore}>
          {t("Show more invitations")} <Icon name="chevronDown" size={14} />
        </button>
      )}
      {settled.length > 0 && (
        <Section title={t("Confirmed or closed")} count={settled.length}>
          {settled.map((c) => (
            <Card key={c.pollId} card={c} onMessage={show} />
          ))}
        </Section>
      )}

      {total > CARD_LIMIT && (
        <Link to="/settings?tab=polls" className="hub-more">
          {t("All {n} polls", { n: total })} <Icon name="arrowRight" size={14} />
        </Link>
      )}
      {loading && <span className="sr-only">{t("Loading…")}</span>}
      {node}
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="hub-section">
      <h2 className="hub-section-title">
        {title} <span className="count-badge">{count}</span>
      </h2>
      <div className="pcards stagger">{children}</div>
    </section>
  );
}

function Card({ card, onMessage }: { card: PollCard; onMessage: (m: string) => void }) {
  const nav = useNavigate();
  const [copied, setCopied] = useState(false);
  const { meta, participants = [] } = card;
  const tz = usePrefs().tz || detectTz();
  const to =
    card.role === "guest"
      ? `/p/${card.pollId}`
      : card.token
      ? `/o/${card.pollId}?k=${card.token}`
      : `/o/${card.pollId}`;
  const title = card.title || (meta || card.failed ? t("Untitled poll") : "");
  const final = meta ? sessionsInFirstWeek(meta, finalizedSessions(meta, participants)) : [];
  const weekly = meta?.dateMode === "weekly";
  const today = DateTime.now().setZone(tz).toISODate()!;
  const overdue = !!meta?.deadline && today > meta.deadline;

  let status: { text: string; tone: "ok" | "set" | "muted" } | null = null;
  if (card.failed) status = { text: t("Couldn’t load details"), tone: "muted" };
  if (meta) {
    if (final.length > 0) status = { text: t("Time set"), tone: "set" };
    else if (meta.status === "closed") status = { text: t("Closed"), tone: "muted" };
    else status = { text: card.role === "guest" ? t("Open") : t("Collecting"), tone: "ok" };
  }

  return (
    <article className={`pcard${card.fresh > 0 ? " has-fresh" : ""}${!meta && !card.failed ? " loading" : ""}`}>
      <Link to={to} className="pcard-main">
        <div className="pcard-top">
          {status ? (
            <span className={`status-pill ${status.tone === "ok" ? "ok" : status.tone === "set" ? "set" : "muted"}`}>
              <span className="dot" />
              {status.text}
            </span>
          ) : (
            <span className="skeleton sk-pill" />
          )}
          {card.fresh > 0 && <span className="fresh-badge">{t("+{n} new", { n: card.fresh })}</span>}
        </div>
        <h3 className="pcard-title">{title || <span className="skeleton sk-title" />}</h3>
        {meta ? (
          <p className="pcard-sub">
            {card.role === "guest" && meta.organizerName ? `${t("From {name}", { name: meta.organizerName })} · ` : ""}
            {pollDatesLabel(meta, { short: true })}
          </p>
        ) : (
          <p className="pcard-sub">
            {card.failed ? t("Open this poll to try again.") : <span className="skeleton sk-line" />}
          </p>
        )}

        {meta && final.length > 0 && (
          <div className="pcard-final">
            <span className="pcard-final-time">{formatRange(final[0].startMs, final[0].endMs, tz, weekly)}</span>
            {final.length > 1 && <span className="muted small">{t("+{n} more", { n: final.length - 1 })}</span>}
            {participants.length > 0 && (
              <DayBand
                compact
                startMs={final[0].startMs}
                people={participants.map((p) => ({ id: p.id, name: p.codename, tz: p.tz }))}
              />
            )}
          </div>
        )}

        <div className="pcard-foot">
          {participants.length > 0 ? (
            <>
              <span className="avatar-stack">
                {participants.slice(0, 5).map((p) => (
                  <span key={p.id} className="avatar" style={{ background: avatarColor(p.id) }} title={p.codename}>
                    {initial(p.codename)}
                  </span>
                ))}
                {participants.length > 5 && <span className="avatar avatar-more">+{participants.length - 5}</span>}
              </span>
              <span className="pcard-count">
                {t(participants.length === 1 ? "1 reply" : "{n} replies", { n: participants.length })}
              </span>
            </>
          ) : (
            <span className="pcard-count">
              {card.failed && meta ? t("Couldn’t load replies") : card.participants ? t("No replies yet") : ""}
            </span>
          )}
          {meta?.deadline && final.length === 0 && meta.status === "open" && (
            <span className={`pcard-deadline${overdue ? " passed" : ""}`}>
              <Icon name="clock" size={13} />
              {DateTime.fromISO(meta.deadline).toFormat("LLL d")}
            </span>
          )}
        </div>
      </Link>
      {card.role === "organizer" && meta && (
        <div className="pcard-actions">
          <button
            type="button"
            className={`icon-btn icon-btn-quiet${copied ? " done" : ""}`}
            aria-label={t("Copy invite link")}
            title={t("Copy invite link")}
            onClick={async () => {
              if (!(await copyText(inviteLink(card.pollId)))) {
                onMessage(t("Couldn’t copy the link. Open the poll to share it manually."));
                return;
              }
              setCopied(true);
              tap();
              onMessage(t("Invite link copied"));
              window.setTimeout(() => setCopied(false), 1600);
            }}
          >
            <Icon name={copied ? "check" : "copy"} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-quiet"
            aria-label={t("Use as a template for a new poll")}
            title={t("Use as a template for a new poll")}
            onClick={() => nav(`/new?from=${card.pollId}`)}
          >
            <Icon name="repeat" />
          </button>
        </div>
      )}
    </article>
  );
}
