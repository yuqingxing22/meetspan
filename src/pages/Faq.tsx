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
      "“Times that work for everyone” groups consecutive start times. Use “Smart picks” to favor daytime on weekdays, avoid lunch breaks and offer options on different days. In the app, open a stretch and tap a start time to confirm it. To offer several, tap “Email a few options”, then “Pick for me”.",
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
      "Polls set to “Invite only” work differently. The organizer sees each person’s reply, while invitees see only their own and the number of people available.",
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
    q: "How do friends and groups work?",
    a: [
      "Sign in and open “Together”. Under Friends, choose “Add friend” (the plus button in the app) to share your own invitation code or enter someone else’s. In the app, they can also scan your QR code, and you can paste the whole link they sent. A code works once and expires after 24 hours. You’re connected only after the request is accepted.",
      "Create a group for people you meet with often, up to 20 members. Each person chooses whether to join. In a group you can start a poll, send a preset reply such as “That time works” and share a meeting link. There’s no free-form chat.",
      "To set a private nickname or label, or to remove, report or block someone, use the ••• button next to their name. In the app, tap the friend’s row; nicknames and labels are saved as you go.",
    ],
  },
  {
    q: "Can MeetSpan fill in a poll from a message or photo?",
    a: [
      "On the new poll page, choose “Fill from text” and paste an invitation or chat message. MeetSpan looks for the title, dates, times, time zone and meeting link, in English or Chinese. Check what it found, then apply it to your draft. Nothing is sent until you create the poll.",
      "In the iPhone and iPad app, you can also scan a document or choose a photo. Text and photos are read on your device and aren’t uploaded.",
    ],
  },
  {
    q: "Can I use MeetSpan on my iPhone or iPad?",
    a: [
      "Guests can open invite links in a browser without installing anything. The iPhone and iPad app is being prepared for the App Store and isn’t available to download yet.",
      "In the app, you can use the share sheet and open a new event with “Add to Calendar”. MeetSpan doesn’t read your device’s calendar. Google Calendar import is available on the website. If a web poll doesn’t appear in the app, open its organizer link on that device.",
      "In the app, tap the plus button at the top of Polls to start a poll, or touch and hold the app icon and choose “New Poll”. Swipe left on a poll you created to share or delete it, or touch and hold it for the same choices. Pull down on Polls, Together or Alerts to refresh. When you mark times, touch and hold one, then drag to mark several; swipe left or right to change days. Finish one day and tap “Same for later days” to use it for every day after it. Text follows the size you set in iOS. On iPad, the tabs are at the top.",
      "To change a time zone in the app, tap it and search for any city, such as Irvine or Oxford. Smaller cities are looked up with Apple Maps, which needs a connection but not your location.",
      "Without a connection, the app still shows the polls it last loaded, with the confirmed time and the meeting link. Changes need a connection. The copy is removed from the device when you sign out.",
      "To get alerts for invitations, changes and group replies, sign in to the app and go to Me → Notifications. You can turn each type on or off and set quiet hours. In the app, Alerts starts with what needs an answer, then lists who replied and which times were set, newest first.",
    ],
  },
  {
    q: "How do two iPhones swap free times with “Tap phones”?",
    a: [
      "In the app, both people tap the two-phones button beside the plus button on Polls. Hold the iPhones back to back and each gets the other’s free times for the next two weeks. On an iPhone that can’t measure distance, knock them together gently or tap the other person’s name, and both agree first. You see when you’re both free. Tap a time to suggest it. Once the other person agrees, you can both add it to your calendars. You can also hand over polls and add each other as friends.",
      "Free times come from My schedule, minus the meetings confirmed in MeetSpan. The other person sees when you’re free, not what you’re doing. Turn on Wi-Fi and Bluetooth on both phones; you don’t have to be connected to the internet. The first time, allow Local Network and Nearby Interaction. If the phones don’t react to each other, or one of you has an iPad, tap the other person’s name instead. If the iPhone’s own contact-sharing card appears, close it.",
      "If the other person doesn’t have the app, open a poll and hold the top edges of the two iPhones together: iOS offers to send the invite link with AirDrop (iOS 17 or later). You can also choose AirDrop in the share sheet.",
    ],
  },
  {
    q: "What do the colored band and moon mean?",
    a: [
      "The band shows a full day from midnight to midnight. Each marker shows the meeting time on that person’s clock. A moon means it’s between 10 PM and 7 AM for them.",
    ],
  },
  {
    q: "How do I remind people, or tell them the time?",
    a: [
      "On the organizer page, choose “Share a reminder” under People. In the app, it’s under ⋯. Share the message directly or paste the copied text into a chat or email. You decide who receives it.",
      "Once the time is set, tap “Notify all” in the app. It writes a short message with the time in each person’s time zone and the links. Share it, copy it into a chat or turn it into an email. On the website, the email draft opens instead.",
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
      "On the organizer page, select the lock icon and confirm. In the app, tap ⋯ and choose the same option. Guests can still view the poll, but they can’t add or change their times. Do the same to reopen it. To close several polls at once, go to Settings → Your polls (Me → Manage polls in the app).",
    ],
  },
  {
    q: "How do I delete a poll or my data?",
    a: [
      "Closing a poll keeps the responses. To delete it permanently, choose Delete on the organizer page (in the iPhone and iPad app, tap ⋯ first), then confirm. This removes the poll, replies and any email addresses left by participants. To delete several polls, use Settings → Your polls (Me → Manage polls in the app).",
      "If you signed in, Settings → Account → Delete account removes your polls, replies to other polls, weekly schedule, settings and account.",
      "For other requests or if you can’t open the organizer page, write to privacy@meetspan.app with the invite link. We’ll ask you to verify that you created the poll. To remove only your own reply, include the name or email you used.",
    ],
  },
  {
    q: "Can I edit the email drafts?",
    a: [
      "Under Settings → Email templates (Me → Email templates in the app), edit a built-in template or create your own. Use {meeting} and {times} to insert meeting details. You can restore built-in templates at any time.",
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
    q: "几时见是什么？",
    a: [
      "几时见帮你和身处不同时区的人约好开会时间。分享投票后，每个人按当地时间勾选空闲时段，你就能看到哪些时间适合大家。",
    ],
  },
  {
    q: "需要注册账号吗？",
    a: [
      "不需要。创建和回复投票、在本设备保存常用时间和个人设置都无需注册。需要跨设备同步时，可以用 Google 账号登录，部分平台也支持 Apple 登录。你可以随时前往“设置 → 账号”删除账号。",
    ],
  },
  {
    q: "怎么邀请大家参加投票？",
    a: [
      "选择“新建投票”，按需填写会议名称，选择具体日期或“每周重复”，再核对时段和时区。创建投票后，把邀请链接发给参与者即可。",
    ],
  },
  {
    q: "邀请链接和管理链接有什么区别？",
    a: [
      "邀请链接用于分享，参与者可以打开它填写空闲时段。管理链接请自己保管，持有该链接的人可以管理投票、确定会议时间。",
    ],
  },
  {
    q: "怎么回复投票？",
    a: [
      "打开邀请链接，输入姓名或昵称，确认时区后勾选空闲时段。能参加但不太方便的时段可以标为“备选”。修改会自动保存。",
    ],
  },
  {
    q: "需要自己换算时差吗？",
    a: [
      "不需要。几时见会按每个人的当地时间显示，并考虑夏令时变化。跨时区开会时，记得同时核对日期和时间。",
    ],
  },
  {
    q: "几时见怎么推荐时间？",
    a: [
      "几时见会优先查找所有人都能全程参加的时段。如果没有合适的时间，会建议缩短会议、分几次开会，或选择大多数人都能参加的时段。",
      "“全员可参加的时段”会合并连续的开始时间。“智能推荐”会优先考虑各地工作日的白天，尽量避开午休，并给出不同日期的选项。在 App 里，点开一段，再点开始时间就能确定；想让大家挑，点“选几个发给大家挑”，再点“帮我选”。",
    ],
  },
  {
    q: "找不到管理链接怎么办？",
    a: [
      "先在创建投票时用的设备上查看首页，或前往“设置 → 我的投票”。如果创建时已用 Google 登录，也可以在网站上登录同一账号查找。",
      "如果仍然找不到，请联系支持并附上邀请链接。我们需要先确认你是组织者才能帮你恢复访问权限，例如核对来信邮箱是否与创建时使用的 Google 账号一致。",
    ],
  },
  {
    q: "谁能看到我的回复？",
    a: [
      "持有邀请链接的人都能查看参与者的姓名和空闲时段。如果你填写了邮箱，只有组织者能看到。详情请参阅隐私政策。",
      "“仅受邀账号”的投票有所不同：发起人能看到每个人的回复，受邀人只能看到自己的选择和有空的人数。",
    ],
  },
  {
    q: "几时见会读取我的日历吗？",
    a: [
      "当你选择“从 Google 日历导入”时，几时见只会获取忙闲时段，在浏览器中预填你的空闲时间。我们不会读取日程标题或详情。",
    ],
  },
  {
    q: "可以添加 Zoom、腾讯会议、Google Meet 或 Teams 链接吗？",
    a: [
      "可以。创建投票时或之后编辑投票时，粘贴会议链接即可。也可以粘贴整段邀请，几时见只保留链接。常用的会议链接可以保存在“设置 → 会议”中。",
      "确认时间后，邮件草稿、日历邀请和参与者页面都会显示会议链接。粘贴链接不会关联你的会议平台账号，也不会创建新会议。",
    ],
  },
  {
    q: "好友和小组怎么用？",
    a: [
      "登录后打开“一起”。在“好友”中选择“添加好友”（App 里点右上角的加号），分享你自己的邀请码，或输入对方的邀请码。在 App 里也可以让对方扫二维码，或把对方发来的链接整条粘贴进去。邀请码 24 小时内有效，限用一次。对方接受申请后，你们才会成为好友。",
      "经常一起开会的人可以建一个小组，最多 20 人，每个人自己决定是否加入。在小组里可以发起投票，发送“时间合适”等固定回复，也可以分享会议链接。小组不提供自由聊天。",
      "想设置备注名和分组，或移除、举报、屏蔽某个人，请点对方名字旁边的“•••”按钮；在 App 里直接点这位好友，备注名和分组填好后会自动保存。",
    ],
  },
  {
    q: "可以从聊天文字或照片自动填写投票吗？",
    a: [
      "可以。在新建投票页面选择“识别填写”，粘贴会议通知或聊天文字。几时见会找出会议名、日期、时间、时区和会议链接，中英文都支持。核对后再填入草稿，创建投票之前不会发出任何邀请。",
      "在 iPhone 和 iPad 版中，还可以拍照或选择图片。文字和照片都在你的设备上识别，不会上传。",
    ],
  },
  {
    q: "在 iPhone 或 iPad 上怎么使用？",
    a: [
      "参与者可以直接用浏览器打开邀请链接，无需安装应用。iPhone 和 iPad 版正在准备上架 App Store，暂时还不能下载。",
      "在 App 中可以使用系统分享面板，点“添加到日历”即可打开新建日程页面。几时见不会读取设备日历。从 Google 日历导入忙闲时段请使用网页版。如果 App 里没有显示你在网页上创建的投票，可以在这台设备上打开管理链接。",
      "在 App 里，点“投票”页右上角的加号新建投票，也可以长按 App 图标选择“新建投票”。在自己创建的投票上向左滑，或长按它，可以分享或删除。在“投票”“一起”“通知”页下拉即可刷新。填写时间时，长按一格再拖动可以连选，左右滑动可以换一天；选好一天后点“后面几天都一样”，就能把这天的选择用到后面每一天。文字大小跟随 iOS 设置。iPad 上的标签栏在顶部。",
      "在 App 里更改时区时，点一下当前时区，就可以搜索任意城市，比如尔湾或牛津。较小的城市通过 Apple 地图查找，需要联网，但不需要你的位置。",
      "没有网络时，App 仍会显示上次加载过的投票，包括已确定的时间和会议链接；修改内容需要联网。退出登录后，这份副本会从设备上清除。",
      "想收到邀请、改期和小组回复的提醒，请在 App 中登录，前往“我的 → 通知”开启。每类提醒都可以单独开关，也可以设置免打扰时段。App 的“通知”页最上面是需要你处理的事，下面按时间列出谁回复了、谁定了时间。",
    ],
  },
  {
    q: "“贴一贴”怎么让两台 iPhone 互传空闲时间？",
    a: [
      "在 App 里，两个人都点“投票”页加号旁边的双手机按钮，把两台 iPhone 背对背靠近，就会互相收到对方未来两周的空闲时间，并看到你们都有空的时段。有的 iPhone 不能测距离，轻碰一下或点对方的名字，双方都同意后再传。点一个时间发给对方，对方同意后就约好了，两边都可以加入日历。还可以顺便把投票传给对方、互加好友。",
      "空闲时间来自“我的常用时间”，并去掉几时见里已经确定的会议。对方只能看到你什么时候有空，看不到你在忙什么。两台手机都要打开 Wi-Fi 和蓝牙，但不需要连上网络。第一次使用时，请允许“本地网络”和“附近互动”。如果手机靠近后没有反应，或者有一方用的是 iPad，点对方的名字也可以。如果 iPhone 弹出系统自己的名片分享，关掉它就行。",
      "对方没有安装 App 时，打开一个投票，把两台 iPhone 的顶部靠在一起，系统会询问是否用隔空投送发送邀请链接（需要 iOS 17 或更新版本）。在分享面板里选“隔空投送”也可以。",
    ],
  },
  {
    q: "彩色时间轴和月亮图标代表什么？",
    a: [
      "时间轴从当天零点延伸到次日零点。每个头像的位置表示会议在对方当地的时间。月亮表示当地时间在晚上 10 点到次日早上 7 点之间。",
    ],
  },
  {
    q: "怎么提醒大家回复，或通知确定的时间？",
    a: [
      "在投票管理页的“参与者”下选择“分享提醒”；在 App 里点右上角的 ⋯，选“提醒大家回复”。你可以直接分享，也可以把复制的提醒粘贴到群聊或邮件里。由你决定发给谁。",
      "时间确定后，在 App 里点“通知大家”，会写好一条短消息，里面有各个时区的当地时间和相关链接。你可以直接分享、复制到聊天里，或写成邮件。网页版会直接打开邮件草稿。",
      "再次打开投票时，还能看到自上次查看以来新增的回复数。这个计数只保存在当前设备上。",
    ],
  },
  {
    q: "几时见会发邮件吗？",
    a: [
      "首次关联 Google 账号时，我们会发送一封欢迎邮件。用 Google 登录后创建投票，管理链接会发到你的 Google 邮箱。发件地址为 noreply@meetspan.app，你可以直接回复。我们不发营销邮件。",
    ],
  },
  {
    q: "可以关闭投票吗？",
    a: [
      "可以。在投票管理页选择锁形图标并确认（App 里点右上角的 ⋯，选“关闭投票”），参与者就只能查看投票，无法新增或修改回复。用同样的方法可以重新开放投票。要批量关闭，请前往“设置 → 我的投票”（App 里是“我的 → 管理投票”）。",
    ],
  },
  {
    q: "怎么删除投票或个人数据？",
    a: [
      "关闭投票后，已有回复仍会保留。如需永久删除，请在管理页选择“删除”（iPhone 和 iPad 上先点右上角的 ⋯），再点一次确认。投票、所有回复和参与者留下的邮箱会一并删除。要批量删除，请前往“设置 → 我的投票”（App 里是“我的 → 管理投票”）。",
      "如果你已登录，可通过“设置 → 账号 → 删除账号”删除你的投票、你在其他投票中的回复、常用时间、个人设置及账号。",
      "如有其他需求或无法打开管理页，请写信到 privacy@meetspan.app 并附上邀请链接。删除整个投票前，我们会先核实你的组织者身份。如果只想删除自己的回复，请提供填写时用的姓名或邮箱。",
    ],
  },
  {
    q: "可以修改邮件草稿吗？",
    a: [
      "可以。在“设置 → 邮件模板”（App 里是“我的 → 邮件模板”）中编辑内置模板或创建新模板。用 {会议}、{时间} 等占位符自动填入会议详情。内置模板随时可以恢复默认内容。",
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
