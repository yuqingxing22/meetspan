import { Link } from "react-router-dom";
import { Gate } from "../components/PersonalSettings";
import { Inbox } from "../components/Inbox";
import { say, useSocial } from "../lib/social";

export default function Notifications() {
  const { data } = useSocial();
  const groups = data?.groups?.filter(g => g.status === "invited" || g.unread > 0) || [];
  return (
    <Gate title={say("通知", "Notifications")} icon="bell">
      {groups.map(g => <Link className="card ms-between" key={g.id} to={"/contacts?group=" + g.id}><strong>{g.name}</strong><span>{g.status === "invited" ? say("小组邀请", "Group invitation") : say("新回复", "New replies")}</span></Link>)}
      <Inbox />
    </Gate>
  );
}
