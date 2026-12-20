import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";
import { lmsFetch } from "@/lib/lms/http";
import { parseCourses } from "@/lib/lms/parser";

export async function GET(request: NextRequest) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const response = await lmsFetch(session.baseUrl, "/my/", session.cookie, { redirect: "follow" });
  if (response.url.includes("/login/")) return unauthorized();
  return NextResponse.json({ courses: parseCourses(await response.text(), session.baseUrl) });
}
