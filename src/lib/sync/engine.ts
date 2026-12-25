"use client";
import { db } from "@/lib/db/schema";
import { DownloadSpeedTracker } from "../network";
import { writePdf } from "@/lib/storage/opfs";
import { isPdfResource, resolveDownloadMetadata, safeFilename } from "../lms/file";
import { compareResource } from "./compare";
import type { Course, DownloadJob, Resource, Section } from "@/types/models";

export type SyncPhase = "idle" | "discovering" | "comparing" | "downloading" | "paused" | "complete";
export interface SyncState {
  running: boolean; paused: boolean; phase: SyncPhase; completed: number; total: number;
  current?: string; currentJobId?: string; currentCourse?: string; currentProgress: number; downloadedBytes: number;
  totalBytes?: number; failed: number; skipped: number; queued: number; courseId?: string;
  speedBytesPerSec?: number; slowConnection?: boolean;
}
export type SyncListener = (state: SyncState) => void;
const delays = [0, 2000, 5000, 15000];

const initialState: SyncState = {
  running: false,
  paused: false,
  phase: "idle",
  completed: 0,
  total: 0,
  currentProgress: 0,
  downloadedBytes: 0,
  failed: 0,
  skipped: 0,
  queued: 0,
};

export class SyncEngine {
  private paused = false;
  private cancelled = false;
  private processing = false;
  private needsAnotherPass = false;
  private controller?: AbortController;
  private activeCourseId?: string;
  private currentJobId?: string;
  private pausedJobIds = new Set<string>();
  private cancelledJobIds = new Set<string>();
  private listeners = new Set<SyncListener>();
  private state: SyncState = { ...initialState };

  constructor(listener?: SyncListener) {
    if (listener) {
      this.listeners.add(listener);
    }
  }

  getState(): SyncState {
    return this.state;
  }

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(change: Partial<SyncState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  pause() {
    if (!this.state.running || this.state.paused) {
      return;
    }
    this.paused = true;
    if (this.processing) {
      this.controller?.abort();
    }
  }

  resume() {
    if (!this.state.running || !this.state.paused) {
      return;
    }
    this.paused = false;
    this.cancelled = false;
    this.pausedJobIds.clear();
    void this.process(this.activeCourseId);
  }

  async pauseJob(jobId: string) {
    this.cancelledJobIds.delete(jobId);
    this.pausedJobIds.add(jobId);
    await db.downloadQueue.update(jobId, {
      status: "paused",
      errorMessage: undefined,
      updatedAt: Date.now(),
    });
    if (this.currentJobId === jobId) {
      this.controller?.abort();
    }
  }

  async resumeJob(jobId: string) {
    this.pausedJobIds.delete(jobId);
    this.cancelledJobIds.delete(jobId);
    this.paused = false;
    this.cancelled = false;
    await db.downloadQueue.update(jobId, {
      status: "pending",
      errorMessage: undefined,
      updatedAt: Date.now(),
    });
    if (this.processing) {
      this.needsAnotherPass = true;
      return;
    }
    void this.process(this.activeCourseId);
  }

  async cancelJob(jobId: string) {
    this.pausedJobIds.delete(jobId);
    this.cancelledJobIds.add(jobId);
    await db.downloadQueue.delete?.(jobId);
    if (this.currentJobId === jobId) {
      this.controller?.abort();
      return;
    }
    if (this.state.paused && !this.processing) {
      const remaining = await db.downloadQueue
        .where("status")
        .anyOf("pending", "failed", "downloading", "paused")
        .sortBy("createdAt");
      if (!remaining.length) {
        this.paused = false;
        this.emit({
          running: false,
          paused: false,
          phase: "complete",
          current: "Sync cancelled.",
          currentJobId: undefined,
          currentCourse: undefined,
          speedBytesPerSec: undefined,
          slowConnection: false,
        });
      }
    }
  }

  cancel() {
    if (!this.state.running) {
      return;
    }
    this.cancelled = true;
    this.paused = false;
    this.controller?.abort();
    if (!this.processing) {
      this.emit({
        running: false,
        paused: false,
        phase: "complete",
        current: "Sync cancelled.",
        currentCourse: undefined,
        speedBytesPerSec: undefined,
        slowConnection: false,
      });
    }
  }

  async discover(courses: Course[]): Promise<boolean> {
    this.paused = false;
    this.cancelled = false;
    this.pausedJobIds.clear();
    this.cancelledJobIds.clear();
    this.emit({
      running: true,
      paused: false,
      phase: "discovering",
      completed: 0,
      total: courses.length,
      failed: 0,
      skipped: 0,
      queued: 0,
      currentProgress: 0,
      downloadedBytes: 0,
      current: undefined,
    });
    try {
      await db.courses.bulkPut(courses);
      const remoteIds = new Set<string>();
      let checked = 0;
      let skipped = 0;
      let queued = 0;
      for (const course of courses) {
        if (this.cancelled) {
          this.emit({
            running: false,
            paused: false,
            phase: "complete",
            current: "Sync cancelled.",
            currentCourse: undefined,
          });
          return false;
        }
        this.emit({
          phase: "discovering",
          currentCourse: course.name,
          current: "Finding all course files...",
          completed: checked,
          total: courses.length,
        });
        const controller = new AbortController();
        this.controller = controller;
        const response = await fetch(`/api/lms/courses/${course.id}/resources`, {
          signal: controller.signal,
        });
        if (response.status === 401) {
          throw new Error("Your LMS session has expired. Please log in again.");
        }
        if (!response.ok) {
          throw new Error(`Could not load ${course.name}.`);
        }
        const data = await response.json() as {
          sections: {
            name: string;
            resources: Pick<
              Resource,
              "id" | "title" | "resourceUrl" | "directFileUrl" | "filename" | "mimeType" | "fileSize" | "etag" | "lastModified"
            >[];
          }[];
        };
        this.emit({ phase: "comparing", current: "Comparing remote and offline files..." });
        for (const [order, item] of data.sections.entries()) {
          const section: Section = { id: `${course.id}:${order}`, courseId: course.id, name: item.name, order };
          await db.sections.put(section);
          for (const found of item.resources) {
            remoteIds.add(found.id);
            const existing = await db.resources.get(found.id);
            const resource: Resource = {
              ...existing,
              ...found,
              courseId: course.id,
              sectionId: section.id,
              status: existing?.status ?? "pending",
              availableRemotely: true,
            };
            await db.resources.put(resource);
            if (["new", "updated", "unknown"].includes(compareResource(resource, existing))) {
              if (await this.enqueue(resource)) {
                queued++;
              } else {
                skipped++;
              }
            } else {
              skipped++;
            }
            this.emit({ skipped, queued });
          }
        }
        await db.courses.update(course.id, { lastSyncedAt: Date.now() });
        checked++;
        this.emit({ completed: checked });
      }
      if (this.cancelled) {
        this.emit({
          running: false,
          paused: false,
          phase: "complete",
          current: "Sync cancelled.",
          currentCourse: undefined,
        });
        return false;
      }
      const locals = await db.resources.toArray();
      const syncedCourseIds = new Set(courses.map((course) => course.id));
      await Promise.all(
        locals
          .filter((item) => syncedCourseIds.has(item.courseId) && !remoteIds.has(item.id))
          .map((item) => db.resources.update(item.id, { availableRemotely: false }))
      );
      return true;
    } catch (error) {
      if (this.cancelled && isAbortError(error)) {
        this.emit({
          running: false,
          paused: false,
          phase: "complete",
          current: "Sync cancelled.",
          currentCourse: undefined,
        });
        return false;
      }
      const message = error instanceof Error ? error.message : "Sync could not be completed.";
      this.emit({
        running: false,
        paused: false,
        phase: "complete",
        current: message,
        failed: this.state.failed + 1,
      });
      throw error;
    } finally {
      this.controller = undefined;
    }
  }

  private async enqueue(resource: Resource) {
    const existing = await db.downloadQueue.where("resourceId").equals(resource.id).first();
    if (existing && existing.status !== "failed") return false;
    if (existing) {
      await db.downloadQueue.update(existing.id, { status: "pending", progress: 0, errorMessage: undefined, updatedAt: Date.now() });
      return true;
    }
    const now = Date.now();
    const job: DownloadJob = { id: crypto.randomUUID(), resourceId: resource.id, courseId: resource.courseId, title: resource.title, status: "pending", progress: 0, attempts: 0, downloadedBytes: 0, createdAt: now, updatedAt: now };
    await db.downloadQueue.put(job);
    return true;
  }

  async process(courseId?: string) {
    if (this.processing) {
      return;
    }
    this.activeCourseId = courseId;
    if (this.cancelled) {
      this.emit({
        running: false,
        paused: false,
        phase: "complete",
        current: "Sync cancelled.",
        currentCourse: undefined,
        speedBytesPerSec: undefined,
        slowConnection: false,
      });
      return;
    }
    this.processing = true;
    let completed = 0;
    let failed = 0;
    let total = 0;
    try {
      let hasRun = false;
      do {
        this.needsAnotherPass = false;
        const queuedJobs = await db.downloadQueue
          .where("status")
          .anyOf("pending", "failed", "downloading", "paused")
          .sortBy("createdAt");
        const jobs = (courseId
          ? queuedJobs.filter((job) => job.courseId === courseId)
          : queuedJobs
        ).filter((job) => !this.pausedJobIds.has(job.id) && !this.cancelledJobIds.has(job.id));
        if (!hasRun) {
          total = jobs.length;
        } else {
          total += jobs.length;
        }
        if (!jobs.length) {
          if (!hasRun) {
            this.emit({
              running: false,
              paused: false,
              phase: "complete",
              completed: 0,
              total: 0,
              current: "Everything is already up to date.",
              currentJobId: undefined,
              currentCourse: undefined,
              currentProgress: 100,
              courseId,
              speedBytesPerSec: undefined,
              slowConnection: false,
            });
            return;
          }
          break;
        }
        hasRun = true;
        this.emit({
          running: true,
          paused: false,
          phase: "downloading",
          completed,
          total,
          failed,
          courseId,
          currentProgress: 0,
          downloadedBytes: 0,
        });
        for (const job of jobs) {
          if (this.cancelled) {
            break;
          }
          if (this.cancelledJobIds.has(job.id)) {
            this.cancelledJobIds.delete(job.id);
            total = Math.max(0, total - 1);
            continue;
          }
          if (this.pausedJobIds.has(job.id)) {
            total = Math.max(0, total - 1);
            continue;
          }
          if (db.downloadQueue.get) {
            const latest = await db.downloadQueue.get(job.id);
            if (!latest || latest.status === "completed") {
              total = Math.max(0, total - 1);
              continue;
            }
          }
          if (this.paused || !navigator.onLine) {
            await db.downloadQueue.update(job.id, { status: "paused" });
            this.emit({
              running: true,
              paused: true,
              phase: "paused",
              completed,
              total,
              failed,
              courseId,
              currentJobId: undefined,
              current: navigator.onLine ? "Sync paused." : "Offline — downloads paused.",
              speedBytesPerSec: undefined,
              slowConnection: false,
            });
            return;
          }
          const course = await db.courses.get(job.courseId);
          this.currentJobId = job.id;
          this.emit({
            running: true,
            paused: false,
            phase: "downloading",
            completed,
            total,
            current: job.title,
            currentJobId: job.id,
            currentCourse: course?.name,
            currentProgress: 0,
            downloadedBytes: 0,
            totalBytes: undefined,
            failed,
            courseId,
            speedBytesPerSec: undefined,
            slowConnection: false,
          });
          let success = false;
          for (let attempt = 0; attempt < delays.length && !success; attempt++) {
            const controller = new AbortController();
            this.controller = controller;
            let speedTimer: ReturnType<typeof setInterval> | undefined;
            try {
              if (delays[attempt]) {
                await sleep(delays[attempt], controller.signal);
              }
              if (
                this.cancelled ||
                this.paused ||
                this.cancelledJobIds.has(job.id) ||
                this.pausedJobIds.has(job.id)
              ) {
                throw new DOMException("Sync interrupted", "AbortError");
              }
              await db.downloadQueue.update(job.id, {
                status: "downloading",
                attempts: attempt + 1,
                updatedAt: Date.now(),
              });
              const tracker = new DownloadSpeedTracker();
              speedTimer = setInterval(() => {
                if (
                  this.cancelled ||
                  this.paused ||
                  this.cancelledJobIds.has(job.id) ||
                  this.pausedJobIds.has(job.id)
                ) {
                  return;
                }
                const speedUpdate = tracker.tick();
                if (speedUpdate) {
                  this.emit(speedUpdate);
                }
              }, 1000);
              const resource = await db.resources.get?.(job.resourceId);
              const response = await fetch(`/api/lms/resources/${encodeURIComponent(job.resourceId)}/download`, {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "x-lms-sync-request": "1",
                },
                body: JSON.stringify(
                  resource
                    ? { resourceUrl: resource.resourceUrl, directFileUrl: resource.directFileUrl }
                    : {}
                ),
                signal: controller.signal,
              });
              if (response.status === 401) {
                this.paused = true;
                throw new Error("Your LMS session has expired. Please log in again.");
              }
              if (!response.ok) {
                throw new Error((await response.json()).error ?? "Download failed.");
              }
              const headerBytes = Number(response.headers.get("content-length")) || undefined;
              const rawHeaderFilename = response.headers.get("x-lms-filename");
              let headerFilename: string | undefined;
              if (rawHeaderFilename) {
                try { headerFilename = decodeURIComponent(rawHeaderFilename); } catch { headerFilename = rawHeaderFilename; }
              }
              const { filename, mimeType } = resolveDownloadMetadata({
                headerFilename,
                existingFilename: resource?.filename,
                url: resource?.directFileUrl,
                title: job.title,
                headerMime: response.headers.get("x-lms-content-type") ?? response.headers.get("content-type") ?? undefined,
                existingMime: resource?.mimeType,
              });
              const totalBytes = headerBytes || resource?.fileSize || undefined;
              let lastDbProgressAt = 0;
              let streaming = true;
              const blob = await responseToBlob(
                response,
                (downloadedBytes) => {
                  if (!streaming || this.cancelledJobIds.has(job.id) || this.pausedJobIds.has(job.id)) {
                    return;
                  }
                  const currentProgress = totalBytes
                    ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
                    : 0;
                  const speedUpdate = tracker.record(downloadedBytes);
                  this.emit({ downloadedBytes, totalBytes, currentProgress, ...(speedUpdate ?? {}) });
                  const now = Date.now();
                  if (now - lastDbProgressAt >= 250) {
                    lastDbProgressAt = now;
                    void db.downloadQueue.update(job.id, {
                      downloadedBytes,
                      totalBytes,
                      progress: currentProgress,
                      updatedAt: now,
                    });
                  }
                },
                mimeType
              );
              streaming = false;
              clearInterval(speedTimer);
              speedTimer = undefined;
              if (
                this.cancelled ||
                this.paused ||
                this.cancelledJobIds.has(job.id) ||
                this.pausedJobIds.has(job.id)
              ) {
                throw new DOMException("Sync interrupted", "AbortError");
              }
              if (
                isPdfResource({ filename, mimeType }) &&
                (blob.size < 5 || (await blob.slice(0, 5).text()) !== "%PDF-")
              ) {
                throw new Error("The downloaded file is not a valid PDF.");
              }
              const savedFilename = safeFilename(filename);
              const key = `${job.resourceId}-${savedFilename}`;
              await writePdf(key, blob);
              await db.transaction("rw", db.resources, db.downloadQueue, async () => {
                await db.resources.update(job.resourceId, {
                  localStorageKey: key,
                  filename: savedFilename,
                  mimeType,
                  fileSize: blob.size,
                  status: "completed",
                  downloadedAt: Date.now(),
                });
                await db.downloadQueue.update(job.id, {
                  status: "completed",
                  progress: 100,
                  downloadedBytes: blob.size,
                  totalBytes: blob.size,
                  updatedAt: Date.now(),
                });
              });
              success = true;
              completed++;
              this.emit({ completed, currentProgress: 100, speedBytesPerSec: undefined, slowConnection: false });
            } catch (error) {
              if (this.cancelledJobIds.has(job.id)) {
                this.cancelledJobIds.delete(job.id);
                total = Math.max(0, total - 1);
                break;
              }
              if (this.pausedJobIds.has(job.id)) {
                await db.downloadQueue.update(job.id, {
                  status: "paused",
                  errorMessage: undefined,
                  updatedAt: Date.now(),
                });
                total = Math.max(0, total - 1);
                break;
              }
              if (this.cancelled) {
                await db.downloadQueue.update(job.id, {
                  status: "pending",
                  progress: 0,
                  downloadedBytes: 0,
                  updatedAt: Date.now(),
                });
                break;
              }
              if (this.paused) {
                const aborted = isAbortError(error);
                const message = aborted
                  ? "Sync paused."
                  : error instanceof Error
                    ? error.message
                    : "Paused";
                await db.downloadQueue.update(job.id, {
                  status: "paused",
                  errorMessage: aborted ? undefined : message,
                  updatedAt: Date.now(),
                });
                this.emit({
                  running: true,
                  paused: true,
                  phase: "paused",
                  currentJobId: undefined,
                  current: message,
                  speedBytesPerSec: undefined,
                  slowConnection: false,
                });
                return;
              }
              if (attempt === delays.length - 1) {
                failed++;
                await db.downloadQueue.update(job.id, {
                  status: "failed",
                  errorMessage: error instanceof Error ? error.message : "Download failed",
                  updatedAt: Date.now(),
                });
              }
            } finally {
              if (speedTimer) {
                clearInterval(speedTimer);
              }
            }
          }
          this.currentJobId = undefined;
        }
      } while (this.needsAnotherPass && !this.cancelled && !this.paused);
      this.emit({
        running: false,
        paused: false,
        phase: "complete",
        completed,
        total,
        failed,
        courseId,
        current: this.cancelled
          ? "Sync cancelled."
          : failed
            ? "Sync finished with some failed downloads."
            : "Sync completed successfully.",
        currentJobId: undefined,
        currentCourse: undefined,
        currentProgress: this.cancelled ? this.state.currentProgress : 100,
        speedBytesPerSec: undefined,
        slowConnection: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync could not be completed.";
      this.emit({
        running: false,
        paused: false,
        phase: "complete",
        completed,
        total,
        failed: failed + 1,
        courseId,
        current: message,
        currentJobId: undefined,
        currentCourse: undefined,
        speedBytesPerSec: undefined,
        slowConnection: false,
      });
      throw error;
    } finally {
      this.currentJobId = undefined;
      this.controller = undefined;
      this.processing = false;
    }
  }
}

export const syncEngine = new SyncEngine();

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
async function responseToBlob(response: Response, onProgress: (downloadedBytes: number) => void, mimeType: string) {
  if (!response.body) return new Blob([await response.arrayBuffer()], { type: mimeType });
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let downloaded = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    chunks.push(value); downloaded += value.byteLength; onProgress(downloaded);
  }
  return new Blob(chunks as BlobPart[], { type: mimeType });
}
