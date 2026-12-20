"use client";
import { use, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { AppSidebar } from "@/components/AppSidebar";
import { PageClouds } from "@/components/PageClouds";
import { db } from "@/lib/db/schema"; import { readPdf } from "@/lib/storage/opfs";

export default function Reader({ params }: { params: Promise<{ resourceId: string }> }) {
  const { resourceId } = use(params); const canvas = useRef<HTMLCanvasElement>(null); const [title, setTitle] = useState("Lecture"); const [page, setPage] = useState(1); const [pages, setPages] = useState(0); const [scale, setScale] = useState(1.25); const [pdf, setPdf] = useState<any>(); const [error, setError] = useState("");
  useEffect(() => { void (async () => { try { const resource = await db.resources.get(resourceId); if (!resource?.localStorageKey) throw new Error("This PDF is not available offline."); setTitle(resource.title); const file = await readPdf(resource.localStorageKey); const pdfjs = await import("pdfjs-dist"); pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"; const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; setPdf(doc); setPages(doc.numPages); const progress = await db.readingProgress.get(resourceId); setPage(Math.min(progress?.pageNumber ?? 1, doc.numPages)); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not open PDF."); } })(); }, [resourceId]);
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
  return <main className="reader with-app-sidebar"><PageClouds/><AppSidebar/><header><strong>{title}</strong><div className="reader-controls"><button aria-label="Previous page" title="Previous page" onClick={() => setPage((v) => Math.max(1, v - 1))}><ChevronLeft/></button><span>{page} / {pages || "–"}</span><button aria-label="Next page" title="Next page" onClick={() => setPage((v) => Math.min(pages, v + 1))}><ChevronRight/></button><button aria-label="Zoom out" title="Zoom out" onClick={() => setScale((v) => Math.max(.5, v - .25))}><ZoomOut/></button><span>{Math.round(scale * 100)}%</span><button aria-label="Zoom in" title="Zoom in" onClick={() => setScale((v) => Math.min(3, v + .25))}><ZoomIn/></button><button onClick={() => document.documentElement.requestFullscreen()}><Maximize2/>Fullscreen</button></div></header>{error ? <div className="error reader-error">{error}</div> : <div className="canvas-wrap"><canvas ref={canvas}/></div>}</main>;
}
