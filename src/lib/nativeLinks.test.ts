import { expect, it } from "vitest";
import { routeFromUrl } from "./native";

it("opens invitation and private-poll links without organizer credentials", () => {
  expect(routeFromUrl("meetspan://contacts?code=ABCD234567")).toBe("/contacts?code=ABCD234567");
  expect(routeFromUrl("meetspan://private/one-two")).toBe("/private/one-two");
  expect(routeFromUrl("https://meetspan.app/#/private/one-two")).toBe("/private/one-two");
});
