import { NextRequest, NextResponse } from "next/server";
import { sessionFromRequest } from "@/lib/lms/api";
export async function GET(request: NextRequest) { return NextResponse.json({ authenticated: Boolean(sessionFromRequest(request)) }); }
