"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Download, Pause, Play, Trash2, X } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { DotsLoader } from "@/components/DotsLoader";
import { FileTypeIcon } from "@/components/FileTypeIcon";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { resolveSaveFilename } from "@/lib/lms/file";
import { useLiveData, useLiveDataStatus, useSyncState } from "@/hooks/useLiveData";
import { syncEngine } from "@/lib/sync/engine";
import type { DownloadJob } from "@/types/models";
import { deletePdf, savePdfToDownloads } from "@/lib/storage/opfs";
import { formatDateTime } from "@/lib/date";
import { formatBytes, formatSpeed } from "@/lib/network";
import { orderDownloadJobs } from "@/lib/downloads/order";

export default function DownloadsPage() {
  const [savingId, setSavingId] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<DownloadJob>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [saveError, setSaveError] = useState("");
  const progress = useSyncState();
  const { data: jobs, loading: jobsLoading } = useLiveDataStatus(() => db.downloadQueue.orderBy("createdAt").toArray(), []);
  const resources = useLiveData(() => db.resources.toArray(), []);
  const courses = useLiveData(() => db.courses.toArray(), []);
  const resourceById = new Map(resources.map((resource) => [resource.id, resource]));
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const currentJobId = progress.running && !progress.paused ? progress.currentJobId : undefined;
  const { active, completed } = orderDownloadJobs(jobs, resourceById, currentJobId);
  const activeDownloading = progress.running && !progress.paused && progress.phase === "downloading";
  const activeSpeedLabel = activeDownloading ? formatSpeed(progress.speedBytesPerSec) : undefined;
  const activeSlow = activeDownloading && Boolean(progress.slowConnection);

  async function saveToDownloads(job: DownloadJob) {
    const resource = resourceById.get(job.resourceId);
    if (!resource?.localStorageKey) return;
    setSavingId(job.id);
    setSaveError("");
    try { await savePdfToDownloads(resource.localStorageKey, resolveSaveFilename(resource, job.title), resource.mimeType); }
    catch (reason) { setSaveError(reason instanceof Error ? reason.message : "The file could not be saved to Downloads."); }
    finally { setSavingId(undefined); }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const resource = resourceById.get(deleteTarget.resourceId);
    setDeleting(true);
    setDeleteError("");
    try {
      if (resource?.localStorageKey) {
        await deletePdf(resource.localStorageKey);
      }
      await db.transaction("rw", db.resources, db.downloadQueue, db.readingProgress, async () => {
        await db.resources.delete(deleteTarget.resourceId);
        await db.readingProgress.delete(deleteTarget.resourceId);
        await db.downloadQueue.delete(deleteTarget.id);
      });
      setDeleteTarget(undefined);
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "The file could not be deleted.");
    } finally {
      setDeleting(false);
    }
  }

  function renderJob(job: DownloadJob) {
    const resource = resourceById.get(job.resourceId);
    const course = courseById.get(job.courseId);
    const isCurrent = progress.running && !progress.paused && progress.currentJobId === job.id;
    const downloadedBytes = isCurrent ? Math.max(job.downloadedBytes, progress.downloadedBytes) : job.downloadedBytes;
    const totalBytes = (isCurrent ? progress.totalBytes : undefined) || job.totalBytes || resource?.fileSize;
    const bytes = totalBytes || downloadedBytes || 0;
    const timestamp = resource?.downloadedAt || job.updatedAt;
    const hasKnownTotal = Boolean(totalBytes && totalBytes > 0);
    const percent = hasKnownTotal
      ? Math.min(100, Math.round((downloadedBytes / totalBytes!) * 100))
      : isCurrent
        ? progress.currentProgress
        : job.progress;
    const isIndeterminate = isCurrent && !hasKnownTotal;
    const showProgressBar = job.status !== "completed" && (isIndeterminate || percent < 100);
    const showSpeed = isCurrent && progress.phase === "downloading";
    const speedLabel = showSpeed ? formatSpeed(progress.speedBytesPerSec) : undefined;
    const isSlow = showSpeed && Boolean(progress.slowConnection);
    const canPause = progress.running && !progress.paused && (progress.currentJobId === job.id || job.status === "pending");
    return <article className="history-row" key={job.id}>
      <div className={`history-file-icon ${job.status}`}>{job.status === "completed" ? <FileTypeIcon resource={resource ?? { filename: job.title }}/> : job.status === "failed" ? <AlertCircle/> : <Download/>}</div>
      <div className="history-file-copy"><strong>{job.title}</strong><span>{course ? `${course.code} · ${course.name}` : "Lecture file"}</span>{showProgressBar && <div className={`history-progress${isIndeterminate ? " indeterminate" : ""}`}><i className={job.status === "failed" ? "failed" : ""} style={isIndeterminate ? undefined : { width: `${percent}%` }}/></div>}{(speedLabel || isSlow) && <div className="sync-speed-meta">{speedLabel && <small className="sync-speed-value">{speedLabel}</small>}{isSlow && <em className="slow-connection-tag">Slow connection</em>}</div>}</div>
      <div className="history-detail"><small>SIZE</small><strong>{bytes ? formatBytes(bytes) : "Unknown"}</strong></div>
      <div className="history-detail history-time"><small>{job.status === "completed" ? "DOWNLOADED" : "UPDATED"}</small><strong>{formatDateTime(timestamp)}</strong></div>
      {job.status === "completed" ? (
        <div className="history-actions">
          {resource?.localStorageKey && (
            <button
              type="button"
              className="history-save"
              disabled={savingId === job.id || (deleting && deleteTarget?.id === job.id)}
              onClick={() => void saveToDownloads(job)}
            >
              {savingId === job.id ? <span className="mini-spinner" /> : <Download />}
              <span>Save</span>
            </button>
          )}
          <button
            type="button"
            className="history-control danger"
            aria-label={`Delete ${job.title}`}
            title="Delete downloaded file"
            disabled={savingId === job.id || (deleting && deleteTarget?.id === job.id)}
            onClick={() => {
              setDeleteError("");
              setDeleteTarget(job);
            }}
          >
            <Trash2 />
            <span>Delete</span>
          </button>
        </div>
      ) : (
        <div className="history-actions">
          <span className={`history-status ${job.status}`}>
            {statusLabel(job)}
            {job.status === "downloading" &&
              (hasKnownTotal ? ` ${percent}%` : downloadedBytes ? ` ${formatBytes(downloadedBytes)}` : "")}
          </span>
          <button
            type="button"
            className="history-control"
            aria-label={canPause ? `Pause ${job.title}` : job.status === "failed" ? `Retry ${job.title}` : `Resume ${job.title}`}
            title={canPause ? "Pause download" : job.status === "failed" ? "Retry download" : "Resume download"}
            onClick={() => void (canPause ? syncEngine.pauseJob(job.id) : syncEngine.resumeJob(job.id))}
          >
            {canPause ? <Pause /> : <Play />}
            <span>{canPause ? "Pause" : job.status === "failed" ? "Retry" : "Resume"}</span>
          </button>
          <button
            type="button"
            className="history-control danger"
            aria-label={`Cancel ${job.title}`}
            title="Cancel download"
            onClick={() => void syncEngine.cancelJob(job.id)}
          >
            <X />
            <span>Cancel</span>
          </button>
        </div>
      )}
    </article>;
  }

  return <main className="downloads-page with-app-sidebar">
    <PageClouds/>
    <AppSidebar/>
    <header className="downloads-header paper-card">
      <div><span className="eyebrow">DOWNLOAD ACTIVITY</span><h1>Downloads history</h1></div>
    </header>

    <section className="history-stats">
      <HistoryStat icon={<Check/>} label="Total downloaded" value={`${completed.length} ${completed.length === 1 ? "file" : "files"}`}/>
    </section>

    <section className="history-panel paper-card">
      <div className="history-title">
        <div>
          <span className="eyebrow">LOCAL HISTORY</span>
          <h2>Download activity</h2>
        </div>
        <div className="history-controls">
          <span
            className={`status-badge ${
              progress.paused ? "paused" : progress.running ? "active" : ""
            }`}
          >
            {progress.paused ? "PAUSED" : progress.running ? "SYNCING" : "IDLE"}
          </span>
          {(activeSpeedLabel || activeSlow) && (
            <div className="sync-speed-meta header-speed-meta">
              {activeSpeedLabel && <small className="sync-speed-value">{activeSpeedLabel}</small>}
              {activeSlow && <em className="slow-connection-tag">Slow connection</em>}
            </div>
          )}
          {progress.running && (
            <>
              <button
                type="button"
                className="history-control"
                onClick={() =>
                  progress.paused ? syncEngine.resume() : syncEngine.pause()
                }
              >
                {progress.paused ? <Play /> : <Pause />}
                <span>{progress.paused ? "Resume" : "Pause"}</span>
              </button>
              <button
                type="button"
                className="history-control danger"
                onClick={() => syncEngine.cancel()}
              >
                <X />
                <span>Cancel</span>
              </button>
            </>
          )}
          <span className="history-count">
            {jobs.length} {jobs.length === 1 ? "file" : "files"}
          </span>
        </div>
      </div>
      {saveError && <div className="history-save-error">{saveError}</div>}{jobsLoading ? <div className="history-empty"><DotsLoader label="Loading download activity..." /></div> : jobs.length ? <div className="history-list">{active.length > 0 && <section className="history-group"><h3>Downloading <span>{active.length}</span></h3>{active.map(renderJob)}</section>}{completed.length > 0 && <section className="history-group"><h3>Downloaded <span>{completed.length}</span></h3>{completed.map(renderJob)}</section>}</div> : <div className="history-empty"><Download/><h2>No downloads yet</h2><p>Return to the dashboard and sync a course. Completed files will appear here.</p><Link className="clay-button mint" href="/">Open dashboard</Link></div>}
    </section>
    {deleteTarget && (
      <DeleteConfirmDialog
        title="Delete this offline file?"
        description={`“${deleteTarget.title}” will be removed from this browser. You can download it again during the next sync.`}
        keepLabel="Keep file"
        deleting={deleting}
        error={deleteError}
        onCancel={() => setDeleteTarget(undefined)}
        onConfirm={() => void confirmDelete()}
      />
    )}
  </main>;
}

function statusLabel(job: DownloadJob) { return job.status === "pending" ? "Queued" : job.status === "completed" ? "Downloaded" : job.status === "downloading" ? "Downloading" : job.status === "paused" ? "Paused" : "Failed"; }

function HistoryStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <article className="history-stat paper-card"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></article>;
}
