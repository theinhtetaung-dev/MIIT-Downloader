import { NextRequest, NextResponse } from "next/server";
import { getSession } from "./session";

export function sessionFromRequest(request: NextRequest) {
  return getSession(request.cookies.get("lms_app_session")?.value);
}
export function unauthorized() { return NextResponse.json({ error: "Your LMS session has expired. Please log in again." }, { status: 401 }); }
