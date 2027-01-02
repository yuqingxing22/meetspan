import { Link } from "react-router-dom";
import { getLang, t } from "../lib/i18n";

const UPDATED = "2027-01-02";
const CONTACT = "privacy@meetspan.app";

interface Section {
  h: string;
  p: string[];
}

const EN: Section[] = [
  {
    h: "What MeetSpan is",
    p: [
      "MeetSpan helps people in different time zones find a time to meet. You create a poll, share the link, and everyone marks when they’re free. You don’t need an account to use it.",
    ],
  },
  {
    h: "Friends, groups and private polls",
    p: [
      "On iPhone and iPad, photo-to-text recognition runs on your device. MeetSpan does not upload images. Recognized or pasted text is processed locally, and you review the extracted fields before saving a poll. Cloudflare stores group membership and preset group replies. Group replies are visible to current members invited to the associated poll. Group invitations expire after 7 days and replies after 365 days. Deleting the group owner's account dissolves their groups.",
      "Where available, you can sign in and set a name, time zone, meeting length and quiet hours. People exchanging a code see your name and an avatar based on it. Only confirmed friends see a time zone you choose to share. We do not upload your address book.",
      "Cloudflare stores your account ID, profile, one-use codes, requests, friend lists, private labels, blocks, reports, invitations, meeting links, times and preset replies. Forwarding an invitation gives no access. The organizer sees individual responses. Guests see their own selections and group counts. Only invited accounts and the organizer can open the poll.",
      "Codes and requests expire after 24 hours. Reports are cleared after review or after 90 days. Inactive private polls are removed after 365 days. You can remove friends, block or report accounts, and delete your account in Settings. Unsent drafts and reminders are stored locally on this device.",
      "If you enable notifications, we store the device token and language and use Apple Push Notification service to deliver generic alerts. Meeting titles, links and individual replies stay out of alerts. You can turn off push in Settings.",
    ],
  },
  {
    h: "What we collect",
    p: [
      "Link polls: the poll’s name, dates and hours, the organizer’s name and time zone, the deadline and list of expected names if the organizer sets them, and a meeting link (for example a Zoom or Google Meet address) if the organizer adds one. Anyone with the poll’s link can see the meeting link once the time is confirmed, so add only a link you’re happy to share with the group.",
      "Link poll replies: the name or nickname a participant types, their time zone, and the times they mark as free or “if needed”. Anyone with a poll’s link can see these replies.",
      "Email addresses (optional): a participant can leave an email address so the organizer can contact them. Only the organizer of that poll can read it.",
      "Signing in (optional): you can sign in with Google or, where MeetSpan offers it, with Apple. From Google we receive your name, email address and profile photo. From Apple we receive your name and an email address; if you choose “Hide My Email”, that is a relay address Apple creates for MeetSpan, not your real one. We use them to show who you’re signed in as, to find your polls on your other devices, and (Google accounts only) to send the emails described below.",
      "My schedule (optional): the weekly times you save under Settings → My schedule. They’re stored against your account if you’re signed in, or against an anonymous ID in your browser if you’re not.",
      "Settings (optional): what you choose on the Settings page, which is the name you want to be called, light or dark appearance, theme color, text size, time format, first day of the week, the time zone for new polls, your usual meeting link, your last few custom hours, and any email templates you write. They’re kept in your browser. If you’re signed in, they’re also saved to your account so they work on your other devices. Only you can read them; your templates are used only to draft emails in your own browser.",
      "Google Calendar (optional): if you choose to import from Google Calendar, MeetSpan asks Google only for free/busy information (the times you’re busy, not event titles or details). It is used in your browser to pre-fill your availability, and the calendar data itself isn’t stored by us. MeetSpan’s use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements. We don’t use Google user data for advertising, and we don’t sell it or allow people to read it.",
      "Creating the meeting in Google Calendar (optional, organizers): if you choose “Create the event” after confirming a time, MeetSpan asks Google for permission to manage events on calendars you own. It uses that permission for one thing: to add the meeting you just confirmed to your own calendar, with a Google Meet link if you want one, and with the guests who left an email address as invitees, so that Google sends them the invitation. MeetSpan does not read, change or delete your other events. The request goes straight from your browser to Google; the access is kept in memory only and is gone when you close the page. The Meet link is saved on the poll so your guests can see it. The same Google API Services User Data Policy and Limited Use commitments apply.",
      "Your phone’s calendar (the iPhone and iPad app): “Add to Calendar” opens your device’s own new-event screen, filled in with the meeting time. You decide whether to save it. MeetSpan does not read, copy or upload anything from your calendar.",
      "City search (the iPhone and iPad app): when you search for a city while choosing a time zone, the text you type may be sent to Apple Maps, which returns matching cities and their time zones. This doesn’t use your location, and MeetSpan doesn’t keep what you search for, only the time zone you choose. Apple handles the search under its own privacy policy.",
      "Technical data: an anonymous sign-in ID so that you can edit your own replies, and a few things kept in your browser or in the app on your device (language, which polls and replies are yours, and how many replies each of your polls had when you last looked, so MeetSpan can point out new ones; in the app, also whether you hid the tips on the home screen).",
      "A copy for when you’re offline (the iPhone and iPad app): the app keeps the polls, invitations, friends and groups it last showed you on your device, including names, times and meeting links, and your usual weekly times, so they open at once and without a connection. The copy stays on the device and is removed when you sign out, switch accounts or delete your account. The website keeps no such copy.",
      "Tap phones (the iPhone app): while that screen is open, phones nearby with the same screen open can see the name you show there. When you hold two phones together, or both agree, each sends the other that name, the time zone, an account ID if you’re signed in (so you can become friends), the free times for the next two weeks if you share them, and the polls you picked. It goes straight from phone to phone, encrypted, and never reaches our servers. The app doesn’t save what it receives; it is gone once you close the result. The distance between the phones, or the knock when they touch, is measured only to notice that they meet, and isn’t stored. If you add each other as friends, that goes through our service like any friend request.",
      "AirDrop (the iPhone app): while you look at a poll or an invitation, holding two iPhones together lets iOS offer that page’s link to the other phone. iOS asks you first, and the transfer is Apple’s, not ours.",
      "Error reports: if a page hits an error, your browser sends us the error message, which page it happened on (without poll IDs or links), and the browser and operating system name. They contain no names, emails or poll content, we use them only to fix bugs, and we delete them after 14 days.",
    ],
  },
  {
    h: "Emails we send",
    p: [
      "We send a one-time welcome email the first time you connect a Google account, and a message with your private organizer link to your own Google email address, when you create a poll while signed in with Google. We don’t send marketing email.",
      "These emails come from noreply@meetspan.app. You can reply to them and the reply reaches us.",
    ],
  },
  {
    h: "Who handles your data",
    p: [
      "We use a few services to run MeetSpan: Google Firebase (database and sign-in), GitHub Pages (hosting the website), Cloudflare (our domain, email forwarding and the service that sends emails) and Brevo (delivering emails). They process data on our behalf. We don’t sell your data and we don’t show ads.",
    ],
  },
  {
    h: "How long we keep it",
    p: [
      "We keep polls and replies until you ask us to delete them. We also delete a poll, with its replies and any email addresses left in it, once it has had no activity for 12 months. Settings saved to a Google account stay until you change them or ask us to delete them. To have your data removed sooner, write to the address below from the email you used (or tell us the poll link). We’ll first check that the data is yours: for a whole poll, that you’re its organizer; for a reply, the name or email address you used. Our service providers may keep their own logs for a short time under their own policies.",
    ],
  },
  {
    h: "Your choices",
    p: [
      "You can use MeetSpan without signing in or giving an email address. You can sign out at any time, and change or remove your settings and email templates on the Settings page. If you have signed in, you can delete your account yourself under Settings → Account → Delete account: this removes every poll you created (with its replies and email addresses), your own replies in other people’s polls, your weekly schedule, settings and email templates, and the account itself, and it cannot be undone. An organizer can close a poll with the lock button on its organizer page, or delete it for good, with its replies and email addresses, with the delete button there (in the iPhone and iPad app, both are under ⋯; or several at once under Settings → Your polls). Anyone can ask us to see, correct or delete their data.",
    ],
  },
  {
    h: "Contact",
    p: [`Questions or requests: ${CONTACT}.`],
  },
];

const ZH_SECTIONS: Section[] = [
  {
    h: "几时见是什么",
    p: ["几时见帮助身处不同时区的人找到大家都方便的开会时间。你创建一个投票，把链接发给大家，每个人勾选自己有空的时间。使用它不需要注册账号。"],
  },
  {
    h: "好友、小组与受邀投票",
    p: [
      "iPhone 和 iPad 的照片文字识别在设备上完成，几时见不上传照片。识别或粘贴的文字在本机处理，你确认提取结果后才会写入投票。Cloudflare 保存小组成员关系与固定回复，小组回复向同时属于小组和相关投票的成员显示。小组邀请 7 天后过期，回复保留最多 365 天。删除组长账号会解散其小组。",
      "在支持此功能的平台上，登录后可设置称呼、时区、会议时长和免打扰时段。交换邀请码时，对方会看到你的称呼和由称呼生成的头像。你选择共享的时区只向已确认的好友显示。我们不上传你的通讯录。",
      "Cloudflare 保存账号标识、资料、一次性邀请码、好友申请和列表、私人备注、屏蔽和举报记录，以及邀请、会议链接、时间和固定回复。只有发起人和受邀账号可以打开受邀投票。转发链接不会授予权限。发起人可以查看每个人的回复，受邀人只能查看自己的选择和汇总人数。",
      "邀请码和申请在 24 小时后失效。举报记录在处理后或满 90 天后清除。连续 365 天没有活动的受邀投票会被清理。你可以移除好友、屏蔽或举报账号，也可以在设置中删除账号。未发送的草稿和稍后处理的提醒保存在当前设备。",
      "启用系统通知后，我们会保存设备令牌和语言，通过 Apple 推送通知服务发送简短提示。推送不含会议标题、链接和个人回复。你可以随时在设置里关闭推送。",
    ],
  },
  {
    h: "我们收集什么",
    p: [
      "链接投票信息：投票名称、日期和时段、组织者的名字和时区，组织者设置的截止日期和预计参与者名单，以及组织者添加的会议链接（比如 Zoom 或腾讯会议的地址）。时间确定后，任何拿到投票链接的人都能看到会议链接，所以请只添加你愿意分享给大家的链接。",
      "链接投票的回复：参与者填写的名字或昵称、所在时区，以及标记为有空或“备选”的时间。任何拿到投票链接的人都能看到这些回复。",
      "邮箱（可选）：参与者可以留下邮箱，方便组织者联系。只有该投票的组织者能看到。",
      "登录（可选）：你可以用 Google 登录，在支持 Apple 登录的平台上也可以使用 Apple 账号。从 Google 我们会获得你的姓名、邮箱和头像。从 Apple 我们会获得你的姓名和一个邮箱；如果你选择“隐藏邮件地址”，那是 Apple 为几时见生成的转发地址，不是你的真实邮箱。用途是显示你当前登录的账号、让你在其他设备上找回自己的投票，以及（仅限 Google 账号）发送下面说明的邮件。",
      "我的常用时间（可选）：你在“设置 → 我的常用时间”里保存的每周时段。如果你已登录，它与你的账号关联；如果没有登录，它与你浏览器里的匿名 ID 关联。",
      "设置（可选）：你在“设置”页面里选择的内容，包括你希望的称呼、浅色或深色外观、主题色、字体大小、时间格式、每周从哪天开始、新投票的时区、你常用的会议链接、最近用过的自定义时段，以及你写的邮件模板。它们保存在你的浏览器里；如果你用 Google 登录，也会保存到你的账号，方便在其他设备上使用。只有你自己能读取；邮件模板只用于在你自己的浏览器里起草邮件。",
      "Google 日历（可选）：如果你选择从 Google 日历导入，几时见只向 Google 请求忙闲信息（你什么时候忙，不包括日程标题和内容）。这些信息只在你的浏览器里用来预填你的空闲时间，我们不会保存日历数据本身。几时见对从 Google API 获得的信息的使用和转移，将遵守 Google API Services User Data Policy（Google API 服务用户数据政策），包括其中的 Limited Use（有限使用）要求。我们不会把 Google 用户数据用于广告，不会出售，也不允许他人阅读这些数据。",
      "在 Google 日历里创建会议（可选，仅组织者）：如果你在确定时间后选择“创建日程”，几时见会向 Google 请求管理你自己日历上日程的权限。这个权限只用来做一件事：把你刚确定的会议加到你自己的日历里，按你的选择附上 Google Meet 链接，并把留下邮箱的参与者设为受邀人，由 Google 向他们发送邀请。几时见不会读取、修改或删除你的其他日程。请求由你的浏览器直接发给 Google；访问权限只保存在内存里，关闭页面后即失效。Meet 链接会保存到投票里，方便参与者看到。上面所说的 Google API 服务用户数据政策和有限使用承诺同样适用。",
      "手机日历（iPhone 和 iPad App）：“添加到日历”会打开设备自带的新建日程界面，并填好会议时间，由你决定是否保存。几时见不会读取、复制或上传你日历里的任何内容。",
      "搜索城市（iPhone 和 iPad App）：选择时区时如果搜索城市，你输入的文字可能会发给 Apple 地图，由它返回匹配的城市和对应的时区。这项功能不使用你的位置，几时见也不保存你搜索的内容，只保存你选定的时区。Apple 按自己的隐私政策处理这些搜索。",
      "技术信息：一个匿名登录 ID，用来让你能修改自己的回复；以及保存在你的浏览器里或设备上的 App 里的少量信息（语言、哪些投票和回复是你的，以及你上次查看时每个投票有多少回复，用来提示新增的回复；在 App 里还有你是否收起了首页的提示）。",
      "离线副本（iPhone 和 iPad App）：App 会在你的设备上保留上次显示过的投票、邀请、好友和小组，包括名字、时间和会议链接，还有你的常用时间，这样打开更快，没有网络时也能使用。副本只留在这台设备上，退出登录、切换账号或删除账号时会清除。网页版不保存这样的副本。",
      "贴一贴（iPhone App）：打开这个页面时，附近同样打开它的手机能看到你在那里显示的名字。两台手机靠近，或双方都同意后，会互相传送这个名字、时区、账号标识（仅在登录时，用来互加好友）、未来两周的空闲时间（如果你选择分享）以及你选中的投票。内容在两台手机之间直接加密传送，不经过我们的服务器。App 不会保存收到的内容，关闭结果页后就没有了。手机之间的距离和轻碰时的震动只用来判断是否贴到一起，不会保存。如果你们互加好友，申请会像平时一样经过我们的服务。",
      "隔空投送（iPhone App）：你正在查看投票或邀请时，把两台 iPhone 靠在一起，iOS 可以把这一页的链接发给对方。系统会先征求你的同意，传送由 Apple 的功能完成，不经过我们。",
      "错误报告：如果页面出错，你的浏览器会把错误信息、出错的页面（不含投票 ID 和链接）以及浏览器和操作系统名称发给我们。其中不包含名字、邮箱或投票内容，只用于修复问题，14 天后删除。",
    ],
  },
  {
    h: "我们会发送的邮件",
    p: [
      "我们会在你第一次连接 Google 账号时发送一封欢迎邮件，以及登录 Google 后创建投票时，把你的管理链接发到你自己的 Google 邮箱。我们不发营销邮件。",
      "这些邮件的发件地址是 noreply@meetspan.app。你可以直接回复，回复会到达我们这里。",
    ],
  },
  {
    h: "谁在处理你的数据",
    p: ["我们用几项服务来运行几时见：Google Firebase（数据库和登录）、GitHub Pages（网站托管）、Cloudflare（域名、邮件转发和发送邮件的服务）以及 Brevo（邮件投递）。它们是替我们处理数据的。我们不会出售你的数据，也不投放广告。"],
  },
  {
    h: "保存多久",
    p: ["投票和回复会一直保存，直到你要求我们删除。如果一个投票连续 12 个月没有任何活动，我们也会把它连同其中的回复和留下的邮箱一并删除。保存到 Google 账号的设置会一直保留，直到你修改，或要求我们删除。想提前删除，请用你填写过的邮箱（或告诉我们投票链接）写信到下面的地址。我们会先确认这些数据是你的：整个投票需要确认你是组织者；单条回复需要你说出当时用的名字或邮箱。我们的服务商可能会按各自的政策短期保留自己的日志。"],
  },
  {
    h: "你的选择",
    p: ["你可以不登录、不留邮箱就使用几时见。你随时可以退出登录，也可以在“设置”页面修改或删除自己的设置和邮件模板。如果你登录过，可以在“设置 → 账号 → 删除账号”里自己删除账号：这会删除你创建的所有投票（包括其中的回复和邮箱）、你在别人投票里的回复、你的每周常用时间、设置和邮件模板，以及账号本身，且无法恢复。组织者可以在投票的组织者页面用锁形按钮关闭投票，或用删除按钮把投票连同其中的回复和邮箱永久删除（在 iPhone 和 iPad App 里，这两项在右上角的 ⋯ 中；也可以在“设置 → 我的投票”里一次处理多个）。任何人都可以要求我们查看、更正或删除自己的数据。"],
  },
  {
    h: "联系我们",
    p: [`问题或请求请发送到：${CONTACT}。`],
  },
];

export default function Privacy() {
  const zh = getLang() === "zh";
  const sections = zh ? ZH_SECTIONS : EN;
  return (
    <div className="narrow prose">
      <h1 className="page-title">{t("Privacy policy")}</h1>
      <p className="prose-meta">
        {zh ? `最后更新：${UPDATED}` : `Last updated: ${UPDATED}`}
      </p>
      {sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.p.map((para) => (
            <p key={para}>{para}</p>
          ))}
        </section>
      ))}
      <p>
        <Link to="/">{t("Back to MeetSpan")}</Link>
      </p>
    </div>
  );
}
