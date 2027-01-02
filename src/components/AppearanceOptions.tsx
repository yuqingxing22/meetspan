import { usePrefs, setPrefs } from "../lib/prefs";
import { nativeUI } from "../lib/nativeUI";
import { say } from "../lib/social";
import Icon from "./Icon";
import Toggle from "./Toggle";
export default function AppearanceOptions() {
  const prefs = usePrefs();
  return (
    <section className="card ms-stack">
      <h2>{say("阅读与动效", "Reading & motion")}</h2>
      <div className="ms-field">
        {say("列表间距", "List spacing")}
        <div className="ms-switch">
          {(["comfortable", "compact"] as const).map((value) => (
            <button
              key={value}
              aria-pressed={prefs.spacing === value}
              onClick={() => setPrefs({ spacing: value })}
            >
              {value === "comfortable"
                ? say("舒适", "Comfortable")
                : say("紧凑", "Compact")}
            </button>
          ))}
          {nativeUI.Thumb && <nativeUI.Thumb />}
        </div>
      </div>
      <div className="ms-toggles">
        <Toggle
          label={say("减少动态效果", "Reduce motion")}
          checked={prefs.reduceMotion}
          onChange={(reduceMotion) => setPrefs({ reduceMotion })}
        />
        <Toggle
          label={say("减少透明效果", "Reduce transparency")}
          checked={prefs.reduceTransparency}
          onChange={(reduceTransparency) => setPrefs({ reduceTransparency })}
        />
      </div>
      <div className="appearance-preview">
        <small>{say("预览", "Preview")}</small>
        <div className="ms-row ms-between">
          <span>
            <Icon name="calendar" /> {say("每周讨论", "Weekly catch-up")}
          </span>
          <span>{say("待回复", "Awaiting reply")}</span>
        </div>
        <div className="ms-row ms-between">
          <span>
            <Icon name="users" /> {say("读书小组", "Reading group")}
          </span>
          <span>4 {say("人", "members")}</span>
        </div>
      </div>
    </section>
  );
}
