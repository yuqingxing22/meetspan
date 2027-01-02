import { Link } from "react-router-dom";
import Instruction from "../components/Instruction";
import { getLang, t } from "../lib/i18n";
import { isNative } from "../lib/native";

const EN = {
  intro: "Choose the address that best fits your question. We’ll reply as soon as we can.",
  rows: [
    ["Help with a poll or a bug", "support@meetspan.app"],
    ["Ideas and general feedback", "hello@meetspan.app"],
    ["Privacy questions and data deletion", "privacy@meetspan.app"],
  ],
  tipsTitle: "What to include in a bug report",
  tips: [
    "For a poll issue, include the invite link. Keep your organizer link private.",
    "Tell us what you expected and what happened instead.",
    isNative
      ? "Mention your device and its system version, for example iPhone 17 on iOS 26."
      : "Mention your browser (for example Chrome or Safari) and whether you’re on a phone or a computer.",
  ],
  quick: "Browse frequently asked questions",
};
const ZH = {
  intro: "使用几时见遇到了问题？请给我们写信，我们会尽快回复。",
  rows: [
    ["投票问题与故障反馈", "support@meetspan.app"],
    ["意见与建议", "hello@meetspan.app"],
    ["隐私问题和数据删除", "privacy@meetspan.app"],
  ],
  tipsTitle: "反馈问题时，请提供以下信息",
  tips: [
    "如涉及具体投票，请附上邀请链接。请勿发送管理链接。",
    "告诉我们你预期的结果，以及实际发生了什么。",
    isNative
      ? "说明你的设备型号和系统版本，比如 iPhone 17、iOS 26。"
      : "说明你用的浏览器（比如 Chrome 或 Safari），以及用的是手机还是电脑。",
  ],
  quick: "查看常见问题",
};

export default function Support() {
  const c = getLang() === "zh" ? ZH : EN;
  return (
    <div className="narrow prose">
      <h1 className="page-title">{t("Support")}</h1>
      <p><Instruction>{c.intro}</Instruction></p>
      <div className="support-rows">
        {c.rows.map(([label, mail]) => (
          <div key={mail} className="support-row">
            <span>{label}</span>
            <a href={`mailto:${mail}`}>{mail}</a>
          </div>
        ))}
      </div>
      <h2>{c.tipsTitle}</h2>
      <ul>
        {c.tips.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <p>
        <Link to="/faq">{c.quick}</Link>
      </p>
    </div>
  );
}
