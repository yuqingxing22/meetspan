import { describe, it, expect } from "vitest";
import { compareVersions, evaluate, type Policy } from "./release";
const p: Policy = {
  version: "1.10",
  minimumForInvites: "1.1",
  published: true,
  appId: "123456789",
  storefronts: ["USA"],
  zh: "",
  en: "",
};
const info = { country: "USA", channel: "store" as const };
describe("iOS release checks", () => {
  it("compares the numeric parts, including trailing zeros", () => {
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.10", "1.9")).toBeGreaterThan(0);
  });
  it("only suggests a published, newer version in the right storefront", () => {
    expect(evaluate({ ...p, published: false }, "1.0", info)).toBeNull();
    expect(evaluate(p, "1.0", { ...info, channel: "testflight" })).toBeNull();
    expect(evaluate(p, "1.0", { ...info, country: "CHN" })).toBeNull();
    expect(evaluate(p, "1.10", info)).toBeNull();
    expect(evaluate(p, "1.9", info)?.restricted).toBe(false);
    expect(evaluate(p, "1.0", info)?.restricted).toBe(true);
    expect(() => evaluate({ ...p, appId: "https://example.com" }, "1.0", info)).toThrow();
    expect(() => evaluate({ ...p, version: "9.x" }, "1.0", info)).toThrow();
  });
});
