import { Coordination, initialize, Rule, type Database } from "./coordination";
import type { Env } from "./index";
import type { Command, Device, Delivery } from "../../src/lib/socialTypes";

export interface PushSettings {
  APNS_TEAM_ID?: string;
  APNS_KEY_ID?: string;
  APNS_PRIVATE_KEY?: string;
  APNS_SANDBOX_KEY_ID?: string;
  APNS_SANDBOX_PRIVATE_KEY?: string;
}
function credentials(env: PushSettings, sandbox: boolean) {
  const team = env.APNS_TEAM_ID;
  const kid = sandbox ? env.APNS_SANDBOX_KEY_ID : env.APNS_KEY_ID;
  const pem = sandbox ? env.APNS_SANDBOX_PRIVATE_KEY : env.APNS_PRIVATE_KEY;
  return team && kid && pem ? { team, kid, pem } : null;
}
export function pushReady(env: PushSettings, sandbox: boolean) {
  return !!credentials(env, sandbox);
}
export function quiet(d: Device, now: number) {
  const h = +new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: d.zone }).format(now);
  return d.quietStart < d.quietEnd
    ? h >= d.quietStart && h < d.quietEnd
    : d.quietStart > d.quietEnd && (h >= d.quietStart || h < d.quietEnd);
}
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const jwtPart = (value: object) => encode(new TextEncoder().encode(JSON.stringify(value)));
const tokens = new Map<boolean, { value: string; until: number; kid: string; team: string }>();
async function bearer(env: PushSettings, sandbox: boolean) {
  const config = credentials(env, sandbox);
  if (!config) return null;
  const { team, kid, pem } = config;
  const cached = tokens.get(sandbox);
  if (cached?.kid === kid && cached.team === team && cached.until > Date.now()) return cached.value;
  const der = pem.replace(/\\n|-----[^-]+-----|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(der), (c) => c.charCodeAt(0)),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const raw =
    jwtPart({ alg: "ES256", kid }) + "." + jwtPart({ iss: team, iat: Math.floor(Date.now() / 1000) });
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(raw));
  const value = raw + "." + encode(new Uint8Array(sig));
  tokens.set(sandbox, { value, until: Date.now() + 45 * 60000, kid, team });
  return value;
}
const messages = {
  groupInvite: ["收到小组邀请", "New group invitation"],
  groupMessage: ["小组排期有新回复", "New group scheduling reply"],
  invite: ["收到新的排期邀请", "New scheduling invitation"],
  confirmed: ["排期时间已确认", "Meeting time confirmed"],
  cancelled: ["一场排期已取消", "Meeting cancelled"],
  reopen: ["一场排期正在重新征集时间", "New time options available"],
  remind: ["有一场排期等你选择时间", "A meeting needs your reply"],
  request: ["收到好友申请", "New friend request"],
};

// Only the worker binding can call this object. A single SQL transaction
// covers code redemption, both contact lists and both sides of a meeting.
export class CoordinationRoom {
  private service: Coordination;
  constructor(
    private state: DurableObjectState,
    private env: Env,
  ) {
    const db: Database = {
      exec: (sql, ...args) => state.storage.sql.exec(sql, ...args),
      transactionSync: (run) => state.storage.transactionSync(run),
    };
    initialize(db);
    this.service = new Coordination(db);
  }
  private async notify(deliveries: Delivery[]) {
    for (const { recipient, kind, group, route } of deliveries) {
      const preferences = this.service.groups.notifications(recipient);
      if (kind.startsWith("group") ? !preferences.groups : !preferences.meetings) continue;
      if (group && kind === "groupMessage" && !this.service.query("SELECT 1 FROM circle_members WHERE circle=? AND person=? AND status='active' AND muted=0", group, recipient).length) continue;
      if (group && kind === "groupInvite" && !this.service.query("SELECT 1 FROM circle_members WHERE circle=? AND person=?", group, recipient).length) continue;
      for (const d of this.service.devices(recipient)) {
        if (quiet(d, Date.now())) continue;
        const origin = d.sandbox ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com";
        try {
          const auth = await bearer(this.env, !!d.sandbox);
          if (!auth) continue;
          const response = await fetch(origin + "/3/device/" + d.token, {
            method: "POST",
            headers: {
              authorization: "bearer " + auth,
              "apns-topic": "app.meetspan.ios",
              "apns-push-type": "alert",
              "apns-expiration": "0",
              "content-type": "application/json",
            },
            body: JSON.stringify({ aps: { alert: messages[kind][d.lang === "zh" ? 0 : 1], sound: "default" }, route: route || "/contacts?tab=friends&requests=1" }),
          });
          if (response.status === 410)
            this.service.query("DELETE FROM devices WHERE token=? AND owner=?", d.token, recipient);
          if (!response.ok) console.warn("APNs rejected notification", response.status);
          await response.body?.cancel();
        } catch {
          console.warn("Push unavailable");
        }
      }
    }
  }
  async fetch(req: Request) {
    const path = new URL(req.url).pathname;
    try {
      if (path === "/ready") {
        // Check the schema without scanning records or returning any account information.
        this.service.query(`SELECT p.id,c.peer,r.sender,k.expires,m.revision,v.status
          FROM people p,contacts c,requests r,codes k,meetings m,members v LIMIT 0`);
        return new Response(null, { status: 204 });
      }
      const { uid, cmd } = (await req.json()) as { uid: string; cmd: Command };
      if (path === "/purge") this.service.purge(uid, Date.now());
      else if (path === "/cleanup") this.service.cleanup(Date.now());
      else if (path === "/moderation") {
        const { action, peer } = cmd as unknown as { action: string; peer: string };
        if (action === "list")
          return Response.json(
            this.service.query(`SELECT r.peer,p.name,count(*) reports,max(r.created) latest
          FROM reports r JOIN people p ON p.id=r.peer GROUP BY r.peer ORDER BY latest DESC LIMIT 100`),
          );
        if (typeof peer !== "string" || !["dismiss", "suspend", "restore"].includes(action))
          throw new Rule("invalid");
        if (action === "suspend" && this.service.query("SELECT 1 FROM reports WHERE peer=?", peer).length) {
          this.service.query(
            "INSERT OR REPLACE INTO deleted(owner,untilMs) VALUES(?,?)",
            peer,
            Number.MAX_SAFE_INTEGER,
          );
          this.service.query("DELETE FROM devices WHERE owner=?", peer);
          this.service.query("DELETE FROM codes WHERE owner=?", peer);
        }
        if (action === "restore")
          this.service.query("DELETE FROM deleted WHERE owner=? AND untilMs=?", peer, Number.MAX_SAFE_INTEGER);
        this.service.query("DELETE FROM reports WHERE peer=?", peer);
      } else if (path === "/command") {
        if (cmd?.op === "register" && !pushReady(this.env, cmd.sandbox)) throw new Rule("unavailable");
        const { result, deliveries } = this.service.run(uid, cmd);
        if (deliveries.length && (pushReady(this.env, true) || pushReady(this.env, false)))
          this.state.waitUntil(this.notify(deliveries).catch(() => console.warn("Push unavailable")));
        return Response.json(result);
      } else throw new Rule("invalid");
      return Response.json({ ok: true });
    } catch (e) {
      if (e instanceof Rule)
        return Response.json({ error: e.message }, { status: e.message === "rate" ? 429 : 403 });
      console.error("Coordination failed", e instanceof Error ? e.name : "unknown");
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
  }
}
