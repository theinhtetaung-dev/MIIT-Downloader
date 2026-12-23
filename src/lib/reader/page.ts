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

/** Advance clockwise rotation in 90-degree increments normalized to [0, 360). */
export function rotateClockwise(rotation: number): number {
  return (((rotation + 90) % 360) + 360) % 360;
}

/** Combine PDF metadata rotation with user rotation normalized to [0, 360). */
export function effectivePageRotation(pageRotation: number, userRotation: number): number {
  return (((pageRotation + userRotation) % 360) + 360) % 360;
}

/** Compute a responsive base scale that fits pageWidth inside containerWidth, capped for wide screens. */
export function computeFitScale(pageWidth: number, containerWidth: number, maxScale = 1.35): number {
  if (!Number.isFinite(pageWidth) || !Number.isFinite(containerWidth) || pageWidth <= 0 || containerWidth <= 0) {
    return 1;
  }
  return Math.min(containerWidth / pageWidth, maxScale);
}
