import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";
import { filenameFromUrl, normalizeMimeType, parseContentDispositionFilename } from "@/lib/lms/file";

export async function POST(request: NextRequest, context: { params: Promise<{ resourceId: string }> }) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const { resourceId } = await context.params;
  if (!/^\d+$/.test(resourceId)) return NextResponse.json({ error: "Invalid resource ID." }, { status: 400 });
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(new URL(`/mod/resource/view.php?id=${resourceId}`, session.baseUrl), { headers: { cookie: session.cookie }, redirect: "follow", signal: controller.signal });
    if (response.status === 401) return unauthorized();
    const finalPath = new URL(response.url || session.baseUrl).pathname.toLowerCase();
    if (finalPath.includes("/login/")) return unauthorized();
    const rawType = response.headers.get("content-type") ?? "";
    const mime = normalizeMimeType(rawType);
    const filename = parseContentDispositionFilename(response.headers.get("content-disposition")) ?? filenameFromUrl(response.url);
    const isFileDownload = finalPath.includes("/pluginfile.php/") || Boolean(filename);
    if (!response.ok || (mime === "text/html" && !isFileDownload)) {
      return NextResponse.json({ error: "This resource is not an accessible file." }, { status: 422 });
    }
    const headers = new Headers({ "content-type": "application/vnd.lms-offline-resource", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    if (rawType) headers.set("x-lms-content-type", rawType);
    if (filename) headers.set("x-lms-filename", encodeURIComponent(filename));
    for (const name of ["content-length", "etag", "last-modified"]) { const value = response.headers.get(name); if (value) headers.set(name, value); }
    return new Response(response.body, { headers });
  } finally { clearTimeout(timeout); }
}
