"use client";
import { use, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, ZoomIn, ZoomOut } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { parsePageInput } from "@/lib/reader/page";
import { readPdf } from "@/lib/storage/opfs";

export default function Reader({ params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = use(params);
  const canvas = useRef<HTMLCanvasElement>(null);
  const canvasWrap = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState("Lecture");
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [pages, setPages] = useState(0);
  const [scale, setScale] = useState(1.25);
  const [fullscreen, setFullscreen] = useState(false);
  const [pdf, setPdf] = useState<any>();
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const resource = await db.resources.get(resourceId);
        if (!resource?.localStorageKey) {
          throw new Error("This PDF is not available offline.");
        }
        setTitle(resource.title);
        const file = await readPdf(resource.localStorageKey);
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
        setPdf(doc);
        setPages(doc.numPages);
        const progress = await db.readingProgress.get(resourceId);
        setPage(Math.min(progress?.pageNumber ?? 1, doc.numPages));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not open PDF.");
      }
    })();
  }, [resourceId]);

  useEffect(() => {
    setPageInput(String(page));
    canvasWrap.current?.scrollTo({ top: 0 });
  }, [page]);

  useEffect(() => {
    const syncFullscreen = () => {
      setFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => {
      document.removeEventListener("fullscreenchange", syncFullscreen);
    };
  }, []);

  useEffect(() => {
    if (!pages) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      if (event.key === "ArrowLeft") {
        setPage((value) => Math.max(1, value - 1));
      } else if (event.key === "ArrowRight") {
        setPage((value) => Math.min(pages, value + 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [pages]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let active = true;
    let renderTask: { promise: Promise<void>; cancel: () => void } | undefined;

    void (async () => {
      try {
        const pdfPage = await pdf.getPage(page);
        if (!active) return;
        const viewport = pdfPage.getViewport({ scale });
        const renderCanvas = document.createElement("canvas");
        renderCanvas.width = Math.ceil(viewport.width);
        renderCanvas.height = Math.ceil(viewport.height);
        const renderContext = renderCanvas.getContext("2d");
        if (!renderContext) throw new Error("Could not create the PDF canvas.");

        const task = pdfPage.render({ canvasContext: renderContext, viewport });
        renderTask = task;
        await task.promise;
        if (!active || !canvas.current) return;

        const target = canvas.current;
        target.width = renderCanvas.width;
        target.height = renderCanvas.height;
        const targetContext = target.getContext("2d");
        if (!targetContext) throw new Error("Could not display the PDF page.");
        targetContext.clearRect(0, 0, target.width, target.height);
        targetContext.drawImage(renderCanvas, 0, 0);
        await db.readingProgress.put({ resourceId, pageNumber: page, updatedAt: Date.now() });
      } catch (reason) {
        if (!active || (reason instanceof Error && reason.name === "RenderingCancelledException")) return;
        setError(reason instanceof Error ? reason.message : "Could not render this PDF page.");
      }
    })();

    return () => {
      active = false;
      renderTask?.cancel();
    };
  }, [pdf, page, scale, resourceId]);

  function commitPageInput() {
    const next = parsePageInput(pageInput, page, pages);
    setPage(next);
    setPageInput(String(next));
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore browser fullscreen permission errors.
    }
  }

  return (
    <main className="reader with-app-sidebar">
      <PageClouds />
      <AppSidebar />
      <header>
        <strong>{title}</strong>
      </header>
      {error ? (
        <div className="error reader-error">{error}</div>
      ) : (
        <>
          <div className="canvas-wrap" ref={canvasWrap}>
            <canvas ref={canvas} />
          </div>
          <footer className="reader-bar">
            <div className="reader-controls">
              <button
                type="button"
                aria-label="Previous page"
                title="Previous page"
                disabled={!pages || page <= 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
              >
                <ChevronLeft />
              </button>
              <form
                className="reader-page-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  commitPageInput();
                }}
              >
                <input
                  className="reader-page-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={pages || 1}
                  disabled={!pages}
                  aria-label="Page number"
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value)}
                  onFocus={(event) => event.currentTarget.select()}
                  onBlur={commitPageInput}
                />
                <span>/ {pages || "–"}</span>
              </form>
              <button
                type="button"
                aria-label="Next page"
                title="Next page"
                disabled={!pages || page >= pages}
                onClick={() => setPage((value) => Math.min(pages, value + 1))}
              >
                <ChevronRight />
              </button>
              <i className="reader-divider" aria-hidden="true" />
              <button
                type="button"
                aria-label="Zoom out"
                title="Zoom out"
                disabled={scale <= 0.5}
                onClick={() => setScale((value) => Math.max(0.5, value - 0.25))}
              >
                <ZoomOut />
              </button>
              <span className="reader-zoom">{Math.round(scale * 100)}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                title="Zoom in"
                disabled={scale >= 3}
                onClick={() => setScale((value) => Math.min(3, value + 0.25))}
              >
                <ZoomIn />
              </button>
              <button
                type="button"
                aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                onClick={() => void toggleFullscreen()}
              >
                {fullscreen ? <Minimize2 /> : <Maximize2 />}
                {fullscreen ? "Exit" : "Fullscreen"}
              </button>
            </div>
          </footer>
        </>
      )}
    </main>
  );
}
