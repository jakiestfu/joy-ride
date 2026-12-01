/** Remaining visible fuel, shared by object opacity and the burning audio envelope. */
export function burnOpacity(progress: number, start = 0, end = 1) {
  const t = Math.max(0, Math.min(1, (progress - start) / (end - start)));
  return 1 - t * t * (3 - 2 * t);
}
