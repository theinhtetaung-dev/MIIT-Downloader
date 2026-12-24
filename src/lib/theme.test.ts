import { describe, expect, it } from "vitest";
import { resolveTheme, THEME_COLORS, THEME_INIT_SCRIPT, THEME_STORAGE_KEY } from "./theme";

describe("resolveTheme", () => {
  it("uses explicit stored preference over system preference", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("falls back to system preference when stored value is missing or invalid", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(undefined, false)).toBe("light");
    expect(resolveTheme("sepia", true)).toBe("dark");
  });

  it("keeps init script aligned with storage key and theme colors", () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY);
    expect(THEME_INIT_SCRIPT).toContain(THEME_COLORS.dark);
    expect(THEME_INIT_SCRIPT).toContain(THEME_COLORS.light);
  });
});
