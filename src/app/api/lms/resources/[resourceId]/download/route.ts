import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";

export async function POST(request: NextRequest, context: { params: Promise<{ resourceId: string }> }) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const { resourceId } = await context.params;
  if (!/^\d+$/.test(resourceId)) return NextResponse.json({ error: "Invalid resource ID." }, { status: 400 });
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await fetch(new URL(`/mod/resource/view.php?id=${resourceId}`, session.baseUrl), { headers: { cookie: session.cookie }, redirect: "follow", signal: controller.signal });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.toLowerCase().includes("application/pdf")) return NextResponse.json({ error: "This resource is not an accessible PDF." }, { status: 422 });
    const headers = new Headers({ "content-type": "application/vnd.lms-offline-resource", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    for (const name of ["content-length", "etag", "last-modified"]) { const value = response.headers.get(name); if (value) headers.set(name, value); }
    return new Response(response.body, { headers });
  } finally { clearTimeout(timeout); }
}
