import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { useZoneRows, type ZonePickerProps } from "../components/TimezonePicker";
import { t } from "../lib/i18n";
import { tick } from "../lib/native";
import { rememberTz } from "../lib/recentZones";
import { say } from "../lib/social";

const PAGE = 40;

/** The time zone in use. Tapping it opens the full list, with search at the top. */
export default function ZoneField({ value, onChange, label, placeholder, id, labelledBy }: ZonePickerProps) {
  const own = useId();
  const [open, setOpen] = useState(false);
  const { shown } = useZoneRows(value, "", false);
  const field = id ?? own;
  return (
    <div className="field tz-field">
      {label && <span className="field-label" id={field + "-label"}>{label}</span>}
      <button
        type="button"
        id={field}
        className="zone-open"
        aria-haspopup="dialog"
        aria-labelledby={`${labelledBy ?? (label ? field + "-label" : "")} ${field}`.trim()}
        data-empty={!shown || undefined}
        onClick={() => { tick(); setOpen(true); }}
      >
        <span>{shown || placeholder || t("Choose a time zone")}</span>
        <Icon name="chevronRight" size={16} />
      </button>
      {open && createPortal(
        <ZoneSheet
          title={label ?? say("选择时区", "Time zone")}
          value={value}
          onClose={() => setOpen(false)}
          onPick={(tz) => {
            tick();
            rememberTz(tz);
            setOpen(false);
            onChange(tz);
          }}
        />,
        document.querySelector(".ios-app") ?? document.body,
      )}
    </div>
  );
}

function ZoneSheet({ title, value, onPick, onClose }: { title: string; value: string; onPick: (tz: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const { rows, ready, selected, timeLabels } = useZoneRows(value, query, true);
  const top = useRef<HTMLFormElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!end.current || typeof IntersectionObserver === "undefined") return;
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) setLimit((n) => n + PAGE); }, { rootMargin: "400px" });
    near.observe(end.current);
    return () => near.disconnect();
  }, [limit, rows]);
  // Rows arrive as one list; each heading starts a new group.
  const groups: { key: string; label?: string; zones: Extract<(typeof rows)[number], { kind: "option" }>["info"][] }[] = [];
  for (const row of rows.slice(0, limit)) {
    if (row.kind === "header") groups.push({ key: row.key, label: row.label, zones: [] });
    else {
      if (!groups.length) groups.push({ key: "found", zones: [] });
      groups[groups.length - 1].zones.push(row.info);
    }
  }
  const first = rows.find((r) => r.kind === "option");
  return (
    <Dialog title={title} onClose={onClose} className="zone-sheet">
      <form className="zone-search" ref={top} onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (query.trim() && first?.kind === "option") onPick(first.info.tz);
      }}>
        <Icon name="search" size={18} />
        <input
          type="search"
          aria-label={t("City or UTC offset")}
          placeholder={t("City or UTC offset")}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
            top.current?.closest(".modal")?.scrollTo(0, 0);
          }}
        />
      </form>
      {groups.filter((g) => g.zones.length).map((g) => (
        <section className="ios-section" key={g.key}>
          {g.label && <h2>{t(g.label)}</h2>}
          <div className="ios-rows sheet-rows">
            {g.zones.map((z) => (
              <button type="button" className="ios-line zone-line" key={z.key} aria-pressed={z.key === selected?.key} onClick={() => onPick(z.tz)}>
                <span className="ios-line-label">{z.city}<small>{z.offsetLabel}{/^(GMT|UTC)/.test(z.abbr) ? "" : " · " + z.abbr}</small></span>
                <span className="ios-line-value">{timeLabels(z.offsetMin)}</span>
                <span className="zone-tick">{z.key === selected?.key && <Icon name="check" size={18} />}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
      {!rows.length && <p role="status" className="zone-none">{ready ? t("No matching time zone") : t("Loading…")}</p>}
      {rows.length > limit && <div ref={end} />}
    </Dialog>
  );
}
