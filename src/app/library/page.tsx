"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, Download, FileText, Trash2, X } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { deletePdf, savePdfToDownloads } from "@/lib/storage/opfs";
import { useLiveData } from "@/hooks/useLiveData";

type DeleteTarget = { kind: "file" | "course"; id: string; title: string };

export default function Library() {
  const courses = useLiveData(() => db.courses.toArray(), []);
  const sections = useLiveData(() => db.sections.toArray(), []);
  const resources = useLiveData(() => db.resources.where("status").equals("completed").toArray(), []);
  const [selectedCourseId, setSelectedCourseId] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [savingId, setSavingId] = useState<string>();
  const [saveError, setSaveError] = useState("");
  const [coursePickerOpen, setCoursePickerOpen] = useState(false);
  const downloadedCourses = courses.filter((course) => resources.some((resource) => resource.courseId === course.id));
  const selectedCourse = downloadedCourses.find((course) => course.id === selectedCourseId);
  const selectedResources = selectedCourse ? resources.filter((resource) => resource.courseId === selectedCourse.id) : [];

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
    try { await savePdfToDownloads(resource.localStorageKey, resource.filename || `${resource.title}.pdf`); }
    catch (reason) { setSaveError(reason instanceof Error ? reason.message : "The file could not be saved to Downloads."); }
    finally { setSavingId(undefined); }
  }

  return <main className="shell with-app-sidebar library-page">
    <PageClouds/>
    <AppSidebar/>
    <header className="topbar library-topbar"><div><span className="eyebrow">OFFLINE CONTENT</span><h1>Offline library</h1><p>Select a course to browse its downloaded folders and files.</p></div></header>
    {downloadedCourses.length ? <div className="library-workspace">
      <aside className={`course-rail paper-card ${coursePickerOpen ? "picker-open" : ""}`}><div className="course-rail-title"><span>COURSES</span><b>{downloadedCourses.length}</b></div><button className="mobile-course-picker" type="button" aria-expanded={coursePickerOpen} aria-controls="mobile-course-options" onClick={() => setCoursePickerOpen((open) => !open)}><span className="rail-course-icon"><BookOpen/></span><span className="mobile-course-picker-copy"><small>{selectedCourse?.code ?? `${downloadedCourses.length} COURSES`}</small><strong>{selectedCourse?.name ?? "Choose a course"}</strong><em>{selectedCourse ? `${selectedResources.length} offline ${selectedResources.length === 1 ? "file" : "files"}` : "Tap to view your downloaded courses"}</em></span><ChevronDown className="mobile-picker-chevron"/></button><div className="course-options" id="mobile-course-options">{downloadedCourses.map((course) => {
        const count = resources.filter((resource) => resource.courseId === course.id).length;
        const active = course.id === selectedCourseId;
        return <button className={`library-course-card ${active ? "active" : ""}`} aria-pressed={active} key={course.id} onClick={() => { setSelectedCourseId(course.id); setCoursePickerOpen(false); }}><span className="rail-course-icon"><BookOpen/></span><span><small>{course.code}</small><strong>{course.name}</strong><em>{count} offline {count === 1 ? "file" : "files"}</em></span><ArrowRight/></button>;
      })}</div></aside>
      <section className="library-detail paper-card">
        {selectedCourse ? <><header className="library-detail-head"><div><span className="course-code">{selectedCourse.code}</span><h2>{selectedCourse.name}</h2><p>{selectedResources.length} downloaded {selectedResources.length === 1 ? "file" : "files"}</p></div><button className="delete-course" onClick={() => setDeleteTarget({ kind: "course", id: selectedCourse.id, title: selectedCourse.name })}><Trash2/>Delete course files</button></header>{saveError && <div className="library-save-error">{saveError}</div>}<div className="course-folders">{sections.filter((section) => section.courseId === selectedCourse.id).map((section) => <div className="folder" key={section.id}><h3><ChevronDown/>{section.name}</h3>{selectedResources.filter((resource) => resource.sectionId === section.id).map((resource) => <div className="file-row" key={resource.id}><Link className="file" href={`/reader/${resource.id}`}><span className="pdf-icon"><FileText/></span><span><strong>{resource.title}</strong><small>{resource.fileSize ? `${(resource.fileSize / 1048576).toFixed(1)} MB` : "Available offline"}</small></span><b>Open <ArrowRight/></b></Link><button className="save-file" disabled={savingId === resource.id} aria-label={`Save ${resource.title} to Downloads`} title="Save to Downloads" onClick={() => void saveToDownloads(resource)}>{savingId === resource.id ? <span className="mini-spinner"/> : <Download/>}<span>Save</span></button><button className="delete-file" aria-label={`Delete ${resource.title}`} title="Delete specific file" onClick={() => setDeleteTarget({ kind: "file", id: resource.id, title: resource.title })}><Trash2/><span>Delete</span></button></div>)}</div>)}</div></> : <div className="library-detail-empty"><BookOpen/><h2>Select a course</h2><p>Choose a course above to view its offline folders and files.</p></div>}
      </section>
    </div> : <div className="empty">No course files have been downloaded yet. Return to Courses and choose Sync all.</div>}
    {deleteTarget && <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setDeleteTarget(undefined); }}><section className="confirm-dialog paper-card" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-description"><button className="confirm-close" aria-label="Close confirmation" disabled={deleting} onClick={() => setDeleteTarget(undefined)}><X/></button><div className="confirm-icon"><Trash2/></div><span className="eyebrow">CONFIRM DELETE</span><h2 id="delete-title">{deleteTarget.kind === "course" ? "Delete this course's downloads?" : "Delete this offline file?"}</h2><p id="delete-description">{deleteTarget.kind === "course" ? `Every downloaded file for “${deleteTarget.title}” will be removed from this browser.` : `“${deleteTarget.title}” will be removed from this browser.`} You can download {deleteTarget.kind === "course" ? "them" : "it"} again during the next sync.</p>{deleteError && <div className="confirm-error">{deleteError}</div>}<div className="confirm-actions"><button className="clay-button" disabled={deleting} onClick={() => setDeleteTarget(undefined)}>Keep files</button><button className="clay-button danger" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? <span className="mini-spinner"/> : <Trash2/>}{deleting ? "Deleting..." : "Delete"}</button></div></section></div>}
  </main>;
}
