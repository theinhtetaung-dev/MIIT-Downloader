"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Clock3, Download, FileText, HardDrive, Pause, Play, X } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { useLiveData, useSyncState } from "@/hooks/useLiveData";
import { syncEngine } from "@/lib/sync/engine";
import type { DownloadJob } from "@/types/models";
import { savePdfToDownloads } from "@/lib/storage/opfs";

export default function DownloadsPage() {
  const [savingId, setSavingId] = useState<string>();
  const [saveError, setSaveError] = useState("");
  const progress = useSyncState();
  const jobs = useLiveData(() => db.downloadQueue.orderBy("createdAt").reverse().toArray(), []);
  const resources = useLiveData(() => db.resources.toArray(), []);
  const courses = useLiveData(() => db.courses.toArray(), []);
  const resourceById = new Map(resources.map((resource) => [resource.id, resource]));
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const active = jobs.filter((job) => job.status !== "completed");
  const completed = jobs.filter((job) => job.status === "completed");
  const totalBytes = completed.reduce((sum, job) => sum + (job.totalBytes || resourceById.get(job.resourceId)?.fileSize || job.downloadedBytes || 0), 0);

  async function saveToDownloads(job: DownloadJob) {
    const resource = resourceById.get(job.resourceId);
    if (!resource?.localStorageKey) return;
    setSavingId(job.id);
    setSaveError("");
    try { await savePdfToDownloads(resource.localStorageKey, resource.filename || `${job.title}.pdf`); }
    catch (reason) { setSaveError(reason instanceof Error ? reason.message : "The file could not be saved to Downloads."); }
    finally { setSavingId(undefined); }
  }

  function renderJob(job: DownloadJob) {
    const resource = resourceById.get(job.resourceId);
    const course = courseById.get(job.courseId);
    const bytes = job.totalBytes || resource?.fileSize || job.downloadedBytes || 0;
    const timestamp = resource?.downloadedAt || job.updatedAt;
    const percent = job.totalBytes ? Math.min(100, Math.round(job.downloadedBytes / job.totalBytes * 100)) : job.progress;
    return <article className="history-row" key={job.id}>
      <div className={`history-file-icon ${job.status}`}>{job.status === "completed" ? <FileText/> : job.status === "failed" ? <AlertCircle/> : <Download/>}</div>
      <div className="history-file-copy"><strong>{job.title}</strong><span>{course ? `${course.code} · ${course.name}` : "Lecture file"}</span>{job.status !== "completed" && <div className="history-progress"><i className={job.status === "failed" ? "failed" : ""} style={{ width: `${percent}%` }}/></div>}</div>
      <div className="history-detail"><small>SIZE</small><strong>{bytes ? formatBytes(bytes) : "Unknown"}</strong></div>
      <div className="history-detail history-time"><small>{job.status === "completed" ? "DOWNLOADED" : "UPDATED"}</small><strong>{formatDateTime(timestamp)}</strong></div>
      {job.status === "completed" && resource?.localStorageKey ? <button className="history-save" disabled={savingId === job.id} onClick={() => void saveToDownloads(job)}>{savingId === job.id ? <span className="mini-spinner"/> : <Download/>}<span>Save</span></button> : <span className={`history-status ${job.status}`}>{statusLabel(job)}{job.status === "downloading" && ` ${percent}%`}</span>}
    </article>;
  }

  return <main className="downloads-page with-app-sidebar">
    <PageClouds/>
    <AppSidebar/>
    <header className="downloads-header paper-card">
      <div><span className="eyebrow">DOWNLOAD ACTIVITY</span><h1>Downloads history</h1><p>Every course file saved by this browser, with its size and download time.</p></div>
      <div className="history-mark"><Download/></div>
    </header>

    <section className="history-stats">
      <HistoryStat icon={<Check/>} label="Completed" value={completed.length.toString()}/>
      <HistoryStat icon={<HardDrive/>} label="Downloaded" value={formatBytes(totalBytes)}/>
      <HistoryStat icon={<Clock3/>} label="Latest activity" value={jobs[0] ? formatRelativeTime(jobs[0].updatedAt) : "No activity"}/>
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
      {saveError && <div className="history-save-error">{saveError}</div>}{jobs.length ? <div className="history-list">{active.length > 0 && <section className="history-group"><h3>Downloading <span>{active.length}</span></h3>{active.map(renderJob)}</section>}{completed.length > 0 && <section className="history-group"><h3>Downloaded <span>{completed.length}</span></h3>{completed.map(renderJob)}</section>}</div> : <div className="history-empty"><Download/><h2>No downloads yet</h2><p>Return to the dashboard and sync a course. Completed files will appear here.</p><Link className="clay-button mint" href="/">Open dashboard</Link></div>}
    </section>
  </main>;
}

function statusLabel(job: DownloadJob) { return job.status === "pending" ? "Queued" : job.status === "completed" ? "Downloaded" : job.status === "downloading" ? "Downloading" : job.status === "paused" ? "Paused" : "Failed"; }

function HistoryStat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <article className="history-stat paper-card"><span>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></article>;
}

function formatBytes(value: number) {
  if (!value) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

function formatDateTime(value: number) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function formatRelativeTime(value: number) {
  const elapsed = Date.now() - value;
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  return `${Math.floor(elapsed / 86_400_000)}d ago`;
}
