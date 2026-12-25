import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";
import { filenameFromUrl, normalizeMimeType, parseContentDispositionFilename } from "@/lib/lms/file";

export async function POST(request: NextRequest, context: { params: Promise<{ resourceId: string }> }) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const { resourceId } = await context.params;
  if (!resourceId || resourceId.length > 200 || !/^[a-zA-Z0-9._:-]+$/.test(resourceId)) {
    return NextResponse.json({ error: "Invalid resource ID." }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as { resourceUrl?: unknown; directFileUrl?: unknown } | null;
  const baseOrigin = new URL(session.baseUrl).origin;
  const rawTarget =
    (typeof body?.directFileUrl === "string" && body.directFileUrl.trim()) ||
    (typeof body?.resourceUrl === "string" && body.resourceUrl.trim()) ||
    undefined;

  let targetUrl: URL;
  if (rawTarget) {
    try {
      targetUrl = new URL(rawTarget, session.baseUrl);
    } catch {
      return NextResponse.json({ error: "Invalid resource URL." }, { status: 400 });
    }
    if (targetUrl.origin !== baseOrigin) {
      return NextResponse.json({ error: "Cross-host LMS request blocked." }, { status: 400 });
    }
    const path = targetUrl.pathname.toLowerCase();
    if (path.includes("/login/")) return unauthorized();
    if (!path.includes("/mod/resource/view.php") && !path.includes("/pluginfile.php/")) {
      return NextResponse.json({ error: "Unsupported LMS resource URL." }, { status: 400 });
    }
  } else {
    if (!/^\d+$/.test(resourceId)) {
      return NextResponse.json({ error: "Invalid resource ID." }, { status: 400 });
    }
    targetUrl = new URL(`/mod/resource/view.php?id=${resourceId}`, session.baseUrl);
  }

  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    let response = await fetch(targetUrl, { headers: { cookie: session.cookie }, redirect: "manual", signal: controller.signal });
    let currentUrl = targetUrl;
    for (let hop = 0; hop < 6 && response.status >= 300 && response.status < 400; hop++) {
      const location = response.headers.get("location");
      if (!location) break;
      const nextUrl = new URL(location, currentUrl);
      if (nextUrl.origin !== baseOrigin) {
        await response.body?.cancel();
        return NextResponse.json({ error: "Cross-host LMS redirect blocked." }, { status: 400 });
      }
      await response.body?.cancel();
      currentUrl = nextUrl;
      response = await fetch(currentUrl, { headers: { cookie: session.cookie }, redirect: "manual", signal: controller.signal });
    }
    if (response.status === 401) return unauthorized();
    const finalPath = currentUrl.pathname.toLowerCase();
    if (finalPath.includes("/login/")) return unauthorized();
    const rawType = response.headers.get("content-type") ?? "";
    const mime = normalizeMimeType(rawType);
    const filename = parseContentDispositionFilename(response.headers.get("content-disposition")) ?? filenameFromUrl(currentUrl.href);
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
