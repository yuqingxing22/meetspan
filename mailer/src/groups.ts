import { check, text, validLink, type Database } from "./coordination";
import {
  groupReplies,
  type GroupCommand,
  type GroupSummary,
  type GroupDetail,
  type GroupMessage,
  type Person,
  type Result,
  type Delivery,
} from "../../src/lib/socialTypes";
type Query = <T = Record<string, unknown>>(
  sql: string,
  ...args: (string | number)[]
) => T[];
const WEEK = 7 * 86400000;
export function initializeGroups(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS circles(id TEXT PRIMARY KEY,owner TEXT,name TEXT,nonce TEXT,created INT,UNIQUE(owner,nonce));
    CREATE TABLE IF NOT EXISTS circle_members(circle TEXT,person TEXT,status TEXT,joined INT,muted INT DEFAULT 0,seen INT DEFAULT 0,PRIMARY KEY(circle,person));
    CREATE INDEX IF NOT EXISTS circle_people ON circle_members(person,status);
    CREATE TABLE IF NOT EXISTS circle_polls(circle TEXT,meeting TEXT UNIQUE,PRIMARY KEY(circle,meeting));
    CREATE TABLE IF NOT EXISTS circle_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,circle TEXT,sender TEXT,nonce TEXT,meeting TEXT,reply TEXT,link TEXT,created INT,UNIQUE(circle,sender,nonce));
    CREATE INDEX IF NOT EXISTS circle_history ON circle_messages(circle,id);
    CREATE TABLE IF NOT EXISTS notification_settings(owner TEXT PRIMARY KEY,meetings INT,groups INT);`);
}
export class Groups {
  constructor(private q: Query) {}
  active(id: string, uid: string) {
    return !!this.q(
      "SELECT 1 FROM circle_members WHERE circle=? AND person=? AND status='active'",
      id,
      uid,
    ).length;
  }
  shared(a: string, b: string) {
    return !!this.q(
      "SELECT 1 FROM circle_members a JOIN circle_members b ON a.circle=b.circle WHERE a.person=? AND b.person=? AND a.status='active' AND b.status='active'",
      a,
      b,
    ).length;
  }
  notifications(uid: string) {
    const row = this.q<{ meetings: number; groups: number }>(
      "SELECT * FROM notification_settings WHERE owner=?",
      uid,
    )[0];
    return { meetings: row?.meetings !== 0, groups: row?.groups !== 0 };
  }
  members(id: string, status = "active") {
    return this.q<Person>(
      "SELECT p.id,p.name,p.avatar,'' zone FROM circle_members m JOIN people p ON p.id=m.person WHERE m.circle=? AND m.status=? ORDER BY p.name",
      id,
      status,
    );
  }
  list(uid: string): GroupSummary[] {
    return this.q<Omit<GroupSummary, "members">>(
      `SELECT c.id,c.owner,c.name,m.status,m.muted,
      (SELECT count(*) FROM circle_messages s JOIN members v ON v.meeting=s.meeting AND v.person=m.person
       WHERE s.circle=c.id AND s.id>m.seen AND s.created>=m.joined AND s.sender<>m.person) unread
      FROM circles c JOIN circle_members m ON m.circle=c.id WHERE m.person=? ORDER BY c.created DESC`,
      uid,
    ).map((row) => ({
      ...row,
      members: row.status === "active" ? this.members(row.id) : [],
    }));
  }
  removeGroup(id: string) {
    for (const table of ["circle_messages", "circle_polls", "circle_members"])
      this.q(`DELETE FROM ${table} WHERE circle=?`, id);
    this.q("DELETE FROM circles WHERE id=?", id);
  }
  purge(uid: string) {
    for (const row of this.q<{ id: string }>(
      "SELECT id FROM circles WHERE owner=?",
      uid,
    ))
      this.removeGroup(row.id);
    this.q("DELETE FROM circle_members WHERE person=?", uid);
    this.q("DELETE FROM circle_messages WHERE sender=?", uid);
    this.q("DELETE FROM notification_settings WHERE owner=?", uid);
  }
  cleanup(now: number) {
    this.q(
      "DELETE FROM circle_members WHERE status='invited' AND joined<?",
      now - WEEK,
    );
    this.q(
      "DELETE FROM circle_messages WHERE created<? OR meeting NOT IN (SELECT id FROM meetings)",
      now - 365 * 86400000,
    );
    this.q(
      "DELETE FROM circle_polls WHERE meeting NOT IN (SELECT id FROM meetings)",
    );
  }
  block(uid: string, peer: string) {
    // The blocker leaves shared groups, except their own groups where the blocked person is removed.
    for (const row of this.q<{ id: string; owner: string }>(
      "SELECT c.id,c.owner FROM circles c JOIN circle_members a ON a.circle=c.id JOIN circle_members b ON b.circle=c.id WHERE a.person=? AND b.person=?",
      uid,
      peer,
    )) {
      this.q(
        "DELETE FROM circle_members WHERE circle=? AND person=?",
        row.id,
        row.owner === uid ? peer : uid,
      );
    }
  }
  eligible(uid: string, peer: string, circle: string) {
    return (
      peer !== uid &&
      !!this.q("SELECT 1 FROM contacts WHERE owner=? AND peer=?", uid, peer)
        .length &&
      !this.q(
        `SELECT 1 FROM blocks b JOIN circle_members m ON m.circle=?
        WHERE (b.owner=? AND b.peer=m.person) OR (b.peer=? AND b.owner=m.person)`,
        circle,
        peer,
        peer,
      ).length
    );
  }
  invite(
    id: string,
    uid: string,
    peer: string,
    now: number,
    deliveries: Delivery[],
  ) {
    check(typeof peer === "string" && this.eligible(uid, peer, id), "contact");
    if (
      this.q(
        "SELECT 1 FROM circle_members WHERE circle=? AND person=?",
        id,
        peer,
      ).length
    )
      return;
    check(
      this.q("SELECT 1 FROM circle_members WHERE circle=?", id).length < 20,
      "groupFull",
    );
    check(
      this.q("SELECT 1 FROM circle_members WHERE person=?", peer).length < 50,
      "groupFull",
    );
    this.q(
      "INSERT INTO circle_members(circle,person,status,joined) VALUES(?,?,'invited',?)",
      id,
      peer,
      now,
    );
    deliveries.push({
      recipient: peer,
      kind: "groupInvite",
      group: id,
      route: "/contacts?group=" + id,
    });
  }
  addPoll(id: string, uid: string, meeting: string, now: number) {
    check(this.active(id, uid), "denied");
    this.q("INSERT INTO circle_polls VALUES(?,?)", id, meeting);
    this.q(
      "INSERT INTO circle_messages(circle,sender,nonce,meeting,reply,link,created) VALUES(?,?,?,?,'poll','',?)",
      id,
      uid,
      meeting,
      meeting,
      now,
    );
  }
  run(
    uid: string,
    cmd: GroupCommand,
    now: number,
    deliveries: Delivery[],
  ): Result {
    const ok = { ok: true } as const;
    if (cmd.op === "groupCreate") {
      check(typeof cmd.key === "string" && /^[\w-]{12,64}$/.test(cmd.key));
      const prior = this.q<{ id: string }>(
        "SELECT id FROM circles WHERE owner=? AND nonce=?",
        uid,
        cmd.key,
      )[0];
      if (prior) return { ...ok, id: prior.id };
      check(
        this.q("SELECT 1 FROM circle_members WHERE person=?", uid).length < 50,
        "groupFull",
      );
      const name = text(cmd.name, 40);
      check(
        name && Array.isArray(cmd.recipients) && cmd.recipients.length <= 19,
      );
      const id = crypto.randomUUID();
      this.q(
        "INSERT INTO circles VALUES(?,?,?,?,?)",
        id,
        uid,
        name,
        cmd.key,
        now,
      );
      this.q(
        "INSERT INTO circle_members(circle,person,status,joined) VALUES(?,?,'active',?)",
        id,
        uid,
        now,
      );
      for (const peer of new Set(cmd.recipients))
        this.invite(id, uid, peer, now, deliveries);
      return { ...ok, id };
    }
    check("id" in cmd && typeof cmd.id === "string");
    const id = cmd.id;
    const circle = this.list(uid).find((g) => g.id === id);
    check(circle, "denied");
    if (cmd.op === "groupLeave") {
      check(circle.owner !== uid, "groupOwner");
      this.q("DELETE FROM circle_members WHERE circle=? AND person=?", id, uid);
      return ok;
    }
    if (cmd.op === "groupAccept") {
      check(
        !this.q(
          `SELECT 1 FROM blocks b JOIN circle_members m ON m.circle=? WHERE (b.owner=? AND b.peer=m.person) OR (b.peer=? AND b.owner=m.person)`,
          id,
          uid,
          uid,
        ).length,
        "denied",
      );
      this.q(
        "UPDATE circle_members SET status='active',joined=? WHERE circle=? AND person=? AND status='invited' AND joined>=?",
        now,
        id,
        uid,
        now - WEEK,
      );
      check(this.active(id, uid), "denied");
      return ok;
    }
    check(circle.status === "active", "denied");
    if (cmd.op === "groupDetail") {
      const before = cmd.before ?? Number.MAX_SAFE_INTEGER;
      check(Number.isSafeInteger(before) && before > 0);
      const messages = this.q<GroupMessage>(
        `SELECT s.id,s.sender,p.name,s.meeting,m.title,s.reply,s.link,s.created
        FROM circle_messages s JOIN members v ON v.meeting=s.meeting AND v.person=?
        JOIN meetings m ON m.id=s.meeting JOIN people p ON p.id=s.sender
        JOIN circle_members self ON self.circle=s.circle AND self.person=v.person
        WHERE s.circle=? AND s.id<? AND s.created>=self.joined
        AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.owner=? AND b.peer=s.sender) OR (b.peer=? AND b.owner=s.sender))
        ORDER BY s.id DESC LIMIT 100`,
        uid,
        id,
        before,
        uid,
        uid,
      ).reverse();
      const group: GroupDetail = {
        ...circle,
        invitations: circle.owner === uid ? this.members(id, "invited") : [],
        messages,
      };
      return { ...ok, group };
    }
    if (cmd.op === "groupSeen") {
      check(Number.isSafeInteger(cmd.message) && cmd.message >= 0);
      const latest =
        this.q<{ id: number }>(
          "SELECT max(id) id FROM circle_messages WHERE circle=?",
          id,
        )[0]?.id || 0;
      this.q(
        "UPDATE circle_members SET seen=max(seen,?) WHERE circle=? AND person=?",
        Math.min(latest, cmd.message),
        id,
        uid,
      );
      return ok;
    }
    if (cmd.op === "groupMute") {
      check(typeof cmd.muted === "boolean");
      this.q(
        "UPDATE circle_members SET muted=? WHERE circle=? AND person=?",
        +cmd.muted,
        id,
        uid,
      );
      return ok;
    }
    if (cmd.op === "groupSend") {
      check(
        typeof cmd.key === "string" &&
          /^[\w-]{12,64}$/.test(cmd.key) &&
          groupReplies.includes(cmd.reply),
      );
      check(
        typeof cmd.meeting === "string" &&
          !!this.q(
            "SELECT 1 FROM circle_polls c JOIN members m ON m.meeting=c.meeting WHERE c.circle=? AND c.meeting=? AND m.person=?",
            id,
            cmd.meeting,
            uid,
          ).length,
        "denied",
      );
      check(
        Object.keys(cmd).every((k) =>
          ["op", "id", "key", "meeting", "reply", "link"].includes(k),
        ),
      );
      const link = cmd.reply === "link" ? validLink(cmd.link) : "";
      check(cmd.reply === "link" ? !!link : cmd.link === "");
      if (
        this.q(
          "SELECT 1 FROM circle_messages WHERE circle=? AND sender=? AND nonce=?",
          id,
          uid,
          cmd.key,
        ).length
      )
        return ok;
      this.q(
        "INSERT INTO circle_messages(circle,sender,nonce,meeting,reply,link,created) VALUES(?,?,?,?,?,?,?)",
        id,
        uid,
        cmd.key,
        cmd.meeting,
        cmd.reply,
        link,
        now,
      );
      for (const peer of circle.members) {
        if (
          peer.id !== uid &&
          this.q(
            "SELECT 1 FROM members WHERE meeting=? AND person=?",
            cmd.meeting,
            peer.id,
          ).length
        )
          deliveries.push({
            recipient: peer.id,
            kind: "groupMessage",
            group: id,
            route: "/contacts?group=" + id,
          });
      }
      return ok;
    }
    check(circle.owner === uid, "denied");
    if (cmd.op === "groupInvite")
      this.invite(id, uid, cmd.person, now, deliveries);
    else if (cmd.op === "groupRemove") {
      check(typeof cmd.person === "string" && cmd.person !== uid);
      this.q(
        "DELETE FROM circle_members WHERE circle=? AND person=?",
        id,
        cmd.person,
      );
    } else if (cmd.op === "groupDelete") this.removeGroup(id);
    else check(false);
    return ok;
  }
}
