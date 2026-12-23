"use client";

import { useEffect, useState } from "react";
import { AlertCircle, AppWindow, BookOpen, Check, HardDrive, MonitorDown, X } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { DotsLoader } from "@/components/DotsLoader";
import { PageClouds } from "@/components/PageClouds";
import { usePwaInstall } from "@/hooks/usePwaInstall";

type InstallModal = {
  title: string;
  message: string;
  tone: "success" | "info";
};

export default function InstallPage() {
  const { installPrompt, installed, clearPrompt } = usePwaInstall();
  const [installing, setInstalling] = useState(false);
  const [waitingForAccept, setWaitingForAccept] = useState(false);
  const [modal, setModal] = useState<InstallModal>();

  useEffect(() => {
    if (waitingForAccept && installed) {
      setWaitingForAccept(false);
      setInstalling(false);
      setModal({
        title: "App installed",
        message: "Myan Down MIIT has been installed. You can now open it directly from your home screen or apps list.",
        tone: "success",
      });
    }
  }, [waitingForAccept, installed]);

  useEffect(() => {
    if (!waitingForAccept) return;
    const timer = window.setTimeout(() => {
      setWaitingForAccept(false);
      setInstalling(false);
      setModal({
        title: "App installed",
        message: "Installation request completed. Check your home screen or apps list to launch Myan Down MIIT.",
        tone: "success",
      });
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [waitingForAccept]);

  async function triggerInstall() {
    if (!installPrompt) {
      setModal({
        title: "Install unavailable here",
        message:
          "Your browser has not provided a direct install prompt in this view (for example on iOS Safari use Share → Add to Home Screen, or ensure the app is open over HTTPS).",
        tone: "info",
      });
      return;
    }

    setInstalling(true);
    setModal(undefined);
    try {
      await installPrompt.prompt();
      const { outcome } = await installPrompt.userChoice;
      clearPrompt();
      if (outcome === "accepted") {
        if (installed) {
          setInstalling(false);
          setModal({
            title: "App installed",
            message:
              "Myan Down MIIT has been installed. You can now open it directly from your home screen or apps list.",
            tone: "success",
          });
        } else {
          setWaitingForAccept(true);
        }
      } else {
        setInstalling(false);
        setModal({
          title: "Install cancelled",
          message: "Installation was cancelled. You can click Install app anytime when you are ready.",
          tone: "info",
        });
      }
    } catch (reason) {
      setInstalling(false);
      setModal({
        title: "Could not install",
        message: reason instanceof Error ? reason.message : "The install prompt could not be opened.",
        tone: "info",
      });
    }
  }

  return (
    <main className="downloads-page with-app-sidebar install-page">
      <PageClouds />
      <AppSidebar />

      <header className="downloads-header paper-card">
        <div>
          <span className="eyebrow">PWA MODE</span>
          <h1>Install as an app</h1>
        </div>
      </header>

      <section className="about-grid">
        <article className="about-card paper-card">
          <div className="about-card-head about-developer-head">
            <span className="about-icon">
              <MonitorDown />
            </span>
            <div className="about-developer-title">
              <span className="eyebrow">APP INSTALLATION</span>
              <h2>Run Myan Down MIIT in app mode</h2>
            </div>
            <span className={`status-badge ${installed || installPrompt ? "active" : ""}`}>
              {installed ? "INSTALLED" : installPrompt ? "READY" : "PWA MODE"}
            </span>
          </div>

          <p>
            Install Myan Down MIIT on your phone or computer to open it in its own standalone window without browser
            toolbars, while keeping all downloaded slides ready offline.
          </p>

          <ul className="install-points">
            <li>
              <AppWindow />
              <div>
                <strong>Standalone window</strong>
                <span>Launches like a native desktop or mobile app.</span>
              </div>
            </li>
            <li>
              <BookOpen />
              <div>
                <strong>Home screen access</strong>
                <span>Open your offline library and PDF reader in one tap.</span>
              </div>
            </li>
            <li>
              <HardDrive />
              <div>
                <strong>Local files preserved</strong>
                <span>Downloaded PDFs stay safely inside OPFS and IndexedDB.</span>
              </div>
            </li>
          </ul>

          <div className="install-footer">
            {installed ? (
              <div className="install-banner done">
                <Check />
                <span>This app is already installed and running in PWA mode.</span>
              </div>
            ) : (
              <button
                type="button"
                className="clay-button mint install-submit"
                disabled={installing}
                onClick={() => void triggerInstall()}
              >
                <MonitorDown />
                <span>Install app</span>
              </button>
            )}
          </div>
        </article>
      </section>

      {installing && (
        <div className="confirm-backdrop sync-lock-backdrop" role="presentation">
          <section
            className="confirm-dialog paper-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-wait-title"
            aria-describedby="install-wait-description"
          >
            <DotsLoader />
            <span className="eyebrow">INSTALLING APP</span>
            <h2 id="install-wait-title">Installing Myan Down MIIT</h2>
            <p id="install-wait-description">
              Waiting for your browser to finish installing the app...
            </p>
          </section>
        </div>
      )}

      {modal && (
        <div
          className="confirm-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModal(undefined);
          }}
        >
          <section
            className="confirm-dialog paper-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-result-title"
            aria-describedby="install-result-description"
          >
            <button
              type="button"
              className="confirm-close"
              aria-label="Close install notification"
              onClick={() => setModal(undefined)}
            >
              <X />
            </button>
            <div className={`confirm-icon ${modal.tone === "success" ? "open-icon" : ""}`}>
              {modal.tone === "success" ? <Check /> : <AlertCircle />}
            </div>
            <span className="eyebrow">PWA INSTALL</span>
            <h2 id="install-result-title">{modal.title}</h2>
            <p id="install-result-description">{modal.message}</p>
            <div className="confirm-actions">
              <button
                type="button"
                className="clay-button mint"
                style={{ gridColumn: "1 / -1" }}
                onClick={() => setModal(undefined)}
              >
                OK
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
