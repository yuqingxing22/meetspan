import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import DayBand from "../components/DayBand";
import HeroBand from "../components/HeroBand";
import Icon from "../components/Icon";
import { startTour } from "../components/Tour";
import { avatarColor, initial } from "../lib/avatar";
import { finalizedSessions } from "../lib/finalized";
import { detectTz, formatRange } from "../lib/slots";
import { pollDatesLabel } from "../lib/pollLabel";
import { CARD_LIMIT, usePollCards, type PollCard } from "../lib/usePollCards";
import { usePrefs } from "../lib/prefs";
import { googleFirstName, useUser } from "../lib/useUser";
import { copyText, useToast } from "../lib/useToast";
import { inviteLink, tap } from "../lib/native";
import { t } from "../lib/i18n";

/**
 * The front door. A first-time visitor gets the pitch and a live demo; anyone
 * who has created or answered a poll gets their polls instead, with the
 * create button one tap away.
 */
export default function Home() {
  const { cards, loading, total } = usePollCards();
  return cards.length > 0 ? <Hub cards={cards} loading={loading} total={total} /> : <Landing />;
}

function Landing() {
  const nav = useNavigate();
  return (
    <div className="landing">
      <section className="landing-hero">
        <div className="landing-copy stagger">
          <span className="eyebrow-pill">
            <span className="pulse-dot" />
            {t("No sign-up · Free · Every timezone")}
          </span>
          <h1 className="display">{t("Find a time that works for everyone")}</h1>
          <p className="lede">
            {t("Pick some days, share one link, and each person marks when they're free in their own timezone. MeetSpan finds the overlap.")}
          </p>
          <div className="landing-cta">
            <Link to="/new" className="btn btn-primary btn-xl" onClick={tap}>
              {t("Create a poll")} <Icon name="arrowRight" size={18} />
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-xl"
              onClick={() => {
                nav("/new");
                startTour();
              }}
            >
              <Icon name="help" size={18} /> {t("See how it works")}
            </button>
          </div>
          <p className="landing-note">{t("Takes about a minute. Your guests don't need an account either.")}</p>
        </div>
        <div className="landing-demo">
          <HeroBand />
        </div>
      </section>

      <section className="steps stagger" aria-label={t("How it works")}>
        <article className="step-card">
          <div className="step-art art-days" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => (
              <span key={i} className={[3, 4, 5, 9, 10].includes(i) ? "on" : ""} style={{ ["--i" as string]: i }} />
            ))}
          </div>
          <span className="step-kicker">1</span>
          <h2>{t("Pick the days")}</h2>
          <p>{t("Specific dates or a weekly rhythm, and the hours you'd consider.")}</p>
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
          <span className="step-kicker">2</span>
          <h2>{t("Share one link")}</h2>
          <p>{t("Everyone marks when they're free, shown in their own timezone.")}</p>
        </article>
        <article className="step-card">
          <div className="step-art art-heat" aria-hidden="true">
            {[1, 2, 2, 1, 0, 2, 4, 5, 3, 1, 1, 3, 5, 4, 2, 0, 1, 3, 2, 1].map((l, i) => (
              <span key={i} className={`h${l}${l === 5 ? " best" : ""}`} style={{ ["--i" as string]: i }} />
            ))}
          </div>
          <span className="step-kicker">3</span>
          <h2>{t("See the best time")}</h2>
          <p>{t("MeetSpan ranks the overlap and warns you when it's midnight for someone.")}</p>
        </article>
      </section>

      <section className="perks stagger">
        {(
          [
            ["globe", "Every timezone", "Daylight saving handled. Each person sees their own clock."],
            ["moon", "Kind to night owls", "Late-night and early-morning times are flagged before you pick."],
            ["sparkles", "“If needed” times", "A second tier for times that are possible but not ideal."],
            ["calendar", "Straight to the calendar", "One tap adds the final time to Google or Apple Calendar."],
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

function Hub({ cards, loading, total }: { cards: PollCard[]; loading: boolean; total: number }) {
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
      <header className="hub-head">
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
      </header>

      {active.length > 0 && (
        <Section title={t("Collecting replies")} count={active.length}>
          {active.map((c) => (
            <Card key={c.pollId} card={c} onMessage={show} />
          ))}
        </Section>
      )}
      {guest.length > 0 && (
        <Section title={t("You were invited")} count={guest.length}>
          {guest.map((c) => (
            <Card key={c.pollId} card={c} onMessage={show} />
          ))}
        </Section>
      )}
      {settled.length > 0 && (
        <Section title={t("Settled")} count={settled.length}>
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
  const title = card.title || (meta ? t("Untitled poll") : "");
  const final = meta ? finalizedSessions(meta, participants) : [];
  const weekly = meta?.dateMode === "weekly";
  const today = DateTime.now().setZone(tz).toISODate()!;
  const overdue = !!meta?.deadline && today > meta.deadline;

  let status: { text: string; tone: "ok" | "set" | "muted" } | null = null;
  if (meta) {
    if (final.length > 0) status = { text: t("Time set"), tone: "set" };
    else if (meta.status === "closed") status = { text: t("Closed"), tone: "muted" };
    else status = { text: card.role === "guest" ? t("Open") : t("Collecting"), tone: "ok" };
  }

  return (
    <article className={`pcard${card.fresh > 0 ? " has-fresh" : ""}${!meta ? " loading" : ""}`}>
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
            <span className="skeleton sk-line" />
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
            <span className="pcard-count">{meta ? t("No replies yet") : ""}</span>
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
            onClick={() => {
              copyText(inviteLink(card.pollId));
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
