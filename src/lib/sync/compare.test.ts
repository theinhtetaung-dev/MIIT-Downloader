import { describe, expect, it } from "vitest";
import { compareResource } from "./compare";
import type { Resource } from "@/types/models";
const base: Resource = { id: "1", courseId: "c", sectionId: "s", title: "One", resourceUrl: "/r/1", status: "completed", downloadedAt: 1, availableRemotely: true, etag: "old" };
describe("resource comparison", () => {
  it("detects new, unchanged, and changed resources", () => {
    expect(compareResource(base)).toBe("new");
    expect(compareResource(base, base)).toBe("unchanged");
    expect(compareResource({ ...base, etag: "new" }, base)).toBe("updated");
  });
});
