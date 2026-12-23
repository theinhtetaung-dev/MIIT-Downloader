export function parsePageInput(raw: string, currentPage: number, totalPages: number): number {
  if (totalPages < 1) {
    return currentPage;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (Number.isNaN(parsed)) {
    return currentPage;
  }
  return Math.min(totalPages, Math.max(1, parsed));
}
