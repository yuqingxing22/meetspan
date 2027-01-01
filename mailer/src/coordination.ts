import {
  durations,
  responses,
  type Command,
  type Delivery,
  type Result,
  type Profile,
  type Card,
  type PrivateMeeting,
  type Person,
  type Contact,
  type Device,
} from "../../src/lib/socialTypes";

import { Groups, initializeGroups } from "./groups";

type Value = string | number;
export interface Database {
  exec(sql: string, ...params: Value[]): Iterable<Record<string, unknown>>;
  transactionSync<T>(run: () => T): T;
}
const HOUR = 3_600_000,
  DAY = 24 * HOUR;
export class Rule extends Error {}
export function check(allowed: unknown, code = "invalid"): asserts allowed {
  if (!allowed) throw new Rule(code);
}
export function text(value: unknown, max: number) {
  check(typeof value === "string" && value.length <= max);
  const clean = value.normalize("NFKC").trim();
  check(
    !/[\p{Cc}\p{Cf}]|(?:https?:|www\.|@|[\w-]+\.[a-z]{2,}\b)|(?:\+?\d[\s-]*){8,}|(?:色情|赌博|裸聊|去死|nudes|porn|kill yourself)/iu.test(
      clean,
    ),
    "content",
  );
  return clean;
}
export function validLink(link: string) {
  if (link === "") return "";
  check(typeof link === "string" && link.length <= 512, "link");
  let url: URL;
  try {
    url = new URL(link);
    decodeURI(url.href);
  } catch {
    throw new Rule("link");
  }
  check(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^(?:meet\.google\.com|(?:[a-z0-9-]+\.)*zoom\.(?:us|com)|teams\.(?:microsoft|live)\.com|meeting\.tencent\.com|(?:[a-z0-9-]+\.)*webex\.com)$/.test(
        url.hostname,
      ) &&
      url.pathname.length > 1 &&
      !/(?:redirect|returnurl|https?:)/i.test(decodeURI(url.href.slice(8))),
    "link",
  );
  return url.href;
}
function unique<T>(values: T[], max: number) {
  check(Array.isArray(values) && values.length <= max);
  return [...new Set(values)];
}
function optionsFor(values: number[], now: number) {
  const times = unique(values, 1500);
  check(
    times.length > 0 &&
      times.every((t) => Number.isSafeInteger(t) && t % 900000 === 0 && t > now && t < now + 731 * DAY),
    "times",
  );
  return times.sort((a, b) => a - b);
}
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function freshCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => alphabet[x % 32]).join("");
}
export function initialize(db: Database) {
  initializeGroups(db);
  db.exec(`CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY,name TEXT,avatar INT,zone TEXT,shareZone INT,duration INT,quietStart INT,quietEnd INT);
    CREATE TABLE IF NOT EXISTS codes(code TEXT PRIMARY KEY,owner TEXT UNIQUE,expires INT);
    CREATE TABLE IF NOT EXISTS requests(sender TEXT,recipient TEXT,expires INT,PRIMARY KEY(sender,recipient));
    CREATE TABLE IF NOT EXISTS contacts(owner TEXT,peer TEXT,alias TEXT DEFAULT '',groupName TEXT DEFAULT '',favorite INT DEFAULT 0,PRIMARY KEY(owner,peer));
    CREATE INDEX IF NOT EXISTS peers ON contacts(peer);
    CREATE TABLE IF NOT EXISTS blocks(owner TEXT,peer TEXT,PRIMARY KEY(owner,peer));
    CREATE TABLE IF NOT EXISTS meetings(id TEXT PRIMARY KEY,owner TEXT,nonce TEXT,title TEXT,options TEXT,minutes INT,link TEXT,deadline INT,
      state TEXT DEFAULT 'open',start INT DEFAULT 0,first INT,revision INT DEFAULT 1,updated INT,UNIQUE(owner,nonce));
    CREATE TABLE IF NOT EXISTS members(meeting TEXT,person TEXT,status TEXT,selection TEXT DEFAULT '[]',seen INT DEFAULT 0,
      reminded INT DEFAULT 0,changed INT,PRIMARY KEY(meeting,person));
    CREATE INDEX IF NOT EXISTS inbox ON members(person,changed);
    CREATE TABLE IF NOT EXISTS devices(token TEXT PRIMARY KEY,owner TEXT,lang TEXT,sandbox INT);
    CREATE TABLE IF NOT EXISTS reports(reporter TEXT,peer TEXT,created INT,PRIMARY KEY(reporter,peer));
    CREATE TABLE IF NOT EXISTS limits(owner TEXT,action TEXT,bucket INT,used INT,PRIMARY KEY(owner,action));
    CREATE TABLE IF NOT EXISTS deleted(owner TEXT PRIMARY KEY,untilMs INT);`);
}
const contactFields = "p.id,p.name,p.avatar,CASE WHEN p.shareZone=1 THEN p.zone ELSE '' END zone";
const cards = `SELECT m.id,m.owner,m.title,m.start,m.minutes,m.first,m.state,m.deadline,m.revision,p.name host,
  v.status,v.seen,v.changed,json_extract(m.options,'$[#-1]') last,
  (SELECT count(*) FROM members z WHERE z.meeting=m.id AND z.status='available') available,
  (SELECT count(*)-1 FROM members z WHERE z.meeting=m.id) total
  FROM meetings m JOIN people p ON p.id=m.owner JOIN members v ON v.meeting=m.id WHERE v.person=?`;

export class Coordination {
  readonly groups: Groups;
  constructor(private db: Database) { this.groups = new Groups(this.query.bind(this)); }
  query<T = Record<string, unknown>>(sql: string, ...args: Value[]) {
    return Array.from(this.db.exec(sql, ...args)) as T[];
  }
  devices(uid: string) {
    return this.query<Device>(
      "SELECT d.token,d.lang,d.sandbox,p.quietStart,p.quietEnd,p.zone FROM devices d JOIN people p ON p.id=d.owner WHERE d.owner=?",
      uid,
    );
  }
  cleanup(now: number) {
    this.db.transactionSync(() => {
      this.groups.cleanup(now);
      this.query("DELETE FROM codes WHERE expires<=?", now);
      this.query("DELETE FROM requests WHERE expires<=?", now);
      this.query("DELETE FROM limits WHERE bucket<?", Math.floor(now / HOUR) - 48);
      this.query("DELETE FROM deleted WHERE untilMs<=?", now);
      this.query("DELETE FROM reports WHERE created<?", now - 90 * DAY);
      this.query(
        "DELETE FROM members WHERE meeting IN (SELECT id FROM meetings WHERE updated<?)",
        now - 365 * DAY,
      );
      this.query("DELETE FROM meetings WHERE updated<?", now - 365 * DAY);
    });
  }
  purge(uid: string, now: number) {
    this.db.transactionSync(() => {
      this.groups.purge(uid);
      this.query(
        "DELETE FROM members WHERE person=? OR meeting IN (SELECT id FROM meetings WHERE owner=?)",
        uid,
        uid,
      );
      this.query("DELETE FROM meetings WHERE owner=?", uid);
      this.query("DELETE FROM requests WHERE sender=? OR recipient=?", uid, uid);
      for (const table of ["contacts", "blocks"])
        this.query(`DELETE FROM ${table} WHERE owner=? OR peer=?`, uid, uid);
      for (const table of ["codes", "devices", "limits"]) this.query(`DELETE FROM ${table} WHERE owner=?`, uid);
      this.query("DELETE FROM reports WHERE reporter=? OR peer=?", uid, uid);
      this.query("DELETE FROM people WHERE id=?", uid);
      // A previously issued Firebase token can outlive account deletion.
      this.query("INSERT OR REPLACE INTO deleted VALUES(?,?)", uid, now + 2 * HOUR);
    });
  }
  run(uid: string, cmd: Command, now = Date.now()): { result: Result; deliveries: Delivery[] } {
    check(cmd && typeof cmd.op === "string" && typeof uid === "string" && !!uid);
    const q = this.query.bind(this);
    check(!q("SELECT 1 FROM deleted WHERE owner=? AND untilMs>?", uid, now).length, "denied");
    const deliveries: Delivery[] = [];
    const rate = (action: string, limit: number) => {
      const hour = Math.floor(now / HOUR);
      const [r] = q(
        `INSERT INTO limits VALUES(?,?,?,1) ON CONFLICT(owner,action) DO UPDATE SET
        used=CASE WHEN bucket=? THEN used+1 ELSE 1 END,bucket=? RETURNING used`,
        uid,
        action,
        hour,
        hour,
        hour,
      );
      check(Number(r.used) <= limit, "rate");
    };
    // Count failed guesses too. User input cannot select an arbitrary quota bucket.
    if (cmd.op === "lookup" || cmd.op === "request") rate("redeem", 20);
    else if (!["overview", "detail", "groupDetail", "groupSeen"].includes(cmd.op)) rate("writes", 150);
    const result = this.db.transactionSync((): Result => {
      const ok = { ok: true } as const;
      const [me] = q<Profile>("SELECT * FROM people WHERE id=?", uid);
      if (cmd.op === "overview") {
        const contacts = q<Contact>(
          `SELECT ${contactFields},c.favorite,c.alias,c.groupName FROM contacts c JOIN people p ON p.id=c.peer
          WHERE c.owner=? ORDER BY c.favorite DESC,p.name`,
          uid,
        );
        const requests = q<Person & { incoming: number; expires: number }>(
          `SELECT p.id,p.name,p.avatar,'' zone,r.recipient=? incoming,r.expires FROM requests r
          JOIN people p ON p.id=CASE WHEN r.recipient=? THEN r.sender ELSE r.recipient END
          WHERE (r.sender=? OR r.recipient=?) AND r.expires>?`,
          uid,
          uid,
          uid,
          uid,
          now,
        );
        return {
          ...ok,
          overview: {
            groups: this.groups.list(uid),
            notificationSettings: this.groups.notifications(uid),
            me: me ?? null,
            contacts,
            requests,
            blocked: q<Person>(
              "SELECT p.id,p.name,p.avatar,'' zone FROM blocks b JOIN people p ON p.id=b.peer WHERE owner=?",
              uid,
            ),
            code:
              q<{ code: string; expires: number }>(
                "SELECT code,expires FROM codes WHERE owner=? AND expires>?",
                uid,
                now,
              )[0] ?? null,
            cards: q<Card>(cards + " ORDER BY v.changed DESC LIMIT 250", uid),
          },
        };
      }
      if (cmd.op === "profile") {
        const name = text(cmd.name, 32);
        check(
          name &&
            Number.isInteger(cmd.avatar) &&
            cmd.avatar >= 0 &&
            cmd.avatar <= 7 &&
            durations.some((n) => n === cmd.duration) &&
            typeof cmd.zone === "string" &&
            cmd.zone.length < 80 &&
            typeof cmd.shareZone === "boolean" &&
            [cmd.quietStart, cmd.quietEnd].every((n) => Number.isInteger(n) && n >= 0 && n <= 23),
        );
        try {
          new Intl.DateTimeFormat("en", { timeZone: cmd.zone });
        } catch {
          throw new Rule("invalid");
        }
        if (me && name !== me.name) rate("rename", 3);
        q(
          "INSERT OR REPLACE INTO people VALUES(?,?,?,?,?,?,?,?)",
          uid,
          name,
          cmd.avatar,
          cmd.zone,
          +cmd.shareZone,
          cmd.duration,
          cmd.quietStart,
          cmd.quietEnd,
        );
        return ok;
      }
      check(me, "profile");
      const blocked = (id: string) =>
        q("SELECT 1 FROM blocks WHERE (owner=? AND peer=?) OR (owner=? AND peer=?)", uid, id, id, uid).length > 0;
      const connected = (id: string) =>
        q("SELECT 1 FROM contacts WHERE owner=? AND peer=?", uid, id).length > 0 && !blocked(id);
      if (cmd.op.startsWith("group")) return this.groups.run(uid, cmd as import("../../src/lib/socialTypes").GroupCommand, now, deliveries);
      if (cmd.op === "notificationSettings") {
        check(typeof cmd.meetings === "boolean" && typeof cmd.groups === "boolean");
        q("INSERT OR REPLACE INTO notification_settings VALUES(?,?,?)", uid, +cmd.meetings, +cmd.groups);
        return ok;
      }
      if (cmd.op === "issue" || cmd.op === "expire") {
        q("DELETE FROM codes WHERE owner=?", uid);
        if (cmd.op === "issue") {
          rate("issue", 10);
          q("INSERT INTO codes VALUES(?,?,?)", freshCode(), uid, now + DAY);
        }
        return ok;
      }
      if (cmd.op === "lookup" || cmd.op === "request") {
        check(typeof cmd.code === "string" && /^[A-Z2-9]{10}$/.test(cmd.code), "code");
        const [peer] = q<Person>(
          "SELECT p.id,p.name,p.avatar,'' zone FROM people p JOIN codes c ON p.id=c.owner WHERE c.code=? AND c.expires>?",
          cmd.code,
          now,
        );
        check(peer && peer.id !== uid && !blocked(peer.id) && !connected(peer.id), "code");
        if (cmd.op === "lookup") return { ...ok, peer };
        check(
          !q(
            "SELECT 1 FROM requests WHERE ((sender=? AND recipient=?) OR (sender=? AND recipient=?)) AND expires>?",
            uid,
            peer.id,
            peer.id,
            uid,
            now,
          ).length,
          "pending",
        );
        q("DELETE FROM codes WHERE code=?", cmd.code);
        q("INSERT OR REPLACE INTO requests VALUES(?,?,?)", uid, peer.id, now + DAY);
        deliveries.push({ recipient: peer.id, kind: "request" });
        return ok;
      }
      if (cmd.op === "register" || cmd.op === "unregister") {
        check(typeof cmd.token === "string" && /^[a-f0-9]{32,256}$/.test(cmd.token));
        if (cmd.op === "register") {
          check(typeof cmd.sandbox === "boolean" && ["en", "zh"].includes(cmd.lang));
          q("INSERT OR REPLACE INTO devices VALUES(?,?,?,?)", cmd.token, uid, cmd.lang, +cmd.sandbox);
        } else q("DELETE FROM devices WHERE token=? AND owner=?", cmd.token, uid);
        return ok;
      }
      if ("peer" in cmd && cmd.op !== "revoke" && cmd.op !== "remind") {
        const id = cmd.peer;
        check(typeof id === "string" && id !== uid);
        if (cmd.op === "unblock") {
          q("DELETE FROM blocks WHERE owner=? AND peer=?", uid, id);
          return ok;
        }
        const pending =
          q("SELECT 1 FROM requests WHERE sender=? AND recipient=? AND expires>?", id, uid, now).length > 0;
        const sent =
          q("SELECT 1 FROM requests WHERE sender=? AND recipient=? AND expires>?", uid, id, now).length > 0;
        const shared =
          q(
            "SELECT 1 FROM meetings m JOIN members v ON m.id=v.meeting WHERE (m.owner=? AND v.person=?) OR (m.owner=? AND v.person=?) LIMIT 1",
            uid,
            id,
            id,
            uid,
          ).length > 0;
        check((pending || sent || connected(id) || shared || this.groups.shared(uid, id)) && !blocked(id), "denied");
        if (cmd.op === "label") {
          check(connected(id) && typeof cmd.favorite === "boolean", "denied");
          q(
            "UPDATE contacts SET alias=?,groupName=?,favorite=? WHERE owner=? AND peer=?",
            text(cmd.alias, 32),
            text(cmd.groupName, 24),
            +cmd.favorite,
            uid,
            id,
          );
          return ok;
        }
        if (cmd.op === "report") {
          q("INSERT OR REPLACE INTO reports VALUES(?,?,?)", uid, id, now);
          return ok;
        }
        if (cmd.op === "accept") {
          check(pending, "denied");
          q("INSERT INTO contacts(owner,peer) VALUES(?,?),(?,?)", uid, id, id, uid);
        } else if (cmd.op === "remove" || cmd.op === "block") {
          if (cmd.op === "block") {
            this.groups.block(uid, id);
            q("INSERT OR IGNORE INTO blocks VALUES(?,?)", uid, id);
            q(
              `DELETE FROM members WHERE (person=? AND meeting IN (SELECT id FROM meetings WHERE owner=?))
              OR (person=? AND meeting IN (SELECT id FROM meetings WHERE owner=?))`,
              uid,
              id,
              id,
              uid,
            );
          }
          q("DELETE FROM contacts WHERE (owner=? AND peer=?) OR (owner=? AND peer=?)", uid, id, id, uid);
        } else check(cmd.op === "reject" && (pending || sent), "denied");
        q("DELETE FROM requests WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?)", uid, id, id, uid);
        return ok;
      }
      if (cmd.op === "create") {
        check(typeof cmd.key === "string" && /^[\w-]{12,64}$/.test(cmd.key));
        const prior = q<{ id: string }>("SELECT id FROM meetings WHERE owner=? AND nonce=?", uid, cmd.key)[0];
        if (prior) return { ...ok, id: prior.id };
        const people = unique(cmd.recipients, 20);
        check(people.length && people.every((id) => typeof id === "string" && id !== uid && !blocked(id) && (cmd.group ? this.groups.active(cmd.group, uid) && this.groups.active(cmd.group, id) : connected(id))), "contact");
        const title = text(cmd.title, 60),
          options = optionsFor(cmd.options, now);
        check(title && durations.some((n) => n === cmd.minutes));
        check(
          cmd.deadline === 0 ||
            (Number.isSafeInteger(cmd.deadline) && cmd.deadline > now && cmd.deadline <= options[0]),
          "deadline",
        );
        rate("create", 10);
        const id = crypto.randomUUID();
        q(
          "INSERT INTO meetings(id,owner,nonce,title,options,minutes,link,deadline,first,updated) VALUES(?,?,?,?,?,?,?,?,?,?)",
          id,
          uid,
          cmd.key,
          title,
          JSON.stringify(options),
          cmd.minutes,
          validLink(cmd.link),
          cmd.deadline,
          options[0],
          now,
        );
        q("INSERT INTO members(meeting,person,status,changed,seen) VALUES(?,?,'host',?,?)", id, uid, now, now);
        for (const person of people) {
          q("INSERT INTO members(meeting,person,status,changed) VALUES(?,?,'waiting',?)", id, person, now);
          deliveries.push({ recipient: person, kind: "invite", route: "/private/" + id });
        }
        if (cmd.group) this.groups.addPoll(cmd.group, uid, id, now);
        return { ...ok, id };
      }
      check("id" in cmd && typeof cmd.id === "string", "invalid");
      const id = cmd.id;
      const [card] = q<Card>(cards + " AND m.id=?", uid, id);
      check(card, "denied");
      const host = card.owner === uid;
      const [meeting] = q<{ options: string; link: string }>("SELECT options,link FROM meetings WHERE id=?", id);
      const options: number[] = JSON.parse(meeting.options);
      if (cmd.op === "detail") {
        const [self] = q<{ selection: string }>(
          "SELECT selection FROM members WHERE person=? AND meeting=?",
          uid,
          id,
        );
        const members = host
          ? q<Person & { status: Card["status"]; selection: string }>(
              `SELECT p.id,p.name,p.avatar,
          CASE WHEN p.shareZone=1 AND c.peer IS NOT NULL THEN p.zone ELSE '' END zone,v.status,v.selection FROM members v
          JOIN people p ON p.id=v.person LEFT JOIN contacts c ON c.peer=p.id AND c.owner=?
          WHERE v.meeting=? AND v.person<>?`,
              uid,
              id,
              uid,
            ).map((x) => ({ ...x, selection: JSON.parse(x.selection) }))
          : [];
        const detail: PrivateMeeting = {
          ...card,
          options,
          selection: JSON.parse(self.selection),
          members,
          link: host || (card.state === "confirmed" && card.status !== "declined") ? meeting.link : "",
        };
        return { ...ok, meeting: detail };
      }
      if (cmd.op === "seen") {
        q("UPDATE members SET seen=? WHERE meeting=? AND person=?", now, id, uid);
        return ok;
      }
      check("revision" in cmd && cmd.revision === card.revision, "stale");
      if (host && cmd.op === "delete") {
        check(card.state === "cancelled", "closed");
        q("DELETE FROM members WHERE meeting=?", id);
        q("DELETE FROM meetings WHERE id=?", id);
        return ok;
      }
      check(card.state !== "cancelled" && (!card.start || card.start + card.minutes * 60000 > now), "closed");
      const open =
        card.state === "open" && (!card.deadline || card.deadline > now) && options.some((t) => t > now);
      if (cmd.op === "reply") {
        check(
          !host &&
            responses.includes(cmd.reply) &&
            Object.keys(cmd).every((k) => ["op", "id", "revision", "reply", "selection"].includes(k)),
        );
        check(cmd.reply === "ack" ? card.state === "confirmed" && card.status !== "declined" : open, "closed");
        const selection = unique(cmd.selection, 1500).sort((a, b) => a - b);
        check(
          cmd.reply === "available"
            ? selection.length && selection.every((t) => t > now && options.includes(t))
            : !selection.length,
          "times",
        );
        const value = JSON.stringify(selection);
        if (
          card.status === cmd.reply &&
          q("SELECT 1 FROM members WHERE person=? AND meeting=? AND selection=?", uid, id, value).length
        )
          return ok;
        if (cmd.reply === "ack" && card.status === "ack") return ok;
        q(
          "UPDATE members SET status=?,selection=CASE WHEN ?='ack' THEN selection ELSE ? END,seen=? WHERE person=? AND meeting=?",
          cmd.reply,
          cmd.reply,
          value,
          now,
          uid,
          id,
        );
        q("UPDATE members SET changed=? WHERE person=? AND meeting=?", now, card.owner, id);
        q("UPDATE meetings SET updated=? WHERE id=?", now, id);
        return ok;
      }
      check(host, "denied");
      if (cmd.op === "revoke" || cmd.op === "remind") {
        const peer = cmd.peer;
        check(typeof peer === "string" && peer !== uid, "denied");
        const [member] = q<{ status: string; reminded: number }>(
          "SELECT status,reminded FROM members WHERE person=? AND meeting=?",
          peer,
          id,
        );
        check(member, "denied");
        if (cmd.op === "revoke") {
          q("DELETE FROM members WHERE person=? AND meeting=?", peer, id);
          q("UPDATE meetings SET revision=revision+1,updated=? WHERE id=?", now, id);
        } else {
          check(open && member.status === "waiting" && (connected(peer) || this.groups.shared(uid, peer)) && !blocked(peer), "closed");
          check(member.reminded <= now - DAY, "reminded");
          q("UPDATE members SET reminded=?,changed=? WHERE person=? AND meeting=?", now, now, peer, id);
          deliveries.push({ recipient: peer, kind: "remind", route: "/private/" + id });
        }
        return ok;
      }
      let kind: Delivery["kind"];
      if (cmd.op === "confirm") {
        check(card.state === "open" && options.includes(cmd.start) && cmd.start > now, "times");
        q("UPDATE meetings SET start=?,state='confirmed' WHERE id=?", cmd.start, id);
        kind = "confirmed";
      } else if (cmd.op === "reopen") {
        const revised = optionsFor(cmd.options, now);
        rate("reopen", 6);
        q(
          "UPDATE meetings SET options=?,first=?,start=0,deadline=0,state='open' WHERE id=?",
          JSON.stringify(revised),
          revised[0],
          id,
        );
        q(
          "UPDATE members SET status='waiting',selection='[]' WHERE meeting=? AND person<>? AND status<>'declined'",
          id,
          uid,
        );
        kind = "reopen";
      } else {
        check(cmd.op === "cancel");
        q("UPDATE meetings SET state='cancelled' WHERE id=?", id);
        kind = "cancelled";
      }
      q("UPDATE meetings SET revision=revision+1,updated=? WHERE id=?", now, id);
      q("UPDATE members SET changed=? WHERE meeting=? AND status NOT IN ('host','declined')", now, id);
      for (const row of q<{ person: string }>(
        "SELECT person FROM members WHERE meeting=? AND status NOT IN ('host','declined')",
        id,
      )) {
        if (!blocked(row.person) && (connected(row.person) || this.groups.shared(uid, row.person))) deliveries.push({ recipient: row.person, kind, route: "/private/" + id });
      }
      return ok;
    });
    return { result, deliveries };
  }
}
