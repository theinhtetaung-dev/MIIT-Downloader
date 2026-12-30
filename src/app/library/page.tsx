"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, Download, ExternalLink, Share2, Trash2, X } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { DotsLoader } from "@/components/DotsLoader";
import { FileTypeIcon } from "@/components/FileTypeIcon";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { isPdfResource, resolveSaveFilename, safeFilename } from "@/lib/lms/file";
import { createZip, uniqueZipName, type ZipEntry } from "@/lib/downloads/zip";
import { deletePdf, readPdf, readPdfAsFile, savePdfToDownloads } from "@/lib/storage/opfs";
import { useLiveData, useLiveDataStatus } from "@/hooks/useLiveData";

type DeleteTarget = { kind: "file" | "course"; id: string; title: string };

function canShareFiles(file?: File) {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return false;
  }
  try {
    return navigator.canShare({
      files: [file ?? new File(["%PDF-"], "lecture.pdf", { type: "application/pdf" })],
    });
  } catch {
    return false;
  }
}

export default function Library() {
  return (
    <Suspense fallback={<DotsLoader label="Loading your offline library..." />}>
      <LibraryContent />
    </Suspense>
  );
}

function LibraryContent() {
  const { data: courses, loading: coursesLoading } = useLiveDataStatus(() => db.courses.toArray(), []);
  const sections = useLiveData(() => db.sections.toArray(), []);
  const { data: resources, loading: resourcesLoading } = useLiveDataStatus(() => db.resources.where("status").equals("completed").toArray(), []);
  const libraryLoading = coursesLoading || resourcesLoading;
  const selectedCourseId = useSearchParams().get("courseId");

  function setSelectedCourseId(id?: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("courseId", id);
    else url.searchParams.delete("courseId");
    window.history.replaceState(null, "", url);
  }
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [savingId, setSavingId] = useState<string>();
  const [saveError, setSaveError] = useState("");
  const [openTarget, setOpenTarget] = useState<(typeof resources)[number]>();
  const [preparedFile, setPreparedFile] = useState<File>();
  const [openError, setOpenError] = useState("");
  const [coursePickerOpen, setCoursePickerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState("");
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    setPreparedFile(undefined);
    setOpenError("");
    if (!openTarget?.localStorageKey) return;
    let active = true;
    void readPdfAsFile(openTarget.localStorageKey, resolveSaveFilename(openTarget), openTarget.mimeType)
      .then((file) => { if (active) setPreparedFile(file); })
      .catch((reason) => { if (active) setOpenError(reason instanceof Error ? reason.message : "Could not prepare this file."); });
    return () => { active = false; };
  }, [openTarget]);
  const downloadedCourses = courses.filter((course) => resources.some((resource) => resource.courseId === course.id));
  const selectedCourse = downloadedCourses.find((course) => course.id === selectedCourseId);
  const selectedResources = selectedCourse ? resources.filter((resource) => resource.courseId === selectedCourse.id) : [];

  async function exportAllAsZip() {
    if (exporting || !resources.length) return;
    setExporting(true);
    setExportError("");
    setExportProgress("Preparing offline files...");
    try {
      const latestSync = Math.max(...downloadedCourses.map((course) => course.lastSyncedAt ?? 0));
      const latestDownload = Math.max(...resources.map((resource) => resource.downloadedAt ?? 0));
      const date = new Date(latestSync || latestDownload || Date.now());
      const dateLabel = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
      const folder = `${dateLabel}-Lecture-Slides`;
      const entries: ZipEntry[] = [];
      const courseNames = new Set<string>();

      for (const course of downloadedCourses) {
        const courseFolder = uniqueZipName(safeFilename(`${course.code} - ${course.name}`), courseNames);
        const fileNames = new Set<string>();
        for (const resource of resources.filter((item) => item.courseId === course.id)) {
          if (!resource.localStorageKey) throw new Error(`Offline file is missing: ${resource.title}`);
          setExportProgress(`Reading offline files ${entries.length + 1}/${resources.length}...`);
          const file = await readPdf(resource.localStorageKey);
          const filename = uniqueZipName(safeFilename(resolveSaveFilename(resource)), fileNames);
          entries.push({ path: `${folder}/${courseFolder}/${filename}`, file, modifiedAt: resource.downloadedAt });
        }
      }

      if (entries.length !== resources.length) throw new Error("Some offline files have no course. ZIP export stopped.");
      const archive = await createZip(entries, (completed) => {
        setExportProgress(`Packing ZIP ${completed}/${entries.length} files...`);
      });
      const url = URL.createObjectURL(archive);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${folder}.zip`;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (reason) {
      setExportError(reason instanceof Error ? reason.message : "Could not create the ZIP archive.");
    } finally {
      setExporting(false);
      setExportProgress("");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const targets = deleteTarget.kind === "file" ? resources.filter((resource) => resource.id === deleteTarget.id) : resources.filter((resource) => resource.courseId === deleteTarget.id);
      await Promise.all(targets.map((resource) => resource.localStorageKey ? deletePdf(resource.localStorageKey) : Promise.resolve()));
      const resourceIds = targets.map((resource) => resource.id);
      await db.transaction("rw", db.resources, db.downloadQueue, db.readingProgress, db.sections, async () => {
        await db.resources.bulkDelete(resourceIds);
        await db.readingProgress.bulkDelete(resourceIds);
        if (resourceIds.length) await db.downloadQueue.where("resourceId").anyOf(resourceIds).delete();
        if (deleteTarget.kind === "course") await db.sections.where("courseId").equals(deleteTarget.id).delete();
      });
      if (deleteTarget.kind === "course" && selectedCourseId === deleteTarget.id) setSelectedCourseId(undefined);
      setDeleteTarget(undefined);
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "The offline files could not be deleted.");
    } finally { setDeleting(false); }
  }

  async function saveToDownloads(resource: (typeof resources)[number]) {
    if (!resource.localStorageKey) return;
    setSavingId(resource.id);
    setSaveError("");
    try { await savePdfToDownloads(resource.localStorageKey, resolveSaveFilename(resource), resource.mimeType); }
    catch (reason) { setSaveError(reason instanceof Error ? reason.message : "The file could not be saved to Downloads."); }
    finally { setSavingId(undefined); }
  }

  function openInSystemViewer() {
    if (!preparedFile) return;
    const url = URL.createObjectURL(preparedFile);
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setOpenTarget(undefined);
  }

  async function openWithOtherApp() {
    if (!preparedFile || !openTarget) return;
    setOpenError("");
    try {
      await navigator.share({ files: [preparedFile], title: openTarget.title });
      setOpenTarget(undefined);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setOpenError(reason instanceof Error ? reason.message : "Could not open in another app.");
    }
  }

  const exportButton = downloadedCourses.length > 0 && (
    <button type="button" className="clay-button mint library-export" disabled={exporting} onClick={() => void exportAllAsZip()}>
      {exporting ? <span className="mini-spinner"/> : <Download/>}
      <span>{exporting ? "Creating ZIP..." : "Download all as ZIP"}</span>
    </button>
  );
  const exportStatus = (exportProgress || exportError) && (
    <div className={`library-export-status ${exportError ? "error" : ""}`} role={exportError ? "alert" : "status"} aria-live="polite">{exportError || exportProgress}</div>
  );

  return <main className="shell with-app-sidebar library-page">
    <PageClouds/>
    <AppSidebar/>
    <header className="topbar library-topbar"><div><span className="eyebrow">OFFLINE CONTENT</span><h1>Offline library</h1></div>{exportButton}</header>
    {exportStatus}
    {libraryLoading ? <div className="empty"><DotsLoader label="Loading your offline library..." /></div> : downloadedCourses.length ? <div className="library-workspace">
      <aside className={`course-rail paper-card ${coursePickerOpen ? "picker-open" : ""}`}><div className="course-rail-title"><span>COURSES</span><b>{downloadedCourses.length}</b></div><button className="mobile-course-picker" type="button" aria-expanded={coursePickerOpen} aria-controls="mobile-course-options" onClick={() => setCoursePickerOpen((open) => !open)}><span className="rail-course-icon"><BookOpen/></span><span className="mobile-course-picker-copy"><small>{selectedCourse?.code ?? `${downloadedCourses.length} COURSES`}</small><strong>{selectedCourse?.name ?? "Choose a course"}</strong><em>{selectedCourse ? `${selectedResources.length} offline ${selectedResources.length === 1 ? "file" : "files"}` : "Tap to view your downloaded courses"}</em></span><ChevronDown className="mobile-picker-chevron"/></button><div className="course-options" id="mobile-course-options">{downloadedCourses.map((course) => {
        const count = resources.filter((resource) => resource.courseId === course.id).length;
        const active = course.id === selectedCourseId;
        return <button className={`library-course-card ${active ? "active" : ""}`} aria-pressed={active} key={course.id} onClick={() => { setSelectedCourseId(course.id); setCoursePickerOpen(false); }}><span className="rail-course-icon"><BookOpen/></span><span><small>{course.code}</small><strong>{course.name}</strong><em>{count} offline {count === 1 ? "file" : "files"}</em></span><ArrowRight/></button>;
      })}</div></aside>
      <section className="library-detail paper-card">
        {selectedCourse ? <><header className="library-detail-head"><div><span className="course-code">{selectedCourse.code}</span><h2>{selectedCourse.name}</h2><p>{selectedResources.length} downloaded {selectedResources.length === 1 ? "file" : "files"}</p></div><button className="delete-course" onClick={() => setDeleteTarget({ kind: "course", id: selectedCourse.id, title: selectedCourse.name })}><Trash2/>Delete course files</button></header>{saveError && <div className="library-save-error">{saveError}</div>}<div className="course-folders">{sections.filter((section) => section.courseId === selectedCourse.id).map((section) => <div className="folder" key={section.id}><h3><ChevronDown/>{section.name}</h3>{selectedResources.filter((resource) => resource.sectionId === section.id).map((resource) => <div className="file-row" key={resource.id}><button type="button" className="file" onClick={() => setOpenTarget(resource)}><span className="pdf-icon"><FileTypeIcon resource={resource}/></span><span><strong>{resource.title}</strong><small>{resource.fileSize ? `${(resource.fileSize / 1048576).toFixed(1)} MB` : "Available offline"}</small></span><b>Open <ArrowRight/></b></button><button className="save-file" disabled={savingId === resource.id} aria-label={`Save ${resource.title} to Downloads`} title="Save to Downloads" onClick={() => void saveToDownloads(resource)}>{savingId === resource.id ? <span className="mini-spinner"/> : <Download/>}<span>Save</span></button><button className="delete-file" aria-label={`Delete ${resource.title}`} title="Delete specific file" onClick={() => setDeleteTarget({ kind: "file", id: resource.id, title: resource.title })}><Trash2/><span>Delete</span></button></div>)}</div>)}</div></> : <div className="library-detail-empty"><BookOpen/><h2>Select a course</h2><p>Choose a course above to view its offline folders and files.</p></div>}
      </section>
    </div> : <div className="empty">No course files have been downloaded yet. Return to Courses and choose Sync all.</div>}
    {exportButton && <div className="library-export-footer">{exportStatus}{exportButton}</div>}
    {openTarget && (
      <div
        className="confirm-backdrop"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpenTarget(undefined);
        }}
      >
        <section
          className="confirm-dialog paper-card open-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="open-pdf-title"
          aria-describedby="open-pdf-description"
        >
          <button
            type="button"
            className="confirm-close"
            aria-label="Close open options"
            onClick={() => setOpenTarget(undefined)}
          >
            <X />
          </button>
          <div className="confirm-icon open-icon">
            <FileTypeIcon resource={openTarget} />
          </div>
          <span className="eyebrow">{isPdfResource(openTarget) ? "OPEN PDF" : "OPEN FILE"}</span>
          <h2 id="open-pdf-title">{openTarget.title}</h2>
          <p id="open-pdf-description">
            {isPdfResource(openTarget)
              ? "Choose whether to open this PDF in the app viewer or with your system PDF viewer."
              : "Choose whether to open this file in the app viewer or with your system viewer."}
          </p>
          {openError && <div className="confirm-error">{openError}</div>}
          <div className="open-actions">
            <Link
              className="clay-button"
              href={`/reader/${openTarget.id}`}
              onClick={() => setOpenTarget(undefined)}
            >
              <BookOpen />
              <span>{isPdfResource(openTarget) ? "App PDF viewer" : "App viewer"}</span>
            </Link>
            <button
              type="button"
              className="clay-button mint"
              disabled={!preparedFile}
              onClick={openInSystemViewer}
            >
              <ExternalLink />
              <span>Browser / system viewer</span>
            </button>
            {canShareFiles(preparedFile) && (
              <button
                type="button"
                className="clay-button"
                disabled={!preparedFile}
                onClick={() => void openWithOtherApp()}
              >
                <Share2 />
                <span>{isPdfResource(openTarget) ? "Other PDF app" : "Other app"}</span>
              </button>
            )}
          </div>
        </section>
      </div>
    )}
    {deleteTarget && (
      <DeleteConfirmDialog
        title={deleteTarget.kind === "course" ? "Delete this course's downloads?" : "Delete this offline file?"}
        description={`${
          deleteTarget.kind === "course"
            ? `Every downloaded file for “${deleteTarget.title}” will be removed from this browser.`
            : `“${deleteTarget.title}” will be removed from this browser.`
        } You can download ${deleteTarget.kind === "course" ? "them" : "it"} again during the next sync.`}
        deleting={deleting}
        error={deleteError}
        onCancel={() => setDeleteTarget(undefined)}
        onConfirm={() => void confirmDelete()}
      />
    )}
  </main>;
}
