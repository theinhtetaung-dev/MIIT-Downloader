import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest, unauthorized } from "@/lib/lms/api";
import { lmsFetch } from "@/lib/lms/http";
import { parseCourses, parseSesskey, parseTimelineCourses } from "@/lib/lms/parser";

export async function GET(request: NextRequest) {
  const session = sessionFromRequest(request); if (!session) return unauthorized();
  const response = await lmsFetch(session.baseUrl, "/my/", session.cookie, { redirect: "follow" });
  if (response.url.includes("/login/")) return unauthorized();
  const dashboardHtml = await response.text();
  const sesskey = parseSesskey(dashboardHtml);
  if (sesskey) {
    try {
      const timelineResponse = await lmsFetch(session.baseUrl, `/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_course_get_enrolled_courses_by_timeline_classification`, session.cookie, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify([{ index: 0, methodname: "core_course_get_enrolled_courses_by_timeline_classification", args: {
          offset: 0,
          limit: 0,
          classification: "inprogress",
          sort: "fullname",
          customfieldname: "",
          customfieldvalue: "",
          requiredfields: ["id", "fullname", "shortname", "showcoursecategory", "showshortname", "visible", "enddate"]
        } }])
      });
      if (timelineResponse.ok) {
        const courses = parseTimelineCourses(await timelineResponse.json(), session.baseUrl);
        if (courses) return NextResponse.json({ courses });
      }
    } catch { /* Older Moodle versions may not expose the timeline service. */ }
  }
  return NextResponse.json({ courses: parseCourses(dashboardHtml, session.baseUrl) });
}
