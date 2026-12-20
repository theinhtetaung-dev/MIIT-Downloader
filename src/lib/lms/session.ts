import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export interface LmsSession { baseUrl: string; cookie: string; expiresAt: number }
const sessionLifetime = 8 * 60 * 60 * 1000;

function encryptionKey() {
  const deploymentIdentity = process.env.VERCEL_PROJECT_ID || "local-development";
  return createHash("sha256").update(`lecture-sync-session-v1:${deploymentIdentity}`).digest();
}

export function createSession(baseUrl: string, cookie: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ baseUrl, cookie, expiresAt: Date.now() + sessionLifetime } satisfies LmsSession), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${encrypted.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

export function getSession(token?: string): LmsSession | undefined {
  try {
    if (!token || token.length > 4096) return undefined;
    const [encodedIv, encodedData, encodedTag, extra] = token.split(".");
    if (!encodedIv || !encodedData || !encodedTag || extra) return undefined;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(encodedIv, "base64url"));
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(encodedData, "base64url")), decipher.final()]).toString("utf8");
    const session = JSON.parse(decrypted) as LmsSession;
    if (typeof session.baseUrl !== "string" || typeof session.cookie !== "string" || typeof session.expiresAt !== "number" || session.expiresAt <= Date.now()) return undefined;
    return session;
  } catch { return undefined; }
}
