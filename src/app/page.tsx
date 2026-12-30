"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, Clock, Download, Eye, EyeOff, FileText, HardDrive, LockKeyhole, LogOut, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { db } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/date";
import {
  formatBytes,
  formatSpeed,
  getConnectionStatus,
  getNavigatorConnection,
  isSlowConnectionInfo,
} from "@/lib/network";
import { requestPersistence } from "@/lib/storage/opfs";
import { syncEngine, type SyncState } from "@/lib/sync/engine";
import { useLiveData, useSyncState } from "@/hooks/useLiveData";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import type { Course } from "@/types/models";
import { AppSidebar } from "@/components/AppSidebar";
import { DotsLoader } from "@/components/DotsLoader";
import { ThemeToggle } from "@/components/ThemeToggle";

type Toast = { id: string; message: string; tone: "mint" | "pink" | "cream" };
type SyncSummary = { title: string; message: string; failed: boolean; cancelled: boolean };
const COURSE_PAGE_SIZE = 6;

export default function Home() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [emptyCoursesDelayElapsed, setEmptyCoursesDelayElapsed] = useState(false);
  const [online, setOnline] = useState(true);
  const [slowNavigator, setSlowNavigator] = useState(false);
  const [error, setError] = useState("");
  usePwaInstall();
  const progress = useSyncState();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [syncSummary, setSyncSummary] = useState<SyncSummary>();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [coursePage, setCoursePage] = useState(1);
  const [courseQuery, setCourseQuery] = useState("");
  const previousPhase = useRef(progress.phase);
  const resources = useLiveData(() => db.resources.toArray(), []);
  const jobs = useLiveData(() => db.downloadQueue.orderBy("createdAt").reverse().limit(12).toArray(), []);
  const unfinishedJobs = jobs.filter((job) => !["completed"].includes(job.status)).length;

  function notify(message: string, tone: Toast["tone"] = "cream") {
    const id = crypto.randomUUID(); setToasts((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => setToasts((current) => current.filter((toast) => toast.id !== id)), 3600);
  }

  useEffect(() => {
    setOnline(navigator.onLine);
    const update = () => { const value = navigator.onLine; setOnline(value); notify(value ? "Back online — sync is ready" : "Offline — downloads have been paused", value ? "mint" : "pink"); };
    const connection = getNavigatorConnection();
    const updateConnection = () => setSlowNavigator(isSlowConnectionInfo(connection));
    updateConnection();
    window.addEventListener("online", update); window.addEventListener("offline", update);
    connection?.addEventListener?.("change", updateConnection);
    fetch("/api/lms/session")
      .then((response) => response.json())
      .then((data) => { setAuthenticated(data.authenticated); if (data.authenticated) void loadCourses(); })
      .catch(() => setAuthenticated(false));
    void requestPersistence();
    if ("serviceWorker" in navigator) {
      if (process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js");
      else void navigator.serviceWorker.getRegistrations().then((registrations) => Promise.all(registrations.map((registration) => registration.unregister()))).then(() => caches.keys()).then((keys) => Promise.all(keys.map((key) => caches.delete(key))));
    }
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      connection?.removeEventListener?.("change", updateConnection);
    };
  }, []);

  useEffect(() => {
    if (!authenticated || courses.length > 0) {
      setEmptyCoursesDelayElapsed(false);
      return;
    }
    const timer = window.setTimeout(() => setEmptyCoursesDelayElapsed(true), 5000);
    return () => window.clearTimeout(timer);
  }, [authenticated, courses.length]);

  useEffect(() => {
    if (progress.phase === "complete" && previousPhase.current !== "complete") {
      const cancelled = progress.current === "Sync cancelled.";
      const failed = progress.failed > 0;
      setSyncSummary({
        title: cancelled ? "Sync cancelled" : failed ? "Sync finished with issues" : "Sync finished",
        message: progress.total
          ? failed
            ? `${progress.completed} downloaded, ${progress.failed} failed.`
            : progress.current || "Sync completed successfully."
          : progress.current || "Sync complete.",
        failed,
        cancelled,
      });
    }
    previousPhase.current = progress.phase;
  }, [progress.phase, progress.failed, progress.current, progress.total, progress.completed]);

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
    setCoursesLoading(true);
    setError("");
    try {
      const response = await fetch("/api/lms/courses");
      if (response.status === 401) { setAuthenticated(false); return; }
      const data = await response.json(); if (!response.ok) throw new Error(data.error);
      const remoteCourses = data.courses as Course[];
      const localCourses = await db.courses.bulkGet(remoteCourses.map((course) => course.id));
      setCourses(remoteCourses.map((course, index) => ({ ...course, lastSyncedAt: localCourses[index]?.lastSyncedAt })));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your courses.");
    } finally {
      setCoursesLoading(false);
    }
  }

  async function sync(selectedCourses: Course[] = courses, courseId?: string) {
    if (!online) {
      notify("You are offline. Connect to the internet to sync.", "pink");
      return;
    }
    setError("");
    notify(
      courseId ? "Scanning this course for every resource" : "Scanning all course resources",
      "cream"
    );
    async function refreshSyncedTimes() {
      const localCourses = await db.courses.bulkGet(selectedCourses.map((course) => course.id));
      const syncedAtById = new Map(
        selectedCourses.map((course, index) => [course.id, localCourses[index]?.lastSyncedAt])
      );
      setCourses((current) =>
        current.map((course) =>
          syncedAtById.has(course.id)
            ? { ...course, lastSyncedAt: syncedAtById.get(course.id) ?? course.lastSyncedAt }
            : course
        )
      );
    }

    try {
      const discovered = await syncEngine.discover(selectedCourses);
      if (!discovered) {
        return;
      }
      await refreshSyncedTimes();
      await syncEngine.process(courseId);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Sync could not be completed.";
      setError(message);
      notify(message, "pink");
    } finally {
      await refreshSyncedTimes();
    }
  }

  if (authenticated === null) return <main className="app-loading"><DotsLoader label="Opening your offline library..." /></main>;
  if (!authenticated) return <><Login onSuccess={() => { setAuthenticated(true); notify("Connected to your LMS", "mint"); void loadCourses(); }}/><ToastStack toasts={toasts}/></>;

  const completedResources = resources.filter((resource) => resource.status === "completed");
  const completedCount = completedResources.length;
  const downloadedBytes = completedResources.reduce((total, resource) => total + (resource.fileSize ?? 0), 0);
  const connectionStatus = getConnectionStatus(
    online,
    slowNavigator,
    progress.running && !progress.paused && Boolean(progress.slowConnection)
  );
  return <main className="paper-app">
    <div className="cloud cloud-one"/><div className="cloud cloud-two"/>
    <header className="app-topbar paper-card">
      <div className="brand-mark"><img src="/myan-myan-down.svg" alt=""/></div><div className="brand-copy"><strong>Myan Myan Down - MIIT</strong><span>Offline course library</span></div>
      <div className={`connection-pill ${connectionStatus}`}>
        <i />
        {connectionStatus === "offline"
          ? "OFFLINE"
          : connectionStatus === "slow"
            ? "SLOW NETWORK"
            : "ONLINE"}
      </div>
      <button
        type="button"
        className="clay-button small"
        aria-label="Refresh page"
        title="Refresh page"
        disabled={progress.running}
        onClick={() => {
          if (!online) {
            notify("You are offline. Connect to the internet to refresh.", "pink");
            return;
          }
          window.location.reload();
        }}
      >
        <RefreshCw />
        Refresh
      </button>
      <button
        type="button"
        className="clay-button small"
        onClick={() => {
          setSignOutError("");
          setSignOutOpen(true);
        }}
      >
        <LogOut />
        Sign out
      </button>
    </header>

    <div className="app-shell">
      <AppSidebar/>

      <section className="app-content">
        <div className="page-heading"><div><span className="eyebrow">MY LMS</span><h1>Courses dashboard</h1></div><button className="clay-button mint sync-all" disabled={!online || progress.running || !courses.length} onClick={() => void sync()}>{progress.running && !progress.courseId ? <span className="mini-spinner"/> : <RefreshCw/>}<span>{progress.running ? "Syncing..." : "Sync all"}</span></button></div>
        {!online && <div className="paper-alert">You are offline. Your downloaded files are still ready.</div>}
        {error && <div className="paper-alert danger">{error}</div>}
        <div className="kpi-grid">
          <Kpi label="Courses" value={courses.length} tone="yellow" icon={<BookOpen/>}/><Kpi label="Downloaded" value={completedCount} tone="mint" icon={<Check/>}/>
          <Kpi label="In queue" value={unfinishedJobs} tone="pink" icon={<Download/>}/><Kpi label="Offline storage" value={formatBytes(downloadedBytes)} tone="ink" icon={<HardDrive/>}/>
        </div>
        {progress.phase !== "idle" && progress.phase !== "complete" && <CompactSync progress={progress}/>} 
        <div className="section-title"><div className="course-title-copy"><h2>Your courses</h2><span>{courseQuery ? `${filteredCourses.length} found` : `${courses.length} available`}</span></div><div className="course-tools"><label className="course-search"><Search/><input type="search" value={courseQuery} onChange={(event) => setCourseQuery(event.target.value)} placeholder="Search by course name or code" aria-label="Search courses"/>{courseQuery && <button type="button" aria-label="Clear course search" onClick={() => setCourseQuery("")}><X/></button>}</label><Link className="offline-library-link" href="/library"><BookOpen/><span>Offline library</span><ArrowRight/></Link></div></div>
        <div className="course-grid">{visibleCourses.map((course, index) => <CourseCard key={course.id} course={course} index={(coursePage - 1) * COURSE_PAGE_SIZE + index} resources={resources.filter((resource) => resource.courseId === course.id)} busy={progress.running} active={progress.running && progress.courseId === course.id} online={online} onSync={() => void sync([course], course.id)}/>)}</div>
        {filteredCourses.length > COURSE_PAGE_SIZE && <CoursePagination page={coursePage} total={totalCoursePages} onChange={setCoursePage}/>}
        {!courses.length && (
          !emptyCoursesDelayElapsed || coursesLoading
            ? <div className="paper-empty"><DotsLoader label="Loading your courses from Moodle..." /></div>
            : <div className="paper-empty">No current courses were found on the Moodle dashboard.</div>
        )}
        {courses.length > 0 && !filteredCourses.length && <div className="paper-empty">No courses match “{courseQuery}”. Try a course code or another name.</div>}
      </section>

    </div>
    {progress.running && (progress.phase === "discovering" || progress.phase === "comparing") && (
      <div className="confirm-backdrop sync-lock-backdrop" role="presentation">
        <section
          className="confirm-dialog paper-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sync-lock-title"
          aria-describedby="sync-lock-description"
        >
          <DotsLoader />
          <span className="eyebrow">SYNCING COURSES</span>
          <h2 id="sync-lock-title">{progress.currentCourse || "Preparing sync"}</h2>
          <p id="sync-lock-description">
            {progress.current || "Scanning your Moodle courses. Downloads will start shortly..."}
          </p>
          <div className="confirm-actions">
            <button
              type="button"
              className="clay-button danger"
              style={{ gridColumn: "1 / -1" }}
              onClick={() => syncEngine.cancel()}
            >
              <X />
              <span>Cancel sync</span>
            </button>
          </div>
        </section>
      </div>
    )}
    {syncSummary && (
      <div
        className="confirm-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setSyncSummary(undefined);
        }}
      >
        <section
          className="confirm-dialog paper-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sync-summary-title"
          aria-describedby="sync-summary-description"
        >
          <button
            type="button"
            className="confirm-close"
            aria-label="Close sync notification"
            onClick={() => setSyncSummary(undefined)}
          >
            <X />
          </button>
          <div className={`confirm-icon ${syncSummary.failed || syncSummary.cancelled ? "" : "open-icon"}`}>
            {syncSummary.failed || syncSummary.cancelled ? <AlertCircle /> : <Check />}
          </div>
          <span className="eyebrow">SYNC STATUS</span>
          <h2 id="sync-summary-title">{syncSummary.title}</h2>
          <p id="sync-summary-description">{syncSummary.message}</p>
          <div className="confirm-actions">
            <button type="button" className="clay-button" onClick={() => setSyncSummary(undefined)}>
              Close
            </button>
            <Link
              className="clay-button mint"
              href={syncSummary.failed || syncSummary.cancelled ? "/downloads" : "/library"}
              onClick={() => setSyncSummary(undefined)}
            >
              <BookOpen />
              <span>{syncSummary.failed || syncSummary.cancelled ? "View downloads" : "Open library"}</span>
            </Link>
          </div>
        </section>
      </div>
    )}
    {signOutOpen && (
      <div
        className="confirm-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !signingOut) setSignOutOpen(false);
        }}
      >
        <section
          className="confirm-dialog paper-card"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="signout-title"
          aria-describedby="signout-description"
        >
          <button
            type="button"
            className="confirm-close"
            aria-label="Close sign out confirmation"
            disabled={signingOut}
            onClick={() => setSignOutOpen(false)}
          >
            <X />
          </button>
          <div className="confirm-icon">
            <LogOut />
          </div>
          <span className="eyebrow">CONFIRM SIGN OUT</span>
          <h2 id="signout-title">Sign out from LMS?</h2>
          <p id="signout-description">
            You will need to sign in again to sync new course files. Your downloaded files stay saved offline.
          </p>
          {signOutError && <div className="confirm-error">{signOutError}</div>}
          <div className="confirm-actions">
            <button
              type="button"
              className="clay-button"
              disabled={signingOut}
              onClick={() => setSignOutOpen(false)}
            >
              Stay signed in
            </button>
            <button
              type="button"
              className="clay-button danger"
              disabled={signingOut}
              onClick={async () => {
                setSigningOut(true);
                setSignOutError("");
                try {
                  const response = await fetch("/api/lms/logout", { method: "POST" });
                  if (!response.ok) throw new Error("Could not sign out right now.");
                  setSignOutOpen(false);
                  setAuthenticated(false);
                } catch (reason) {
                  setSignOutError(reason instanceof Error ? reason.message : "Could not sign out right now.");
                } finally {
                  setSigningOut(false);
                }
              }}
            >
              {signingOut ? <span className="mini-spinner" /> : <LogOut />}
              {signingOut ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </section>
      </div>
    )}
    <ToastStack toasts={toasts}/>
  </main>;
}

function Kpi({ label, value, tone, icon }: { label: string; value: string | number; tone: string; icon: React.ReactNode }) { return <article className="kpi-card paper-card"><span className={`kpi-icon ${tone}`}>{icon}</span><div><small>{label}</small><strong>{value}</strong></div></article>; }

function CoursePagination({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  return <nav className="course-pagination" aria-label="Courses pagination"><button aria-label="Previous courses" disabled={page === 1} onClick={() => onChange(page - 1)}><ChevronLeft/></button>{Array.from({ length: total }, (_, index) => index + 1).map((item) => <button className={item === page ? "active" : ""} aria-current={item === page ? "page" : undefined} key={item} onClick={() => onChange(item)}>{item}</button>)}<button aria-label="Next courses" disabled={page === total} onClick={() => onChange(page + 1)}><ChevronRight/></button></nav>;
}

function CourseCard({ course, index, resources, busy, active, online, onSync }: { course: Course; index: number; resources: { status: string }[]; busy: boolean; active: boolean; online: boolean; onSync: () => void }) {
  const done = resources.filter((resource) => resource.status === "completed").length; const scanned = Boolean(course.lastSyncedAt);
  const tone = ["mint", "pink", "yellow"][index % 3];
  return (
    <article className="course-tile paper-card">
      <div className="course-top">
        <span className={`course-icon ${tone}`}><BookOpen /></span>
        <span className="code-badge">{course.code}</span>
      </div>
      <div className="course-copy">
        <h3>{course.name}</h3>
        <span className={`course-count-pill ${done > 0 ? "has-files" : ""}`}>
          <FileText />
          {done} {done === 1 ? "file" : "files"} downloaded
        </span>
        <span className="course-sync-time">
          <Clock />
          {course.lastSyncedAt ? `Last synced ${formatDateTime(course.lastSyncedAt)}` : "Not synced yet"}
        </span>
      </div>
      <div className="course-actions">
        <button className="clay-button mint small" disabled={!online || busy} onClick={onSync}>
          {active ? <span className="mini-spinner" /> : <RefreshCw />}
          {active ? "Syncing" : scanned ? "Update" : "Sync course"}
        </button>
        <Link className="clay-button small" href={{ pathname: "/library", query: { courseId: course.id } }}>Open</Link>
      </div>
    </article>
  );
}

function CompactSync({ progress }: { progress: SyncState }) {
  const percent = progress.total ? Math.min(100, Math.round((progress.completed + progress.currentProgress / 100) / progress.total * 100)) : progress.phase === "complete" ? 100 : 0;
  const isDownloading = progress.phase === "downloading" && !progress.paused;
  const speedLabel = isDownloading ? formatSpeed(progress.speedBytesPerSec) : undefined;
  const isSlow = isDownloading && Boolean(progress.slowConnection);
  return <section className="compact-sync paper-card"><div className="sync-orb">{progress.phase === "complete" ? <Check/> : <span className="mini-spinner"/>}</div><div className="compact-copy"><div><strong>{progress.phase === "complete" ? "Sync finished" : progress.currentCourse || "Checking LMS"}</strong><span>{progress.current || "Preparing your download queue..."}</span></div><div className="clay-track"><i style={{ width: `${percent}%` }}/></div>{(speedLabel || isSlow) && <div className="sync-speed-meta">{speedLabel && <small className="sync-speed-value">{speedLabel}</small>}{isSlow && <em className="slow-connection-tag">Slow connection</em>}</div>}</div><b>{percent}%</b></section>;
}

function ToastStack({ toasts }: { toasts: Toast[] }) { return <div className="toast-stack" aria-live="polite">{toasts.map((toast) => <div className={`app-toast ${toast.tone}`} key={toast.id}><span>{toast.tone === "pink" ? <AlertCircle/> : <Check/>}</span><p>{toast.message}</p></div>)}</div>; }

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [loading, setLoading] = useState(false); const [error, setError] = useState(""); const [baseUrl, setBaseUrl] = useState("https://lms.miit.edu.mm"); const [username, setUsername] = useState(""); const [password, setPassword] = useState(""); const [rememberMe, setRememberMe] = useState(false); const [showPassword, setShowPassword] = useState(false);
  useEffect(() => { try { const saved = localStorage.getItem("lms-remembered-login"); if (!saved) return; const profile = JSON.parse(saved) as { baseUrl?: string; username?: string }; setBaseUrl(profile.baseUrl || "https://lms.miit.edu.mm"); setUsername(profile.username ?? ""); setRememberMe(true); } catch { localStorage.removeItem("lms-remembered-login"); } }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) { event.preventDefault(); setLoading(true); setError(""); try { const response = await fetch("/api/lms/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ baseUrl, username, password }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); if (rememberMe) localStorage.setItem("lms-remembered-login", JSON.stringify({ baseUrl, username })); else localStorage.removeItem("lms-remembered-login"); setPassword(""); onSuccess(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Login failed."); } finally { setLoading(false); } }
  return <main className="login-stage"><ThemeToggle variant="pill" className="login-theme-toggle"/><div className="cloud cloud-one"/><div className="cloud cloud-two"/><section className="login-hero"><div className="brand-lock"><img src="/myan-myan-down.svg" alt=""/></div><span className="eyebrow">MYAN MYAN DOWN - MIIT</span><h1>Your course shelf,<br/>ready everywhere.</h1><p>Bring every Moodle course file into one friendly offline library.</p><div className="hero-pills"><span><Check/>Private</span><span><Check/>Offline</span><span><Check/>One-click sync</span></div></section><form className="clay-login paper-card" onSubmit={submit}><div className="login-icon"><LockKeyhole/></div><h2>Connect your LMS</h2>{error && <div className="paper-alert danger">{error}</div>}<label>LMS URL<input type="url" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://lms.example.edu" required autoComplete="url"/></label><label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="2024-miit-cse-037@miit.edu.mm" required autoComplete="username"/></label><label>Password<div className="password-field"><input type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password"/><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff/> : <Eye/>}</button></div></label>
    <CredentialNotice rememberMe={rememberMe} />
    <label className="remember-row"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)}/><span><strong>Remember me</strong><small>Use your browser password manager</small></span></label><button className="clay-button mint login-submit" disabled={loading}>{loading ? <><span className="mini-spinner"/>Connecting...</> : <><LockKeyhole/>Connect to LMS</>}</button><Link className="clay-button login-library-link" href="/library"><BookOpen/><span>Open offline library</span><ArrowRight/></Link></form></main>;
}

function CredentialNotice({ rememberMe }: { rememberMe: boolean }) {
  const message = rememberMe ? "Your password is never stored." : "Your credentials are never stored.";
  return (
    <div className="credential-notice">
      <ShieldCheck size={17} aria-hidden="true" />
      <span className="credential-message" key={message}>
        {Array.from(message, (letter, index) => {
          const reveal = (index + 1) / message.length * 1200 / 5200 * 100;
          return (
            <span key={index} style={{ animationTimingFunction: `linear(0, 0 ${reveal}%, 1 ${reveal}%, 1)` }}>
              {letter}
            </span>
          );
        })}
      </span>
    </div>
  );
}
