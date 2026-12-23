import type { Metadata, Viewport } from "next";
import { Mali } from "next/font/google";
import "./globals.css";
import "./course-sync.css";
import "./login-preferences.css";
import "./sync-progress.css";
import "./secondary-pages.css";

const mali = Mali({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-handwriting",
});

export const metadata: Metadata = {
  title: "Myan Myan Down - MIIT",
  description: "Keep Moodle course files available offline",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/myan-myan-down.svg", shortcut: "/myan-myan-down.svg", apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "Myan Down MIIT", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#6f8f72", width: "device-width", initialScale: 1, viewportFit: "cover" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={mali.variable}><body>{children}</body></html>;
}
