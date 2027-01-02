import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { DateTime } from "luxon";
import Dialog from "../components/Dialog";
import { usePhoneLayout } from "../components/useGridModel";
import Icon, { type IconName } from "../components/Icon";
import { setAskHost, type Question } from "../lib/ask";
import { getLang } from "../lib/i18n";
import { tick } from "../lib/native";
import { getPrefs } from "../lib/prefs";
import { detectTz, formatSlot } from "../lib/slots";
import { say } from "../lib/social";
import { going, pull, type Pull } from "./stack";
import Thumb from "./Thumb";

interface BarProps {
  title: ReactNode;
  /** Route of the screen above this one. */
  back?: string;
  /** Reachable from several screens: return to the one it was opened from. */
  stacked?: boolean;
  onBack?: () => void;
  /** `onBack` goes back a step inside this screen, which stays where it is. */
  step?: boolean;
  /** "close" for a full-screen task, "back" for a screen in a stack. */
  kind?: "back" | "close";
  /** Show the title from the start, for screens without a large title. */
  pinned?: boolean;
  children?: ReactNode;
}

/** Whether the page has moved past a mark at the top of the screen. */
function useScrolled() {
  const mark = useRef<HTMLSpanElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!mark.current || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    seen.observe(mark.current);
    return () => seen.disconnect();
  }, []);
  return { mark, scrolled: scrolled || undefined };
}

/**
 * The bar at the top of every screen below a tab: one way out on the left,
 * the title once the large one has scrolled away, actions on the right.
 * A swipe in from the left edge does the same as the back button.
 */
export function NavBar({ title, back, stacked, onBack, step, kind = "back", pinned, children }: BarProps) {
  const navigate = useNavigate();
  const { mark, scrolled } = useScrolled();
  const bar = useRef<HTMLElement>(null);
  const leave = () => {
    tick();
    if (onBack) return onBack();
    going.back = true;
    if (stacked && window.history.state?.idx > 0) navigate(-1);
    else navigate(back ?? "/", { replace: true });
  };
  const latest = useRef({ leave, below: back });
  latest.current = { leave, below: stacked || onBack ? undefined : back };

  useEffect(() => {
    if (kind !== "back") return;
    let start: { x: number; y: number } | undefined;
    let held: Pull | undefined;
    // The last moments of the swipe say how fast it was.
    let trail: { x: number; at: number }[] = [];
    const down = (e: TouchEvent) => {
      const p = e.touches[0];
      if (held || e.touches.length > 1) return cancel();
      // The shell keeps a spare bar for pages that are still loading.
      if (p.clientX > 24 || !bar.current?.offsetParent || document.querySelector("dialog[open]")) return;
      start = { x: p.clientX, y: p.clientY };
      trail = [];
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const { clientX, clientY } = e.touches[0];
      const dx = clientX - start.x;
      if (!held) {
        const dy = Math.abs(clientY - start.y);
        if (dy > 12 && dy > dx) return void (start = undefined);
        if (dx < 8) return;
        // A step back changes what is on the screen, not the screen.
        held = step ? { move: () => {}, drop: (away, _, go) => away && go() } : pull(latest.current.below);
      }
      trail = [...trail.filter((p) => e.timeStamp - p.at < 90), { x: clientX, at: e.timeStamp }];
      // It moves from where it is, not from where the finger first came down.
      held.move(dx - 8);
    };
    const up = (e: TouchEvent) => {
      if (start && held) {
        const dx = e.changedTouches[0].clientX - start.x;
        const first = trail[0];
        const speed = first ? (e.changedTouches[0].clientX - first.x) / Math.max(1, e.timeStamp - first.at) : 0;
        // Where it would come to rest decides, so a flick is enough.
        held.drop(dx + speed * 160 > window.innerWidth * .42 && speed > -.2, speed, latest.current.leave);
      }
      start = held = undefined;
    };
    const cancel = () => {
      held?.drop(false, 0, () => {});
      start = held = undefined;
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", cancel);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", up);
      window.removeEventListener("touchcancel", cancel);
    };
  }, [kind, step]);

  return (
    <>
      <span ref={mark} className="ios-nav-mark" aria-hidden="true" />
      <header ref={bar} className="ios-nav" data-kind={kind} data-scrolled={scrolled} data-pinned={pinned || undefined}>
        <button
          type="button"
          className="bar-btn"
          aria-label={kind === "close" ? say("关闭", "Close") : say("返回", "Back")}
          onClick={leave}
        >
          <Icon name={kind === "close" ? "x" : "chevronLeft"} size={22} />
        </button>
        <span className="ios-nav-title" aria-hidden={!pinned || undefined}>{title}</span>
        <span className="ios-nav-actions">{children}</span>
      </header>
    </>
  );
}

/**
 * A tab's large title. It shrinks into a bar as the page scrolls, with the
 * tab's actions beside it the whole way.
 */
export function TabTitle({ title, over, heading, children }: {
  title: ReactNode;
  /** A line above the title that scrolls away. */
  over?: ReactNode;
  heading?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}) {
  const { mark, scrolled } = useScrolled();
  return (
    <>
      {over && <p className="ios-over">{over}</p>}
      <span className="ios-top-mark" ref={mark} aria-hidden="true" />
      <header className="ios-top" data-scrolled={scrolled}>
        <h1 className="page-title" ref={heading} tabIndex={-1}>{title}</h1>
        {children && <span className="ios-nav-actions">{children}</span>}
      </header>
    </>
  );
}

/** The one action a full-screen task leads to, always within reach of a thumb. */
export function BottomBar({ note, children }: { note?: ReactNode; children: ReactNode }) {
  const [root, setRoot] = useState<Element | null>(null);
  useEffect(() => setRoot(document.querySelector(".ios-app")), []);
  return root && createPortal(
    <div className="ios-bar">
      <div>
        {note && <div className="ios-bar-note">{note}</div>}
        {children}
      </div>
    </div>,
    root,
  );
}

export function Segments<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { id: T; label: ReactNode }[];
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div className="ios-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={o.id}
          aria-pressed={o.id === value}
          onClick={() => {
            if (o.id === value) return;
            tick();
            onChange(o.id);
          }}
        >
          {o.label}
        </button>
      ))}
      <Thumb />
    </div>
  );
}

/** A titled group of rows on one surface. */
export function Group({ title, note, children }: { title?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="ios-section">
      {title && <h2>{title}</h2>}
      <div className="ios-rows">{children}</div>
      {note && <p className="ios-footnote">{note}</p>}
    </section>
  );
}

export function RowButton({ icon, label, value, onClick, danger, chevron = true }: {
  icon?: IconName;
  label: ReactNode;
  value?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  chevron?: boolean;
}) {
  return (
    <button type="button" className="ios-line" data-danger={danger || undefined} onClick={onClick}>
      {icon && <Icon name={icon} size={20} className="ios-line-icon" />}
      <span className="ios-line-label">{label}</span>
      {value && <span className="ios-line-value">{value}</span>}
      {chevron && <Icon name="chevronRight" size={16} className="ios-line-chevron" />}
    </button>
  );
}

/** The day a poll starts or a meeting is on, at the head of its row. */
export function DateTile({ at, zone, isNew }: { at: number; zone?: string; isNew?: boolean }) {
  const day = DateTime.fromMillis(at, { zone: zone ?? (getPrefs().tz || detectTz()) });
  return (
    <span className="poll-date" aria-hidden="true" data-new={isNew || undefined}>
      <small>{day.toFormat(getLang() === "zh" ? "M月" : "LLL")}</small><b>{day.toFormat("d")}</b>
    </span>
  );
}

/** A moment in the reader's time zone, written the way times are everywhere else. */
export const moment = (ms: number, zone: string = getPrefs().tz || detectTz()) => formatSlot(ms, zone);

/** Shows `ask()` questions as an alert in the app's own language. */
export function AskHost() {
  const [open, setOpen] = useState<{ q: Question; done: (yes: boolean) => void }>();
  useEffect(() => {
    setAskHost((q) => new Promise((resolve) => setOpen((prev) => {
      prev?.done(false);
      return { q, done: resolve };
    })));
    return () => setAskHost(undefined);
  }, []);
  if (!open) return null;
  const finish = (yes: boolean) => {
    setOpen(undefined);
    open.done(yes);
  };
  const { title, body, yes, no, danger } = open.q;
  return (
    <Dialog title={title} alert className="modal-narrow" onClose={() => finish(false)}>
      {body && <p className="modal-text">{body}</p>}
      <div className="btn-row modal-actions">
        <button type="button" className="btn btn-ghost" onClick={() => finish(false)}>
          {no ?? say("取消", "Cancel")}
        </button>
        <button type="button" className={danger ? "btn btn-danger" : "btn btn-primary"} onClick={() => finish(true)}>
          {yes}
        </button>
      </div>
    </Dialog>
  );
}

/** Says that what follows is the copy on this phone, and how old it is. */
export function OfflineNote({ at, now = Date.now(), retry }: { at?: number; now?: number; retry: () => void }) {
  const zone = getPrefs().tz || detectTz();
  const made = DateTime.fromMillis(at ?? now, { zone });
  const today = made.hasSame(DateTime.fromMillis(now, { zone }), "day");
  const time = made.toFormat(today ? "h:mm a" : getLang() === "zh" ? "M月d日 h:mm a" : "LLL d, h:mm a");
  return (
    <div className="offline-note" role="status">
      <span><b>{navigator.onLine === false ? say("没有网络", "No connection") : say("暂时无法更新", "Can’t update right now")}</b>{at ? say("显示的是 " + time + " 的内容", "Showing what was here at " + time) : say("显示的是上次打开时的内容", "Showing what was here last time")}</span>
      <button type="button" onClick={() => { tick(); retry(); }}>{say("重试", "Retry")}</button>
    </div>
  );
}

/** How to mark times in the phone's list, said where the save state appears afterwards. The iPad grid explains itself above. */
export function useTapHint(): string {
  return usePhoneLayout() ? say("点一次有空，再点一次勉强可以", "Tap for free, twice for if needed") : "";
}
