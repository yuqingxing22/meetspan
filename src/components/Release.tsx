import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getLang } from "../lib/i18n";
import { isNative } from "../lib/native";
import { checkVersion, installed, type Installed, type Update } from "../lib/release";
import { say } from "../lib/social";
import Icon from "./Icon";
import initial from "../lib/firstRelease.json";

function store(update: Update) {
  return (
    <a className="btn btn-primary" href={update.url} target="_blank" rel="noopener noreferrer">
      {say("前往 App Store", "Open App Store")}
    </a>
  );
}
export function Release({ banner = false }: { banner?: boolean }) {
  const [info, setInfo] = useState<Installed>();
  const [update, setUpdate] = useState<Update | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [deferred, setDeferred] = useState(() => {
    try {
      return localStorage.getItem("meetspan.later");
    } catch {
      return null;
    }
  });
  const [copy, setCopy] = useState<{ version: string; zh: string; en: string }>(initial);
  const { pathname } = useLocation();
  async function check(manual: boolean) {
    if (manual) setState("busy");
    try {
      const current = await installed();
      setInfo(current);
      const result = await checkVersion(current, manual);
      setUpdate(result.update);
      if (result.update) setCopy(result.policy);
      window.dispatchEvent(new CustomEvent("meetspan.update", { detail: result.update }));
      if (manual) setState("done");
    } catch {
      if (manual) setState("error");
    }
  }
  useEffect(() => {
    if (!isNative) return;
    void check(false);
    const resume = () => {
      if (!document.hidden && banner) void check(false);
    };
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [banner]);
  if (!isNative) return null;
  if (banner) {
    if (pathname !== "/" || !update || deferred === update.version) return null;
    return (
      <section className="card ms-stack ms-banner">
        <strong>
          {say("有新版本", "Update available")} · {update.version}
        </strong>
        <span>{copy[getLang()]}</span>
        <div className="ms-actions">
          {store(update)}
          <button
            className="btn"
            onClick={() => {
              setDeferred(update.version);
              try {
                localStorage.setItem("meetspan.later", update.version);
              } catch {
                /* in memory */
              }
            }}
          >
            {say("稍后再说", "Later")}
          </button>
        </div>
      </section>
    );
  }
  const note = state === "error"
    ? say("暂时无法检查，请联网后重试。", "Can’t check for updates. Try again online.")
    : info?.channel === "testflight"
      ? say("请在 TestFlight 中查看测试更新。", "Check TestFlight for beta updates.")
      : info?.channel === "development"
        ? say("开发版 · 首次上架前不提示升级", "Development build · No update prompts before launch")
        : update
          ? say("可更新至 ", "Available version ") + update.version
          : state === "done"
            ? say("已是最新版本", "Up to date")
            : null;
  return (
    <section className="ios-section release-rows">
      <div className="ios-rows">
        <div className="ios-line">
          <span className="ios-line-label">{say("版本", "Version")}</span>
          <span className="ios-line-value">{info ? info.version + " (" + info.build + ")" : "…"}</span>
        </div>
        <details>
          <summary className="ios-line">
            <span className="ios-line-label">{say("更新说明", "Release notes")}</span>
            <Icon name="chevronDown" size={16} className="ios-line-chevron" />
          </summary>
          <p>{copy[getLang()]}</p>
        </details>
        <button type="button" className="ios-line" data-action disabled={state === "busy"} onClick={() => void check(true)}>
          <span className="ios-line-label">{say("检查更新", "Check for updates")}</span>
        </button>
      </div>
      <p role="status" className="ios-footnote">{note}</p>
      {update && store(update)}
    </section>
  );
}
