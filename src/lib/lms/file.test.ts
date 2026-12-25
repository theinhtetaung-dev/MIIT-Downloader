import { describe, expect, it } from "vitest";
import {
  filenameFromUrl,
  getFileKind,
  isHtmlResource,
  isPdfResource,
  parseContentDispositionFilename,
  resolveDownloadMetadata,
  resolveSaveFilename,
} from "./file";

describe("LMS file metadata helpers", () => {
  it("extracts filenames from Content-Disposition headers and URLs", () => {
    expect(parseContentDispositionFilename('attachment; filename="slides.pptx"')).toBe("slides.pptx");
    expect(parseContentDispositionFilename("attachment; filename*=UTF-8''Lecture%201.docx")).toBe("Lecture 1.docx");
    expect(filenameFromUrl("https://lms.example.edu/pluginfile.php/10/mod_resource/content/1/main.c")).toBe("main.c");
    expect(filenameFromUrl("https://lms.example.edu/mod/resource/view.php?id=9")).toBeUndefined();
  });

  it("prioritizes resource title with real extension over random/ID server filenames", () => {
    expect(
      resolveDownloadMetadata({
        headerFilename: "1734928172_948271.pptx",
        headerMime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        title: "Week 1 Slides",
      })
    ).toEqual({
      filename: "Week 1 Slides.pptx",
      mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    });

    expect(
      resolveDownloadMetadata({
        headerFilename: "65a4f8b9c2.c",
        headerMime: "application/octet-stream",
        title: "Lab 1",
      })
    ).toEqual({
      filename: "Lab 1.c",
      mimeType: "text/x-c",
    });

    expect(
      resolveDownloadMetadata({
        url: "https://lms.example.edu/pluginfile.php/5/mod_resource/content/0/998877.py",
        headerMime: "text/x-python; charset=utf-8",
        title: "Script",
      })
    ).toEqual({
      filename: "Script.py",
      mimeType: "text/x-python",
    });

    expect(
      resolveDownloadMetadata({
        title: "Lecture 1.5",
        headerFilename: "123456.pdf",
        headerMime: "application/pdf",
      })
    ).toEqual({
      filename: "Lecture 1.5.pdf",
      mimeType: "application/pdf",
    });

    expect(
      resolveDownloadMetadata({
        title: "main.c",
        headerFilename: "884422.c",
        headerMime: "text/plain",
      })
    ).toEqual({
      filename: "main.c",
      mimeType: "text/plain",
    });

    expect(
      resolveSaveFilename({
        title: "Lecture One: Intro",
        filename: "1734928172_slides.pptx",
        localStorageKey: "42-1734928172_slides.pptx",
        mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      })
    ).toBe("Lecture One- Intro.pptx");

    expect(
      resolveSaveFilename({
        title: "Notes",
        filename: "65a4f8b9c2.pdf",
      })
    ).toBe("Notes.pdf");
  });

  it("identifies PDF and HTML resources including legacy PDFs without mimeType", () => {
    expect(isPdfResource({ localStorageKey: "12-Lecture.pdf" })).toBe(true);
    expect(isPdfResource({ filename: "slides.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" })).toBe(false);
    expect(isHtmlResource({ filename: "index.html", mimeType: "text/html" })).toBe(true);
    expect(isHtmlResource({ filename: "main.py", mimeType: "text/x-python" })).toBe(false);
  });

  it("maps file extensions and MIME types to distinct file kinds", () => {
    expect(getFileKind({ filename: "lecture.pdf" })).toBe("pdf");
    expect(getFileKind({ filename: "slides.pptx" })).toBe("presentation");
    expect(getFileKind({ filename: "report.docx" })).toBe("document");
    expect(getFileKind({ filename: "notes.txt" })).toBe("text");
    expect(getFileKind({ filename: "main.c", mimeType: "text/plain" })).toBe("code");
    expect(getFileKind({ filename: "app.py" })).toBe("code");
    expect(getFileKind({ filename: "index.html" })).toBe("html");
    expect(getFileKind({ filename: "grades.xlsx" })).toBe("spreadsheet");
    expect(getFileKind({ filename: "code.zip" })).toBe("archive");
    expect(getFileKind({ filename: "diagram.png" })).toBe("image");
    expect(getFileKind({ filename: "unknown.bin" })).toBe("other");
  });
});
