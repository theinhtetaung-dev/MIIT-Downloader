import { describe, expect, it } from "vitest";
import {
  filenameFromUrl,
  isHtmlResource,
  isPdfResource,
  parseContentDispositionFilename,
  resolveDownloadMetadata,
} from "./file";

describe("LMS file metadata helpers", () => {
  it("extracts filenames from Content-Disposition headers and URLs", () => {
    expect(parseContentDispositionFilename('attachment; filename="slides.pptx"')).toBe("slides.pptx");
    expect(parseContentDispositionFilename("attachment; filename*=UTF-8''Lecture%201.docx")).toBe("Lecture 1.docx");
    expect(filenameFromUrl("https://lms.example.edu/pluginfile.php/10/mod_resource/content/1/main.c")).toBe("main.c");
    expect(filenameFromUrl("https://lms.example.edu/mod/resource/view.php?id=9")).toBeUndefined();
  });

  it("resolves filenames and MIME types across pptx, docx, txt, c, py, html, and pdf", () => {
    expect(
      resolveDownloadMetadata({
        headerFilename: "week1.pptx",
        headerMime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        title: "Week 1 Slides",
      })
    ).toEqual({
      filename: "week1.pptx",
      mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });

    expect(
      resolveDownloadMetadata({
        headerFilename: "lab1.c",
        headerMime: "application/octet-stream",
        title: "Lab 1",
      })
    ).toEqual({
      filename: "lab1.c",
      mimeType: "text/x-c",
    });

    expect(
      resolveDownloadMetadata({
        url: "https://lms.example.edu/pluginfile.php/5/mod_resource/content/0/script.py",
        headerMime: "text/x-python; charset=utf-8",
        title: "Script",
      })
    ).toEqual({
      filename: "script.py",
      mimeType: "text/x-python",
    });

    expect(
      resolveDownloadMetadata({
        title: "Notes",
        headerMime: "text/plain; charset=utf-8",
      })
    ).toEqual({
      filename: "Notes.txt",
      mimeType: "text/plain",
    });

    expect(
      resolveDownloadMetadata({
        headerFilename: "report.docx",
        headerMime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      })
    ).toEqual({
      filename: "report.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    expect(
      resolveDownloadMetadata({
        headerFilename: "index.html",
        headerMime: "text/html; charset=utf-8",
      })
    ).toEqual({
      filename: "index.html",
      mimeType: "text/html",
    });
  });

  it("identifies PDF and HTML resources including legacy PDFs without mimeType", () => {
    expect(isPdfResource({ localStorageKey: "12-Lecture.pdf" })).toBe(true);
    expect(isPdfResource({ filename: "slides.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" })).toBe(false);
    expect(isHtmlResource({ filename: "index.html", mimeType: "text/html" })).toBe(true);
    expect(isHtmlResource({ filename: "main.py", mimeType: "text/x-python" })).toBe(false);
  });
});
