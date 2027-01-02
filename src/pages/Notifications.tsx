import { Link } from "react-router-dom";
import { GroupAvatar } from "../components/Avatar";
import Icon from "../components/Icon";
import { Gate } from "../components/PersonalSettings";
import { Inbox } from "../components/Inbox";
import { say, useSocial } from "../lib/social";
import { nativeUI } from "../lib/nativeUI";

export default function Notifications() {
  const { data, uid } = useSocial();
  const groups = data?.groups?.filter(g => g.status === "invited" || g.unread > 0) || [];
  if (nativeUI.Notices) return <Gate title={say("通知", "Notifications")} icon="bell"><nativeUI.Notices /></Gate>;
  return (
    <Gate title={say("通知", "Notifications")} icon="bell">
      {groups.length > 0 && (
        <div className="card ms-list">
          {groups.map((g) => (
            <Link className="ms-item" key={g.id} to={"/contacts?group=" + g.id}>
              <GroupAvatar people={g.members.filter((p) => p.id !== uid)} />
              <span className="ms-item-text">
                <strong>{g.name}</strong>
                <small>{g.status === "invited" ? say("邀请你加入小组", "Invited you to join") : say("有新回复", "New replies")}</small>
              </span>
              {g.unread > 0 && <b className="group-count">{g.unread}</b>}
              <Icon name="chevronRight" />
            </Link>
          ))}
        </div>
      )}
      <Inbox />
    </Gate>
  );
}
