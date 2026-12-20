import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";
import { lmsFetch } from "@/lib/lms/http";
import { parseCourseResources } from "@/lib/lms/parser";

export async function GET(request: NextRequest, context: { params: Promise<{ courseId: string }> }) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const { courseId } = await context.params;
  if (!/^\d+$/.test(courseId)) return NextResponse.json({ error: "Invalid course ID." }, { status: 400 });
  const response = await lmsFetch(session.baseUrl, `/course/view.php?id=${courseId}`, session.cookie, { redirect: "follow" });
  const sections = parseCourseResources(await response.text(), session.baseUrl);
  for (const section of sections) {
    section.resources = await Promise.all(section.resources.map(async (resource) => {
      try {
        const file = await fetch(new URL(resource.resourceUrl, session.baseUrl), { method: "HEAD", headers: { cookie: session.cookie }, redirect: "follow", signal: AbortSignal.timeout(15_000) });
        const disposition = file.headers.get("content-disposition") ?? "";
        const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
        const plainName = disposition.match(/filename=["']?([^"';]+)/i)?.[1];
        return {
          ...resource,
          directFileUrl: file.url,
          filename: encodedName ? decodeURIComponent(encodedName) : plainName,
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
