import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FilePen,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Globe,
  NotepadText,
  Presentation,
} from "lucide-react";
import { getFileKind } from "@/lib/lms/file";

export function FileTypeIcon({
  resource,
}: {
  resource?: { filename?: string; mimeType?: string; localStorageKey?: string };
}) {
  switch (getFileKind(resource ?? {})) {
    case "pdf":
      return <FileText />;
    case "presentation":
      return <Presentation />;
    case "document":
      return <FilePen />;
    case "text":
      return <NotepadText />;
    case "code":
      return <FileCode />;
    case "html":
      return <Globe />;
    case "spreadsheet":
      return <FileSpreadsheet />;
    case "archive":
      return <FileArchive />;
    case "image":
      return <FileImage />;
    case "audio":
      return <FileAudio />;
    case "video":
      return <FileVideo />;
    default:
      return <File />;
  }
}
