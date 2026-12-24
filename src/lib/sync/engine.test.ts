import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DownloadJob } from "@/types/models";

const { jobs, getResource, updateJob, deleteJob, updateResource } = vi.hoisted(() => ({
  jobs: [] as DownloadJob[],
  getResource: vi.fn(async (): Promise<{ fileSize?: number } | undefined> => undefined),
  updateJob: vi.fn(async (id: string, patch: Partial<DownloadJob>) => {
    const job = jobs.find((item) => item.id === id);
    if (job) {
      Object.assign(job, patch);
    }
  }),
  deleteJob: vi.fn(async (id: string) => {
    const index = jobs.findIndex((item) => item.id === id);
    if (index !== -1) {
      jobs.splice(index, 1);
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
    resources: { get: getResource, put: vi.fn(), toArray: vi.fn(async () => []), update: updateResource },
    downloadQueue: {
      where: vi.fn(() => ({
        anyOf: vi.fn(() => ({
          sortBy: vi.fn(async () =>
            jobs.filter((job) => ["pending", "failed", "downloading", "paused"].includes(job.status))
          ),
        })),
      })),
      get: vi.fn(async (id: string) => jobs.find((item) => item.id === id)),
      update: updateJob,
      delete: deleteJob,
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
    getResource.mockReset();
    getResource.mockResolvedValue(undefined);
    updateJob.mockClear();
    deleteJob.mockClear();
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

  it("pauses and resumes an individual job without blocking other queued jobs", async () => {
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
    let pausedFirst = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("/r1/") && !pausedFirst) {
          pausedFirst = true;
          await engine.pauseJob("j1");
        }
        return makePdfResponse(init?.signal);
      })
    );

    await engine.process();
    expect(jobs.find((job) => job.id === "j1")?.status).toBe("paused");
    expect(jobs.find((job) => job.id === "j2")?.status).toBe("completed");

    await engine.resumeJob("j1");
    await vi.waitFor(() => {
      expect(jobs.find((job) => job.id === "j1")?.status).toBe("completed");
    });
  });

  it("cancels an active downloading job and continues remaining downloads", async () => {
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
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("/r1/")) {
          await engine.cancelJob("j1");
        }
        return makePdfResponse(init?.signal);
      })
    );

    await engine.process();
    expect(jobs.find((job) => job.id === "j1")).toBeUndefined();
    expect(jobs.find((job) => job.id === "j2")?.status).toBe("completed");
    expect(engine.getState().failed).toBe(0);
  });

  it("uses resource fileSize to emit live progress when content-length is missing", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj");
    const firstChunk = pdfBytes.slice(0, 14);
    const secondChunk = pdfBytes.slice(14);
    getResource.mockResolvedValue({ fileSize: pdfBytes.byteLength });
    jobs.push({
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
    });

    const engine = new SyncEngine();
    const seenProgress: number[] = [];
    const unsub = engine.subscribe((state) => {
      if (state.currentJobId === "j1" && state.downloadedBytes > 0) {
        seenProgress.push(state.currentProgress);
      }
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(firstChunk);
            controller.enqueue(secondChunk);
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "application/pdf" },
        });
      })
    );

    await engine.process();
    unsub();

    expect(seenProgress[0]).toBeGreaterThan(0);
    expect(seenProgress[0]).toBeLessThan(100);
    expect(jobs[0]?.status).toBe("completed");
  });

  it("emits download speed and slowConnection during slow streaming and clears them on completion", async () => {
    vi.useFakeTimers();
    try {
      const header = new TextEncoder().encode("%PDF-1.4\n");
      const pad = new Uint8Array(45 * 1024);
      const totalSize = header.byteLength + pad.byteLength;
      jobs.push({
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
      });

      const engine = new SyncEngine();
      const observed: SyncState[] = [];
      const unsub = engine.subscribe((state) => observed.push(state));

      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(header);
              setTimeout(() => {
                controller.enqueue(pad);
                controller.close();
              }, 1000);
            },
          });
          return new Response(stream, {
            status: 200,
            headers: { "content-type": "application/pdf", "content-length": String(totalSize) },
          });
        })
      );

      const running = engine.process();
      await vi.advanceTimersByTimeAsync(1100);
      await running;
      unsub();

      const speedStates = observed.filter((state) => state.speedBytesPerSec !== undefined);
      expect(speedStates.length).toBeGreaterThan(0);
      expect(speedStates.some((state) => state.slowConnection)).toBe(true);
      expect(engine.getState().speedBytesPerSec).toBeUndefined();
      expect(engine.getState().slowConnection).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
