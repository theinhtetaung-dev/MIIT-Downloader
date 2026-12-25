import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";
import { lmsFetch } from "@/lib/lms/http";
import { filenameFromUrl, parseContentDispositionFilename } from "@/lib/lms/file";
import { parseCourseDiscovery, parseFolderResources } from "@/lib/lms/parser";
import type { DiscoveredSection } from "@/types/models";

export async function GET(request: NextRequest, context: { params: Promise<{ courseId: string }> }) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const { courseId } = await context.params;
  if (!/^\d+$/.test(courseId)) return NextResponse.json({ error: "Invalid course ID." }, { status: 400 });
  const response = await lmsFetch(session.baseUrl, `/course/view.php?id=${courseId}`, session.cookie, { redirect: "follow" });
  const { sections: directSections, folders } = parseCourseDiscovery(await response.text(), session.baseUrl);

  const expandedFolders = await Promise.all(
    folders.map(async (folder) => {
      try {
        const folderResponse = await lmsFetch(session.baseUrl, folder.folderUrl, session.cookie, { redirect: "follow" });
        if (!folderResponse.ok) return [];
        return parseFolderResources(await folderResponse.text(), session.baseUrl, folder.sectionName).map((sec) => ({
          ...sec,
          order: folder.sectionOrder,
        }));
      } catch {
        return [];
      }
    })
  );

  const combined = [...directSections, ...expandedFolders.flat()].sort((a, b) => a.order - b.order);
  const sections: DiscoveredSection[] = combined.map(({ name, resources }) => ({ name, resources }));

  for (const section of sections) {
    section.resources = await Promise.all(section.resources.map(async (resource) => {
      try {
        const file = await fetch(new URL(resource.resourceUrl, session.baseUrl), { method: "HEAD", headers: { cookie: session.cookie }, redirect: "follow", signal: AbortSignal.timeout(15_000) });
        const finalPath = new URL(file.url || resource.resourceUrl, session.baseUrl).pathname.toLowerCase();
        if (!file.ok || finalPath.includes("/login/")) return resource;
        const filename = parseContentDispositionFilename(file.headers.get("content-disposition")) ?? filenameFromUrl(file.url);
        return {
          ...resource,
          directFileUrl: file.url,
          filename: filename ?? resource.filename,
          mimeType: file.headers.get("content-type") ?? undefined,
          fileSize: Number(file.headers.get("content-length")) || undefined,
          etag: file.headers.get("etag") ?? undefined,
          lastModified: file.headers.get("last-modified") ?? undefined
        };
      } catch { return resource; }
    }));
  }
  return NextResponse.json({ courseId, sections });
}
