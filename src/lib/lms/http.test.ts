import { describe, expect, it } from "vitest";
import { mergeCookies } from "./http";

describe("Moodle cookie handling", () => {
  it("keeps existing cookies and replaces rotated session values", () => {
    const response = new Response(null, { headers: { "set-cookie": "MoodleSession=new-session; Path=/; HttpOnly" } });
    expect(mergeCookies("MoodleSession=old-session; other=value", response)).toBe("MoodleSession=new-session; other=value");
  });
});
