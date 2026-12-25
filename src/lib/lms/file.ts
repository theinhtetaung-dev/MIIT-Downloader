const MIME_TO_EXTENSION: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-excel": ".xls",
  "text/plain": ".txt",
  "text/x-c": ".c",
  "text/x-csrc": ".c",
  "text/x-chdr": ".h",
  "text/x-c++src": ".cpp",
  "text/x-python": ".py",
  "text/x-script.python": ".py",
  "application/x-python-code": ".py",
  "text/html": ".html",
  "text/css": ".css",
  "text/javascript": ".js",
  "application/javascript": ".js",
  "application/json": ".json",
  "text/markdown": ".md",
  "text/csv": ".csv",
  "application/zip": ".zip",
  "application/x-zip-compressed": ".zip",
  "image/png": ".png",
  "image/jpeg": ".jpg",
};

const EXTENSION_TO_MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".ppt": "application/vnd.ms-powerpoint",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".txt": "text/plain",
  ".c": "text/x-c",
  ".h": "text/x-c",
  ".cpp": "text/x-c++src",
  ".py": "text/x-python",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".zip": "application/zip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const GENERIC_MIME_TYPES = new Set([
  "",
  "application/octet-stream",
  "application/vnd.lms-offline-resource",
]);

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function basename(value: string | undefined): string | undefined {
  const cleaned = value?.trim().split(/[/\\]/).pop()?.trim();
  return cleaned || undefined;
}

export function safeFilename(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").trim().slice(0, 100) || "lecture";
}

export function normalizeMimeType(value: string | undefined | null): string {
  return (value ?? "").split(";", 1)[0].trim().toLowerCase();
}

export function parseContentDispositionFilename(disposition: string | undefined | null): string | undefined {
  if (!disposition) return undefined;
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) return basename(safeDecode(encoded));
  const plain = disposition.match(/filename=["']?([^"';]+)/i)?.[1];
  return plain ? basename(plain) : undefined;
}

export function filenameFromUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  try {
    const pathname = new URL(url, "https://lms.invalid").pathname;
    const name = basename(safeDecode(pathname));
    if (!name || name.toLowerCase() === "view.php") return undefined;
    return name;
  } catch {
    return undefined;
  }
}

export function extensionFromFilename(filename: string | undefined): string | undefined {
  if (!filename) return undefined;
  const match = filename.match(/(\.[a-z0-9]{1,10})$/i);
  return match?.[1].toLowerCase();
}

export function extensionFromMime(mimeType: string | undefined): string | undefined {
  return MIME_TO_EXTENSION[normalizeMimeType(mimeType)];
}

export function mimeFromFilename(filename: string | undefined): string | undefined {
  const ext = extensionFromFilename(filename);
  return ext ? EXTENSION_TO_MIME[ext] : undefined;
}

export function resolveDownloadMetadata(input: {
  headerFilename?: string;
  existingFilename?: string;
  url?: string;
  title?: string;
  headerMime?: string;
  existingMime?: string;
}): { filename: string; mimeType: string } {
  const rawHeaderMime = normalizeMimeType(input.headerMime);
  const rawExistingMime = normalizeMimeType(input.existingMime);
  const serverFilename =
    basename(input.headerFilename) ||
    basename(input.existingFilename) ||
    filenameFromUrl(input.url);

  const inferredMime =
    (!GENERIC_MIME_TYPES.has(rawHeaderMime) ? rawHeaderMime : undefined) ||
    (!GENERIC_MIME_TYPES.has(rawExistingMime) ? rawExistingMime : undefined) ||
    mimeFromFilename(serverFilename) ||
    rawHeaderMime ||
    rawExistingMime ||
    "application/octet-stream";

  const mimeType =
    inferredMime === "application/vnd.lms-offline-resource"
      ? "application/octet-stream"
      : inferredMime;

  const ext = extensionFromFilename(serverFilename) ?? extensionFromMime(mimeType);
  const base = safeFilename(input.title?.trim() || serverFilename || "lecture");
  const currentExt = extensionFromFilename(base);
  const filename =
    ext && !(currentExt && currentExt in EXTENSION_TO_MIME)
      ? `${base}${ext}`
      : base;

  return { filename, mimeType };
}

export function resolveSaveFilename(
  resource: { title?: string; filename?: string; localStorageKey?: string; mimeType?: string },
  fallbackTitle?: string
): string {
  const ext =
    extensionFromFilename(resource.filename) ??
    extensionFromFilename(resource.localStorageKey) ??
    extensionFromMime(resource.mimeType);
  const rawBase = resource.title?.trim() || fallbackTitle?.trim() || basename(resource.filename) || "lecture";
  const base = safeFilename(rawBase);
  const currentExt = extensionFromFilename(base);
  if (ext && !(currentExt && currentExt in EXTENSION_TO_MIME)) {
    return `${base}${ext}`;
  }
  return base;
}

export function isPdfResource(resource: {
  filename?: string;
  mimeType?: string;
  localStorageKey?: string;
}): boolean {
  if (normalizeMimeType(resource.mimeType) === "application/pdf") return true;
  return /\.pdf$/i.test(resource.filename ?? "") || /\.pdf$/i.test(resource.localStorageKey ?? "");
}

export function isHtmlResource(resource: {
  filename?: string;
  mimeType?: string;
  localStorageKey?: string;
}): boolean {
  if (normalizeMimeType(resource.mimeType) === "text/html") return true;
  return /\.html?$/i.test(resource.filename ?? "") || /\.html?$/i.test(resource.localStorageKey ?? "");
}

export type FileKind =
  | "pdf"
  | "presentation"
  | "document"
  | "text"
  | "code"
  | "html"
  | "spreadsheet"
  | "archive"
  | "image"
  | "audio"
  | "video"
  | "other";

const EXTENSION_KIND: Record<string, FileKind> = {
  ".pdf": "pdf",
  ".pptx": "presentation",
  ".ppt": "presentation",
  ".odp": "presentation",
  ".key": "presentation",
  ".docx": "document",
  ".doc": "document",
  ".odt": "document",
  ".rtf": "document",
  ".txt": "text",
  ".md": "text",
  ".log": "text",
  ".c": "code",
  ".h": "code",
  ".cpp": "code",
  ".hpp": "code",
  ".cc": "code",
  ".py": "code",
  ".js": "code",
  ".jsx": "code",
  ".ts": "code",
  ".tsx": "code",
  ".java": "code",
  ".cs": "code",
  ".go": "code",
  ".rs": "code",
  ".css": "code",
  ".json": "code",
  ".xml": "code",
  ".sh": "code",
  ".sql": "code",
  ".html": "html",
  ".htm": "html",
  ".xlsx": "spreadsheet",
  ".xls": "spreadsheet",
  ".ods": "spreadsheet",
  ".csv": "spreadsheet",
  ".zip": "archive",
  ".rar": "archive",
  ".7z": "archive",
  ".tar": "archive",
  ".gz": "archive",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".gif": "image",
  ".webp": "image",
  ".svg": "image",
  ".mp3": "audio",
  ".wav": "audio",
  ".ogg": "audio",
  ".m4a": "audio",
  ".mp4": "video",
  ".mov": "video",
  ".webm": "video",
  ".mkv": "video",
};

const MIME_KIND: Record<string, FileKind> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "presentation",
  "application/vnd.ms-powerpoint": "presentation",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
  "application/msword": "document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "spreadsheet",
  "application/vnd.ms-excel": "spreadsheet",
  "text/csv": "spreadsheet",
  "text/html": "html",
  "text/x-c": "code",
  "text/x-csrc": "code",
  "text/x-chdr": "code",
  "text/x-c++src": "code",
  "text/x-python": "code",
  "text/x-script.python": "code",
  "application/x-python-code": "code",
  "text/javascript": "code",
  "application/javascript": "code",
  "application/json": "code",
  "text/css": "code",
  "text/plain": "text",
  "text/markdown": "text",
  "application/zip": "archive",
  "application/x-zip-compressed": "archive",
};

export function getFileKind(resource: {
  filename?: string;
  mimeType?: string;
  localStorageKey?: string;
}): FileKind {
  const ext =
    extensionFromFilename(resource.filename) ??
    extensionFromFilename(resource.localStorageKey);
  if (ext && EXTENSION_KIND[ext]) return EXTENSION_KIND[ext];
  const mime = normalizeMimeType(resource.mimeType);
  if (MIME_KIND[mime]) return MIME_KIND[mime];
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "other";
}
