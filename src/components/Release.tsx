import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { getLang } from "../lib/i18n";
import { isNative } from "../lib/native";
import { checkVersion, installed, type Installed, type Update } from "../lib/release";
import { say } from "../lib/social";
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
  return (
    <div className="ms-stack ms-release">
      <div className="ms-between">
        <strong>
          {say("版本", "Version")} {info ? info.version + " (" + info.build + ")" : "…"}
        </strong>
        <button className="btn btn-sm" disabled={state === "busy"} onClick={() => void check(true)}>
          {say("检查更新", "Check for updates")}
        </button>
      </div>
      <div role="status" className="ms-hint">
        {state === "error"
          ? say("暂时无法检查，请联网后重试。", "Can’t check for updates. Try again online.")
          : info?.channel === "testflight"
            ? say("请在 TestFlight 中查看测试更新。", "Check TestFlight for beta updates.")
            : info?.channel === "development"
              ? say("开发版 · 首次上架前不提示升级", "Development build · No update prompts before launch")
              : update
                ? say("可更新至 ", "Available version ") + update.version
                : state === "done"
                  ? say("已是最新版本", "Up to date")
                  : null}
      </div>
      {update && store(update)}
      <details>
        <summary>
          {say("更新说明", "Release notes")} · {copy.version}
        </summary>
        <p>{copy[getLang()]}</p>
      </details>
    </div>
  );
}
