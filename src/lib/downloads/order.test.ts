import { describe, expect, it } from "vitest";
import type { DownloadJob, Resource } from "@/types/models";
import { orderDownloadJobs } from "./order";

function makeJob(overrides: Partial<DownloadJob> & Pick<DownloadJob, "id" | "createdAt">): DownloadJob {
  return {
    resourceId: `res-${overrides.id}`,
    courseId: "course-1",
    title: `Lecture ${overrides.id}`,
    status: "pending",
    progress: 0,
    attempts: 0,
    downloadedBytes: 0,
    updatedAt: overrides.createdAt,
    ...overrides,
  };
}

function makeResource(id: string, downloadedAt?: number): Resource {
  return {
    id,
    courseId: "course-1",
    sectionId: "sec-1",
    title: id,
    resourceUrl: `https://lms.example.com/${id}`,
    status: "completed",
    downloadedAt,
    availableRemotely: true,
  };
}

describe("orderDownloadJobs", () => {
  it("pins the currently downloading job at the top followed by queued jobs first-to-last", () => {
    const jobs = [
      makeJob({ id: "3", createdAt: 300, status: "pending" }),
      makeJob({ id: "1", createdAt: 100, status: "paused" }),
      makeJob({ id: "2", createdAt: 200, status: "downloading" }),
    ];

    const { active, completed } = orderDownloadJobs(jobs, new Map(), "2");

    expect(active.map((job) => job.id)).toEqual(["2", "1", "3"]);
    expect(completed).toEqual([]);
  });

  it("places the most recently downloaded item at the top of the completed section", () => {
    const jobs = [
      makeJob({ id: "1", resourceId: "r1", createdAt: 100, updatedAt: 400, status: "completed" }),
      makeJob({ id: "2", resourceId: "r2", createdAt: 200, updatedAt: 300, status: "completed" }),
      makeJob({ id: "3", resourceId: "r3", createdAt: 300, updatedAt: 250, status: "completed" }),
    ];
    const resources = new Map<string, Resource>([
      ["r1", makeResource("r1", 500)],
      ["r2", makeResource("r2", 800)],
      ["r3", makeResource("r3", 650)],
    ]);

    const { active, completed } = orderDownloadJobs(jobs, resources);

    expect(active).toEqual([]);
    expect(completed.map((job) => job.id)).toEqual(["2", "3", "1"]);
  });
});
