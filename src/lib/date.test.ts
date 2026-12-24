import { describe, expect, it } from "vitest";
import { formatDateTime } from "./date";

describe("formatDateTime", () => {
  it("formats timestamps in day-month-year 12-hour AM/PM format", () => {
    expect(formatDateTime(new Date(2026, 11, 24, 10, 40).getTime())).toBe("24 Dec 2026, 10:40 AM");
    expect(formatDateTime(new Date(2026, 0, 5, 13, 5).getTime())).toBe("05 Jan 2026, 1:05 PM");
  });

  it("handles midnight and noon in 12-hour AM/PM format", () => {
    expect(formatDateTime(new Date(2026, 5, 1, 0, 5).getTime())).toBe("01 Jun 2026, 12:05 AM");
    expect(formatDateTime(new Date(2026, 5, 1, 12, 0).getTime())).toBe("01 Jun 2026, 12:00 PM");
  });

  it("returns an empty string for non-finite values", () => {
    expect(formatDateTime(Number.NaN)).toBe("");
    expect(formatDateTime(Number.POSITIVE_INFINITY)).toBe("");
  });
});
