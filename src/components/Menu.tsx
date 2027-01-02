import { useEffect, useId, useRef, useState } from "react";
import Icon, { type IconName } from "./Icon";
import { say } from "../lib/social";
import { tick } from "../lib/native";

export interface MenuItem {
  label: string;
  icon: IconName;
  onSelect: () => void;
  danger?: boolean;
  hidden?: boolean;
}

/** A "more" button and the short list of commands it reveals. */
export default function Menu({ items, label = say("更多操作", "More") }: { items: MenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const all = [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keys);
    };
  }, [open]);
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  return (
    <div className="bar-menu" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="bar-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          tick();
          setOpen(!open);
        }}
      >
        <Icon name="more" size={21} />
      </button>
      {open && (
        <div className="bar-pop" id={id} role="menu">
          {shown.map((i) => (
            <button
              key={i.label}
              type="button"
              role="menuitem"
              data-danger={i.danger || undefined}
              onClick={() => {
                setOpen(false);
                i.onSelect();
              }}
            >
              <span>{i.label}</span>
              <Icon name={i.icon} size={19} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
