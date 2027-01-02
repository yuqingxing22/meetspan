import { useState } from "react";
import { Link } from "react-router-dom";
import Icon, { type IconName } from "../components/Icon";
import { subscription } from "../lib/coordinationApi";
import { canSignIn, tick } from "../lib/native";
import { say, useSocial } from "../lib/social";
import { useMySchedule } from "../lib/useMySchedule";
import { ADD_FRIEND } from "./People";
import { tapStage } from "./tapPhone";

const KEY = "meetspan.ready.v1";

/** Whether the suggestions were put away on this phone. */
function putAway(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}

/** What saves time later, for someone who has just started. Each line goes once it is done. */
export default function Ready() {
  const [hidden, setHidden] = useState(putAway);
  return hidden ? null : <Steps hide={() => {
    tick();
    setHidden(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch { /* It comes back next time. */ }
  }} />;
}

function Steps({ hide }: { hide: () => void }) {
  const { schedule, signedIn, user } = useMySchedule();
  const { uid, data, push } = useSocial();
  const steps: { to: string; icon: IconName; label: string; why: string }[] = [];
  if (user && !signedIn && canSignIn)
    steps.push({ to: "/settings?tab=account", icon: "user", label: say("登录", "Sign in"), why: say("换手机也能看到你的投票", "See your polls on any device") });
  if (schedule === null)
    steps.push({ to: "/settings?tab=schedule", icon: "clock", label: say("设置常用时间", "Set your usual times"), why: say("填时间时一键带入", "Fill in a poll with one tap") });
  if (uid && push && !subscription(uid))
    steps.push({ to: "/settings?tab=notifications", icon: "bell", label: say("打开通知", "Turn on notifications"), why: say("收到邀请或时间有变化时告诉你", "Know about invitations and changes") });
  if (uid && data && !data.contacts.length)
    steps.push({ to: ADD_FRIEND, icon: "userPlus", label: say("添加好友", "Add a friend"), why: say("不用发链接，直接约时间", "Plan without sending links") });
  if (tapStage() !== "met")
    steps.push({ to: "/tap", icon: "tap", label: say("和身边的人贴一贴", "Tap phones with someone"), why: say("手机靠近，就知道都有空的时间", "See at once when you’re both free") });
  if (!steps.length) return null;
  return (
    <section className="ios-section ready">
      <div className="ready-head">
        <h2>{say("让下次更快", "Save time later")}</h2>
        <button type="button" onClick={hide}>{say("不再显示", "Hide")}</button>
      </div>
      <div className="ios-rows">
        {steps.map((s) => (
          <Link className="ios-line" key={s.to} to={s.to}>
            <Icon name={s.icon} size={20} className="ios-line-icon" />
            <span className="ios-line-label">{s.label}<small>{s.why}</small></span>
            <Icon name="chevronRight" size={16} className="ios-line-chevron" />
          </Link>
        ))}
      </div>
    </section>
  );
}
