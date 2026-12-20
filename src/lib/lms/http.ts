import { isIP } from "node:net";

export function validateBaseUrl(value: string) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error("Only HTTP or HTTPS LMS URLs are supported.");
  if (url.username || url.password) throw new Error("Credentials must not be included in the LMS URL.");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || isPrivateIp(host)) throw new Error("Private LMS addresses are not allowed.");
  return url.origin;
}

function isPrivateIp(host: string) {
  if (!isIP(host)) return false;
  return /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    || host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
}

export async function lmsFetch(baseUrl: string, path: string, cookie?: string, init: RequestInit = {}) {
  const url = new URL(path, baseUrl);
  if (url.origin !== new URL(baseUrl).origin) throw new Error("Cross-host LMS request blocked.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    return await fetch(url, { ...init, redirect: "manual", signal: controller.signal, headers: { ...init.headers, ...(cookie ? { cookie } : {}) } });
  } finally { clearTimeout(timeout); }
}

export function cookieFromResponse(response: Response) {
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.map((item) => item.split(";", 1)[0]).join("; ");
}

export function mergeCookies(current: string, response: Response) {
  const cookies = new Map<string, string>();
  for (const pair of current.split(";")) {
    const index = pair.indexOf("=");
    if (index > 0) cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
  for (const pair of cookieFromResponse(response).split(";")) {
    const index = pair.indexOf("=");
    if (index > 0) cookies.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  }
  return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
}

export async function followLmsRedirects(baseUrl: string, initial: Response, initialCookie: string, maximum = 6) {
  let response = initial;
  let cookie = mergeCookies(initialCookie, response);
  for (let count = 0; count < maximum && response.status >= 300 && response.status < 400; count++) {
    const location = response.headers.get("location");
    if (!location) break;
    response = await lmsFetch(baseUrl, location, cookie, { method: "GET" });
    cookie = mergeCookies(cookie, response);
  }
  return { response, cookie };
}
