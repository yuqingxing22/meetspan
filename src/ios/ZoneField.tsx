import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import { useZoneRows, type ZonePickerProps } from "../components/TimezonePicker";
import { t } from "../lib/i18n";
import { tick } from "../lib/native";
import { rememberTz } from "../lib/recentZones";
import { say } from "../lib/social";
import { hasSystemList, inkColor, placeQuery, zoneSections, zones, type Place } from "./zones";

const PAGE = 40;

/** The time zone in use. Tapping it opens the full list, with search at the top. */
export default function ZoneField({ value, onChange, label, placeholder, id, labelledBy }: ZonePickerProps) {
  const own = useId();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const { shown } = useZoneRows(value, "", false);
  const field = id ?? own;
  const sheet = {
    title: label ?? say("选择时区", "Time zone"),
    value,
    onClose: () => setOpen(false),
    onPick: (tz: string) => {
      tick();
      rememberTz(tz);
      setOpen(false);
      onChange(tz);
    },
  };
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
      {open && (hasSystemList() && !failed
        ? <SystemZones {...sheet} onFail={() => setFailed(true)} />
        : createPortal(<ZoneSheet {...sheet} />, document.querySelector(".ios-app") ?? document.body))}
    </div>
  );
}

interface SheetProps {
  title: string;
  value: string;
  onPick: (tz: string) => void;
  onClose: () => void;
}

/** The iPhone's own list and search field, in a sheet over the page. This only keeps it filled in. */
function SystemZones({ title, value, onPick, onClose, onFail }: SheetProps & { onFail: () => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ text: string; places: Place[] }>();
  const { rows, ready, selected, timeLabels } = useZoneRows(value, query, true);
  const done = useRef({ onPick, onClose, onFail });
  done.current = { onPick, onClose, onFail };
  useEffect(() => {
    let live = true;
    const typing = zones.addListener("query", ({ text }) => { if (live) setQuery(text); });
    zones.open({
      title, close: t("Close"), prompt: t("City or UTC offset"), none: t("No matching time zone"), loading: t("Loading…"), tint: inkColor(),
    }).then(
      ({ tz }) => { if (live) { live = false; if (tz) done.current.onPick(tz); else done.current.onClose(); } },
      () => { if (live) { live = false; done.current.onFail(); } },
    );
    return () => {
      void typing.then((t) => t.remove());
      // Something else took the page away while the sheet was open.
      if (live) { live = false; void zones.close(); }
    };
  }, []);

  const asked = placeQuery(query, rows);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    const timer = window.setTimeout(() => {
      zones.places({ text: asked }).then(({ places }) => { if (live) setFound({ text: asked, places }); }, () => {});
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [asked]);

  const places = asked && found?.text === asked ? found.places : undefined;
  useEffect(() => {
    // "No matching time zone" waits for Apple's answer.
    void zones.show({ text: query, ready: ready && (!asked || !!places || rows.length > 0), sections: zoneSections(rows, timeLabels, selected?.key, places) }).catch(() => {});
  }, [query, rows, ready, timeLabels, selected?.key, asked, places]);
  return null;
}

/** The same list drawn by the page, for previews in a browser. */
function ZoneSheet({ title, value, onPick, onClose }: SheetProps) {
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
