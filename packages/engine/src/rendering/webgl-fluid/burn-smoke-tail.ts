export const burnSmokeTailSeconds = 3.2;

function smoothstep(start: number, end: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** Let residual smoke dissipate and become transparent before its GPU field is cleared. */
export function burnSmokeTail(idleSeconds: number) {
  return {
    dissipation: 0.55 + 2.3 * smoothstep(1.35, 2.65, idleSeconds),
    opacity: 1 - smoothstep(2.25, burnSmokeTailSeconds, idleSeconds),
  };
}
