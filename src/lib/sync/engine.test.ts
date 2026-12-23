import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadJob } from "@/types/models";

const { jobs, updateJob, updateResource } = vi.hoisted(() => ({
  jobs: [] as DownloadJob[],
  updateJob: vi.fn(async (id: string, patch: Partial<DownloadJob>) => {
    const job = jobs.find((item) => item.id === id);
    if (job) {
      Object.assign(job, patch);
    }
  }),
  updateResource: vi.fn(async () => 1),
}));

vi.mock("@/lib/db/schema", () => ({
  db: {
    courses: {
      bulkPut: vi.fn(),
      get: vi.fn(async () => ({ id: "c1", code: "CS101", name: "Course 1", remoteUrl: "/" })),
      update: vi.fn(),
    },
    sections: { put: vi.fn() },
    resources: { get: vi.fn(), put: vi.fn(), toArray: vi.fn(async () => []), update: updateResource },
    downloadQueue: {
      where: vi.fn(() => ({
        anyOf: vi.fn(() => ({
          sortBy: vi.fn(async () =>
            jobs.filter((job) => ["pending", "failed", "downloading", "paused"].includes(job.status))
          ),
        })),
      })),
      update: updateJob,
    },
    transaction: vi.fn(async (_mode: string, _a: unknown, _b: unknown, fn: () => Promise<void>) => fn()),
  },
}));

vi.mock("@/lib/storage/opfs", () => ({
  writePdf: vi.fn(async () => undefined),
}));

import { SyncEngine, type SyncState } from "./engine";

function makePdfResponse(signal?: AbortSignal | null): Promise<Response> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  const bytes = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj");
  return Promise.resolve(
    new Response(bytes, {
      status: 200,
      headers: { "content-type": "application/pdf", "content-length": String(bytes.byteLength) },
    })
  );
}

describe("SyncEngine shared controls", () => {
  beforeEach(() => {
    jobs.length = 0;
    updateJob.mockClear();
    updateResource.mockClear();
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("notifies multiple subscribers and allows cancelling from paused state", async () => {
    jobs.push(
      {
        id: "j1",
        resourceId: "r1",
        courseId: "c1",
        title: "Lecture 1",
        status: "pending",
        progress: 0,
        attempts: 0,
        downloadedBytes: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "j2",
        resourceId: "r2",
        courseId: "c1",
        title: "Lecture 2",
        status: "pending",
        progress: 0,
        attempts: 0,
        downloadedBytes: 0,
        createdAt: 2,
        updatedAt: 2,
      }
    );

    const engine = new SyncEngine();
    const seenA: SyncState[] = [];
    const seenB: SyncState[] = [];
    const unsubA = engine.subscribe((state) => seenA.push(state));
    const unsubB = engine.subscribe((state) => seenB.push(state));

    let fetchCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        fetchCount++;
        if (fetchCount === 1) {
          engine.pause();
        }
        return makePdfResponse(init?.signal);
      })
    );

    await engine.process();

    expect(engine.getState().running).toBe(true);
    expect(engine.getState().paused).toBe(true);
    expect(engine.getState().phase).toBe("paused");
    expect(seenA.at(-1)?.phase).toBe("paused");
    expect(seenB.at(-1)?.phase).toBe("paused");

    engine.cancel();
    expect(engine.getState().running).toBe(false);
    expect(engine.getState().paused).toBe(false);
    expect(engine.getState().phase).toBe("complete");
    expect(seenB.at(-1)?.phase).toBe("complete");

    unsubA();
    unsubB();
  });

  it("resumes paused jobs and completes remaining downloads", async () => {
    jobs.push(
      {
        id: "j1",
        resourceId: "r1",
        courseId: "c1",
        title: "Lecture 1",
        status: "pending",
        progress: 0,
        attempts: 0,
        downloadedBytes: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "j2",
        resourceId: "r2",
        courseId: "c1",
        title: "Lecture 2",
        status: "pending",
        progress: 0,
        attempts: 0,
        downloadedBytes: 0,
        createdAt: 2,
        updatedAt: 2,
      }
    );

    const engine = new SyncEngine();
    let pauseNext = true;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        if (pauseNext) {
          pauseNext = false;
          engine.pause();
        }
        return makePdfResponse(init?.signal);
      })
    );

    await engine.process();
    expect(engine.getState().paused).toBe(true);

    engine.resume();
    await vi.waitFor(() => {
      expect(engine.getState().running).toBe(false);
      expect(engine.getState().phase).toBe("complete");
    });

    expect(jobs.every((job) => job.status === "completed")).toBe(true);
  });
});
