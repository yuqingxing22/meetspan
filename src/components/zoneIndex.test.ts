import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { allTzNames, tzInfo } from "../lib/slots";
import { indexedTzInfo } from "./zoneMenu";

describe("time zone picker index", () => {
  it.each(["2027-01-01T00:00Z", "2027-07-01T23:45Z"])("agrees with individual zone lookup at %s", iso => {
    const ref = DateTime.fromISO(iso);
    const minute = ref.toMillis() / 60000;
    for (const zone of allTzNames()) {
      expect(indexedTzInfo(zone, minute), zone).toEqual(tzInfo(zone, ref));
    }
  });

  it("handles both sides of a DST transition, legacy names and unsupported zones", () => {
    for (const iso of ["2026-11-01T05:59Z", "2026-11-01T06:00Z"]) {
      const ref = DateTime.fromISO(iso);
      for (const id of ["America/New_York", "Asia/Katmandu", "Pacific/Chatham", "Unknown/City"]) {
        expect(indexedTzInfo(id, ref.toMillis() / 60000)).toEqual(tzInfo(id, ref));
      }
    }
  });
});
