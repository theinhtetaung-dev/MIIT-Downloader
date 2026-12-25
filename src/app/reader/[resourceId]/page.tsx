"use client";
import { use, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { DotsLoader } from "@/components/DotsLoader";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { isPdfResource } from "@/lib/lms/file";
import { computeFitScale, effectivePageRotation, parsePageInput, rotateClockwise } from "@/lib/reader/page";
import { readPdf } from "@/lib/storage/opfs";

export default function Reader({ params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = use(params);
  const canvas = useRef<HTMLCanvasElement>(null);
  const canvasWrap = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState("Lecture");
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [pages, setPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [pdf, setPdf] = useState<any>();
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const resource = await db.resources.get(resourceId);
        if (!resource?.localStorageKey) {
          throw new Error("This file is not available offline.");
        }
        if (!isPdfResource(resource)) {
          throw new Error("This file is not a PDF. Use Save to Downloads in the library to open it.");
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
    canvasWrap.current?.scrollTo({ top: 0, left: 0 });
  }, [page, rotation]);

  useEffect(() => {
    const el = canvasWrap.current;
    if (!el || error) return;

    const measure = () => {
      const styles = window.getComputedStyle(el);
      const paddingX =
        (Number.parseFloat(styles.paddingLeft) || 0) +
        (Number.parseFloat(styles.paddingRight) || 0);
      // Reserve 4px for the 2px border on left and right so 100% zoom fits without horizontal scroll.
      const next = Math.max(0, Math.floor(el.clientWidth - paddingX - 4));
      setContainerWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
    };

    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [error]);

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
    if (!pdf || !canvas.current || !containerWidth) return;
    let active = true;
    let renderTask: { promise: Promise<void>; cancel: () => void } | undefined;

    void (async () => {
      try {
        const pdfPage = await pdf.getPage(page);
        if (!active) return;
        const totalRotation = effectivePageRotation(pdfPage.rotate, rotation);
        const baseViewport = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
        const fitScale = computeFitScale(baseViewport.width, containerWidth);
        const viewport = pdfPage.getViewport({ scale: fitScale * zoom, rotation: totalRotation });
        const outputScale = Math.min(
          window.devicePixelRatio || 1,
          2,
          4096 / Math.max(1, viewport.width, viewport.height),
        );

        const renderCanvas = document.createElement("canvas");
        renderCanvas.width = Math.max(1, Math.ceil(viewport.width * outputScale));
        renderCanvas.height = Math.max(1, Math.ceil(viewport.height * outputScale));
        const renderContext = renderCanvas.getContext("2d");
        if (!renderContext) throw new Error("Could not create the PDF canvas.");

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
        const task = pdfPage.render({ canvasContext: renderContext, viewport, transform });
        renderTask = task;
        await task.promise;
        if (!active || !canvas.current) return;

        const target = canvas.current;
        target.width = renderCanvas.width;
        target.height = renderCanvas.height;
        target.style.width = `${Math.round(viewport.width)}px`;
        target.style.height = `${Math.round(viewport.height)}px`;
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
  }, [pdf, page, zoom, rotation, containerWidth, resourceId]);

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
        <div className="reader-stage">
          <div className="canvas-wrap" ref={canvasWrap}>
            {!pdf && <div className="reader-loading"><DotsLoader label="Opening PDF..." /></div>}
            <canvas ref={canvas} width={0} height={0} />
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
                disabled={zoom <= 0.5}
                onClick={() => setZoom((value) => Math.max(0.5, Number((value - 0.25).toFixed(2))))}
              >
                <ZoomOut />
              </button>
              <span className="reader-zoom">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                aria-label="Zoom in"
                title="Zoom in"
                disabled={zoom >= 3}
                onClick={() => setZoom((value) => Math.min(3, Number((value + 0.25).toFixed(2))))}
              >
                <ZoomIn />
              </button>
              <i className="reader-divider" aria-hidden="true" />
              <button
                type="button"
                aria-label={`Rotate PDF (${rotation}°)`}
                title={`Rotate PDF (${rotation}°)`}
                disabled={!pdf}
                onClick={() => setRotation((value) => rotateClockwise(value))}
              >
                <RotateCw />
                <span className="reader-btn-label">Rotate</span>
              </button>
              <button
                type="button"
                className="reader-fullscreen-btn"
                aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                onClick={() => void toggleFullscreen()}
              >
                {fullscreen ? <Minimize2 /> : <Maximize2 />}
                <span className="reader-btn-label">{fullscreen ? "Exit" : "Fullscreen"}</span>
              </button>
            </div>
          </footer>
        </div>
      )}
    </main>
  );
}
