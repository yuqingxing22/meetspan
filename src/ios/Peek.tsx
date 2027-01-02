import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Icon from "../components/Icon";
import { reducedMotion, tick } from "../lib/native";
import { say } from "../lib/social";
import { BOUNCE, play, SPRING } from "./spring";
import type { Action } from "./SwipeRow";

const GAP = 10;

/**
 * A row held under the finger: it lifts off the list, the rest steps back, and
 * its actions open beside it. The finger can slide straight onto one of them.
 */
export default function Peek({ row, items, onClose }: { row: HTMLElement; items: Action[]; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  function close(then?: () => void) {
    if (closing.current) return;
    closing.current = true;
    const done = () => {
      onClose();
      then?.();
    };
    const timing = { duration: 190, easing: "ease-out", fill: "both" as const };
    const away = reducedMotion() ? undefined : play(menu.current, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.7)" }], timing);
    box.current?.setAttribute("data-leaving", "");
    play(card.current, [{ transform: "scale(1.03)" }, { transform: "none" }], timing);
    if (away) away.onfinish = done;
    else done();
  }
  const latest = useRef(close);
  latest.current = close;

  useLayoutEffect(() => {
    const dialog = box.current!, lifted = card.current!, list = menu.current!;
    const at = row.getBoundingClientRect();
    lifted.replaceChildren(...[...row.childNodes].map((node) => node.cloneNode(true)));
    Object.assign(lifted.style, { left: at.left + "px", top: at.top + "px", width: at.width + "px", height: at.height + "px" });
    dialog.showModal();
    const below = at.bottom + GAP + list.offsetHeight < window.innerHeight - 24;
    Object.assign(list.style, { left: at.left + "px", top: (below ? at.bottom + GAP : Math.max(60, at.top - GAP - list.offsetHeight)) + "px", transformOrigin: below ? "24% 0" : "24% 100%" });
    if (!reducedMotion()) {
      play(lifted, [{ transform: "scale(.97)" }, { transform: "scale(1.03)" }], { duration: 420, easing: BOUNCE });
      play(list, [{ opacity: 0, transform: "scale(.35)" }, { opacity: 1, offset: .35 }, { opacity: 1, transform: "none" }], { duration: 420, easing: SPRING });
    }
    // The finger that opened it is still down.
    let over: Element | null = null;
    const move = (e: TouchEvent) => {
      const p = e.touches[0];
      const next = document.elementFromPoint(p.clientX, p.clientY)?.closest("[role=menuitem]") ?? null;
      if (next === over) return;
      over?.removeAttribute("data-over");
      over = next;
      over?.setAttribute("data-over", "");
      if (over) tick();
    };
    const up = () => (over as HTMLElement | null)?.click();
    row.addEventListener("touchmove", move, { passive: true });
    row.addEventListener("touchend", up);
    return () => {
      row.removeEventListener("touchmove", move);
      row.removeEventListener("touchend", up);
      dialog.close();
    };
  }, [row]);

  return createPortal(
    <dialog ref={box} className="peek" aria-label={say("快捷操作", "Quick actions")}
      onCancel={(e) => { e.preventDefault(); latest.current(); }}
      onClick={(e) => { if (!(e.target as Element).closest("[role=menu]")) close(); }}>
      <div ref={card} className="peek-row" aria-hidden="true" />
      <div ref={menu} className="bar-pop" role="menu">
        {items.map((i) => (
          <button key={i.label} type="button" role="menuitem" data-danger={i.danger || undefined} onClick={() => close(i.onSelect)}>
            <span>{i.label}</span>
            <Icon name={i.icon} size={19} />
          </button>
        ))}
      </div>
    </dialog>,
    row.closest(".ios-app") ?? document.body,
  );
}
