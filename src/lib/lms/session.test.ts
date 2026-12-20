import { describe, expect, it } from "vitest";
import { createSession, getSession } from "./session";

describe("stateless LMS session", () => {
  it("round-trips without a server-side store", () => {
    const token = createSession("https://lms.example.edu", "MoodleSession=random-value");
    expect(getSession(token)?.baseUrl).toBe("https://lms.example.edu");
  });
  it("rejects modified session data", () => {
    const token = createSession("https://lms.example.edu", "MoodleSession=random-value");
    const [iv, encrypted, tag] = token.split(".");
    const replacement = encrypted[0] === "A" ? "B" : "A";
    expect(getSession(`${iv}.${replacement}${encrypted.slice(1)}.${tag}`)).toBeUndefined();
  });
});
