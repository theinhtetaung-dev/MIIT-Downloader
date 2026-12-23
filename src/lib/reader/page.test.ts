import { describe, expect, it } from "vitest";
import { computeFitScale, effectivePageRotation, parsePageInput, rotateClockwise } from "./page";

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

describe("rotation helpers", () => {
  it("rotates clockwise in 90-degree steps and wraps at 360", () => {
    expect(rotateClockwise(0)).toBe(90);
    expect(rotateClockwise(90)).toBe(180);
    expect(rotateClockwise(180)).toBe(270);
    expect(rotateClockwise(270)).toBe(0);
  });

  it("combines page metadata rotation with user rotation", () => {
    expect(effectivePageRotation(0, 90)).toBe(90);
    expect(effectivePageRotation(90, 270)).toBe(0);
    expect(effectivePageRotation(180, 270)).toBe(90);
  });
});

describe("computeFitScale", () => {
  it("fits wide pages to narrow containers and caps scale on large viewports", () => {
    expect(computeFitScale(960, 360)).toBeCloseTo(0.375);
    expect(computeFitScale(540, 360)).toBeCloseTo(0.6667, 3);
    expect(computeFitScale(595, 1200)).toBe(1.35);
  });

  it("falls back to 1 when dimensions are non-positive or invalid", () => {
    expect(computeFitScale(0, 360)).toBe(1);
    expect(computeFitScale(960, 0)).toBe(1);
    expect(computeFitScale(Number.NaN, 360)).toBe(1);
  });
});
