import { useEffect, useRef, useState } from "react";
import { DateTime } from "luxon";
import { registerPlugin } from "@capacitor/core";
import Dialog from "./Dialog";
import Icon from "./Icon";
import { isNative } from "../lib/native";
import { getLang, t } from "../lib/i18n";
import { meetingService } from "../lib/meetingLink";
import { nativeUI } from "../lib/nativeUI";
import { tzInfo } from "../lib/slots";
import { LENGTHS, recognizeEntry, type RecognizedEntry } from "../lib/smartEntry";
import { say } from "../lib/social";
import { hourLabel } from "./useHourOptions";
const scanner = registerPlugin<{
  scan(options: { source: "camera" | "photos" }): Promise<{ text: string }>;
}>("MeetSpanText");
export default function SmartEntry({
  zone,
  apply,
}: {
  zone: string;
  apply: (
    entry: RecognizedEntry,
    window?: { start: number; end: number }
  ) => void;
}) {
  const [open, setOpen] = useState(false),
    [text, setText] = useState("");
  const [entry, setEntry] = useState<RecognizedEntry>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [windowIndex, setWindowIndex] = useState(0);
  const [length, setLength] = useState<number>();
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (entry) preview.current?.scrollIntoView({ block: "nearest" });
    // Only a new reading moves the page, not an edit to its title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.dates]);
  function extract(source: string) {
    setEntry(recognizeEntry(source, zone));
    setWindowIndex(0);
    setLength(undefined);
    setExcluded([]);
  }
  async function scan(source: "camera" | "photos") {
    setBusy(true);
    setError("");
    try {
      const result = await scanner.scan({ source });
      setText(result.text.slice(0, 16000));
      setEntry(undefined);
      if (result.text.trim()) extract(result.text);
      else
        setError(
          say(
            "没有识别到文字，请换一张更清晰的照片。",
            "No text found. Try a clearer photo."
          )
        );
    } catch (e) {
      if (!(e instanceof Error && e.message === "cancelled"))
        setError(
          say(
            "无法读取照片，请检查相机权限，或选择图片、粘贴文字。",
            "Unable to read the photo. Check camera access, choose an image or paste text."
          )
        );
    } finally {
      setBusy(false);
    }
  }
  const warnings: Record<string, string> = {
    deadline: say(
      "已略过含截止日期的句子，请核对会议日期。",
      "Sentences with response deadlines were skipped. Check the meeting dates."
    ),
    zones: say(
      "发现多个时区，请核对后在表单中选择。",
      "Several time zones found. Choose one in the form."
    ),
    zoneAmbiguous: say(
      "时区缩写有多种含义，请确认时区。",
      "The time zone abbreviation is ambiguous. Confirm the zone."
    ),
    dateInvalid: say(
      "有日期无效，请核对原文。",
      "A date is invalid. Check the original text."
    ),
    datePast: say(
      "已略过过去的日期，请检查年份。",
      "Past dates were skipped. Check the year."
    ),
    timeInvalid: say(
      "部分时间不完整或跨日，请在表单中确认。",
      "Some times are incomplete or cross midnight. Review them in the form."
    ),
    endMissing: say(
      "没有写结束时间，请选择会议时长。",
      "No end time found. Choose a meeting length."
    ),
    timeGuessed: say(
      "没有写上午或下午，已按下午理解，请核对。",
      "No AM or PM given, so afternoon was assumed. Check the time."
    ),
    yearGuessed: say(
      "没有写年份，已按明年理解，请核对。",
      "No year given, so next year was assumed. Check the date."
    ),
    dateOrder: say(
      "日期可能是“日/月”顺序，请核对。",
      "This date could be day/month. Check it."
    ),
    weekday: say(
      "星期和日期对不上，请核对原文。",
      "The weekday doesn’t match the date. Check the original text."
    ),
    halfHour: say(
      "投票以半小时为单位，请手动核对这些时间。",
      "Polls use half-hour slots. Adjust these times in the form."
    ),
    multiple: say(
      "有多个日期和时段。下方选择的时段将应用于所有勾选日期。",
      "The selected time range will apply to all checked dates."
    ),
    links: say(
      "发现多个链接，请在表单中粘贴正确的会议链接。",
      "Several links found. Paste the correct meeting link in the form."
    ),
  };
  const date = (iso: string) =>
    DateTime.fromISO(iso)
      .setLocale(getLang() === "zh" ? "zh-CN" : "en-US")
      .toFormat(getLang() === "zh" ? "yyyy年M月d日 ccc" : "ccc, LLL d, yyyy");
  const range = (w: { start: number; end: number }) => hourLabel(w.start) + " – " + hourLabel(w.end);
  const start = entry?.starts[windowIndex];
  const picked = entry?.windows.length
    ? entry.windows[windowIndex]
    : start !== undefined && length && start + length / 60 <= 24
      ? { start, end: start + length / 60 }
      : undefined;
  const nothing =
    entry && !entry.title && !entry.link && !entry.dates.length && !entry.windows.length && !entry.starts.length;
  const times = entry?.windows.length ? entry.windows.map(range) : (entry?.starts ?? []).map((h) => hourLabel(h));
  return (
    <>
      <button type="button" className="btn smart-entry-trigger" onClick={() => setOpen(true)}>
        <Icon name="sparkles" />
        {isNative ? say("识别填写", "Autofill") : say("识别填写", "Fill from text")}
      </button>
      {open && (
        <Dialog
          title={isNative ? say("识别填写", "Fill from text or photo") : say("识别填写", "Fill from text")}
          busy={busy}
          onClose={() => setOpen(false)}
        >
          <div className="ms-stack">
            {isNative && (
              <div className="ms-actions">
                <button disabled={busy} className="btn" onClick={() => void scan("camera")}>
                  <Icon name="camera" size={18} />
                  {say("拍照识别", "Scan document")}
                </button>
                <button disabled={busy} className="btn" onClick={() => void scan("photos")}>
                  <Icon name="image" size={18} />
                  {say("选择图片", "Choose photo")}
                </button>
              </div>
            )}
            <label className="ms-field">
              {say("粘贴会议通知或聊天文字", "Paste an invitation or message")}
              <textarea
                rows={5}
                maxLength={16000}
                value={text}
                disabled={busy}
                placeholder={say(
                  "主题：项目讨论\n下周五下午两点到三点\n北京时间",
                  "Subject: Project review\nNext Friday 2 pm to 3 pm\nPacific time"
                )}
                onChange={(e) => {
                  setText(e.target.value);
                  setEntry(undefined);
                }}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            {!entry && (
              <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => extract(text)}>
                {busy ? say("正在识别…", "Reading…") : say("识别内容", "Extract details")}
              </button>
            )}
            {nothing && (
              <p className="notice" role="status">
                {[...entry.warnings.map((w) => warnings[w]), say(
                  "没有找到会议名、日期或时间。请补充文字后再试，或直接在表单中填写。",
                  "No title, date or time found. Add more text and try again, or fill in the form."
                )].join(" ")}
              </p>
            )}
            {entry && !nothing && (
              <div className="ms-stack smart-preview" ref={preview}>
                <h3 role="status">{say("请核对识别结果", "Check the details")}</h3>
                <label className="ms-field">
                  {say("会议名", "Meeting title")}
                  <input
                    type="text"
                    maxLength={60}
                    value={entry.title}
                    placeholder={say("未识别到，可稍后填写", "Not found. You can add it later.")}
                    onChange={(e) => setEntry({ ...entry, title: e.target.value })}
                  />
                </label>
                <div className="ms-field" role="group" aria-label={say("日期", "Dates")}>
                  {say("日期", "Dates")}
                  {entry.dates.length ? (
                    <div className="smart-dates">
                      {entry.dates.map((iso) => (
                        <label key={iso} className="ms-check">
                          <input
                            type="checkbox"
                            checked={!excluded.includes(iso)}
                            onChange={(e) =>
                              setExcluded(e.target.checked ? excluded.filter((d) => d !== iso) : [...excluded, iso])
                            }
                          />
                          {date(iso)}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p className="ms-hint">{say("未识别到，请在表单中选择。", "Not found. Choose dates in the form.")}</p>
                  )}
                </div>
                {times.length > 1 ? (
                  <label className="ms-field">
                    {say("采用的时间", "Time to use")}
                    <select
                      value={windowIndex}
                      onChange={(e) => setWindowIndex(+e.target.value)}
                    >
                      {times.map((label, i) => (
                        <option key={i} value={i}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="ms-field">
                    {entry.starts.length ? say("开始时间", "Start time") : say("时间", "Time")}
                    <p className={times.length ? "smart-value" : "ms-hint"}>
                      {times[0] ?? say("未识别到，请在表单中选择。", "Not found. Choose times in the form.")}
                    </p>
                  </div>
                )}
                {!entry.windows.length && entry.starts.length > 0 && (
                  <div className="ms-field" role="group" aria-label={say("会议时长", "Meeting length")}>
                    {say("会议时长", "Meeting length")}
                    <div className="ms-switch">
                      {LENGTHS.map((n) => (
                        <button type="button" key={n} aria-pressed={length === n} onClick={() => setLength(n)}>
                          {n}
                          {say(" 分", " min")}
                        </button>
                      ))}
                      {nativeUI.Thumb && <nativeUI.Thumb />}
                    </div>
                  </div>
                )}
                <div className="ms-field">
                  {say("时区", "Time zone")}
                  <p className="smart-value">
                    {tzInfo(entry.zone).city}
                    <small>
                      {entry.explicitZone
                        ? say("来自原文", "From the text")
                        : say("原文没有写明，使用当前投票的时区", "Not stated, so the current poll time zone is used")}
                    </small>
                  </p>
                </div>
                {entry.link && (
                  <div className="ms-field">
                    {say("会议链接", "Meeting link")}
                    <p className="smart-value">
                      {t(meetingService(entry.link))}
                      <small>{entry.link}</small>
                    </p>
                  </div>
                )}
                {entry.warnings.length > 0 && (
                  <ul className="notice notice-warn smart-warnings">
                    {entry.warnings.map((w) => (
                      <li key={w}>{warnings[w]}</li>
                    ))}
                  </ul>
                )}
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    apply(
                      {
                        ...entry,
                        minutes: entry.minutes ?? length,
                        dates: entry.dates.filter((d) => !excluded.includes(d)),
                      },
                      picked
                    );
                    setOpen(false);
                  }}
                >
                  {say("填入草稿", "Apply to draft")}
                </button>
              </div>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
