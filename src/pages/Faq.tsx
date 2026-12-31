import { Link } from "react-router-dom";
import { getLang, t } from "../lib/i18n";

interface Item {
  q: string;
  a: string[];
}

const EN: Item[] = [
  {
    q: "What is MeetSpan?",
    a: [
      "MeetSpan helps people in different time zones find a time to meet. Share a poll, let everyone mark when they’re free and compare the times that work for the group.",
    ],
  },
  {
    q: "Do I need an account?",
    a: [
      "No. You can create polls, reply and save your weekly availability and preferences on this device. If you want to sync across devices, sign in with Google or, where available, Apple. You can delete your account under Settings → Account.",
    ],
  },
  {
    q: "How do I invite people?",
    a: [
      "Choose “New poll”. Add a meeting name if you like, select specific dates or a weekly schedule, then check the hours and time zone. Create the poll and share the invite link with your guests.",
    ],
  },
  {
    q: "Which link should I share?",
    a: [
      "Send guests the invite link so they can add their availability. Keep the organizer link private. Anyone with it can manage the poll and confirm the meeting time.",
    ],
  },
  {
    q: "How do I reply to a poll?",
    a: [
      "Open the invite link, enter a name or nickname and check your time zone. Mark the times you’re free. Use “If needed” for times you could attend if no better option works. Your changes save automatically.",
    ],
  },
  {
    q: "Do I need to convert times?",
    a: [
      "No. MeetSpan shows each person’s local time and accounts for daylight saving time. Check the date as well as the hour, especially for late-night meetings.",
    ],
  },
  {
    q: "How does MeetSpan suggest times?",
    a: [
      "MeetSpan looks for times when everyone is free for the full meeting. If there’s no match, it may suggest a shorter meeting, separate sessions or a time that works for most people.",
      "“Times that work for everyone” groups consecutive start times. Use “Smart picks” to favor daytime on weekdays, avoid lunch breaks and offer options on different days.",
    ],
  },
  {
    q: "What if I lose my organizer link?",
    a: [
      "On the device you used to create the poll, check the home page or Settings → Your polls. If you created the poll while signed in with Google, sign in to the website with the same account.",
      "Still can’t find it? Contact support with the invite link. We can restore access only if we can verify you created the poll, for example by matching your email to the Google account you used.",
    ],
  },
  {
    q: "Who can see my reply?",
    a: [
      "Anyone with the invite link can see participants’ names and availability. If you leave an email address, only the organizer can see it. For details, see the privacy policy.",
    ],
  },
  {
    q: "Does MeetSpan read my calendar?",
    a: [
      "If you choose “Import from Google Calendar”, MeetSpan requests only your free and busy times. It uses those times in your browser to fill in your availability. Event titles and details stay private.",
    ],
  },
  {
    q: "Can I add a Zoom, Google Meet or Teams link?",
    a: [
      "Paste a meeting link or the full invitation when you create a poll or edit its settings. MeetSpan keeps just the link. You can save a default link under Settings → Meetings.",
      "After you confirm a time, the link appears in the email draft, the calendar invite and on the guest page. Pasting a link doesn’t connect your meeting account or create a new meeting.",
    ],
  },
  {
    q: "Can I use MeetSpan on my iPhone or iPad?",
    a: [
      "Guests can open invite links in a browser without installing anything. The iPhone and iPad app is being prepared for the App Store and isn’t available to download yet.",
      "In the app, you can use the share sheet and open a new event with “Add to Calendar”. MeetSpan doesn’t read your device’s calendar. Google Calendar import is available on the website. If a web poll doesn’t appear in the app, open its organizer link on that device.",
    ],
  },
  {
    q: "What do the colored band and moon mean?",
    a: [
      "The band shows a full day from midnight to midnight. Each marker shows the meeting time on that person’s clock. A moon means it’s between 10 PM and 7 AM for them.",
    ],
  },
  {
    q: "How do I remind people to reply?",
    a: [
      "On the organizer page, choose “Share a reminder” under People. Share the message directly or paste the copied text into a chat or email. You decide who receives it.",
      "When you return to the poll, you can also see how many people replied since your last visit. That count stays on your device.",
    ],
  },
  {
    q: "Does MeetSpan send email?",
    a: [
      "When you connect a Google account, we send a welcome email. When you create a poll while signed in with Google, we email you the private organizer link. These emails come from noreply@meetspan.app. You can reply to them. We don’t send marketing emails.",
    ],
  },
  {
    q: "Can I close a poll?",
    a: [
      "On the organizer page, select the lock icon and confirm. Guests can still view the poll, but they can’t add or change their times. Use the lock again to reopen it. To close several polls at once, go to Settings → Your polls.",
    ],
  },
  {
    q: "How do I delete a poll or my data?",
    a: [
      "Closing a poll keeps the responses. To delete it permanently, select the trash icon on the organizer page and type “delete” to confirm. This removes the poll, replies and any email addresses left by participants. To delete several polls, use Settings → Your polls.",
      "If you signed in, Settings → Account → Delete account removes your polls, replies to other polls, weekly schedule, settings and account.",
      "For other requests or if you can’t open the organizer page, write to privacy@meetspan.app with the invite link. We’ll ask you to verify that you created the poll. To remove only your own reply, include the name or email you used.",
    ],
  },
  {
    q: "Can I edit the email drafts?",
    a: [
      "Under Settings → Email templates, edit a built-in template or create your own. Use {meeting} and {times} to insert meeting details. You can restore built-in templates at any time.",
      "Choose a template under “Meeting type” or in the email draft. English and Chinese versions are separate, so you can draft an email in either language regardless of the interface language.",
    ],
  },
  {
    q: "How do I change the language or time format?",
    a: [
      "Use the language button at the top of the page or go to Settings to switch between English and Chinese. Dates and times follow your language. You can also choose a 12-hour or 24-hour clock in Settings.",
    ],
  },
];

const ZH: Item[] = [
  {
    q: "MeetSpan 是什么？",
    a: [
      "MeetSpan 帮你和身处不同时区的人约好开会时间。分享排期后，每个人按当地时间勾选空闲时段，你就能看到哪些时间适合大家。",
    ],
  },
  {
    q: "需要注册账号吗？",
    a: [
      "不需要。创建和回复排期、在本设备保存常用时间和个人设置都无需注册。需要跨设备同步时，可以用 Google 账号登录，部分平台也支持 Apple 登录。你可以随时前往“设置 → 账号”删除账号。",
    ],
  },
  {
    q: "怎么邀请大家参加排期？",
    a: [
      "选择“新建排期”，按需填写会议名称，选择具体日期或“每周重复”，再核对时段和时区。创建排期后，把邀请链接发给参与者即可。",
    ],
  },
  {
    q: "邀请链接和管理链接有什么区别？",
    a: [
      "邀请链接用于分享，参与者可以打开它填写空闲时段。管理链接请自己保管，持有该链接的人可以管理排期、确定会议时间。",
    ],
  },
  {
    q: "怎么回复排期？",
    a: [
      "打开邀请链接，输入姓名或昵称，确认时区后勾选空闲时段。能参加但不太方便的时段可以标为“备选”。修改会自动保存。",
    ],
  },
  {
    q: "需要自己换算时差吗？",
    a: [
      "不需要。MeetSpan 会按每个人的当地时间显示，并考虑夏令时变化。跨时区开会时，记得同时核对日期和时间。",
    ],
  },
  {
    q: "MeetSpan 怎么推荐时间？",
    a: [
      "MeetSpan 会优先查找所有人都能全程参加的时段。如果没有合适的时间，会建议缩短会议、分几次开会，或选择大多数人都能参加的时段。",
      "“全员可参加的时段”会合并连续的开始时间。“智能推荐”会优先考虑各地工作日的白天，尽量避开午休，并给出不同日期的选项。",
    ],
  },
  {
    q: "找不到管理链接怎么办？",
    a: [
      "先在创建排期时用的设备上查看首页，或前往“设置 → 我的排期”。如果创建时已用 Google 登录，也可以在网站上登录同一账号查找。",
      "如果仍然找不到，请联系支持并附上邀请链接。我们需要先确认你是组织者才能帮你恢复访问权限，例如核对来信邮箱是否与创建时使用的 Google 账号一致。",
    ],
  },
  {
    q: "谁能看到我的回复？",
    a: [
      "持有邀请链接的人都能查看参与者的姓名和空闲时段。如果你填写了邮箱，只有组织者能看到。详情请参阅隐私政策。",
    ],
  },
  {
    q: "MeetSpan 会读取我的日历吗？",
    a: [
      "当你选择“从 Google 日历导入”时，MeetSpan 只会获取忙闲时段，在浏览器中预填你的空闲时间。我们不会读取日程标题或详情。",
    ],
  },
  {
    q: "可以添加 Zoom、腾讯会议、Google Meet 或 Teams 链接吗？",
    a: [
      "可以。创建排期时或之后编辑排期时，粘贴会议链接即可。也可以粘贴整段邀请，MeetSpan 只保留链接。常用的会议链接可以保存在“设置 → 会议”中。",
      "确认时间后，邮件草稿、日历邀请和参与者页面都会显示会议链接。粘贴链接不会关联你的会议平台账号，也不会创建新会议。",
    ],
  },
  {
    q: "在 iPhone 或 iPad 上怎么使用？",
    a: [
      "参与者可以直接用浏览器打开邀请链接，无需安装应用。iPhone 和 iPad 版正在准备上架 App Store，暂时还不能下载。",
      "在 App 中可以使用系统分享面板，点“添加到日历”即可打开新建日程页面。MeetSpan 不会读取设备日历。从 Google 日历导入忙闲时段请使用网页版。如果 App 里没有显示你在网页上创建的排期，可以在这台设备上打开管理链接。",
    ],
  },
  {
    q: "彩色时间轴和月亮图标代表什么？",
    a: [
      "时间轴从当天零点延伸到次日零点。每个头像的位置表示会议在对方当地的时间。月亮表示当地时间在晚上 10 点到次日早上 7 点之间。",
    ],
  },
  {
    q: "怎么提醒还没回复的人？",
    a: [
      "在排期管理页的“参与者”下选择“分享提醒”。你可以直接分享，也可以把复制的提醒粘贴到群聊或邮件里。由你决定发给谁。",
      "再次打开排期时，还能看到自上次查看以来新增的回复数。这个计数只保存在当前设备上。",
    ],
  },
  {
    q: "MeetSpan 会发邮件吗？",
    a: [
      "首次关联 Google 账号时，我们会发送一封欢迎邮件。用 Google 登录后创建排期，管理链接会发到你的 Google 邮箱。发件地址为 noreply@meetspan.app，你可以直接回复。我们不发营销邮件。",
    ],
  },
  {
    q: "可以关闭排期吗？",
    a: [
      "可以。在排期管理页选择锁形图标并确认，参与者就只能查看排期，无法新增或修改回复。再次选择锁形图标即可重新开放排期。要批量关闭，请前往“设置 → 我的排期”。",
    ],
  },
  {
    q: "怎么删除排期或个人数据？",
    a: [
      "关闭排期后，已有回复仍会保留。如需永久删除，请在管理页选择垃圾桶图标，输入“删除”确认。排期、所有回复和参与者留下的邮箱会一并删除。要批量删除，请前往“设置 → 我的排期”。",
      "如果你已登录，可通过“设置 → 账号 → 删除账号”删除你的排期、你在其他排期中的回复、常用时间、个人设置及账号。",
      "如有其他需求或无法打开管理页，请写信到 privacy@meetspan.app 并附上邀请链接。删除整个排期前，我们会先核实你的组织者身份。如果只想删除自己的回复，请提供填写时用的姓名或邮箱。",
    ],
  },
  {
    q: "可以修改邮件草稿吗？",
    a: [
      "可以。在“设置 → 邮件模板”中编辑内置模板或创建新模板。用 {会议}、{时间} 等占位符自动填入会议详情。内置模板随时可以恢复默认内容。",
      "你可以在“会议类型”或邮件草稿中选择模板。中英文版本分别保存，即使用中文界面也能起草英文邮件。",
    ],
  },
  {
    q: "如何切换语言或时间格式？",
    a: [
      "通过页面顶部的语言按钮或“设置”切换中英文。日期和时间格式会随语言变化。你也可以在“设置”中指定使用 12 小时制或 24 小时制。",
    ],
  },
];

export default function Faq() {
  const items = getLang() === "zh" ? ZH : EN;
  return (
    <div className="narrow prose">
      <h1 className="page-title">{t("Frequently asked questions")}</h1>
      <div className="faq">
        {items.map((it) => (
          <details key={it.q} className="faq-item">
            <summary>{it.q}</summary>
            {it.a.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </details>
        ))}
      </div>
      <p>
        {t("Can’t find your answer?")} <Link to="/support">{t("Contact support")}</Link>
      </p>
    </div>
  );
}
