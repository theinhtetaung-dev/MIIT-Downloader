"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, FileText, LayoutGrid, List, Trash2, X } from "lucide-react";
import { db } from "@/lib/db/schema";
import { deletePdf } from "@/lib/storage/opfs";
import { useLiveData } from "@/hooks/useLiveData";

type DeleteTarget = { kind: "file" | "course"; id: string; title: string };

export default function Library() {
  const courses = useLiveData(() => db.courses.toArray(), []);
  const sections = useLiveData(() => db.sections.toArray(), []);
  const resources = useLiveData(() => db.resources.where("status").equals("completed").toArray(), []);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [expandedCourses, setExpandedCourses] = useState<Set<string>>(new Set());

  function toggleCourse(courseId: string) {
    setExpandedCourses((current) => {
      const next = new Set(current);
      if (next.has(courseId)) next.delete(courseId); else next.add(courseId);
      return next;
    });
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const selectedResources = deleteTarget.kind === "file"
        ? resources.filter((resource) => resource.id === deleteTarget.id)
        : resources.filter((resource) => resource.courseId === deleteTarget.id);
      await Promise.all(selectedResources.map((resource) => resource.localStorageKey ? deletePdf(resource.localStorageKey) : Promise.resolve()));
      const resourceIds = selectedResources.map((resource) => resource.id);
      await db.transaction("rw", db.resources, db.downloadQueue, db.readingProgress, db.sections, async () => {
        await db.resources.bulkDelete(resourceIds);
        await db.readingProgress.bulkDelete(resourceIds);
        if (resourceIds.length) await db.downloadQueue.where("resourceId").anyOf(resourceIds).delete();
        if (deleteTarget.kind === "course") await db.sections.where("courseId").equals(deleteTarget.id).delete();
      });
      setDeleteTarget(undefined);
    } catch (reason) {
      setDeleteError(reason instanceof Error ? reason.message : "The offline files could not be deleted.");
    } finally {
      setDeleting(false);
    }
  }

  return <main className="shell">
    <header className="topbar library-topbar"><div><Link className="back" href="/"><ArrowLeft/>Back to dashboard</Link><h1>Offline library</h1><p>Open a course to see its downloaded folders and files.</p></div><div className="view-switch" aria-label="Library view"><button className={view === "cards" ? "active" : ""} aria-pressed={view === "cards"} onClick={() => setView("cards")}><LayoutGrid/>Card view</button><button className={view === "table" ? "active" : ""} aria-pressed={view === "table"} onClick={() => setView("table")}><List/>Table view</button></div></header>
    <div className={`library-list ${view}-view`}>{courses.map((course) => {
      const courseResources = resources.filter((resource) => resource.courseId === course.id);
      if (!courseResources.length) return null;
      const expanded = expandedCourses.has(course.id);
      return <section className={`library-course ${expanded ? "expanded" : "collapsed"}`} key={course.id}>
        <div className="library-course-head"><button className="course-toggle" aria-expanded={expanded} onClick={() => toggleCourse(course.id)}><span className="course-expand-icon">{expanded ? <ChevronDown/> : <ChevronRight/>}</span><span><span className="course-code">{course.code}</span><strong>{course.name}</strong><small>{courseResources.length} downloaded {courseResources.length === 1 ? "file" : "files"}</small></span></button><button className="delete-course" onClick={() => setDeleteTarget({ kind: "course", id: course.id, title: course.name })}><Trash2/>Delete course</button></div>
        {expanded && <div className="course-folders">{sections.filter((section) => section.courseId === course.id).map((section) => <div className="folder" key={section.id}>
          <h3><ChevronDown/>{section.name}</h3>
          {courseResources.filter((resource) => resource.sectionId === section.id).map((resource) => <div className="file-row" key={resource.id}>
            <Link className="file" href={`/reader/${resource.id}`}><span className="pdf-icon"><FileText/></span><span><strong>{resource.title}</strong><small>{resource.fileSize ? `${(resource.fileSize / 1048576).toFixed(1)} MB` : "Available offline"}</small></span><b>Open <ArrowRight/></b></Link>
            <button className="delete-file" aria-label={`Delete ${resource.title}`} title="Delete specific file" onClick={() => setDeleteTarget({ kind: "file", id: resource.id, title: resource.title })}><Trash2/><span>Delete</span></button>
          </div>)}
        </div>)}</div>}
      </section>;
    })}</div>
    {!resources.length && <div className="empty">No course files have been downloaded yet. Return to the dashboard and choose Sync all.</div>}
    {deleteTarget && <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setDeleteTarget(undefined); }}>
      <section className="confirm-dialog paper-card" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-description">
        <button className="confirm-close" aria-label="Close confirmation" disabled={deleting} onClick={() => setDeleteTarget(undefined)}><X/></button>
        <div className="confirm-icon"><Trash2/></div><span className="eyebrow">CONFIRM DELETE</span>
        <h2 id="delete-title">{deleteTarget.kind === "course" ? "Delete this course's downloads?" : "Delete this offline file?"}</h2>
        <p id="delete-description">{deleteTarget.kind === "course" ? `Every downloaded file for “${deleteTarget.title}” will be removed from this browser.` : `“${deleteTarget.title}” will be removed from this browser.`} You can download {deleteTarget.kind === "course" ? "them" : "it"} again during the next sync.</p>
        {deleteError && <div className="confirm-error">{deleteError}</div>}
        <div className="confirm-actions"><button className="clay-button" disabled={deleting} onClick={() => setDeleteTarget(undefined)}>Keep files</button><button className="clay-button danger" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? <span className="mini-spinner"/> : <Trash2/>}{deleting ? "Deleting..." : "Delete"}</button></div>
      </section>
    </div>}
  </main>;
}
