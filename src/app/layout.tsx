import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./course-sync.css";
import "./login-preferences.css";
import "./sync-progress.css";
import "./secondary-pages.css";

export const metadata: Metadata = { title: "Lecture Sync", description: "Keep Moodle lecture slides available offline", manifest: "/manifest.webmanifest" };
export const viewport: Viewport = { themeColor: "#315cfd", width: "device-width", initialScale: 1 };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
