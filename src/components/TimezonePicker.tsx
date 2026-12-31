import { useId, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DateTime } from "luxon";
import {
  COMMON_TZS,
  allTzNames,
  canonicalTz,
  detectTz,
  earlyCityMatches,
  groupZoneInfo,
  searchTimeZones,
  tzInfo,
  type TzGroup,
  type TzInfo,
} from "../lib/slots";
import { listRecentTzs, rememberTz } from "../lib/recentZones";
import Icon from "./Icon";
import { positionZoneMenu, zoneShortcuts } from "./zoneMenu";
import { getLang, t, uses24h } from "../lib/i18n";

const FIRST_PAGE = 12;
const BATCH = 40;
const EMPTY: TzGroup[] = [];
let lastIndex: { key: string; groups: TzGroup[] } | undefined;

let cachedShortcuts: { key: string; zones: Map<string, TzInfo> } | undefined;

function warmShortcuts(key: string) {
  if (cachedShortcuts?.key !== key) {
    const ref = DateTime.now();
    cachedShortcuts = { key, zones: new Map(COMMON_TZS.map((id) => [canonicalTz(id), tzInfo(id, ref)])) };
  }
  return cachedShortcuts.zones;
}

// Intl needs to resolve hundreds of time zones. Prepare a few milliseconds
// at a time, never blocking the first render of a form or a keystroke.
function useZoneIndex(lang: string, minute: number, open: boolean) {
  const key = `${lang}:${minute}`;
  const [index, setIndex] = useState(lastIndex);
  useEffect(() => {
    if (!open) {
      // The first tap often comes before the full list can be built. Warm
      // only the shortcuts while idle, without loading all IANA zones.
      const timer = window.setTimeout(() => warmShortcuts(key), 40);
      return () => window.clearTimeout(timer);
    }
    if (lastIndex?.key === key) {
      setIndex(lastIndex);
      return;
    }
    const ref = DateTime.now();
    const names = allTzNames();
    const ready = warmShortcuts(key);
    const zones: TzInfo[] = [];
    let timer: number;
    function batch() {
      const end = performance.now() + 3;
      while (zones.length < names.length && performance.now() < end) {
        const id = names[zones.length];
        // Keep the runtime's spelling so legacy names remain searchable.
        zones.push(ready.get(id) ?? tzInfo(id, ref));
      }
      if (zones.length < names.length) {
        timer = window.setTimeout(batch, 0);
      } else {
        lastIndex = { key, groups: groupZoneInfo(zones) };
        setIndex(lastIndex);
      }
    }
    timer = window.setTimeout(batch, 20);
    return () => window.clearTimeout(timer);
  }, [key, open]);
  return open && index?.key === key ? index.groups : EMPTY;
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
  const index = useZoneIndex(lang, minute, open);
  useLayoutEffect(() => {
    if (open && inputRef.current && listRef.current) {
      return positionZoneMenu(inputRef.current, listRef.current);
    }
  }, [open]);
  // Some runtimes omit older aliases. Keep an existing selection searchable.
  const groups = useMemo(() => {
    if (!index.length || !value) return index;
    const key = canonicalTz(value);
    if (index.some((g) => g.zones.some((z) => z.key === key))) return index;
    return groupZoneInfo([...index.flatMap((group) => group.zones), tzInfo(value)]);
  }, [value, index]);

  const zones = useMemo(() => groups.flatMap((g) => g.zones), [groups]);
  const selected = useMemo(() => (value ? tzInfo(value) : null), [value, lang, minute]);
  const shown = selected ? `${selected.city} (${selected.abbr})` : "";

  // Re-read the device and recent picks each time this picker opens.
  const shortcuts = useMemo(() => {
    if (!open) return null;
    const { sections, seen } = zoneShortcuts(detectTz(), listRecentTzs());
    const ready = warmShortcuts(`${lang}:${minute}`);
    const quick = new Map(ready);
    for (const { ids } of sections) {
      for (const id of ids) {
        const key = canonicalTz(id);
        if (!quick.has(key)) quick.set(key, tzInfo(id));
      }
    }
    if (selected) quick.set(selected.key, selected);
    return { sections, seen, quick };
  }, [open, lang, minute, selected]);

  const rows = useMemo<Row[]>(() => {
    if (!shortcuts) return [];
    const { sections, seen, quick } = shortcuts;
    const out: Row[] = [];
    if (query.trim()) {
      const results = zones.length
        ? searchTimeZones(zones, query)
        : earlyCityMatches(query, quick);
      for (const info of results)
        out.push({ kind: "option", key: `hit:${info.key}`, info });
      return out;
    }
    for (const { label, ids } of sections) {
      if (!ids.length) continue;
      out.push({ kind: "header", key: label, label });
      for (const tz of ids) {
        const key = canonicalTz(tz);
        out.push({ kind: "option", key, info: quick.get(key)! });
      }
    }
    for (const g of groups) {
      const rest = g.zones.filter((z) => !seen.has(z.key));
      if (!rest.length) continue;
      out.push({ kind: "header", key: `h:${g.region}`, label: g.label });
      for (const info of rest)
        out.push({ kind: "option", key: info.key, info });
    }
    return out;
  }, [groups, query, zones, shortcuts]);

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
    if (!open) {
      setLimit(FIRST_PAGE);
      setActive(0);
      keyboardMove.current = false;
    }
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
    function onDoc(e: Event) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("focusin", onDoc);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("focusin", onDoc);
    };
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
          autoCapitalize="none"
          autoCorrect="off"
          enterKeyHint="done"
          className={`tz-input${selected ? "" : " tz-input-empty"}`}
          value={open ? query : shown}
          placeholder={open ? t("City or UTC offset") : shown || placeholder || t("Choose a time zone")}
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
            aria-label={label ?? t("Time zones")} aria-labelledby={labelledBy}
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
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(row.info.tz)}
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
            {!index.length && !rows.length && <li className="tz-empty" role="status">{t("Loading…")}</li>}
            {index.length > 0 && rows.length === 0 && (
              <li className="tz-empty" role="status">{t("No matching time zone")}</li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
