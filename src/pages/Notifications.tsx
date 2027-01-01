import { Gate } from "../components/PersonalSettings";
import { Inbox } from "../components/Inbox";
import { say } from "../lib/social";

export default function Notifications() {
  return (
    <Gate title={say("通知", "Notifications")} icon="bell">
      <Inbox />
    </Gate>
  );
}
