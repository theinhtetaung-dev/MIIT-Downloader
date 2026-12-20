import { NextRequest, NextResponse } from "next/server";
import { loginSchema } from "@/lib/validation/schemas";
import { cookieFromResponse, followLmsRedirects, lmsFetch, mergeCookies, validateBaseUrl } from "@/lib/lms/http";
import { createSession } from "@/lib/lms/session";

export async function POST(request: NextRequest) {
  try {
    const input = loginSchema.parse(await request.json());
    const baseUrl = validateBaseUrl(input.baseUrl);
    const page = await lmsFetch(baseUrl, "/login/index.php");
    const html = await page.text();
    const token = html.match(/name=["']logintoken["']\s+value=["']([^"']+)/i)?.[1] ?? "";
    const body = new URLSearchParams({ username: input.username, password: input.password, ...(token ? { logintoken: token } : {}) });
    const pageCookie = cookieFromResponse(page);
    const loginResponse = await lmsFetch(baseUrl, "/login/index.php", pageCookie, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } });
    const loginFlow = await followLmsRedirects(baseUrl, loginResponse, mergeCookies(pageCookie, loginResponse));
    const verificationResponse = await lmsFetch(baseUrl, "/my/", loginFlow.cookie);
    const verification = await followLmsRedirects(baseUrl, verificationResponse, loginFlow.cookie);
    const verificationHtml = await verification.response.text();
    const finalUrl = verification.response.url || baseUrl;
    const loginFormPresent = /<form[^>]+(?:id=["']login["']|action=["'][^"']*\/login\/index\.php)/i.test(verificationHtml);
    if (!verification.cookie.includes("MoodleSession") || new URL(finalUrl, baseUrl).pathname.startsWith("/login/") || loginFormPresent) {
      return NextResponse.json({ error: "Login failed. Check your username and password." }, { status: 401 });
    }
    const cookie = verification.cookie;
    const sessionToken = createSession(baseUrl, cookie);
    const result = NextResponse.json({ success: true });
    result.cookies.set("lms_app_session", sessionToken, { httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 28_800 });
    return result;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to connect to the LMS." }, { status: 400 });
  }
}
