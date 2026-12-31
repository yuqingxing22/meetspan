import { useId, useEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import {
  COMMON_TZS,
  allTzNames,
  canonicalTz,
  detectTz,
  groupZoneInfo,
  searchTimeZones,
  tzInfo,
  type TzGroup,
  type TzInfo,
} from "../lib/slots";
import { listRecentTzs, rememberTz } from "../lib/recentZones";
import Icon from "./Icon";
import { getLang, t, uses24h } from "../lib/i18n";

const FIRST_PAGE = 18;
const BATCH = 40;
const EMPTY: TzGroup[] = [];
let lastIndex: { key: string; groups: TzGroup[] } | undefined;

// Intl needs to resolve hundreds of time zones. Prepare a few milliseconds
// at a time, never blocking the first render of a form or a keystroke.
function useZoneIndex(lang: string, minute: number) {
  const key = `${lang}:${minute}`;
  const [index, setIndex] = useState(lastIndex);
  useEffect(() => {
    if (lastIndex?.key === key) {
      setIndex(lastIndex);
      return;
    }
    const ref = DateTime.now();
    const names = allTzNames();
    const zones: TzInfo[] = [];
    let timer: number;
    function batch() {
      const end = performance.now() + 4;
      while (zones.length < names.length && performance.now() < end) {
        zones.push(tzInfo(names[zones.length], ref));
      }
      if (zones.length < names.length) {
        timer = window.setTimeout(batch, 0);
      } else {
        lastIndex = { key, groups: groupZoneInfo(zones) };
        setIndex(lastIndex);
      }
    }
    timer = window.setTimeout(batch, 0);
    return () => window.clearTimeout(timer);
  }, [key]);
  return index?.key.startsWith(lang + ":") ? index.groups : EMPTY;
}

interface Props {
  /** IANA zone, or "" for none picked yet. */
  value: string;
  onChange: (tz: string) => void;
  label?: string;
  /** Shown while nothing is picked (default "Choose a time zone"). */
  placeholder?: string;
  id?: string;
  labelledBy?: string;
}

type Row =
  | { kind: "header"; key: string; label: string }
  | { kind: "option"; key: string; info: TzInfo };

/**
 * Searchable timezone picker. With no query it lists this device's zone, the
 * zones picked here before, a short common list, then every IANA zone grouped
 * by continent (地域分类) and offset-sorted (时区排序). Typing ranks matches
 * best first. Every zone shows its code in parentheses, e.g.
 * "Los Angeles (PDT)", and its current local time.
 */
export default function TimezonePicker({ value, onChange, label, placeholder, id, labelledBy }: Props) {
  const lang = getLang();
  const uid = useId();
  const inputId = id ?? uid;
  const listId = uid + "-zones";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const keyboardMove = useRef(false);
  const [limit, setLimit] = useState(FIRST_PAGE);
  const minute = Math.floor(Date.now() / 60000);
  const index = useZoneIndex(lang, minute);
  // Some runtimes omit older aliases. Keep an existing selection searchable.
  const groups = useMemo(() => {
    if (!index.length || !value) return index;
    const key = canonicalTz(value);
    if (index.some((g) => g.zones.some((z) => z.key === key))) return index;
    return groupZoneInfo([...index.flatMap((group) => group.zones), tzInfo(value)]);
  }, [value, index]);

  const zones = useMemo(() => groups.flatMap((g) => g.zones), [groups]);
  const byKey = useMemo(() => new Map(zones.map((z) => [z.key, z])), [zones]);
  const selected = useMemo(() => (value ? tzInfo(value) : null), [value, lang, minute]);
  const shown = selected ? `${selected.city} (${selected.abbr})` : "";

  // Re-read when the list opens, so a zone picked in another picker shows up.
  const recent = useMemo(() => (open ? listRecentTzs() : []), [open]);

  // An immediate search should work before the full index is ready. Only show
  // exact city names from the short list until we can rank every match.
  const earlyZones = useMemo(() => {
    if (!open || zones.length) return [];
    const ids = new Set([detectTz(), ...recent, ...COMMON_TZS, value].filter(Boolean).map(canonicalTz));
    const ref = DateTime.now();
    return Array.from(ids, (tz) => tzInfo(tz, ref));
  }, [open, zones, recent, value, lang, minute]);

  // No query: this device, recent picks, common zones, then every region.
  // With a query: one flat list, best match first.
  const rows = useMemo<Row[]>(() => {
    if (!open) return [];
    const out: Row[] = [];
    if (query.trim()) {
      const results = zones.length
        ? searchTimeZones(zones, query)
        : earlyZones.filter((zone) => zone.names.includes(query.trim().toLowerCase()));
      for (const info of results)
        out.push({ kind: "option", key: `hit:${info.tz}`, info });
      return out;
    }
    const lookup = (tz: string) => {
      const key = canonicalTz(tz);
      return byKey.get(key) ?? earlyZones.find((z) => z.key === key) ?? tzInfo(tz);
    };
    const device = detectTz();
    out.push({ kind: "header", key: "h:device", label: "This device" });
    out.push({ kind: "option", key: `device:${device}`, info: lookup(device) });
    const recentZones = recent.filter((tz) => canonicalTz(tz) !== canonicalTz(device));
    if (recentZones.length) {
      out.push({ kind: "header", key: "h:recent", label: "Recently used" });
      for (const tz of recentZones)
        out.push({ kind: "option", key: `recent:${tz}`, info: lookup(tz) });
    }
    out.push({ kind: "header", key: "h:common", label: "Common" });
    for (const tz of COMMON_TZS)
      out.push({ kind: "option", key: `common:${tz}`, info: lookup(tz) });
    for (const g of groups) {
      out.push({ kind: "header", key: `h:${g.region}`, label: g.label });
      for (const info of g.zones)
        out.push({ kind: "option", key: `${g.region}:${info.tz}`, info });
    }
    return out;
  }, [open, groups, query, recent, zones, byKey, earlyZones, lang]);

  // Row indices that are selectable options (for keyboard navigation).
  const optionIdxs = useMemo(
    () =>
      rows.reduce<number[]>((acc, r, i) => {
        if (r.kind === "option") acc.push(i);
        return acc;
      }, []),
    [rows]
  );

  const clock = uses24h();
  // Compute each wall clock once, independent of the user's filter text.
  const timeLabels = useMemo(() => {
    const labels = new Map<number, string>();
    const localDay = Math.floor((minute - new Date(minute * 60000).getTimezoneOffset()) / 1440);
    return (offset: number) => {
      let label = labels.get(offset);
      if (label === undefined) {
        const wallMinute = minute + offset;
        const days = Math.floor(wallMinute / 1440) - localDay;
        const time = DateTime.fromMillis(wallMinute * 60000, { zone: "utc" }).toFormat("h:mm a");
        label = time + (days > 0 ? ` +${days}` : days < 0 ? ` −${-days}` : "");
        labels.set(offset, label);
      }
      return label;
    };
  }, [minute, clock, lang]);
  useEffect(() => {
    if (!open) setLimit(FIRST_PAGE);
  }, [open]);

  // Keep the active option in range as the filtered list changes.
  useEffect(() => {
    setActive((a) => (a < optionIdxs.length ? a : 0));
  }, [optionIdxs.length]);

  // Keep arrow navigation inside the list. Scrolling the whole document here
  // can move the field underneath the software keyboard while the user types.
  useEffect(() => {
    if (!keyboardMove.current) return;
    keyboardMove.current = false;
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>(".tz-opt.active");
    if (!list || !item) return;
    const header = list.querySelector<HTMLElement>(".tz-group")?.offsetHeight ?? 0;
    const bottom = item.offsetTop + item.offsetHeight;
    if (item.offsetTop < list.scrollTop + header) list.scrollTop = item.offsetTop - header;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [active, open, rows]);

  // Close when clicking outside.
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  function choose(tz: string) {
    rememberTz(tz);
    onChange(tz);
    setQuery("");
    setActive(0);
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    keyboardMove.current = e.key === "ArrowDown" || e.key === "ArrowUp";
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (optionIdxs.length) setActive((a) => Math.min(a + 1, optionIdxs.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      if (open) {
        e.preventDefault();
        const row = rows[optionIdxs[active]];
        if (row?.kind === "option") choose(row.info.tz);
      }
    } else if (e.key === "Tab") {
      setOpen(false);
      setQuery("");
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setQuery("");
      }
    }
  }

  return (
    <div className="field tz-field" ref={rootRef}>
      {label && (
        <label className="field-label" htmlFor={inputId}>
          {label}
        </label>
      )}
      <div className="tz-combo">
        <input
          ref={inputRef}
          id={inputId}
          aria-labelledby={labelledBy}
          autoComplete="off"
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && optionIdxs[active] !== undefined ? `${listId}-${optionIdxs[active]}` : undefined}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          spellCheck={false}
          className={`tz-input${selected ? "" : " tz-input-empty"}`}
          value={open ? query : shown}
          placeholder={shown || placeholder || t("Choose a time zone")}
          onClick={() => setOpen(true)}
          onFocus={() => {
            setOpen(true);
            setActive(0);
          }}
          onChange={(e) => {
            keyboardMove.current = false;
            setQuery(e.target.value);
            // Don't mount hundreds of rows when clearing a deep search.
            setLimit(FIRST_PAGE);
            if (listRef.current) listRef.current.scrollTop = 0;
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <span className="tz-caret" aria-hidden>
          <Icon name="chevronDown" />
        </span>
        {open && (
          <ul id={listId} className="tz-list" role="listbox" ref={listRef}
            aria-busy={!index.length}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 240 && limit < rows.length)
                setLimit((n) => n + BATCH);
            }}>
            {rows.slice(0, Math.max(limit, (optionIdxs[active] ?? 0) + 8)).map((row, i) =>
              row.kind === "header" ? (
                <li key={row.key} className="tz-group" role="presentation">
                  {t(row.label)}
                </li>
              ) : (
                <li
                  key={row.key}
                  role="option"
                  id={`${listId}-${i}`}
                  aria-selected={row.info.key === selected?.key}
                  className={
                    "tz-opt" +
                    (i === optionIdxs[active] ? " active" : "") +
                    (row.info.key === selected?.key ? " sel" : "")
                  }
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(row.info.tz);
                  }}
                  onMouseMove={() => {
                    keyboardMove.current = false;
                    if (optionIdxs[active] !== i) setActive(optionIdxs.indexOf(i));
                  }}
                >
                  <span className="tz-city">
                    {row.info.city}{" "}
                    <span className="tz-abbr">({row.info.abbr})</span>
                  </span>
                  <span className="tz-right">
                    <span className="tz-now">{timeLabels(row.info.offsetMin)}</span>
                    <span className="tz-off">{row.info.offsetLabel}</span>
                  </span>
                </li>
              )
            )}
            {!index.length && <li className="tz-empty">{t("Loading…")}</li>}
            {index.length > 0 && rows.length === 0 && (
              <li className="tz-empty">{t("No matching time zone")}</li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
