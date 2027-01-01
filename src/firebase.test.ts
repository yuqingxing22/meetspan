import { afterEach, expect, it, vi } from "vitest";

// Resetting the auth module between web tests must not re-register iOS plugins.
vi.mock("./lib/native", () => ({ isNative: false }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.doUnmock("firebase/app");
  vi.doUnmock("firebase/auth");
});

async function start() {
  vi.stubEnv("VITE_FIREBASE_API_KEY", "test");
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "demo-meetspan");
  let ready!: () => void;
  const restored = new Promise<void>(resolve => { ready = resolve; });
  const auth = {
    currentUser: null as { uid: string } | null,
    authStateReady: vi.fn(() => restored),
  };
  const signIn = vi.fn(async () => ({ user: { uid: "new-guest" } }));
  vi.doMock("firebase/app", () => ({ initializeApp: () => ({}) }));
  vi.doMock("firebase/auth", () => ({
    getAuth: () => auth, onIdTokenChanged: vi.fn(), signInAnonymously: signIn,
  }));
  const client = await import("./firebase");
  return { auth, ready, signIn, client };
}

it.each(["existing-member", "existing-guest"])("waits for %s before choosing anonymous sign-in", async uid => {
  const { client, auth, ready, signIn } = await start();
  const retry = client.connect();
  expect(retry).toBe(client.authReady);
  auth.currentUser = { uid };
  ready();
  expect(await retry).toBe(uid);
  expect(signIn).not.toHaveBeenCalled();
  expect(auth.authStateReady).toHaveBeenCalledTimes(1);
});

it("starts only one new anonymous session for overlapping connection attempts", async () => {
  const { client, ready, signIn } = await start();
  const pending = Promise.all([client.authReady, client.connect(), client.connect()]);
  expect(signIn).not.toHaveBeenCalled();
  ready();
  expect(await pending).toEqual(["new-guest", "new-guest", "new-guest"]);
  expect(signIn).toHaveBeenCalledTimes(1);
});
