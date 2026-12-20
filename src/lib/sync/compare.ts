import type { Resource } from "@/types/models";
export type SyncResult = "new" | "unchanged" | "updated" | "removed-remotely" | "unknown";

export function compareResource(remote: Resource, local?: Resource): SyncResult {
  if (!local?.downloadedAt || local.status !== "completed") return "new";
  const comparable: (keyof Resource)[] = ["directFileUrl", "fileSize", "etag", "lastModified", "contentHash"];
  const differences = comparable.filter((key) => remote[key] != null && local[key] != null && remote[key] !== local[key]);
  if (differences.length) return "updated";
  if (remote.id === local.id && remote.resourceUrl === local.resourceUrl) return "unchanged";
  return "unknown";
}
