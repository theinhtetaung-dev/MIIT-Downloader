import type { DownloadJob, Resource } from "@/types/models";

function activePriority(job: DownloadJob, currentJobId?: string): number {
  if (currentJobId && job.id === currentJobId) return 0;
  if (job.status === "downloading") return 1;
  return 2;
}

/** Splits queue jobs into active (current job first, then FIFO) and completed (newest download first). */
export function orderDownloadJobs(
  jobs: DownloadJob[],
  resourceById: Pick<Map<string, Resource>, "get">,
  currentJobId?: string
): { active: DownloadJob[]; completed: DownloadJob[] } {
  const active = jobs
    .filter((job) => job.status !== "completed")
    .sort((a, b) => {
      const rankDiff = activePriority(a, currentJobId) - activePriority(b, currentJobId);
      return rankDiff !== 0 ? rankDiff : a.createdAt - b.createdAt;
    });

  const completed = jobs
    .filter((job) => job.status === "completed")
    .sort((a, b) => {
      const bTime = resourceById.get(b.resourceId)?.downloadedAt ?? b.updatedAt;
      const aTime = resourceById.get(a.resourceId)?.downloadedAt ?? a.updatedAt;
      return bTime !== aTime ? bTime - aTime : b.createdAt - a.createdAt;
    });

  return { active, completed };
}
