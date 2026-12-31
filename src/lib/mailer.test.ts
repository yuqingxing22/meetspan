import { afterEach, expect, it, vi } from "vitest";

vi.mock("../firebase", () => ({ getIdToken: async () => "local-test" }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("requires explicit completion even from an older server returning HTTP 200", async () => {
  vi.stubEnv("VITE_MAILER_URL", "https://mailer.invalid");
  const send = vi.fn()
    .mockResolvedValueOnce(Response.json({ deleted: true, complete: false }))
    .mockResolvedValueOnce(Response.json({ complete: false }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ deleted: true, complete: true }));
  vi.stubGlobal("fetch", send);
  const { deleteAccountOnServer } = await import("./mailer");
  await expect(deleteAccountOnServer([])).rejects.toThrow("incomplete");
  await expect(deleteAccountOnServer([])).rejects.toThrow("incomplete");
  await expect(deleteAccountOnServer([])).resolves.toBeUndefined();
});
