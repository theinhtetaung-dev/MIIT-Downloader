"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, CloudDownload, Download, Eye, EyeOff, FileText, HardDrive, LockKeyhole, LogOut, Pause, Play, RefreshCw, Search, X } from "lucide-react";
import { db } from "@/lib/db/schema";
import { requestPersistence, storageEstimate } from "@/lib/storage/opfs";
import { SyncEngine, type SyncListener, type SyncState } from "@/lib/sync/engine";
import { useLiveData } from "@/hooks/useLiveData";
import type { Course, DownloadJob } from "@/types/models";
import { AppSidebar } from "@/components/AppSidebar";

const emptyProgress: SyncState = { running: false, paused: false, phase: "idle", completed: 0, total: 0, currentProgress: 0, downloadedBytes: 0, failed: 0, skipped: 0, queued: 0 };
type Toast = { id: string; message: string; tone: "mint" | "pink" | "cream" };
const COURSE_PAGE_SIZE = 6;

export default function Home() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [courses, setCourses] = useState<Course[]>([]); const [online, setOnline] = useState(true);
  const [error, setError] = useState(""); const [progress, setProgress] = useState<SyncState>(emptyProgress);
  const [storage, setStorage] = useState({ usage: 0, quota: 0, persistent: false });
  const [trayOpen, setTrayOpen] = useState(false); const [toasts, setToasts] = useState<Toast[]>([]);
  const [coursePage, setCoursePage] = useState(1);
  const [courseQuery, setCourseQuery] = useState("");
  const previousPhase = useRef(progress.phase);
  const resources = useLiveData(() => db.resources.toArray(), []);
  const jobs = useLiveData(() => db.downloadQueue.orderBy("createdAt").reverse().limit(12).toArray(), []);
  const unfinishedJobs = jobs.filter((job) => !["completed"].includes(job.status)).length;
  const engine = useMemo(() => new SyncEngine((state) => setProgress(state)), []);

  function notify(message: string, tone: Toast["tone"] = "cream") {
    const id = crypto.randomUUID(); setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 3600);
  }

  useEffect(() => {
    setOnline(navigator.onLine);
    const update = () => { const value = navigator.onLine; setOnline(value); notify(value ? "Back online — sync is ready" : "Offline — downloads have been paused", value ? "mint" : "pink"); };
    window.addEventListener("online", update); window.addEventListener("offline", update);
    fetch("/api/lms/session").then((response) => response.json()).then((data) => { setAuthenticated(data.authenticated); if (data.authenticated) void loadCourses(); });
    void requestPersistence().finally(() => storageEstimate().then(setStorage));
    if ("serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js");
      else void navigator.serviceWorker.getRegistrations().then((registrations) => Promise.all(registrations.map((registration) => registration.unregister()))).then(() => caches.keys()).then((keys) => Promise.all(keys.map((key) => caches.delete(key))));
    }
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  useEffect(() => {
    if (progress.phase === "complete" && previousPhase.current !== "complete") notify(progress.failed ? "Sync finished with failed downloads" : progress.current || "Sync complete", progress.failed ? "pink" : "mint");
    previousPhase.current = progress.phase;
  }, [progress.phase, progress.failed, progress.current]);

  useEffect(() => {
    if (!trayOpen) return;
    const scrollY = window.scrollY;
    const { style } = document.body;
    const previous = { overflow: style.overflow, position: style.position, top: style.top, width: style.width };
    style.overflow = "hidden";
    style.position = "fixed";
    style.top = `-${scrollY}px`;
    style.width = "100%";
    return () => {
      style.overflow = previous.overflow;
      style.position = previous.position;
      style.top = previous.top;
      style.width = previous.width;
      window.scrollTo(0, scrollY);
    };
  }, [trayOpen]);

  const filteredCourses = useMemo(() => {
    const query = courseQuery.trim().toLocaleLowerCase();
    if (!query) return courses;
    return courses.filter((course) => `${course.code} ${course.name}`.toLocaleLowerCase().includes(query));
  }, [courses, courseQuery]);
  const totalCoursePages = Math.max(1, Math.ceil(filteredCourses.length / COURSE_PAGE_SIZE));
  const visibleCourses = filteredCourses.slice((coursePage - 1) * COURSE_PAGE_SIZE, coursePage * COURSE_PAGE_SIZE);
  useEffect(() => { if (coursePage > totalCoursePages) setCoursePage(totalCoursePages); }, [coursePage, totalCoursePages]);
  useEffect(() => { setCoursePage(1); }, [courseQuery]);

  async function loadCourses() {
    const response = await fetch("/api/lms/courses");
    if (response.status === 401) { setAuthenticated(false); return; }
    const data = await response.json(); if (!response.ok) throw new Error(data.error);
    const remoteCourses = data.courses as Course[];
    const localCourses = await db.courses.bulkGet(remoteCourses.map((course) => course.id));
    setCourses(remoteCourses.map((course, index) => ({ ...course, lastSyncedAt: localCourses[index]?.lastSyncedAt })));
  }

  async function sync(selectedCourses: Course[] = courses, courseId?: string) {
    if (!online) { notify("You are offline. Connect to the internet to sync.", "pink"); return; }
    setError(""); setTrayOpen(true); notify(courseId ? "Scanning this course for every PDF resource" : "Scanning all course resources", "cream");
    try {
      await engine.discover(selectedCourses);
      const scannedIds = new Set(selectedCourses.map((course) => course.id)); const scannedAt = Date.now();
      setCourses((current) => current.map((course) => scannedIds.has(course.id) ? { ...course, lastSyncedAt: scannedAt } : course));
      await engine.process(courseId); setStorage(await storageEstimate());
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Sync could not be completed.";
      setError(message); notify(message, "pink");
      setProgress((current) => ({ ...current, running: false, paused: false, phase: "complete", current: message, failed: current.failed + 1 }));
    }
  }

  if (authenticated === null) return <main className="app-loading"><div className="clay-spinner"/><p>Opening your offline library...</p></main>;
  if (!authenticated) return <><Login onSuccess={() => { setAuthenticated(true); notify("Connected to your LMS", "mint"); void loadCourses(); }}/><ToastStack toasts={toasts}/></>;

  const completedCount = resources.filter((resource) => resource.status === "completed").length;
  return <main className="paper-app">
    <div className="cloud cloud-one"/><div className="cloud cloud-two"/>
    <header className="app-topbar paper-card">
      <div className="brand-mark"><img src="/myan-myan-down.svg" alt=""/></div><div className="brand-copy"><strong>Myan Myan Down - MIIT</strong><span>Offline course library</span></div>
      <div className="connection-pill"><i className={online ? "online" : ""}/>{online ? "ONLINE" : "OFFLINE"}</div>
      <button className="clay-button small" onClick={async () => { await fetch("/api/lms/logout", { method: "POST" }); setAuthenticated(false); }}><LogOut/>Sign out</button>
    </header>

    <div className={`app-shell ${trayOpen ? "tray-visible" : ""}`}>
      <AppSidebar/>

      <section className="app-content">
        <div className="page-heading"><div><span className="eyebrow">MY LMS</span><h1>Courses dashboard</h1><p>Find, sync and read every lecture offline.</p></div><button className="clay-button mint sync-all" disabled={!online || progress.running || !courses.length} onClick={() => void sync()}>{progress.running && !progress.courseId ? <span className="mini-spinner"/> : <RefreshCw/>}<span>{progress.running ? "Syncing..." : "Sync all"}</span></button></div>
        {!online && <div className="paper-alert">You are offline. Your downloaded PDFs are still ready to read.</div>}
        {error && <div className="paper-alert danger">{error}</div>}
        <div className="kpi-grid">
          <Kpi label="Courses" value={courses.length} tone="yellow" icon={<BookOpen/>}/><Kpi label="Downloaded" value={completedCount} tone="mint" icon={<Check/>}/>
          <Kpi label="In queue" value={unfinishedJobs} tone="pink" icon={<Download/>}/><Kpi label="Offline storage" value={formatBytes(storage.usage)} tone="ink" icon={<HardDrive/>}/>
        </div>
        {progress.phase !== "idle" && <CompactSync progress={progress}/>} 
        <div className="section-title"><div className="course-title-copy"><h2>Your courses</h2><span>{courseQuery ? `${filteredCourses.length} found` : `${courses.length} available`}</span></div><div className="course-tools"><label className="course-search"><Search/><input type="search" value={courseQuery} onChange={(event) => setCourseQuery(event.target.value)} placeholder="Search by course name or code" aria-label="Search courses"/>{courseQuery && <button type="button" aria-label="Clear course search" onClick={() => setCourseQuery("")}><X/></button>}</label><Link className="offline-library-link" href="/library"><BookOpen/><span>Offline library</span><ArrowRight/></Link></div></div>
        <div className="course-grid">{visibleCourses.map((course, index) => <CourseCard key={course.id} course={course} index={(coursePage - 1) * COURSE_PAGE_SIZE + index} resources={resources.filter((resource) => resource.courseId === course.id)} busy={progress.running} active={progress.running && progress.courseId === course.id} online={online} onSync={() => void sync([course], course.id)}/>)}</div>
        {filteredCourses.length > COURSE_PAGE_SIZE && <CoursePagination page={coursePage} total={totalCoursePages} onChange={setCoursePage}/>}
        {!courses.length && <div className="paper-empty">No current courses were found on the Moodle dashboard.</div>}
        {courses.length > 0 && !filteredCourses.length && <div className="paper-empty">No courses match “{courseQuery}”. Try a course code or another name.</div>}
      </section>

      <DownloadTray open={trayOpen} jobs={jobs} progress={progress} onToggle={() => setTrayOpen((value) => !value)} onPause={() => engine.pause()} onResume={() => engine.resume()} onCancel={() => engine.cancel()}/>
    </div>
    <button className="floating-download" aria-label="Open downloads" title="Open downloads" onClick={() => setTrayOpen((value) => !value)}><Download/>{unfinishedJobs > 0 && <b>{unfinishedJobs}</b>}</button>
    <ToastStack toasts={toasts}/>
  </main>;
}

function Kpi({ label, value, tone, icon }: { label: string; value: string | number; tone: string; icon: React.ReactNode }) { return <article className="kpi-card paper-card"><span className={`kpi-icon ${tone}`}>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></article>; }

function CoursePagination({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  return <nav className="course-pagination" aria-label="Courses pagination"><button aria-label="Previous courses" disabled={page === 1} onClick={() => onChange(page - 1)}><ChevronLeft/></button>{Array.from({ length: total }, (_, index) => index + 1).map((item) => <button className={item === page ? "active" : ""} aria-current={item === page ? "page" : undefined} key={item} onClick={() => onChange(item)}>{item}</button>)}<button aria-label="Next courses" disabled={page === total} onClick={() => onChange(page + 1)}><ChevronRight/></button></nav>;
}

function CourseCard({ course, index, resources, busy, active, online, onSync }: { course: Course; index: number; resources: { status: string }[]; busy: boolean; active: boolean; online: boolean; onSync: () => void }) {
  const done = resources.filter((resource) => resource.status === "completed").length; const scanned = Boolean(course.lastSyncedAt);
  const percent = resources.length ? Math.round(done / resources.length * 100) : 0; const tone = ["mint", "pink", "yellow"][index % 3];
  return <article className="course-tile paper-card"><div className="course-top"><span className={`course-icon ${tone}`}><BookOpen/></span><span className="code-badge">{course.code}</span></div><div className="course-copy"><h3>{course.name}</h3><p>{scanned ? `${resources.length} lecture ${resources.length === 1 ? "PDF" : "PDFs"}` : "Ready to scan for lecture PDFs"}</p></div><div className="course-progress"><div><span>{done}/{resources.length || 0} offline</span><b>{percent}%</b></div><div className="clay-track"><i style={{ width: `${percent}%` }}/></div></div><div className="course-actions"><button className="clay-button mint small" disabled={!online || busy} onClick={onSync}>{active ? <span className="mini-spinner"/> : <RefreshCw/>}{active ? "Syncing" : scanned ? "Update" : "Sync course"}</button><Link className="clay-button small" href="/library">Open</Link></div></article>;
}

function CompactSync({ progress }: { progress: SyncState }) {
  const percent = progress.total ? Math.min(100, Math.round((progress.completed + progress.currentProgress / 100) / progress.total * 100)) : progress.phase === "complete" ? 100 : 0;
  return <section className="compact-sync paper-card"><div className="sync-orb">{progress.phase === "complete" ? <Check/> : <span className="mini-spinner"/>}</div><div className="compact-copy"><div><strong>{progress.phase === "complete" ? "Sync finished" : progress.currentCourse || "Checking LMS"}</strong><span>{progress.current || "Preparing your download queue..."}</span></div><div className="clay-track"><i style={{ width: `${percent}%` }}/></div></div><b>{percent}%</b></section>;
}

function DownloadTray({ open, jobs, progress, onToggle, onPause, onResume, onCancel }: { open: boolean; jobs: DownloadJob[]; progress: SyncState; onToggle: () => void; onPause: () => void; onResume: () => void; onCancel: () => void }) {
  const activeJobs = jobs.filter((job) => job.status !== "completed");
  const downloadedJobs = jobs.filter((job) => job.status === "completed");
  return <aside className={`download-tray paper-card ${open ? "open" : ""}`} role="dialog" aria-modal={open || undefined} aria-label="Downloads"><div className="tray-head"><div><span className="eyebrow">LIVE CONSOLE</span><h2>Downloads</h2></div><button className="tray-close" aria-label="Close downloads" title="Close downloads" onClick={onToggle}><X/></button></div><div className="tray-controls"><span className={`status-badge ${progress.running ? "active" : ""}`}>{progress.paused ? "PAUSED" : progress.running ? "SYNCING" : "IDLE"}</span>{progress.running && <><button onClick={progress.paused ? onResume : onPause}>{progress.paused ? <Play/> : <Pause/>}{progress.paused ? "Resume" : "Pause"}</button><button onClick={onCancel}><X/>Cancel</button></>}</div><div className="job-list">{jobs.length ? <>{activeJobs.length > 0 && <DownloadGroup title="Downloading" jobs={activeJobs}/>} {downloadedJobs.length > 0 && <DownloadGroup title="Downloaded" jobs={downloadedJobs}/>}</> : <div className="tray-empty"><span><CloudDownload/></span><strong>No downloads yet</strong><p>Sync a course and every file will appear here.</p></div>}</div></aside>;
}

function DownloadGroup({ title, jobs }: { title: string; jobs: DownloadJob[] }) { return <section className="download-group"><div className="download-group-title"><strong>{title}</strong><span>{jobs.length}</span></div>{jobs.map((job) => <DownloadRow key={job.id} job={job}/>)}</section>; }

function DownloadRow({ job }: { job: DownloadJob }) {
  const percent = job.totalBytes ? Math.min(100, Math.round(job.downloadedBytes / job.totalBytes * 100)) : job.progress;
  return <article className="download-row"><div className="download-file"><span className={job.status === "completed" ? "done" : ""}>{job.status === "completed" ? <Check/> : <FileText/>}</span><div><strong>{job.title}</strong><small>{downloadStatus(job)}{job.status === "downloading" && job.downloadedBytes > 0 ? ` · ${formatBytes(job.downloadedBytes)}${job.totalBytes ? ` / ${formatBytes(job.totalBytes)}` : ""}` : ""}</small></div>{job.status === "downloading" && <b>{percent}%</b>}</div>{job.status !== "completed" && <div className="clay-track"><i className={job.status === "failed" ? "failed" : ""} style={{ width: `${percent}%` }}/></div>}</article>;
}

function downloadStatus(job: DownloadJob) { return job.status === "pending" ? "Queued" : job.status === "completed" ? "Downloaded" : job.status === "downloading" ? "Downloading" : job.status === "paused" ? "Paused" : "Failed"; }

function ToastStack({ toasts }: { toasts: Toast[] }) { return <div className="toast-stack" aria-live="polite">{toasts.map((toast) => <div className={`app-toast ${toast.tone}`} key={toast.id}><span>{toast.tone === "pink" ? <AlertCircle/> : <Check/>}</span><p>{toast.message}</p></div>)}</div>; }

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [baseUrl, setBaseUrl] = useState("https://lms.miit.edu.mm"); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [rememberMe, setRememberMe] = useState(false); const [showPassword, setShowPassword] = useState(false);
  useEffect(() => { try { const saved = localStorage.getItem("lms-remembered-login"); if (!saved) return; const profile = JSON.parse(saved) as { baseUrl?: string; username?: string }; setBaseUrl(profile.baseUrl || "https://lms.miit.edu.mm"); setUsername(profile.username ?? ""); setRememberMe(true); } catch { localStorage.removeItem("lms-remembered-login"); } }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); setLoading(true); setError(""); try { const response = await fetch("/api/lms/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseUrl, username, password }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); if (rememberMe) localStorage.setItem("lms-remembered-login", JSON.stringify({ baseUrl, username })); else localStorage.removeItem("lms-remembered-login"); setPassword(""); onSuccess(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Login failed."); } finally { setLoading(false); } }
  return <main className="login-stage"><div className="cloud cloud-one"/><div className="cloud cloud-two"/><section className="login-hero"><div className="brand-lock"><img src="/myan-myan-down.svg" alt=""/></div><span className="eyebrow">MYAN MYAN DOWN - MIIT</span><h1>Your course shelf,<br/>ready everywhere.</h1><p>Bring every Moodle course file into one friendly offline library.</p><div className="hero-pills"><span><Check/>Private</span><span><Check/>Offline</span><span><Check/>One-click sync</span></div></section><form className="clay-login paper-card" onSubmit={submit}><div className="login-icon"><LockKeyhole/></div><h2>Connect your LMS</h2><p>Sign in securely. Your credentials are never stored by this app.</p>{error && <div className="paper-alert danger">{error}</div>}<label>LMS URL<input type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://lms.example.edu" required autoComplete="url"/></label><label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} required autoComplete="username"/></label><label>Password<div className="password-field"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password"/><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff/> : <Eye/>}</button></div></label><label className="remember-row"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)}/><span><strong>Remember me</strong><small>Use your browser password manager</small></span></label><button className="clay-button mint login-submit" disabled={loading}>{loading ? <><span className="mini-spinner"/>Connecting...</> : <><LockKeyhole/>Connect to LMS</>}</button></form></main>;
}

function formatBytes(value: number) { if (!value) return "0 B"; const units = ["B", "KB", "MB", "GB"]; const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 3); return `${(value / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`; }
