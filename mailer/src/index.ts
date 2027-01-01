import { accessToken, getDoc, verifyIdToken, type IdTokenClaims } from "./google";
import { managePoll } from "./management";
import { isEmail, sha256Hex } from "./logic";
import { cleanupInactivePolls } from "./cleanup";
import { deleteAccount, deletePollAndChildren } from "./deletion";
import { cleanReport, digestEmail, errorsForDay, MAX_REPORTS_PER_DAY, storeReport } from "./errors";
import { inviteEmail, organizerLinkEmail, welcomeEmail, type Lang, type Mail } from "./templates";

import { pushReady, type PushSettings } from "./room";
export { CoordinationRoom } from "./room";

export interface Env extends PushSettings {
  COORDINATION: DurableObjectNamespace;
  MODERATOR_UID?: string;
  STATE: KVNamespace;
  BREVO_API_KEY: string;
  FIREBASE_SERVICE_ACCOUNT: string;
  FIREBASE_PROJECT_ID: string;
  SITE_URL: string;
  ALLOWED_ORIGINS: string;
  SENDER_EMAIL: string;
  REPLY_TO_EMAIL: string;
  /** "true" turns on real deletion in the daily cleanup; anything else is a dry run. */
  CLEANUP_ENABLED?: string;
  /** Where the daily error summary goes. */
  ALERT_EMAIL?: string;
}

/**
 * Invite limits. Brevo's free plan allows 300 emails a day in total, so invites are
 * capped hard: per request, per person per day, per poll, and across everyone per day.
 */
const MAX_INVITES_PER_CALL = 5;
const MAX_INVITES_PER_USER_PER_DAY = 10;
const MAX_INVITES_PER_POLL = 20;
const MAX_INVITES_PER_DAY_TOTAL = 100;

/** A person can ask for their own organizer link by email this many times a day. */
const MAX_ORGANIZER_LINKS_PER_DAY = 10;

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allowed = env.ALLOWED_ORIGINS.split(",").map((s) => s.trim());
  return {
    "access-control-allow-origin": allowed.includes(origin) ? origin : allowed[0],
    "access-control-allow-headers": "authorization, content-type",
    "access-control-allow-methods": "POST, OPTIONS",
    vary: "origin",
  };
}

function json(req: Request, env: Env, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req, env) },
  });
}

async function sendMail(env: Env, to: string, mail: Mail): Promise<void> {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "MeetSpan", email: env.SENDER_EMAIL },
      replyTo: { name: "MeetSpan", email: env.REPLY_TO_EMAIL },
      to: [{ email: to }],
      subject: mail.subject,
      htmlContent: mail.html,
      textContent: mail.text,
    }),
  });
  if (!res.ok) throw new Error(`Brevo send failed (${res.status})`);
}

const asLang = (v: unknown): Lang => (v === "zh" ? "zh" : "en");

async function authed(req: Request, env: Env): Promise<IdTokenClaims | null> {
  const m = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "");
  return m ? verifyIdToken(m[1], env.FIREBASE_PROJECT_ID) : null;
}

const isGoogle = (c: IdTokenClaims) => c.firebase?.sign_in_provider === "google.com" && !!c.email && c.email_verified !== false;

/** One-time welcome email, the first time an account connects Google. */
async function welcome(req: Request, env: Env, claims: IdTokenClaims, body: { lang?: string }) {
  if (!isGoogle(claims)) return json(req, env, 403, { error: "google account required" });
  const key = `welcome:${claims.sub}`;
  if (await env.STATE.get(key)) return json(req, env, 200, { sent: false, reason: "already welcomed" });
  await env.STATE.put(key, String(Date.now()));
  try {
    await sendMail(env, claims.email!, welcomeEmail(asLang(body.lang), env.SITE_URL, claims.name));
  } catch (e) {
    await env.STATE.delete(key); // let a later sign-in retry
    throw e;
  }
  return json(req, env, 200, { sent: true });
}

/** Organizer emails the poll link to people they name, within the caps above. */
async function invite(
  req: Request,
  env: Env,
  claims: IdTokenClaims,
  body: { pollId?: string; emails?: string[]; lang?: string }
) {
  if (!isGoogle(claims)) return json(req, env, 403, { error: "google account required" });
  const pollId = String(body.pollId ?? "");
  const emails = [...new Set((body.emails ?? []).map((e) => String(e).trim().toLowerCase()))].filter(isEmail);
  if (!pollId || emails.length === 0) return json(req, env, 400, { error: "pollId and emails required" });
  if (emails.length > MAX_INVITES_PER_CALL) return json(req, env, 400, { error: `max ${MAX_INVITES_PER_CALL} emails at a time` });

  const token = await accessToken(env.FIREBASE_SERVICE_ACCOUNT);
  const poll = await getDoc(env.FIREBASE_PROJECT_ID, token, `polls/${pollId}`);
  if (!poll || poll.organizerUid !== claims.sub) return json(req, env, 403, { error: "not the organizer" });

  const day = new Date().toISOString().slice(0, 10);
  const userKey = `invites:${claims.sub}:${day}`;
  const pollKey = `invites-poll:${pollId}`;
  const totalKey = `invites-total:${day}`;
  const [userUsed, pollUsed, totalUsed] = (
    await Promise.all([env.STATE.get(userKey), env.STATE.get(pollKey), env.STATE.get(totalKey)])
  ).map((v) => Number(v ?? 0));
  if (totalUsed + emails.length > MAX_INVITES_PER_DAY_TOTAL) return json(req, env, 429, { error: "invites paused today" });
  if (userUsed + emails.length > MAX_INVITES_PER_USER_PER_DAY) {
    return json(req, env, 429, { error: "daily invite limit reached", remaining: Math.max(0, MAX_INVITES_PER_USER_PER_DAY - userUsed) });
  }
  if (pollUsed + emails.length > MAX_INVITES_PER_POLL) return json(req, env, 429, { error: "poll invite limit reached" });

  const mail = inviteEmail(asLang(body.lang ?? poll.lang), {
    organizerName: String(poll.organizerName ?? ""),
    title: String(poll.title ?? ""),
    url: `${env.SITE_URL}/#/p/${encodeURIComponent(pollId)}`,
    deadline: typeof poll.deadline === "string" ? poll.deadline : undefined,
  });
  let sent = 0;
  for (const to of emails) {
    try {
      await sendMail(env, to, mail);
      sent++;
    } catch (e) {
      console.error("invite failed", e);
    }
  }
  // Only sent mails count against the caps.
  if (sent > 0) {
    await Promise.all([
      env.STATE.put(userKey, String(userUsed + sent), { expirationTtl: 172800 }),
      env.STATE.put(pollKey, String(pollUsed + sent)),
      env.STATE.put(totalKey, String(totalUsed + sent), { expirationTtl: 172800 }),
    ]);
  }
  return json(req, env, 200, { sent, requested: emails.length });
}

/**
 * Emails the organizer their own private organizer link. It only ever goes to the
 * Google account's verified email, never to an address the caller supplies, and
 * only when the caller owns the poll and holds its secret token.
 */
async function organizerLink(
  req: Request,
  env: Env,
  claims: IdTokenClaims,
  body: { pollId?: string; token?: string; lang?: string }
) {
  if (!isGoogle(claims)) return json(req, env, 403, { error: "google account required" });
  const pollId = String(body.pollId ?? "");
  const secret = String(body.token ?? "");
  if (!pollId || !secret) return json(req, env, 400, { error: "pollId and token required" });

  const token = await accessToken(env.FIREBASE_SERVICE_ACCOUNT);
  const poll = await getDoc(env.FIREBASE_PROJECT_ID, token, `polls/${pollId}`);
  if (!poll || poll.organizerUid !== claims.sub) return json(req, env, 403, { error: "not the organizer" });
  if ((await sha256Hex(secret)) !== poll.adminTokenHash) return json(req, env, 403, { error: "wrong organizer token" });

  const day = new Date().toISOString().slice(0, 10);
  const quotaKey = `olink:${claims.sub}:${day}`;
  const used = Number((await env.STATE.get(quotaKey)) ?? 0);
  if (used >= MAX_ORGANIZER_LINKS_PER_DAY) return json(req, env, 429, { error: "daily limit reached" });
  await env.STATE.put(quotaKey, String(used + 1), { expirationTtl: 172800 });

  const site = env.SITE_URL;
  await sendMail(
    env,
    claims.email!,
    organizerLinkEmail(asLang(body.lang ?? poll.lang), {
      title: String(poll.title ?? "") || "Untitled poll",
      organizerUrl: `${site}/#/o/${encodeURIComponent(pollId)}?k=${encodeURIComponent(secret)}`,
      inviteUrl: `${site}/#/p/${encodeURIComponent(pollId)}`,
    })
  );
  return json(req, env, 200, { sent: true, to: claims.email });
}

/**
 * The organizer deletes their own poll, with all replies and collected emails.
 * Allowed to the holder of the poll's secret organizer token, or to the account that
 * created it. Any signed-in session may ask; the proof is the token or ownership.
 */
async function deletePoll(
  req: Request,
  env: Env,
  claims: IdTokenClaims,
  body: { pollId?: string; token?: string }
) {
  const pollId = String(body.pollId ?? "");
  const secret = String(body.token ?? "");
  if (!pollId) return json(req, env, 400, { error: "pollId required" });

  const token = await accessToken(env.FIREBASE_SERVICE_ACCOUNT);
  const poll = await getDoc(env.FIREBASE_PROJECT_ID, token, `polls/${pollId}`);
  if (!poll) return json(req, env, 404, { error: "poll not found" });
  const tokenOk = secret !== "" && (await sha256Hex(secret)) === poll.adminTokenHash;
  const ownerOk = poll.organizerUid === claims.sub;
  if (!tokenOk && !ownerOk) return json(req, env, 403, { error: "not the organizer" });

  await deletePollAndChildren(env.FIREBASE_PROJECT_ID, token, pollId);
  await env.STATE.delete(`invites-poll:${pollId}`);
  return json(req, env, 200, { deleted: true });
}

function room(env: Env, path: "ready" | "command" | "moderation" | "cleanup" | "purge", uid = "", cmd: unknown = null) {
  const stub = env.COORDINATION.get(env.COORDINATION.idFromName("meetspan-v1"));
  return stub.fetch("https://internal/" + path, { method: "POST", body: JSON.stringify({ uid, cmd }) });
}

async function coordinationStatus(req: Request, env: Env) {
  try {
    const check = await room(env, "ready");
    const sandbox = new URL(req.url).searchParams.get("sandbox") === "1";
    if (check.status === 204) return json(req, env, 200, { ready: true, push: pushReady(env, sandbox) });
  } catch {
    // An unavailable binding or failed SQLite initialization must not enable invitations.
    console.warn("Coordination unavailable");
  }
  return json(req, env, 503, { ready: false, push: false });
}

async function coordinationRequest(req: Request, env: Env, claims: IdTokenClaims, moderation: boolean) {
  if (!isGoogle(claims) && claims.firebase?.sign_in_provider !== "apple.com")
    return json(req, env, 403, { error: "login" });
  if (moderation && claims.sub !== env.MODERATOR_UID) return json(req, env, 403, { error: "denied" });

  // Bound memory even for streamed requests without a Content-Length.
  const reader = req.body?.getReader();
  if (!reader) return json(req, env, 400, { error: "invalid" });
  const decoder = new TextDecoder();
  let size = 0, raw = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 30000) {
      void reader.cancel().catch(() => {});
      return json(req, env, 413, { error: "invalid" });
    }
    raw += decoder.decode(value, { stream: true });
  }
  let cmd: unknown;
  try {
    cmd = JSON.parse(raw + decoder.decode());
  } catch {
    return json(req, env, 400, { error: "invalid" });
  }
  if (!cmd || typeof cmd !== "object" || Array.isArray(cmd)) return json(req, env, 400, { error: "invalid" });
  try {
    const result = await room(env, moderation ? "moderation" : "command", claims.sub, cmd);
    return new Response(result.body, {
      status: result.status,
      headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(req, env) },
    });
  } catch {
    console.warn("Coordination unavailable");
    return json(req, env, 503, { error: "unavailable" });
  }
}

/** Only the caller's own signed-in account can be deleted. */
async function deleteMyAccount(req: Request, env: Env, claims: IdTokenClaims, body: { pollIds?: unknown }) {
  const known = Array.isArray(body.pollIds) ? body.pollIds.filter((x): x is string => typeof x === "string") : [];
  const token = await accessToken(env.FIREBASE_SERVICE_ACCOUNT);
  try {
    const result = await deleteAccount(env.FIREBASE_PROJECT_ID, token, claims.sub, known,async()=>{
      if (!(await room(env,"purge",claims.sub)).ok) throw new Error("Private account cleanup failed");
    });
    await env.STATE.delete(`welcome:${claims.sub}`).catch(e => console.warn("Welcome cleanup failed", e));
    return json(req, env, 200, { deleted: true, ...result });
  } catch (e) {
    console.error("Incomplete account deletion", e);
    return json(req, env, 503, { deleted: false, complete: false, retryable: true });
  }
}

/** A browser error report (no sign-in; capped per day). */
async function report(req: Request, env: Env): Promise<Response> {
  const text = await req.text().catch(() => "");
  if (text.length > 8000) return json(req, env, 413, { error: "too large" });
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text);
  } catch {
    return json(req, env, 400, { error: "bad report" });
  }
  const r = cleanReport(body);
  if (!r) return json(req, env, 400, { error: "bad report" });
  const stored = await storeReport(env.STATE, r);
  return json(req, env, 200, { stored });
}

/** Email yesterday's (UTC) errors to the owner, if there were any. */
async function sendErrorDigest(env: Env): Promise<void> {
  if (!env.ALERT_EMAIL) return;
  const day = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const errors = await errorsForDay(env.STATE, day);
  if (!errors.length) return;
  const capped = Number((await env.STATE.get(`errtotal:${day}`)) ?? 0) >= MAX_REPORTS_PER_DAY;
  await sendMail(env, env.ALERT_EMAIL, digestEmail(day, errors, capped));
}

export default {
  async scheduled(_event: ScheduledEvent, env: Env): Promise<void> {
    // Independent jobs: one failing must not stop the other.
    await cleanupInactivePolls(env).catch((e) => console.error("cleanup failed", e));
    await sendErrorDigest(env).catch((e) => console.error("error digest failed", e));
    if (env.CLEANUP_ENABLED==="true") await room(env,"cleanup");
  },

  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    // For uptime monitors.
    if (path === "/health") return new Response("ok", { headers: { "content-type": "text/plain" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });
    if (req.method !== "POST") return json(req, env, 405, { error: "POST only" });
    const origin = req.headers.get("origin") ?? "";
    if (!env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).includes(origin)) {
      return json(req, env, 403, { error: "origin not allowed" });
    }
    // Error reports come before sign-in (the page may have crashed before it).
    if (path === "/report") return await report(req, env);
    if (path === "/coordination/status") return coordinationStatus(req, env);
    const claims = await authed(req, env);
    if (!claims) return json(req, env, 401, { error: "sign-in required" });

    try {
      if (path === "/coordination" || path === "/moderation")
        return await coordinationRequest(req, env, claims, path === "/moderation");
      const body = (await req.json().catch(() => ({}))) as Record<string, never>;
      if (path === "/welcome") return await welcome(req, env, claims, body);
      if (path === "/invite") return await invite(req, env, claims, body);
      if (path === "/manage-poll") {
        const access = await accessToken(env.FIREBASE_SERVICE_ACCOUNT);
        const status = await managePoll(env.FIREBASE_PROJECT_ID, access, claims.sub, body);
        return json(req, env, status, status === 200 ? { updated: true } : { error: "Could not update poll" });
      }
      if (path === "/delete-poll") return await deletePoll(req, env, claims, body);
      if (path === "/delete-account") return await deleteMyAccount(req, env, claims, body);
      if (path === "/organizer-link") return await organizerLink(req, env, claims, body);
      return json(req, env, 404, { error: "not found" });
    } catch (e) {
      console.error(e);
      return json(req, env, 500, { error: "could not send" });
    }
  },
};
