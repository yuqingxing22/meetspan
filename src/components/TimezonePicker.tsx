import { memo, useCallback, useId, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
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
import { beginZonePress, prepareZoneKeyboard } from "../lib/nativeKeyboard";
import Icon from "./Icon";
import { indexedTzInfo, positionZoneMenu, zoneClock, zoneShortcuts } from "./zoneMenu";
import { getLang, t, uses24h } from "../lib/i18n";
import { nativeUI } from "../lib/nativeUI";

const useMenuLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

const FIRST_PAGE = 9;
const BATCH = 40;
const EMPTY: TzGroup[] = [];
type ZoneIndex = { lang: string; minute: number; groups: TzGroup[] };
let lastIndex: ZoneIndex | undefined;

let cachedShortcuts: { key: string; zones: Map<string, TzInfo> } | undefined;

function warmShortcuts(lang: string, minute: number) {
  const key = `${lang}:${minute}`;
  if (cachedShortcuts?.key !== key) {
    const ref = DateTime.fromMillis(minute * 60000);
    cachedShortcuts = { key, zones: new Map(COMMON_TZS.map((id) => [canonicalTz(id), tzInfo(id, ref)])) };
  }
  return cachedShortcuts.zones;
}

// Intl needs to resolve hundreds of time zones. Prepare a few milliseconds
// at a time, never blocking the first render of a form or a keystroke.
function useZoneIndex(lang: string, minute: number, open: boolean) {
  const [index, setIndex] = useState<ZoneIndex>();
  useEffect(() => {
    if (!open) {
      setIndex(undefined);
      // The first tap often comes before the full list can be built. Warm
      // only the shortcuts while idle, without loading all IANA zones.
      const timer = window.setTimeout(() => warmShortcuts(lang, minute), 40);
      return () => window.clearTimeout(timer);
    }
    if (lastIndex?.lang === lang && lastIndex.minute === minute) {
      setIndex(lastIndex);
      return;
    }
    // Keep enumeration off the focus event.
    let names: string[] | undefined;
    const ready = warmShortcuts(lang, minute);
    const zones: TzInfo[] = [];
    // Yield to input and painting between short slices. Chaining timers adds
    // a minimum delay to every slice, especially on a cold offset search.
    const channel = new MessageChannel();
    const close = () => {
      channel.port1.close();
      channel.port2.close();
    };
    function batch() {
      names ??= allTzNames();
      const end = performance.now() + 2;
      while (zones.length < names.length && performance.now() < end) {
        const id = names[zones.length];
        // Keep the runtime's spelling so legacy names remain searchable.
        zones.push(ready.get(id) ?? indexedTzInfo(id, minute));
      }
      if (zones.length < names.length) {
        channel.port2.postMessage(null);
      } else {
        close();
        lastIndex = { lang, minute, groups: groupZoneInfo(zones) };
        setIndex(lastIndex);
      }
    }
    channel.port1.onmessage = batch;
    // Start the index just after the menu paints. When WebKit is already
    // handling focus, leave its first frames free for the keyboard.
    const handoff = document.documentElement.classList.contains("native") && document.activeElement !== document.body;
    const task = handoff
      ? window.setTimeout(batch, 40)
      : requestAnimationFrame(() => channel.port2.postMessage(null));
    return () => {
      if (handoff) window.clearTimeout(task);
      else cancelAnimationFrame(task);
      close();
    };
  }, [lang, minute, open]);

  if (!open) return;
  if (lastIndex?.lang === lang && lastIndex.minute === minute) return lastIndex;
  // Keep the current menu intact during a minute rollover. Dropping to
  // shortcuts would reset the scroll position and the keyboard selection.
  if (index?.lang === lang && index.minute === minute - 1) return index;
}

export interface ZonePickerProps {
  /** IANA zone, or "" for none picked yet. */
  value: string;
  onChange: (tz: string) => void;
  label?: string;
  /** Shown while nothing is picked (default "Choose a time zone"). */
  placeholder?: string;
  id?: string;
  labelledBy?: string;
}

export type ZoneRow =
  | { kind: "header"; key: string; label: string }
  | { kind: "option"; key: string; info: TzInfo };

// Moving the highlight on a long list only changes the previous and next rows.
const ZoneOption = memo(function ZoneOption({ info, id, index, active, selected, time, onChoose, onHover }: {
  info: TzInfo;
  id: string;
  index: number;
  active: boolean;
  selected: boolean;
  time: string;
  onChoose: (id: string) => void;
  onHover: (index: number) => void;
}) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      className={"tz-opt" + (active ? " active" : "") + (selected ? " sel" : "")}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onChoose(info.tz)}
      onMouseMove={active ? undefined : () => onHover(index)}
    >
      <span className="tz-city">
        {info.city}{" "}
        <span className="tz-abbr">({info.abbr})</span>
      </span>
      <span className="tz-right">
        <span className="tz-now">{time}</span>
        <span className="tz-off">{info.offsetLabel}</span>
      </span>
    </li>
  );
});

/** What a picker lists for a search, and the selected zone's label. Builds nothing until it opens. */
export function useZoneRows(value: string, query: string, open: boolean) {
  const lang = getLang();
  const now = Math.floor(Date.now() / 60000);
  const snapshot = useZoneIndex(lang, now, open);
  const minute = snapshot?.minute ?? now;
  const index = snapshot?.groups ?? EMPTY;
  // Some runtimes omit older aliases. Keep an existing selection searchable.
  const groups = useMemo(() => {
    if (!index.length || !value) return index;
    const key = canonicalTz(value);
    if (index.some((g) => g.zones.some((z) => z.key === key))) return index;
    return groupZoneInfo([...index.flatMap((group) => group.zones), tzInfo(value)]);
  }, [value, index]);

  const zones = useMemo(() => groups.flatMap((g) => g.zones), [groups]);
  const selected = useMemo(() => value ? tzInfo(value, DateTime.fromMillis(minute * 60000)) : null,
    [value, lang, minute]);
  const shown = selected ? `${selected.city} (${selected.abbr})` : "";

  // Re-read the device and recent picks each time this picker opens.
  const shortcuts = useMemo(() => {
    if (!open) return null;
    const { sections, seen } = zoneShortcuts(detectTz(), listRecentTzs());
    const ready = warmShortcuts(lang, minute);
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

  const rows = useMemo<ZoneRow[]>(() => {
    if (!shortcuts) return [];
    const { sections, seen, quick } = shortcuts;
    const out: ZoneRow[] = [];
    if (query.trim()) {
      const results = zones.length
        ? searchTimeZones(zones, query)
        : earlyCityMatches(query, quick);
      for (const info of results)
        out.push({ kind: "option", key: info.key, info });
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
        const time = zoneClock(wallMinute, lang, clock);
        label = time + (days > 0 ? ` +${days}` : days < 0 ? ` −${-days}` : "");
        labels.set(offset, label);
      }
      return label;
    };
  }, [minute, clock, lang]);
  return { rows, ready: index.length > 0, selected, shown, timeLabels };
}

/** The app opens a sheet of its own; the website has the combobox below. */
export default function TimezonePicker(props: ZonePickerProps) {
  return nativeUI.Zone ? <nativeUI.Zone {...props} /> : <ZoneCombobox {...props} />;
}

/**
 * Searchable timezone picker. With no query it lists this device's zone, the
 * zones picked here before, a short common list, then every IANA zone grouped
 * by continent (地域分类) and offset-sorted (时区排序). Typing ranks matches
 * best first. Every zone shows its code in parentheses, e.g.
 * "Los Angeles (PDT)", and its current local time.
 */
function ZoneCombobox({ value, onChange, label, placeholder, id, labelledBy }: ZonePickerProps) {
  const uid = useId();
  const inputId = id ?? uid;
  const listId = uid + "-zones";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const pendingTouch = useRef<{ id: number; finish?: (commit: boolean) => void } | null>(null);

  const keyboardMove = useRef(false);
  const scrolled = useRef(false);
  const [limit, setLimit] = useState(FIRST_PAGE);
  const { rows, ready, selected, shown, timeLabels } = useZoneRows(value, query, open);
  useMenuLayoutEffect(() => {
    if (open && inputRef.current && listRef.current) {
      return positionZoneMenu(inputRef.current, listRef.current);
    }
  }, [open]);
  // Row indices that are selectable options (for keyboard navigation).
  const optionIdxs = useMemo(
    () =>
      rows.reduce<number[]>((acc, r, i) => {
        if (r.kind === "option") acc.push(i);
        return acc;
      }, []),
    [rows]
  );

  useEffect(() => {
    if (!open) {
      setLimit(FIRST_PAGE);
      scrolled.current = false;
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

  const hover = useCallback((row: number) => {
    keyboardMove.current = false;
    setActive(optionIdxs.indexOf(row));
  }, [optionIdxs]);

  const choose = useCallback((tz: string) => {
    rememberTz(tz);
    onChange(tz);
    setQuery("");
    setActive(0);
    setOpen(false);
    inputRef.current?.blur();
  }, [onChange]);

  // Publish the search value and options before WebKit starts editing.
  function startTouch(e: React.PointerEvent<HTMLInputElement | HTMLLabelElement>) {
    if (open || !e.isPrimary || e.pointerType !== "touch" || e.defaultPrevented ||
        !document.documentElement.classList.contains("native")) return;
    const input = inputRef.current;
    if (input && e.currentTarget === input) {
      flushSync(() => setOpen(true));
      pendingTouch.current = { id: e.pointerId, finish: beginZonePress(input) };
    } else {
      pendingTouch.current = { id: e.pointerId };
      setOpen(true);
    }
  }

  function endTouch(e: React.PointerEvent<HTMLInputElement | HTMLLabelElement>) {
    const pending = pendingTouch.current;
    if (pending?.id !== e.pointerId) return;
    pendingTouch.current = null;
    // An upward-opening list can cover the label, so test the original bounds.
    let tapped = false;
    if (e.type === "pointerup" && !e.defaultPrevented) {
      const box = e.currentTarget.getBoundingClientRect();
      tapped = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    }
    pending.finish?.(tapped);
    const input = inputRef.current;
    if (tapped && !pending.finish) {
      // Label taps and warm keyboards follow the normal release path.
      input?.focus();
    } else if (document.activeElement !== input) {
      setOpen(false);
    }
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
        <label
          className="field-label"
          htmlFor={inputId}
          onPointerDown={startTouch}
          onPointerUp={endTouch}
          onPointerCancel={endTouch}
          onLostPointerCapture={endTouch}
        >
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
          onPointerDown={startTouch}
          onPointerUp={endTouch}
          onPointerCancel={endTouch}
          onLostPointerCapture={endTouch}
          onClick={() => setOpen(true)}
          onFocus={(e) => {
            if (open) return;
            // A label tap or keyboard navigation can focus the field directly.
            prepareZoneKeyboard(e.currentTarget);
            // Commit the input's empty search value, ARIA target and menu
            // placement before the browser handles typing or a paste.
            flushSync(() => setOpen(true));
          }}
          onChange={(e) => {
            keyboardMove.current = false;
            setQuery(e.target.value);
            // Don't mount hundreds of rows when clearing a deep search.
            setLimit(FIRST_PAGE);
            // Setting scrollTop can force layout even when it's already zero.
            if (scrolled.current && listRef.current) {
              listRef.current.scrollTop = 0;
              scrolled.current = false;
            }
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        {selected && <span className="tz-value" aria-hidden>{shown}</span>}
        <span className="tz-caret" aria-hidden>
          <Icon name="chevronDown" />
        </span>
        {open && (
          <ul id={listId} className="tz-list" role="listbox" ref={listRef}
            aria-label={label ?? t("Time zones")} aria-labelledby={labelledBy}
            aria-busy={!ready}
            onScroll={(e) => {
              const el = e.currentTarget;
              scrolled.current = el.scrollTop !== 0;
              if (el.scrollHeight - el.scrollTop - el.clientHeight < 240 && limit < rows.length)
                setLimit((n) => n + BATCH);
            }}>
            {rows.slice(0, Math.max(limit, (optionIdxs[active] ?? 0) + 5)).map((row, i) =>
              row.kind === "header" ? (
                <li key={row.key} className="tz-group" role="presentation">
                  {t(row.label)}
                </li>
              ) : (
                <ZoneOption
                  key={row.key}
                  id={`${listId}-${i}`}
                  info={row.info}
                  index={i}
                  active={i === optionIdxs[active]}
                  selected={row.info.key === selected?.key}
                  time={timeLabels(row.info.offsetMin)}
                  onChoose={choose}
                  onHover={hover}
                />
              )
            )}
            {!ready && !rows.length && <li className="tz-empty" role="status">{t("Loading…")}</li>}
            {ready && rows.length === 0 && (
              <li className="tz-empty" role="status">{t("No matching time zone")}</li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
