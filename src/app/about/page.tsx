import { ArrowUpRight, HardDrive, LockKeyhole, MousePointerClick, ShieldCheck, User } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { PageClouds } from "@/components/PageClouds";

export default function AboutPage() {
  return (
    <main className="downloads-page with-app-sidebar about-page">
      <PageClouds />
      <AppSidebar />

      <header className="downloads-header paper-card">
        <div>
          <span className="eyebrow">ABOUT THIS APP</span>
          <h1>Why Myan Myan Down - MIIT was built?</h1>
        </div>
      </header>

      <section className="about-grid">
        <article className="about-card paper-card">
          <div className="about-card-head">
            <span className="about-icon">
              <MousePointerClick />
            </span>
            <div>
              <span className="eyebrow">MOTIVATION</span>
              <h2>No more repetitive LMS clicks</h2>
            </div>
          </div>
          <p>
            On Moodle, downloading lecture slides usually takes too many repeated steps for every single file — opening
            a PDF link, clicking download, choosing where to save it, and repeating the same process over and over.
          </p>
          <p>
            This app was built to solve that friction with <strong>one-click course syncing</strong>, so you can
            download all lecture PDFs in one go and read them anytime offline.
          </p>
          <p>
            You don&apos;t need to keep track of which slides you have already saved either — the system automatically
            checks what is already on your device and downloads only the files you haven&apos;t downloaded yet.
          </p>
        </article>

        <article className="about-card paper-card">
          <div className="about-card-head">
            <span className="about-icon">
              <ShieldCheck />
            </span>
            <div>
              <span className="eyebrow">PRIVACY &amp; SECURITY</span>
              <h2>Your account and data stay private</h2>
            </div>
          </div>
          <ul className="about-list">
            <li>
              <LockKeyhole />
              <div>
                <strong>No password or username storage</strong>
                <span>
                  Your LMS username and password are sent directly to your Moodle server only to sign you in. They are
                  never saved, logged, or reused for anything else.
                </span>
              </div>
            </li>
            <li>
              <ShieldCheck />
              <div>
                <strong>No extra permissions or tracking</strong>
                <span>
                  The app does not collect personal data, track your activity, or ask for unnecessary device
                  permissions. After login, only a temporary encrypted browser session cookie is used for up to 8 hours.
                </span>
              </div>
            </li>
            <li>
              <HardDrive />
              <div>
                <strong>Stored locally on your device</strong>
                <span>
                  Downloaded PDFs live inside your browser&apos;s local storage (OPFS and IndexedDB), so you can open,
                  read, or delete them anytime even without internet.
                </span>
              </div>
            </li>
          </ul>
        </article>

        <article className="about-card paper-card about-developer-card">
          <div className="about-card-head about-developer-head">
            <span className="about-icon">
              <User />
            </span>
            <div className="about-developer-title">
              <span className="eyebrow">DEVELOPED BY</span>
              <h2>Thein Htet Aung</h2>
            </div>
            <span className="code-badge">2024-miit-cse-037</span>
          </div>
          <div className="about-links">
            <a
              className="about-link-tile"
              href="https://github.com/theinhtetaung-dev"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="about-link-icon">
                <GitHubIcon />
              </span>
              <span className="about-link-copy">
                <small>GITHUB</small>
                <strong>theinhtetaung-dev</strong>
              </span>
              <ArrowUpRight className="about-link-arrow" />
            </a>
            <a className="about-link-tile" href="mailto:theinhtetaung.developer@gmail.com">
              <span className="about-link-icon">
                <GmailIcon />
              </span>
              <span className="about-link-copy">
                <small>GMAIL</small>
                <strong>theinhtetaung.developer@gmail.com</strong>
              </span>
              <ArrowUpRight className="about-link-arrow" />
            </a>
          </div>
        </article>
      </section>
    </main>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.15-1.11-1.46-1.11-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.99 1.03-2.69-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.03a9.56 9.56 0 0 1 5 0c1.91-1.3 2.75-1.03 2.75-1.03.55 1.38.2 2.4.1 2.65.64.7 1.03 1.6 1.03 2.69 0 3.85-2.34 4.7-4.57 4.94.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
    </svg>
  );
}

function GmailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
      <path d="M2.5 7l9.5 6.5L21.5 7" />
      <path d="M6.5 19.5V10l5.5 4 5.5-4v9.5" />
    </svg>
  );
}
