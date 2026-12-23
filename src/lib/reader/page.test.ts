import { describe, expect, it } from "vitest";
import { parsePageInput } from "./page";

describe("parsePageInput", () => {
  it("parses and clamps page numbers within valid bounds", () => {
    expect(parsePageInput("5", 1, 12)).toBe(5);
    expect(parsePageInput("0", 3, 12)).toBe(1);
    expect(parsePageInput("-4", 3, 12)).toBe(1);
    expect(parsePageInput("99", 3, 12)).toBe(12);
  });

  it("keeps the current page when input is empty or invalid", () => {
    expect(parsePageInput("", 4, 12)).toBe(4);
    expect(parsePageInput("abc", 4, 12)).toBe(4);
    expect(parsePageInput("5", 1, 0)).toBe(1);
  });
});
