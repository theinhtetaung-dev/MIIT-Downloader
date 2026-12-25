export type DownloadStatus = "pending" | "downloading" | "paused" | "completed" | "failed";

export interface Course { id: string; code: string; name: string; remoteUrl: string; lastSyncedAt?: number }
export interface Section { id: string; courseId: string; name: string; order: number }
export interface Resource {
  id: string; courseId: string; sectionId: string; title: string; filename?: string; mimeType?: string;
  resourceUrl: string; directFileUrl?: string; localStorageKey?: string; fileSize?: number;
  etag?: string; lastModified?: string; contentHash?: string; status: DownloadStatus;
  downloadedAt?: number; availableRemotely: boolean;
}
export interface DownloadJob {
  id: string; resourceId: string; courseId: string; title: string; status: DownloadStatus;
  progress: number; attempts: number; downloadedBytes: number; totalBytes?: number;
  errorMessage?: string; createdAt: number; updatedAt: number;
}
export interface ReadingProgress { resourceId: string; pageNumber: number; updatedAt: number }
export interface SyncHistory {
  id: string; startedAt: number; completedAt?: number; totalFiles: number;
  downloadedFiles: number; skippedFiles: number; failedFiles: number;
}
export interface DiscoveredSection { name: string; resources: Omit<Resource, "courseId" | "sectionId" | "status" | "availableRemotely">[] }
