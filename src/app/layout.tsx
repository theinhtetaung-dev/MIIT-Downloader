import type { Metadata, Viewport } from "next";
import { Mali } from "next/font/google";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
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

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "https://myan-myan-down-miit.vercel.app";

const siteDescription =
  "One-click Moodle lecture downloader and offline PDF reader for MIIT students — private, fast, and stored locally in your browser.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Myan Myan Down - MIIT",
    template: "%s · Myan Myan Down - MIIT",
  },
  description: siteDescription,
  applicationName: "Myan Myan Down - MIIT",
  authors: [{ name: "Thein Htet Aung" }],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/myan-myan-down.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/icon-192.png",
    apple: "/icon-192.png",
  },
  appleWebApp: { capable: true, title: "Myan Down MIIT", statusBarStyle: "default" },
  openGraph: {
    type: "website",
    siteName: "Myan Myan Down - MIIT",
    title: "Myan Myan Down - MIIT",
    description: siteDescription,
    url: "/",
    images: [
      {
        url: "/og-preview.png",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "Myan Myan Down - MIIT — One-click Moodle lecture downloader and offline PDF reader",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Myan Myan Down - MIIT",
    description: siteDescription,
    images: [
      {
        url: "/og-preview.png",
        alt: "Myan Myan Down - MIIT — One-click Moodle lecture downloader and offline PDF reader",
      },
    ],
  },
};
export const viewport: Viewport = { themeColor: "#6f8f72", width: "device-width", initialScale: 1, viewportFit: "cover" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={mali.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
