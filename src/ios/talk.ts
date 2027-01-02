import { DateTime } from "luxon";
import { say } from "../lib/social";
import type { GroupMessage } from "../lib/socialTypes";

interface Base {
  /** The id of its first message. */
  key: number;
  /** When it was said, only where time has passed since the last one. */
  stamp?: string;
  sender: string;
  name: string;
  own: boolean;
}
/** A poll that was started, or what one person said in a row. */
export type Turn = Base & (
  | { kind: "poll"; poll: { id: string; title: string } }
  | { kind: "said"; items: GroupMessage[]; /** The poll it is about, where that isn't clear from what came before. */ about?: { id: string; title: string } }
);

const PAUSE = 3600000;

/** "今天 14:20", "昨天 9:00", "12月30日 周三 14:20" */
export function stampOf(at: number, zone: string, now = Date.now()): string {
  const then = DateTime.fromMillis(at, { zone }), today = DateTime.fromMillis(now, { zone }).startOf("day");
  const date = then >= today ? say("今天", "Today") : then >= today.minus({ days: 1 }) ? say("昨天", "Yesterday") : then.toFormat("ccc, LLL d");
  return date + " " + then.toFormat("h:mm a");
}

/** Lays a conversation out the way people read one: who is speaking is said once, and the time only after a pause. */
export function talk(messages: GroupMessage[], uid: string, zone: string, now = Date.now()): Turn[] {
  const turns: Turn[] = [];
  let last: GroupMessage | undefined;
  for (const m of messages) {
    const day = (at: number) => DateTime.fromMillis(at, { zone }).toISODate();
    const stamp = !last || m.created - last.created >= PAUSE || day(m.created) !== day(last.created) ? stampOf(m.created, zone, now) : undefined;
    const base = { key: m.id, stamp, sender: m.sender, name: m.name, own: m.sender === uid };
    const before = turns[turns.length - 1];
    if (m.reply === "poll") turns.push({ ...base, kind: "poll", poll: { id: m.meeting, title: m.title } });
    else if (before?.kind === "said" && before.sender === m.sender && !stamp && last?.meeting === m.meeting) before.items.push(m);
    else turns.push({ ...base, kind: "said", items: [m], about: last?.meeting === m.meeting ? undefined : { id: m.meeting, title: m.title } });
    last = m;
  }
  return turns;
}
