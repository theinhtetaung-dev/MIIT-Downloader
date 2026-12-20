import Dexie, { type EntityTable } from "dexie";
import type { Course, DownloadJob, ReadingProgress, Resource, Section, SyncHistory } from "@/types/models";

class OfflineDatabase extends Dexie {
  courses!: EntityTable<Course, "id">; sections!: EntityTable<Section, "id">;
  resources!: EntityTable<Resource, "id">; downloadQueue!: EntityTable<DownloadJob, "id">;
  syncHistory!: EntityTable<SyncHistory, "id">; readingProgress!: EntityTable<ReadingProgress, "resourceId">;
  constructor() {
    super("lms-offline-library");
    this.version(1).stores({
      courses: "id, code, lastSyncedAt", sections: "id, courseId, order",
      resources: "id, courseId, sectionId, status, downloadedAt",
      downloadQueue: "id, resourceId, courseId, status, createdAt",
      syncHistory: "id, startedAt", readingProgress: "resourceId, updatedAt"
    });
  }
}
export const db = new OfflineDatabase();
