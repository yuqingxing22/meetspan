import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../lib/i18n";
import { isNative } from "../lib/native";
import { say } from "../lib/social";
import Instruction from "./Instruction";

interface Step {
  /** `data-tour` value of the element to point at. Steps whose target isn't on the page are skipped. */
  target: string;
  /** Controls to spotlight if the whole section and the instructions cannot fit together. */
  compact?: string;
  title: string;
  body: string;
}

const STEPS: Step[] = [
  {
    target: "basics",
    compact: ":scope > .field, .poll-identity > .field",
    title: "Name your meeting",
    body: "A meeting name and your name help guests recognize the invitation. Both are optional.",
  },
  {
    target: "tz",
    title: "Choose your time zone",
    body: "The days and hours you pick are read in this time zone. Each guest sees them converted to their own. MeetSpan remembers your choice for next time.",
  },
  {
    target: "days",
    compact: ".cal",
    title: "Pick the days",
    body: "Select dates on the calendar or choose “Repeats weekly” for a recurring meeting.",
  },
  {
    target: "hours",
    compact: ".preset-grid",
    title: "Set the hours",
    body: "Choose a preset or set your own hours. Your three most recent custom time ranges appear here.",
  },
  {
    target: "create",
    compact: ".meta-list, .btn-primary",
    title: "Create and share",
    body: "Review the dates and hours, then create your poll. Send guests the invite link and keep the organizer link private.",
  },
  {
    target: "polls",
    title: "Your polls",
    body: "Your polls live on the home page, with replies and the final time at a glance. To close or delete several at once, go to Settings → Your polls.",
  },
  {
    target: "settings",
    title: "Settings",
    body: "Switch between light and dark, change the theme color, text size and clock, set your usual weekly times, and manage all your polls.",
  },
];

type Rect = { top: number; left: number; width: number; height: number };
/** Where the card sits: under the target, over it, or pinned to the bottom (tall targets). */
type Placement = "below" | "above" | "pinned";

const PAD = 8;
const GAP = 12;
const HEADER_GAP = 16;
const MOVE_MS = 450;

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a: Rect, b: Rect, k: number): Rect => ({
  top: a.top + (b.top - a.top) * k,
  left: a.left + (b.left - a.left) * k,
  width: a.width + (b.width - a.width) * k,
  height: a.height + (b.height - a.height) * k,
});

function targetOf(step: Step | undefined): Element | null {
  if (!step) return null;
  // The same target can exist twice (top bar on wide screens, tab bar on phones): take the one on screen.
  const all = Array.from(document.querySelectorAll(`[data-tour="${step.target}"]`));
  return all.find((el) => (el as HTMLElement).offsetParent !== null || el.getClientRects().length > 0) ?? null;
}

function padded(el: Element, selector?: string): Rect {
  const parts = selector ? Array.from(el.querySelectorAll(selector)) : [];
  const boxes = (parts.length ? parts : [el]).map((part) => part.getBoundingClientRect());
  const top = Math.min(...boxes.map((box) => box.top)) - PAD;
  const left = Math.min(...boxes.map((box) => box.left)) - PAD;
  const width = Math.max(...boxes.map((box) => box.right)) + PAD - left;
  const height = Math.max(...boxes.map((box) => box.bottom)) + PAD - top;
  return { top, left, width, height };
}

/**
 * A step-by-step spotlight over the create page. Esc or “Skip” ends it.
 *
 * Positions are set straight on the elements every animation frame (no React
 * re-render), so the spotlight follows the page while it scrolls, and glides
 * from one target to the next with an ease-in-out curve.
 */
export default function Tour({ onClose }: { onClose: () => void }) {
  const [steps, setSteps] = useState<Step[]>([]);
  // The form shares our Suspense boundary. Only measure after its DOM is mounted,
  // even if a slow request delayed the route or the visitor opened a direct link.
  useLayoutEffect(() => {
    const steps = isNative ? [
      ...STEPS.slice(0, -2),
      { target: "polls", title: say("排期", "Polls"),
        body: say("在这里查看排期和回复。要整理旧排期，打开「我的」里的「管理排期」。",
          "See polls and replies here. To organize older polls, open Me and choose Manage polls.") },
      { target: "contacts", title: say("一起", "Together"),
        body: say("登录后通过邀请码添加好友，或建立小组，一起选时间并用固定回复沟通。",
          "Sign in to add friends by invitation code or create groups. Plan together and coordinate with preset replies.") },
      { target: "alerts", title: say("通知", "Alerts"),
        body: say("在这里回复邀请、查看改期和确认结果。想收到系统提醒，可以在「我的」中开启。",
          "Respond to invitations and check changes here. Turn on push alerts in Me if you want reminders.") },
      { target: "settings", title: say("我的", "Me"),
        body: say("登录、编辑资料、切换语言和外观，都在这里。你也可以随时重看教程。",
          "Sign in, edit your profile, change language or appearance, and revisit this tour here.") },
    ] : STEPS;
    setSteps(steps.filter((s) => targetOf(s)));
  }, []);
  const [i, setI] = useState(0);
  const step = steps[i];
  const privateMode = !!document.querySelector('[data-private-poll="yes"]');
  const privateText: Record<string,string> = {
    basics: say("选择好友或小组成员。对方会看到你的显示名称和会议标题。","Choose friends or group members. They will see your display name and meeting title."),
    days: say("选择这次会议的候选日期。","Choose possible dates for this meeting."),
    create: say("核对受邀人数和时段后发送。对方将在通知中收到邀请。","Check guests and times, then send the invitation to their notifications."),
    polls: say("首页可以查看待处理、我发起的和已确认的排期。","Find pending, hosted and confirmed polls on the home page."),
  };
  const spotRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const shown = useRef<Rect | null>(null);
  /** A glide in progress: to where the target will be once the page has scrolled to `scrollTop`. */
  const move = useRef<{ from: Rect; to: Rect; start: number; scrollTop: number } | null>(null);
  const placement = useRef<Placement>("below");
  const focus = useRef<string>();

  // New step: plan the scroll so the target and the card both fit, then glide there.
  useLayoutEffect(() => {
    const el = targetOf(step);
    const bounds = frameRef.current?.getBoundingClientRect();
    if (!step || !el || !bounds || !popRef.current) return;
    const popH = popRef.current.offsetHeight;
    focus.current = undefined;
    const glide = (to: Rect, scrollTop: number) => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      move.current = { from: shown.current ?? to, to, start: performance.now(), scrollTop };
    };

    if (el.closest(".topbar, .tabbar")) {
      // The top bar and tab bar never scroll away.
      placement.current = el.closest(".tabbar") ? "above" : "below";
      glide(padded(el), window.scrollY);
      return;
    }
    const header = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
    const start = Math.max(bounds.top, header + HEADER_GAP);
    const room = bounds.bottom - start;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const space = GAP + popH;

    // Measure where the target lands at that scroll position (sticky columns
    // don't move with the page), then go back and scroll there smoothly. All
    // before the next paint, so the jump is never seen.
    const startTop = window.scrollY;
    const plan = (selector?: string) => {
      const r = padded(el, selector);
      const wanted = r.top + window.scrollY - start - Math.max(0, room - r.height - space) / 2;
      const top = Math.round(Math.max(0, Math.min(wanted, maxScroll)));
      window.scrollTo({ top, behavior: "instant" });
      const landed = padded(el, selector);
      const above = landed.top - bounds.top;
      const below = bounds.bottom - landed.top - landed.height;
      return { top, landed, above, below };
    };
    let { top, landed, above, below } = plan();
    if (step.compact && Math.max(above, below) < space) {
      focus.current = step.compact;
      ({ top, landed, above, below } = plan(step.compact));
    }
    // When the preview reaches the end of the page, scroll a little less
    // so the card can clear the first line without pushing the button offscreen.
    if (above > below && above < space && below >= space - above) {
      top = Math.max(0, top - Math.ceil(space - above));
      window.scrollTo({ top, behavior: "instant" });
      landed = padded(el, focus.current);
    }
    window.scrollTo({ top: startTop, behavior: "instant" });
    window.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    glide(landed, top);
    // At the end of the form the page may run out of scroll. Prefer the
    // room above the preview to covering its create button with the card.
    above = landed.top - bounds.top;
    below = bounds.bottom - landed.top - landed.height;
    if (below >= space) placement.current = "below";
    else if (above >= space || (below >= 0 && above > below)) placement.current = "above";
    else placement.current = "pinned";
  }, [step]);

  // Follow a moving target, but leave the frame loop idle while people read.
  useLayoutEffect(() => {
    if (!step) return;
    let raf = 0;
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const frame = (now: number) => {
      raf = 0;
      const el = targetOf(step);
      const spot = spotRef.current;
      const pop = popRef.current;
      const bounds = frameRef.current?.getBoundingClientRect();
      if (el && spot && pop && bounds) {
        const target = padded(el, focus.current);
        const { width, height } = pop.getBoundingClientRect();
        let r = target;
        const m = move.current;
        if (m) {
          // Glide to where the target will end up, independent of the page's
          // own smooth scroll, and wait there until the scroll arrives (or
          // the visitor scrolls somewhere else), so it never overshoots.
          const k = Math.min(1, (now - m.start) / MOVE_MS);
          r = lerp(m.from, m.to, ease(k));
          const arrived = Math.abs(window.scrollY - m.scrollTop) < 1 || now - m.start > 1500;
          if (k >= 1 && arrived) {
            move.current = null;
            r = target;
          }
        }
        shown.current = r;
        spot.style.transform = `translate(${r.left}px, ${r.top}px)`;
        spot.style.width = `${r.width}px`;
        spot.style.height = `${r.height}px`;

        // The spotlight tracks viewport coordinates. The card stays in the safe frame.
        const centered = r.left + (r.width - width) / 2;
        const left = Math.max(bounds.left, Math.min(centered, bounds.right - width));
        const wanted =
          placement.current === "below"
            ? r.top + r.height + GAP
            : placement.current === "above"
            ? r.top - GAP - height
            : bounds.bottom - height;
        const top = Math.max(bounds.top, Math.min(wanted, bounds.bottom - height));
        pop.style.transform = `translate(${left - bounds.left}px, ${top - bounds.top}px)`;
        if (move.current) schedule();
      }
    };
    const observer = new ResizeObserver(schedule);
    const target = targetOf(step);
    if (target) observer.observe(target);
    if (frameRef.current) observer.observe(frameRef.current);
    if (popRef.current) observer.observe(popRef.current);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    document.addEventListener("animationend", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("animationend", schedule);
      cancelAnimationFrame(raf);
    };
  }, [step]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Tab") {
        const controls = popRef.current?.querySelectorAll("button");
        if (!controls?.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      } else if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, steps.length - 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, steps.length]);

  if (!step) return null;
  const last = i === steps.length - 1;

  return createPortal(
    <div className="tour" role="dialog" aria-modal="true" aria-label={t("Tutorial")}>
      <div className="tour-spot" ref={spotRef} />
      <div className="tour-frame" ref={frameRef}>
        <div className="tour-pop" ref={popRef}>
          <div className="tour-count">
            {t("Step {n} of {total}", { n: i + 1, total: steps.length })}
          </div>
          <h2 className="tour-title" aria-live="polite">{privateMode && step.target==="create"?say("发送邀请","Send invitations"):t(step.title)}</h2>
          <p className="tour-body"><Instruction>{privateMode && privateText[step.target] || t(step.body)}</Instruction></p>
          <div className="tour-dots" aria-hidden="true">
            {steps.map((s, k) => (
              <span key={s.target} className={k === i ? "on" : ""} />
            ))}
          </div>
          <div className="tour-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              {t("Skip")}
            </button>
            <div className="btn-row">
              {i > 0 && (
                <button type="button" className="btn btn-sm" onClick={() => setI(i - 1)}>
                  {t("Back")}
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                autoFocus
                onClick={() => (last ? onClose() : setI(i + 1))}
              >
                {last ? t("Done") : t("Next")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
