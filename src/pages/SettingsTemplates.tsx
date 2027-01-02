import Dialog from "../components/Dialog";
import { useRef, useState } from "react";
import { nanoid } from "nanoid";
import Icon from "../components/Icon";
import {
  EMPTY_TEXT,
  MAX_TEMPLATES,
  MAX_TEMPLATE_TEXT,
  setPrefs,
  usePrefs,
  type EmailTemplate,
  type TemplateText,
} from "../lib/prefs";
import {
  TEMPLATE_FIELDS,
  builtinTemplate,
  fillTemplate,
  sampleTemplateValues,
  starterTemplate,
  templateTextFor,
} from "../lib/email";
import { MEETING_TYPES, type MeetingType } from "../lib/types";
import { getLang, t, type Lang } from "../lib/i18n";
import { ask } from "../lib/ask";
import { isNative } from "../lib/native";
import { nativeUI } from "../lib/nativeUI";
import { say } from "../lib/social";

type Field = keyof TemplateText;
const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "zh", label: "中文" },
];
const LANG_NAME: Record<Lang, string> = { en: "English", zh: "中文" };

const written = (x: TemplateText) => x.body.trim() !== "";
const same = (a: TemplateText, b: TemplateText) =>
  a.subject === b.subject && a.body === b.body && (a.optionsBody || a.body) === (b.optionsBody || b.body);

/** Both versions of a built-in category as it is used now: the user's edit, else the original. */
function builtinTexts(type: MeetingType, mine: EmailTemplate | undefined): Pick<EmailTemplate, "en" | "zh"> {
  const pick = (lang: Lang) => (mine && written(mine[lang]) ? mine[lang] : builtinTemplate(type, lang));
  return { en: pick("en"), zh: pick("zh") };
}

/** Settings → Email templates: the built-in categories (editable) and the user's own, each in English and Chinese. */
export default function SettingsTemplates() {
  const { templates } = usePrefs();
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const custom = templates.filter((x) => !x.builtin);
  const full = custom.length >= MAX_TEMPLATES;
  const ui = getLang();

  function save(tpl: EmailTemplate) {
    if (tpl.builtin) {
      // A version left as the original isn't stored, so it keeps adjusting its
      // wording; nor is an unchanged name, so it follows the interface language.
      const type = tpl.builtin;
      const label = MEETING_TYPES.find((m) => m.value === type)!.label;
      const keep = (lang: Lang) => (same(tpl[lang], builtinTemplate(type, lang)) ? { ...EMPTY_TEXT } : tpl[lang]);
      tpl = { ...tpl, name: tpl.name === t(label) ? "" : tpl.name, en: keep("en"), zh: keep("zh") };
      if (!tpl.name && !written(tpl.en) && !written(tpl.zh)) {
        setPrefs({ templates: templates.filter((x) => x.builtin !== type) });
        setEditing(null);
        return;
      }
    }
    const exists = templates.some((x) => x.id === tpl.id);
    setPrefs({ templates: exists ? templates.map((x) => (x.id === tpl.id ? tpl : x)) : [...templates, tpl] });
    setEditing(null);
  }
  const remove = (id: string) => {
    setPrefs({ templates: templates.filter((y) => y.id !== id) });
    setConfirm(null);
  };
  const copyOf = (name: string, texts: Pick<EmailTemplate, "en" | "zh">): EmailTemplate => ({
    id: nanoid(10),
    name: t("{name} (copy)", { name }),
    en: { ...texts.en },
    zh: { ...texts.zh },
  });

  if (editing) {
    const saved = templates.find((x) => x.id === editing.id);
    return <Editor key={editing.id} initial={editing} onSave={save} onCancel={() => setEditing(null)}
      onCopy={isNative && !full && (saved || editing.builtin) ? () => setEditing(copyOf(editing.name, editing)) : undefined}
      onRemove={isNative && saved ? async () => {
        if (!(await ask(saved.builtin
          ? { title: t("Go back to the original text?"), yes: t("Restore"), danger: true }
          : { title: t("Delete this template?"), yes: t("Delete"), danger: true }))) return;
        remove(saved.id);
        setEditing(null);
      } : undefined} />;
  }

  /** The confirm row that replaces a template's buttons. */
  const confirmRow = (question: string, action: string, onYes: () => void) => (
    <div className="btn-row tpl-actions">
      <span className="small">{question}</span>
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(null)}>
        {t("Cancel")}
      </button>
      <button type="button" className="btn btn-sm btn-danger" onClick={onYes}>
        {action}
      </button>
    </div>
  );

  // In the app each template is a row that opens it; copying and deleting are inside.
  if (isNative) {
    const rows = (list: { key: string; name: string; note?: string; edited?: string; open: () => void }[]) => list.map((x) => (
      <button type="button" className="ios-line" key={x.key} onClick={x.open}>
        <span className="ios-line-label">{x.name}{x.note && <small>{x.note}</small>}</span>
        {x.edited && <span className="ios-line-value">{x.edited}</span>}
        <Icon name="chevronRight" size={16} className="ios-line-chevron" />
      </button>
    ));
    return (
      <>
        <section className="ios-section">
          <h2>{t("My templates")}</h2>
          <div className="ios-rows">
            {rows(custom.map((x) => ({ key: x.id, name: x.name || t("Untitled template"), note: templateTextFor(x, ui)?.text.subject, open: () => setEditing(x) })))}
            {!full && (
              <button type="button" className="ios-line" onClick={() => setEditing({ id: nanoid(10), name: "", en: starterTemplate("en"), zh: starterTemplate("zh") })}>
                <Icon name="plus" size={20} className="ios-line-icon" />
                <span className="ios-line-label">{t("New template")}</span>
              </button>
            )}
          </div>
          <p className="ios-footnote">{say("自己写的邮件类型，确定时间发通知时可以选用。", "Your own kinds of email, offered when you send a confirmed time.")}</p>
        </section>
        <section className="ios-section">
          <h2>{t("Built-in categories")}</h2>
          <div className="ios-rows">
            {rows(MEETING_TYPES.map((m) => {
              const mine = templates.find((x) => x.builtin === m.value);
              const name = mine?.name || t(m.label);
              return {
                key: m.value, name, edited: mine ? t("Edited") : undefined,
                open: () => setEditing({ id: mine?.id ?? `builtin-${m.value}`, builtin: m.value, name, ...builtinTexts(m.value, mine) }),
              };
            }))}
          </div>
          <p className="ios-footnote">{t("Edit the English or Chinese version of each template. You can restore the original at any time.")}</p>
        </section>
      </>
    );
  }

  return (
    <div className="settings-stack">
      <section className="card">
        <div className="settings-section-head">
          <div>
            <h2>{t("Built-in categories")}</h2>
            <p className="page-sub">
              {t("Edit the English or Chinese version of each template. You can restore the original at any time.")}
            </p>
          </div>
        </div>
        <ul className="tpl-list">
          {MEETING_TYPES.map((m) => {
            const mine = templates.find((x) => x.builtin === m.value);
            const texts = builtinTexts(m.value, mine);
            const name = mine?.name || t(m.label);
            const edited = LANGS.filter((l) => mine && written(mine[l.id])).map((l) => l.label);
            const key = `builtin:${m.value}`;
            return (
              <li key={m.value} className="tpl-item">
                <div className="tpl-main">
                  <span className="tpl-name">
                    {name}{" "}
                    <span className={`tpl-badge${mine ? " edited" : ""}`}>
                      {mine ? (edited.length ? t("Edited: {langs}", { langs: edited.join(" · ") }) : t("Edited")) : t("Built in")}
                    </span>
                  </span>
                  <span className="tpl-subject">{texts[ui].subject}</span>
                </div>
                {confirm === key ? (
                  confirmRow(t("Go back to the original text?"), t("Restore"), () => mine && remove(mine.id))
                ) : (
                  <div className="btn-row tpl-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setEditing({ id: mine?.id ?? `builtin-${m.value}`, builtin: m.value, name, ...texts })}
                    >
                      {t("Edit")}
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" disabled={full} onClick={() => setEditing(copyOf(name, texts))}>
                      {t("Duplicate")}
                    </button>
                    {mine && (
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirm(key)}>
                        {t("Restore default")}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="hint tpl-note">
          {t("A version you haven't edited adjusts its wording on its own (one person or a group, one time or several). An edited version is used as you wrote it.")}
        </p>
      </section>

      <section className="card">
        <div className="settings-section-head">
          <div>
            <h2>{t("My templates")}</h2>
            <p className="page-sub">
              {t("Your own email categories. They show up next to the built-in ones under “Meeting type” on the poll page and in the email draft.")}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={full}
            title={full ? t("You can keep up to {n} templates.", { n: MAX_TEMPLATES }) : undefined}
            onClick={() => setEditing({ id: nanoid(10), name: "", en: starterTemplate("en"), zh: starterTemplate("zh") })}
          >
            <Icon name="plus" /> {t("New template")}
          </button>
        </div>

        {custom.length === 0 ? (
          <div className="empty-box">{t("No templates yet. Make one for an email you send often, like a lab meeting or office hours.")}</div>
        ) : (
          <ul className="tpl-list">
            {custom.map((x) => {
              const missing = LANGS.filter((l) => !written(x[l.id]));
              return (
                <li key={x.id} className="tpl-item">
                  <div className="tpl-main">
                    <span className="tpl-name">
                      {x.name || t("Untitled template")}{" "}
                      {missing.length === 1 && (
                        <span className="tpl-badge">{t("{lang} only", { lang: LANG_NAME[missing[0].id === "en" ? "zh" : "en"] })}</span>
                      )}
                    </span>
                    <span className="tpl-subject">{templateTextFor(x, ui)?.text.subject}</span>
                  </div>
                  {confirm === x.id ? (
                    confirmRow(t("Delete this template?"), t("Delete"), () => remove(x.id))
                  ) : (
                    <div className="btn-row tpl-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setEditing(x)}>
                        {t("Edit")}
                      </button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(copyOf(x.name, x))} disabled={full}>
                        {t("Duplicate")}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-quiet"
                        aria-label={t("Delete {name}", { name: x.name || t("Untitled template") })}
                        onClick={() => setConfirm(x.id)}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Editor({
  initial,
  onSave,
  onCancel,
  onCopy,
  onRemove,
}: {
  initial: EmailTemplate;
  onSave: (t: EmailTemplate) => void;
  onCancel: () => void;
  /** In the app, where the list has no buttons of its own. */
  onCopy?: () => void;
  onRemove?: () => void;
}) {
  const [tpl, setTpl] = useState(initial);
  const [discard, setDiscard] = useState(false);
  // Which language version is being edited; starts with the interface language.
  const [lang, setLang] = useState<Lang>(getLang());
  const [preview, setPreview] = useState<"body" | "optionsBody">("body");
  const [showOptions, setShowOptions] = useState<Record<Lang, boolean>>({
    en: !!initial.en.optionsBody.trim(),
    zh: !!initial.zh.optionsBody.trim(),
  });
  const text = tpl[lang];
  // The field the placeholder buttons insert into, and where its cursor was.
  const last = useRef<{ field: Field; start: number; end: number }>({ field: "body", start: text.body.length, end: text.body.length });
  const refs = {
    subject: useRef<HTMLInputElement>(null),
    body: useRef<HTMLTextAreaElement>(null),
    optionsBody: useRef<HTMLTextAreaElement>(null),
  };
  const builtin = initial.builtin;
  const other: Lang = lang === "zh" ? "en" : "zh";

  const setText = (field: Field, value: string) => setTpl((x) => ({ ...x, [lang]: { ...x[lang], [field]: value } }));
  const track = (field: Field) => (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
    last.current = { field, start: e.currentTarget.selectionStart ?? 0, end: e.currentTarget.selectionEnd ?? 0 };
  };

  function switchTo(next: Lang) {
    setLang(next);
    setPreview("body");
    last.current = { field: "body", start: tpl[next].body.length, end: tpl[next].body.length };
  }

  function insert(key: string) {
    const { field, start, end } = last.current;
    const token = `{${key}}`;
    const value = text[field];
    setText(field, value.slice(0, start) + token + value.slice(end));
    const pos = start + token.length;
    last.current = { field, start: pos, end: pos };
    requestAnimationFrame(() => {
      const el = refs[field].current;
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  }

  /** Where this language version stands, shown on its tab. */
  function status(l: Lang): string {
    if (builtin) return same(tpl[l], builtinTemplate(builtin, l)) ? t("Original") : t("Edited");
    return written(tpl[l]) ? t("Written") : t("Not written");
  }

  const values = sampleTemplateValues(lang);
  const shownBody = showOptions[lang] && preview === "optionsBody" && text.optionsBody.trim() ? text.optionsBody : text.body;
  // A built-in category keeps its own name when the name is cleared.
  const changed = tpl.name !== initial.name || LANGS.some(({ id }) =>
    !same(tpl[id], initial[id]) || (!showOptions[id] && !!initial[id].optionsBody.trim())
  );
  const canSave = (!!builtin || tpl.name.trim() !== "") && (written(tpl.en) || written(tpl.zh));

  const heading = builtin ? t("Edit a built-in category") : initial.name ? t("Edit template") : t("New template");
  const leave = () => changed ? setDiscard(true) : onCancel();
  const finish = () => onSave({
    ...tpl,
    name: tpl.name.trim(),
    en: { ...tpl.en, optionsBody: showOptions.en ? tpl.en.optionsBody : "" },
    zh: { ...tpl.zh, optionsBody: showOptions.zh ? tpl.zh.optionsBody : "" },
  });

  return (
    <section className={nativeUI.NavBar ? "tpl-editor tpl-app" : "card tpl-editor"}>
      {nativeUI.NavBar ? (
        <nativeUI.NavBar title={heading} onBack={leave} pinned>
          <button type="button" className="bar-text bar-save" disabled={!canSave} aria-label={t("Save template")} onClick={finish}>{say("保存", "Save")}</button>
        </nativeUI.NavBar>
      ) : <div className="settings-section-head">
        <h2>{heading}</h2>
        <div className="btn-row">
          <button type="button" className="btn btn-ghost btn-sm" onClick={leave}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!canSave}
            onClick={finish}
          >
            {t("Save template")}
          </button>
        </div>
      </div>}

      {discard && (
        <Dialog alert className="modal-narrow" title={t("Discard template changes?")} onClose={() => setDiscard(false)}>
          <p className="modal-text">{t("Unsaved changes in both languages will be lost.")}</p>
          <div className="btn-row modal-actions">
            <button className="btn" type="button" onClick={() => setDiscard(false)}>{t("Keep editing")}</button>
            <button className="btn btn-danger" type="button" onClick={onCancel}>{t("Discard changes")}</button>
          </div>
        </Dialog>
      )}
      {!canSave && <p className="hint" role="status">{t(!builtin && !tpl.name.trim()
        ? "Give this template a name to save it."
        : "Write a message in at least one language to save this template.")}</p>}
      <label className="field tpl-name-field">
        <span className="field-label">{t("Category name")}</span>
        <input
          type="text"
          value={tpl.name}
          maxLength={60}
          placeholder={t("e.g. Lab meeting, Office hours")}
          onChange={(e) => setTpl((x) => ({ ...x, name: e.target.value }))}
        />
      </label>

      <div className="tpl-lang-tabs" role="group" aria-label={t("Email language")}>
        {LANGS.map((l) => (
          <button
            type="button"
            key={l.id}
            aria-pressed={lang === l.id}
            className={lang === l.id ? "active" : ""}
            onClick={() => switchTo(l.id)}
          >
            {l.label}
            <span className="tpl-lang-status">{status(l.id)}</span>
          </button>
        ))}
      </div>
      <p className="hint">
        {t("Choose a language to edit its version.")}{" "}
        {builtin
          ? t("Unedited versions adapt to the meeting details.")
          : t("Leave one language blank to use the other version for both.")}
      </p>

      <div className="tpl-grid">
        <div>
          {!builtin && !written(text) && (
            <div className="tpl-empty-lang">
              <span>{t("The {lang} version isn't written yet.", { lang: LANG_NAME[lang] })}</span>
              <button type="button" className="btn btn-sm" onClick={() => setTpl((x) => ({ ...x, [lang]: starterTemplate(lang) }))}>
                {t("Start from a draft")}
              </button>
            </div>
          )}

          <div className="tpl-insert" role="group" aria-label={t("Insert a placeholder")}>
            <span className="field-label">{t("Insert a placeholder")}</span>
            <div className="chips chips-sm">
              {TEMPLATE_FIELDS.map((f) => (
                <button
                  type="button"
                  key={f.key}
                  className="chip"
                  title={t(f.label)}
                  // Keep the cursor in the text field.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insert(lang === "zh" ? f.zh : f.key)}
                >
                  {`{${lang === "zh" ? f.zh : f.key}}`} <span className="muted">{t(f.label)}</span>
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span className="field-label">{t("Subject")}</span>
            <input
              ref={refs.subject}
              type="text"
              value={text.subject}
              maxLength={300}
              onChange={(e) => setText("subject", e.target.value)}
              onSelect={track("subject")}
              onFocus={track("subject")}
            />
          </label>
          <label className="field">
            <span className="field-label">{t("Email for a confirmed time")}</span>
            <textarea
              ref={refs.body}
              rows={14}
              value={text.body}
              maxLength={MAX_TEMPLATE_TEXT}
              onChange={(e) => setText("body", e.target.value)}
              onSelect={track("body")}
              onFocus={(e) => {
                track("body")(e);
                setPreview("body");
              }}
            />
          </label>

          <label className="tpl-toggle">
            <input
              type="checkbox"
              checked={showOptions[lang]}
              onChange={(e) => {
                const checked = e.target.checked;
                setShowOptions((s) => ({ ...s, [lang]: checked }));
                if (!checked) {
                  setPreview("body");
                  last.current = { field: "body", start: text.body.length, end: text.body.length };
                }
              }}
            />
            {t("Write a different email for sending several time options")}
          </label>
          {showOptions[lang] && (
            <label className="field">
              <span className="field-label">{t("Email for time options")}</span>
              <textarea
                ref={refs.optionsBody}
                rows={10}
                value={text.optionsBody}
                maxLength={MAX_TEMPLATE_TEXT}
                onChange={(e) => setText("optionsBody", e.target.value)}
                onSelect={track("optionsBody")}
                onFocus={(e) => {
                  track("optionsBody")(e);
                  setPreview("optionsBody");
                }}
              />
            </label>
          )}
          {builtin && !same(tpl[lang], builtinTemplate(builtin, lang)) && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                const original = builtinTemplate(builtin, lang);
                setTpl((x) => ({ ...x, [lang]: original }));
                setShowOptions((s) => ({ ...s, [lang]: true }));
              }}
            >
              {t("Put back the original {lang} text", { lang: LANG_NAME[lang] })}
            </button>
          )}
        </div>

        <div className="tpl-preview-col">
          <div className="tpl-preview-head">
            <span className="field-label">{t("Preview with sample details")}</span>
            {showOptions[lang] && (
              <div className="seg seg-sm" role="group" aria-label={t("Preview with sample details")}>
                <button type="button" aria-pressed={preview === "body"} className={preview === "body" ? "active" : ""} onClick={() => setPreview("body")}>
                  {t("Confirmed")}
                </button>
                <button type="button" aria-pressed={preview === "optionsBody"} className={preview === "optionsBody" ? "active" : ""} onClick={() => setPreview("optionsBody")}>
                  {t("Options")}
                </button>
              </div>
            )}
          </div>
          <div className="tpl-preview">
            {written(text) ? (
              <>
                <div className="tpl-preview-subject">{fillTemplate(text.subject, values).replace(/\s*\n\s*/g, " ")}</div>
                <div className="email-preview">{fillTemplate(shownBody, values)}</div>
              </>
            ) : (
              <div className="email-preview muted">
                {written(tpl[other])
                  ? t("Emails in {lang} will use the {other} version.", { lang: LANG_NAME[lang], other: LANG_NAME[other] })
                  : t("Nothing written yet.")}
              </div>
            )}
          </div>
          <p className="hint">{t("In a real email, the times list every person in their own time zone.")}</p>
        </div>
      </div>
      {(onCopy || onRemove) && (
        <div className="tpl-more">
          {onCopy && <button type="button" className="btn" disabled={changed} onClick={onCopy}><Icon name="copy" size={17} /> {t("Duplicate")}</button>}
          {onRemove && <button type="button" className="btn btn-danger-ghost" onClick={onRemove}>{t(builtin ? "Restore default" : "Delete")}</button>}
        </div>
      )}
    </section>
  );
}
