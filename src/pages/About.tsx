import { Link } from "react-router-dom";
import { getLang, t } from "../lib/i18n";
import { isNative } from "../lib/native";

const EN = {
  blocks: [
    ["Why we built MeetSpan", "When a team spans several time zones, even a short meeting can take a dozen messages to schedule. With MeetSpan, everyone marks their availability in local time and the organizer can see where those times overlap."],
    ["How it works", "You can create or answer a poll without an account. MeetSpan adjusts for daylight saving time automatically. We collect only what we need to run the service, show no ads and never sell your data."],
    ["Who we are", "MeetSpan is a small independent project. We read every message and use your feedback to decide what to improve next."],
  ],
  cta: "Create a poll",
  contact: "Say hello at",
  notices: "Open-source software, fonts and illustrations used in MeetSpan",
};
const ZH = {
  blocks: [
    ["为什么做几时见", "团队成员分散在不同时区，约个短会也要来回发好几轮消息。用几时见，大家只需按当地时间勾选空闲时段，组织者就能看到哪些时间合适。"],
    ["我们在意什么", "创建和回复排期都无需注册。几时见会自动换算时区，并考虑夏令时变化。我们只收集服务所需的信息，不投放广告，也不出售你的数据。"],
    ["关于我们", "几时见是一个小型独立项目。我们会阅读每一封来信，根据大家的反馈决定下一步改进什么。"],
  ],
  cta: "新建排期",
  contact: "欢迎写信给我们",
  notices: "几时见使用的开源软件、字体和插图（第三方许可说明）",
};

export default function About() {
  const c = getLang() === "zh" ? ZH : EN;
  return (
    <div className="narrow prose">
      <h1 className="page-title">{t("About MeetSpan")}</h1>
      {c.blocks.map(([h, p]) => (
        <section key={h}>
          <h2>{h}</h2>
          <p>{p}</p>
        </section>
      ))}
      {!isNative && <p>
        <Link to="/new" className="btn btn-primary">
          {c.cta}
        </Link>
      </p>}
      <p>
        {c.contact} <a href="mailto:hello@meetspan.app">hello@meetspan.app</a>{getLang() === "zh" ? "。" : "."}
      </p>
      <p className="prose-meta">
        <a href={`${import.meta.env.BASE_URL}third-party-notices.txt`} target="_blank" rel="noopener">
          {c.notices}
        </a>
      </p>
    </div>
  );
}
