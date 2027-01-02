import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import Confetti from "../components/Confetti";
import Dialog from "../components/Dialog";
import Icon from "../components/Icon";
import InviteQR from "../components/InviteQR";
import { t } from "../lib/i18n";
import { shareLink, tap } from "../lib/native";
import { say } from "../lib/social";
import { copyText } from "../lib/useToast";
import { BottomBar, Group, NavBar, RowButton } from "./kit";
import { useAirDrop } from "./tapPhone";

export interface CreatedView {
  id: string;
  token: string;
  title: string;
  summary: string;
  invite: string;
  manage: string;
  mail: ReactNode;
  show: (message: string) => void;
  toast: ReactNode;
}

/** The poll is live: send the link first, everything else after. */
export default function CreatedScreen({ view: v }: { view: CreatedView }) {
  const navigate = useNavigate();
  const [qr, setQr] = useState(false);
  const name = v.title || t("Untitled poll");
  const poll = `/o/${v.id}?k=${v.token}`;
  useAirDrop(v.invite, name);
  return (
    <div className="created-app">
      <NavBar title={say("投票已建好", "Poll ready")} kind="close" back="/" />
      <div className="created-hero">
        <Confetti />
        <span className="success-mark" aria-hidden="true">
          <svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l7.5 7.5L38 19" /></svg>
        </span>
        <h1 className="page-title">{say("投票已建好", "Your poll is ready")}</h1>
        <p className="page-sub">{name}<br />{v.summary}</p>
      </div>
      <Group note={say("收到邀请的人按自己的时区选时间，不用注册。", "Guests choose times in their own time zone. No account needed.")}>
        <RowButton icon="copy" label={t("Copy invite link")} chevron={false} onClick={async () => {
          const ok = await copyText(v.invite);
          if (ok) tap();
          v.show(ok ? t("Invite link copied") : t("Couldn’t copy. Select the text and copy it manually."));
        }} />
        <RowButton icon="qr" label={say("显示二维码", "Show QR code")} onClick={() => setQr(true)} />
        <RowButton icon="tap" label={say("贴一贴，传给旁边的人", "Tap phones with someone here")} onClick={() => navigate("/tap?poll=" + v.id)} />
      </Group>
      <Group note={say("管理链接能修改和删除这个投票，请自己保存，不要转发。", "The organizer link can change or delete this poll. Keep it to yourself.")}>
        <RowButton icon="calendar" label={say("填写我的时间", "Add my times")} onClick={() => navigate(poll + "&view=times")} />
        <RowButton icon="layers" label={say("查看投票", "Open the poll")} onClick={() => navigate(poll)} />
        <RowButton icon="key" label={say("复制管理链接", "Copy organizer link")} chevron={false} onClick={async () => {
          v.show((await copyText(v.manage)) ? say("管理链接已复制", "Organizer link copied") : t("Couldn’t copy the link. Check clipboard permissions and try again."));
        }} />
      </Group>
      {v.mail}
      <BottomBar>
        <button type="button" className="btn btn-primary" onClick={() => {
          tap();
          void shareLink({ title: name, text: t("Choose the times you’re free in your own time zone. No sign-up needed."), url: v.invite });
        }}>
          <Icon name="share" size={19} /> {say("分享邀请链接", "Share invite link")}
        </button>
      </BottomBar>
      {qr && (
        <Dialog title={t("QR code for the invite link")} className="modal-narrow invite-dialog" onClose={() => setQr(false)}>
          <InviteQR url={v.invite} title={v.title} />
        </Dialog>
      )}
      {v.toast}
    </div>
  );
}
