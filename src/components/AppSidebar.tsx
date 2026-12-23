"use client";

import Link from "next/link";
import { Download, Info, LayoutGrid, Library } from "lucide-react";
import { usePathname } from "next/navigation";
import { db } from "@/lib/db/schema";
import { useLiveData, useSyncState } from "@/hooks/useLiveData";

export function AppSidebar() {
  const pathname = usePathname();
  const { running, phase } = useSyncState();
  const locked = running && (phase === "discovering" || phase === "comparing");
  const jobs = useLiveData(() => db.downloadQueue.toArray(), []);
  const activeJobs = jobs.filter((job) => job.status !== "completed").length;
  const links = [
    { href: "/", label: "Courses", icon: LayoutGrid, active: pathname === "/" },
    { href: "/library", label: "Library", icon: Library, active: pathname.startsWith("/library") || pathname.startsWith("/reader") },
    { href: "/downloads", label: "Downloads", icon: Download, active: pathname.startsWith("/downloads"), badge: activeJobs },
    { href: "/about", label: "About", icon: Info, active: pathname.startsWith("/about") }
  ];

  return <aside className="app-sidebar global-sidebar paper-card" aria-label="Main navigation">
    {links.map(({ href, label, icon: Icon, active, badge }) => (
      <Link
        className={`side-link ${active ? "active" : ""}`}
        aria-current={active ? "page" : undefined}
        aria-disabled={locked || undefined}
        tabIndex={locked ? -1 : undefined}
        href={href}
        key={href}
        onClick={(event) => {
          if (locked) event.preventDefault();
        }}
      >
        <Icon />
        <small>{label}</small>
        {Boolean(badge) && <b>{badge}</b>}
      </Link>
    ))}
  </aside>;
}
