import { useState } from "react";
import { registerPlugin } from "@capacitor/core";
import Dialog from "./Dialog";
import Icon from "./Icon";
import { isNative } from "../lib/native";
import { recognizeEntry, type RecognizedEntry } from "../lib/smartEntry";
import { say } from "../lib/social";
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
  async function scan(source: "camera" | "photos") {
    setBusy(true);
    setError("");
    try {
      const result = await scanner.scan({ source });
      setText(result.text.slice(0, 16000));
      setEntry(undefined);
      if (!result.text.trim())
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
      "未找到结束时间，请在表单中补充。",
      "No end time found. Add it in the form."
    ),
    halfHour: say(
      "排期以半小时为单位，请手动核对这些时间。",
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
  return (
    <>
      <button
        type="button"
        className="btn smart-entry-trigger"
        onClick={() => setOpen(true)}
      >
        <Icon name="sparkles" />
        {say("识别填写", "Fill from text or photo")}
      </button>
      {open && (
        <Dialog
          title={say("识别填写", "Fill from text or photo")}
          busy={busy}
          onClose={() => setOpen(false)}
        >
          <div className="ms-stack">
            {isNative && (
              <div className="ms-actions">
                <button
                  disabled={busy}
                  className="btn"
                  onClick={() => void scan("camera")}
                >
                  {say("拍照识别", "Scan document")}
                </button>
                <button
                  disabled={busy}
                  className="btn"
                  onClick={() => void scan("photos")}
                >
                  {say("选择图片", "Choose photo")}
                </button>
              </div>
            )}
            <label className="ms-field">
              {say(
                "会议通知或聊天中的排期文字",
                "Meeting details from a message"
              )}
              <textarea
                rows={6}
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
            <button
              className="btn"
              disabled={busy || !text.trim()}
              onClick={() => {
                setEntry(recognizeEntry(text, zone));
                setWindowIndex(0);
                setExcluded([]);
              }}
            >
              {busy
                ? say("正在识别…", "Reading…")
                : say("识别内容", "Extract details")}
            </button>
            {entry && (
              <div className="ms-stack smart-preview">
                <label className="ms-field">
                  {say("会议名", "Meeting title")}
                  <input
                    type="text"
                    maxLength={60}
                    value={entry.title}
                    onChange={(e) =>
                      setEntry({ ...entry, title: e.target.value })
                    }
                  />
                </label>
                <p className="ms-hint">
                  {entry.explicitZone
                    ? say("识别的时区", "Detected time zone")
                    : say(
                        "使用当前排期时区",
                        "Using the current poll time zone"
                      )}{" "}
                  · {entry.zone}
                </p>
                {entry.dates.length ? (
                  entry.dates.map((date) => (
                    <label key={date} className="ms-check">
                      <input
                        type="checkbox"
                        checked={!excluded.includes(date)}
                        onChange={(e) =>
                          setExcluded(
                            e.target.checked
                              ? excluded.filter((d) => d !== date)
                              : [...excluded, date]
                          )
                        }
                      />
                      {date}
                    </label>
                  ))
                ) : (
                  <p>{say("请在表单中补充日期。", "Add dates in the form.")}</p>
                )}
                {!!entry.windows.length && (
                  <label className="ms-field">
                    {say("采用的时段", "Time range")}
                    <select
                      value={windowIndex}
                      onChange={(e) => setWindowIndex(+e.target.value)}
                    >
                      {entry.windows.map((w, i) => (
                        <option key={i} value={i}>
                          {formatHour(w.start)} – {formatHour(w.end)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {entry.link && <p className="ms-hint">{entry.link}</p>}
                {entry.warnings.map((w) => (
                  <p className="notice notice-warn" key={w}>
                    {warnings[w]}
                  </p>
                ))}
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    apply(
                      {
                        ...entry,
                        dates: entry.dates.filter((d) => !excluded.includes(d)),
                      },
                      entry.windows[windowIndex]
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
function formatHour(hour: number) {
  return (
    String(Math.floor(hour)).padStart(2, "0") + ":" + (hour % 1 ? "30" : "00")
  );
}
