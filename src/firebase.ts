import { clearAccountStorage, migrateLegacyStorage, selectAccount } from "./lib/accountStorage";
import { claimCopies, forgetCopies } from "./lib/offlineCopy";
import { initializeApp } from "firebase/app";
import {
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  onIdTokenChanged,
  signInAnonymously,
  signInWithCredential,
  signInWithPopup,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithPopup,
  revokeAccessToken,
  signOut,
  updateProfile,
  GoogleAuthProvider,
  OAuthProvider,
  type Auth,
  type AuthCredential,
  type User,
} from "firebase/auth";
import { deleteAccountOnServer, sendWelcomeEmail } from "./lib/mailer";
import { isNative, nativeAppleSignIn, nativeGoogleSignIn } from "./lib/native";

// The Firebase *web* config is public by design — it only identifies your
// project. Real security is enforced by Firestore rules + Anonymous Auth
// (see README.md). Values come from Vite env vars (.env locally, repo
// Variables in CI).
//
// Be forgiving about how the env values were entered: a common mistake when
// setting the GitHub Actions *Variables* is to paste the whole `NAME=value`
// line (or leave a trailing newline) into the value box. That would ship an
// apiKey like "VITE_FIREBASE_API_KEY=AIza…" and Firebase rejects it with
// `auth/api-key-not-valid`. Strip any accidental `VITE_…=` prefix and
// surrounding whitespace so the app works regardless.
const clean = (v: string | undefined): string =>
  (v ?? "").replace(/^\s*VITE_[A-Z0-9_]*=\s*/, "").trim();

const firebaseConfig = {
  apiKey: clean(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: clean(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: clean(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: clean(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: clean(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: clean(import.meta.env.VITE_FIREBASE_APP_ID),
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId
);

let authInstance: Auth | undefined;
let connecting: Promise<string | null> | undefined;

/**
 * Resolves to the signed-in anonymous uid, or null if sign-in failed (usually
 * because Anonymous Auth isn't enabled in the Firebase console). Firestore
 * rules require an authenticated user, so callers must await this before
 * reading/writing.
 */
export let authReady: Promise<string | null> = Promise.resolve(null);

if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  // In the iPhone / iPad app getAuth() would wait forever for the browser-only
  // popup helper; ask for plain on-device persistence instead.
  authInstance = isNative ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
  // Register before page subscriptions so their first render reads the right account.
  let initial = true;
  onIdTokenChanged(authInstance, (user) => {
    if (initial) migrateLegacyStorage(user?.uid ?? null);
    initial = false;
    selectAccount(user?.uid ?? null, user?.isAnonymous);
    if (user) claimCopies(user.uid);
  });
  void connect();
}

/** Retry the initial connection in place so an offline draft survives. */
export function connect(): Promise<string | null> {
  if (!authInstance) return Promise.resolve(null);
  if (connecting) return connecting;
  const auth = authInstance;
  connecting = auth.authStateReady()
    .then(async () => auth.currentUser?.uid ?? (await signInAnonymously(auth)).user.uid)
    .catch((e) => {
      console.error("Could not connect to MeetSpan", e);
      return null;
    })
    .finally(() => { connecting = undefined; });
  authReady = connecting;
  return authReady;
}

/** The current anonymous uid, or null if not signed in yet. */
export function currentUid(): string | null {
  return authInstance?.currentUser?.uid ?? null;
}

/** A fresh Firebase ID token for the current user (sent to the mailer), or null. */
export async function getIdToken(forceRefresh = false): Promise<string | null> {
  return (await authInstance?.currentUser?.getIdToken(forceRefresh)) ?? null;
}

/** Subscribe to auth changes. Fires with the uid (or null when signed out). */
export function subscribeAuth(cb: (uid: string | null) => void): () => void {
  if (!authInstance) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(authInstance, (u) => cb(u?.uid ?? null));
}

/** Current Firebase user (anonymous or Google), or null. */
export function currentUser(): User | null {
  return authInstance?.currentUser ?? null;
}

/** Subscribe to the full user object (to show name / photo / anonymous state). */
export function subscribeUser(cb: (u: User | null) => void): () => void {
  if (!authInstance) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(authInstance, cb);
}

/**
 * Like subscribeUser, but also fires when the same user changes in place, e.g.
 * an anonymous visitor linking Google (the uid stays, so onAuthStateChanged
 * stays silent). The user object is mutated, not replaced.
 */
export function subscribeUserChanges(cb: (u: User | null) => void): () => void {
  if (!authInstance) {
    cb(null);
    return () => {};
  }
  return onIdTokenChanged(authInstance, cb);
}

/**
 * Optional Google sign-in. If the visitor is currently anonymous, the Google
 * account is *linked* to the same uid, so polls they already created stay
 * theirs. If that Google account was already used before (on another device),
 * switch to it instead, which brings back that account's polls.
 */
export async function signInWithGoogle(): Promise<void> {
  if (!authInstance) throw new Error("Firebase is not configured.");
  if (isNative) {
    // The app can't open a popup: Google's own sheet returns an ID token instead.
    const { idToken } = await nativeGoogleSignIn();
    await adopt(GoogleAuthProvider.credential(idToken), (e) => GoogleAuthProvider.credentialFromError(e as never));
    return;
  }
  await popupSignIn(new GoogleAuthProvider(), (e) => GoogleAuthProvider.credentialFromError(e as never));
}

function appleProvider(): OAuthProvider {
  const provider = new OAuthProvider("apple.com");
  provider.addScope("email");
  provider.addScope("name");
  return provider;
}

/**
 * Sign in with Apple, with the same linking rule as Google: an anonymous
 * visitor keeps their uid (and polls) unless that Apple ID already has a
 * MeetSpan account, in which case they switch to it.
 */
export async function signInWithApple(): Promise<void> {
  if (!authInstance) throw new Error("Firebase is not configured.");
  if (!isNative) {
    await popupSignIn(appleProvider(), (e) => OAuthProvider.credentialFromError(e as never));
    return;
  }
  const { rawNonce, hashedNonce } = await newNonce();
  const { idToken, givenName } = await nativeAppleSignIn(hashedNonce);
  await adopt(
    new OAuthProvider("apple.com").credential({ idToken, rawNonce }),
    (e) => OAuthProvider.credentialFromError(e as never),
    givenName
  );
}

/** A one-time value Apple signs into its token, so the token can't be replayed. */
async function newNonce(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawNonce));
  const hashedNonce = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return { rawNonce, hashedNonce };
}

type FromError = (e: unknown) => AuthCredential | null;

/** Popup sign-in on the website: link the anonymous session, or switch to the existing account. */
async function popupSignIn(provider: GoogleAuthProvider | OAuthProvider, fromError: FromError): Promise<void> {
  const auth = authInstance!;
  const user = auth.currentUser;
  if (user?.isAnonymous) {
    try {
      await linkWithPopup(user, provider);
    } catch (e) {
      const cred = fromError(e);
      if ((e as { code?: string }).code !== "auth/credential-already-in-use" || !cred) throw e;
      await signInWithCredential(auth, cred);
    }
  } else {
    await signInWithPopup(auth, provider);
  }
  void sendWelcomeEmail();
}

/** The same rule for a credential that came from a native sign-in sheet. */
async function adopt(credential: AuthCredential, fromError: FromError, givenName?: string): Promise<void> {
  const auth = authInstance!;
  const user = auth.currentUser;
  if (user?.isAnonymous) {
    try {
      await linkWithCredential(user, credential);
    } catch (e) {
      if ((e as { code?: string }).code !== "auth/credential-already-in-use") throw e;
      // The failed attempt used up the original token; the error carries a fresh one.
      await signInWithCredential(auth, fromError(e) ?? credential);
    }
  } else {
    await signInWithCredential(auth, credential);
  }
  // Apple sends the name only on the very first sign-in, and not inside the token.
  if (givenName && auth.currentUser && !auth.currentUser.displayName) {
    await updateProfile(auth.currentUser, { displayName: givenName }).catch(() => {});
  }
  void sendWelcomeEmail();
}

/** "google.com", "apple.com", or "" for an anonymous visitor. */
export function signInProvider(user: User | null): string {
  if (!user || user.isAnonymous) return "";
  return user.providerData[0]?.providerId ?? "";
}

/**
 * Delete the signed-in account for good, with everything tied to it, then
 * carry on as a fresh anonymous visitor. `knownPollIds`: polls this device
 * remembers answering.
 */
export async function deleteMyAccount(knownPollIds: string[]): Promise<void> {
  const auth = authInstance;
  const user = auth?.currentUser;
  if (!auth || !user || user.isAnonymous) throw new Error("Not signed in.");
  // Apple asks apps to hand its sign-in back when an account is deleted. It
  // needs a fresh confirmation from the person; if they skip it, deletion still goes ahead.
  if (signInProvider(user) === "apple.com") await revokeApple(auth, user).catch(() => {});
  if (currentUid() !== user.uid) throw new Error("Session changed");
  await deleteAccountOnServer(knownPollIds);
  if (isNative) await import("./lib/release").then(m=>m.device.disablePush()).catch(()=>{});
  forgetCopies(user.uid);
  clearAccountStorage(user.uid);
  if (currentUid() !== user.uid) return;
  await signOut(auth);
  await connect();
}

async function revokeApple(auth: Auth, user: User): Promise<void> {
  if (isNative) {
    const { hashedNonce } = await newNonce();
    const { authorizationCode } = await nativeAppleSignIn(hashedNonce);
    if (authorizationCode) await revokeAccessToken(auth, authorizationCode);
    return;
  }
  const result = await reauthenticateWithPopup(user, appleProvider());
  const token = OAuthProvider.credentialFromResult(result)?.accessToken;
  if (token) await revokeAccessToken(auth, token);
}

/** Sign out, then drop back to a fresh anonymous session so the app keeps working. */
export async function signOutToAnonymous(): Promise<void> {
  if (!authInstance) return;
  const uid=currentUid();
  if (isNative && uid) await import("./lib/coordinationApi").then(m=>m.changePush(uid,false)).catch(()=>{});
  if (uid!==currentUid()) return;
  await signOut(authInstance);
  if (uid) forgetCopies(uid);
  await connect();
}
