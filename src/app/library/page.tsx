"use client";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ChevronDown, FileText } from "lucide-react";
import { db } from "@/lib/db/schema";
import { useLiveData } from "@/hooks/useLiveData";

export default function Library() {
  const courses = useLiveData(() => db.courses.toArray(), []); const sections = useLiveData(() => db.sections.toArray(), []); const resources = useLiveData(() => db.resources.where("status").equals("completed").toArray(), []);
  return <main className="shell"><header className="topbar"><div><Link className="back" href="/"><ArrowLeft/>Dashboard</Link><h1>Offline library</h1></div></header>{courses.map((course) => { const courseResources = resources.filter((r) => r.courseId === course.id); if (!courseResources.length) return null; return <section className="library-course" key={course.id}><span className="course-code">{course.code}</span><h2>{course.name}</h2>{sections.filter((s) => s.courseId === course.id).map((section) => <div className="folder" key={section.id}><h3><ChevronDown/>{section.name}</h3>{courseResources.filter((r) => r.sectionId === section.id).map((resource) => <Link className="file" href={`/reader/${resource.id}`} key={resource.id}><span className="pdf-icon"><FileText/></span><span><strong>{resource.title}</strong><small>{resource.fileSize ? `${(resource.fileSize / 1048576).toFixed(1)} MB` : "Available offline"}</small></span><b>Open <ArrowRight/></b></Link>)}</div>)}</section>; })}{!resources.length && <div className="empty">No slides have been downloaded yet. Return to the dashboard and choose Sync all.</div>}</main>;
}
