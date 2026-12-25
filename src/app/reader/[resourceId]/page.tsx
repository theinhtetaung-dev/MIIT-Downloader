"use client";
import { use, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, Maximize2, Minimize2, RotateCw, WrapText, ZoomIn, ZoomOut } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { DotsLoader } from "@/components/DotsLoader";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema";
import { getFileKind } from "@/lib/lms/file";
import { parseDocx, parsePptx, type DocxDocument, type DocxRun, type PptxDocument } from "@/lib/reader/office";
import { computeFitScale, effectivePageRotation, parsePageInput, rotateClockwise } from "@/lib/reader/page";
import { readPdf } from "@/lib/storage/opfs";

type ReaderMode = "loading" | "pdf" | "pptx" | "docx" | "text" | "image";

export default function Reader({ params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = use(params);
  const canvas = useRef<HTMLCanvasElement>(null);
  const canvasWrap = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ReaderMode>("loading");
  const [title, setTitle] = useState("Lecture");
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [pages, setPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [containerWidth, setContainerWidth] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [pdf, setPdf] = useState<any>();
  const [pptx, setPptx] = useState<PptxDocument>();
  const [docx, setDocx] = useState<DocxDocument>();
  const [textContent, setTextContent] = useState<string>();
  const [imageUrl, setImageUrl] = useState<string>();
  const [wrapLines, setWrapLines] = useState(true);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let disposed = false;
    let cleanupOffice: (() => void) | undefined;
    let createdImageUrl: string | undefined;

    void (async () => {
      try {
        const resource = await db.resources.get(resourceId);
        if (!resource?.localStorageKey) {
          throw new Error("This file is not available offline.");
        }
        setTitle(resource.title);
        const file = await readPdf(resource.localStorageKey);
        const kind = getFileKind(resource);

        if (kind === "pdf") {
          const pdfjs = await import("pdfjs-dist");
          pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
          const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
          if (disposed) return;
          setPdf(doc);
          setPages(doc.numPages);
          const progress = await db.readingProgress.get(resourceId);
          setPage(Math.min(progress?.pageNumber ?? 1, doc.numPages));
          setMode("pdf");
        } else if (kind === "presentation") {
          const parsed = await parsePptx(await file.arrayBuffer());
          if (disposed) {
            parsed.cleanup();
            return;
          }
          cleanupOffice = parsed.cleanup;
          setPptx(parsed);
          setPages(parsed.slides.length);
          const progress = await db.readingProgress.get(resourceId);
          setPage(Math.min(progress?.pageNumber ?? 1, parsed.slides.length));
          setMode("pptx");
        } else if (kind === "document") {
          const parsed = await parseDocx(await file.arrayBuffer());
          if (disposed) {
            parsed.cleanup();
            return;
          }
          cleanupOffice = parsed.cleanup;
          setDocx(parsed);
          setMode("docx");
        } else if (kind === "code" || kind === "html" || kind === "text") {
          const text = await file.text();
          if (disposed) return;
          setTextContent(text);
          setMode("text");
        } else if (kind === "image") {
          const url = URL.createObjectURL(file);
          if (disposed) {
            URL.revokeObjectURL(url);
            return;
          }
          createdImageUrl = url;
          setImageUrl(url);
          setMode("image");
        } else {
          throw new Error("In-app preview is not available for this file type. Use Browser / system viewer or Save.");
        }
      } catch (reason) {
        if (!disposed) {
          setError(reason instanceof Error ? reason.message : "Could not open this file.");
        }
      }
    })();

    return () => {
      disposed = true;
      cleanupOffice?.();
      if (createdImageUrl) URL.revokeObjectURL(createdImageUrl);
    };
  }, [resourceId]);

  useEffect(() => {
    setPageInput(String(page));
    canvasWrap.current?.scrollTo({ top: 0, left: 0 });
  }, [page, rotation]);

  useEffect(() => {
    if (mode !== "pptx" || !pages) return;
    void db.readingProgress.put({ resourceId, pageNumber: page, updatedAt: Date.now() });
  }, [mode, page, pages, resourceId]);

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
    if (mode !== "pdf" || !pdf || !canvas.current || !containerWidth) return;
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
  }, [mode, pdf, page, zoom, rotation, containerWidth, resourceId]);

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

  async function copyText() {
    if (textContent === undefined) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors.
    }
  }

  const currentSlide = mode === "pptx" && pptx ? pptx.slides[page - 1] : undefined;
  const textLines = mode === "text" && textContent !== undefined ? textContent.split(/\r\n|\r|\n/) : [];
  const hasPagination = mode === "pdf" || mode === "pptx";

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
            {mode === "loading" && <div className="reader-loading"><DotsLoader label="Opening file..." /></div>}
            <canvas ref={canvas} width={0} height={0} />
            {mode === "pptx" && currentSlide && (
              <div className="reader-sheet-wrap" style={{ fontSize: `${Math.round(zoom * 100)}%` }}>
                <article className="pptx-slide">
                  <div className="pptx-slide-badge">Slide {currentSlide.number} of {pages}</div>
                  {currentSlide.blocks.length ? (
                    currentSlide.blocks.map((block, index) => {
                      if (block.kind === "paragraphs") {
                        return (
                          <div className="pptx-block" key={index}>
                            {block.items.map((item, pIndex) =>
                              item.isTitle ? (
                                <h2 className="pptx-title" key={pIndex}>{item.text}</h2>
                              ) : (
                                <p
                                  className={`pptx-paragraph${item.level > 0 ? " indented" : ""}`}
                                  style={item.level > 0 ? { paddingLeft: `${item.level * 18}px` } : undefined}
                                  key={pIndex}
                                >
                                  {item.text}
                                </p>
                              )
                            )}
                          </div>
                        );
                      }
                      if (block.kind === "table") {
                        return (
                          <div className="reader-table-wrap" key={index}>
                            <table className="reader-table">
                              <tbody>
                                {block.rows.map((row, rIndex) => (
                                  <tr key={rIndex}>
                                    {row.map((cell, cIndex) => (
                                      <td key={cIndex}>{cell}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }
                      return <img className="reader-embedded-img" src={block.src} alt={block.alt} key={index} />;
                    })
                  ) : (
                    <p className="pptx-empty">This slide has no extractable text or images.</p>
                  )}
                </article>
                {currentSlide.notes && (
                  <aside className="pptx-notes">
                    <strong>Speaker notes</strong>
                    <p>{currentSlide.notes}</p>
                  </aside>
                )}
              </div>
            )}
            {mode === "docx" && docx && (
              <div className="reader-sheet-wrap" style={{ fontSize: `${Math.round(zoom * 100)}%` }}>
                <article className="doc-sheet">
                  {docx.blocks.length ? (
                    docx.blocks.map((block, index) => {
                      if (block.kind === "heading") {
                        const Tag = block.level === 1 ? "h1" : block.level === 2 ? "h2" : "h3";
                        return <Tag key={index}>{renderDocxRuns(block.runs)}</Tag>;
                      }
                      if (block.kind === "paragraph") {
                        return (
                          <p className={block.isList ? "doc-list-item" : undefined} key={index}>
                            {renderDocxRuns(block.runs)}
                          </p>
                        );
                      }
                      if (block.kind === "table") {
                        return (
                          <div className="reader-table-wrap" key={index}>
                            <table className="reader-table">
                              <tbody>
                                {block.rows.map((row, rIndex) => (
                                  <tr key={rIndex}>
                                    {row.map((cellRuns, cIndex) => (
                                      <td key={cIndex}>{renderDocxRuns(cellRuns)}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }
                      return <img className="reader-embedded-img" src={block.src} alt={block.alt} key={index} />;
                    })
                  ) : (
                    <p className="pptx-empty">This document has no extractable text or images.</p>
                  )}
                </article>
              </div>
            )}
            {mode === "text" && textContent !== undefined && (
              <div className="reader-sheet-wrap" style={{ fontSize: `${Math.round(zoom * 100)}%` }}>
                <div className={`code-sheet${wrapLines ? " wrap" : ""}`}>
                  <pre>
                    <code>
                      {textLines.map((line, index) => (
                        <span className="code-line" key={index}>
                          <span className="code-ln" aria-hidden="true">{index + 1}</span>
                          <span className="code-txt">{line || " "}</span>
                        </span>
                      ))}
                    </code>
                  </pre>
                </div>
              </div>
            )}
            {mode === "image" && imageUrl && (
              <div className="reader-sheet-wrap">
                <img
                  className="reader-image"
                  src={imageUrl}
                  alt={title}
                  style={{ width: `${Math.round(zoom * 100)}%` }}
                />
              </div>
            )}
          </div>
          <footer className="reader-bar">
            <div className="reader-controls">
              {hasPagination && (
                <>
                  <button
                    type="button"
                    aria-label={mode === "pptx" ? "Previous slide" : "Previous page"}
                    title={mode === "pptx" ? "Previous slide" : "Previous page"}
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
                      aria-label={mode === "pptx" ? "Slide number" : "Page number"}
                      value={pageInput}
                      onChange={(event) => setPageInput(event.target.value)}
                      onFocus={(event) => event.currentTarget.select()}
                      onBlur={commitPageInput}
                    />
                    <span>/ {pages || "–"}</span>
                  </form>
                  <button
                    type="button"
                    aria-label={mode === "pptx" ? "Next slide" : "Next page"}
                    title={mode === "pptx" ? "Next slide" : "Next page"}
                    disabled={!pages || page >= pages}
                    onClick={() => setPage((value) => Math.min(pages, value + 1))}
                  >
                    <ChevronRight />
                  </button>
                  <i className="reader-divider" aria-hidden="true" />
                </>
              )}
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
              {mode === "pdf" && (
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
              )}
              {mode === "text" && (
                <>
                  <button
                    type="button"
                    aria-pressed={wrapLines}
                    title="Toggle line wrapping"
                    onClick={() => setWrapLines((value) => !value)}
                  >
                    <WrapText />
                    <span className="reader-btn-label">{wrapLines ? "Wrap on" : "Wrap off"}</span>
                  </button>
                  <button
                    type="button"
                    title="Copy code or text"
                    onClick={() => void copyText()}
                  >
                    {copied ? <Check /> : <Copy />}
                    <span className="reader-btn-label">{copied ? "Copied" : "Copy"}</span>
                  </button>
                </>
              )}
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

function renderDocxRuns(runs: DocxRun[]) {
  return runs.map((run, index) => {
    if (run.bold && run.italic) return <strong key={index}><em>{run.text}</em></strong>;
    if (run.bold) return <strong key={index}>{run.text}</strong>;
    if (run.italic) return <em key={index}>{run.text}</em>;
    return <span key={index}>{run.text}</span>;
  });
}
