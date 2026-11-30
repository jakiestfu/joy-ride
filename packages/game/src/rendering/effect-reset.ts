/** Keep old effects visible briefly before releasing their simulation data. */
export const effectResetFadeMs = 240;

export function effectResetAlpha(startedAt: number | null, now: number) {
  if (startedAt === null) return 1;
  return Math.max(0, 1 - (now - startedAt) / effectResetFadeMs);
}
