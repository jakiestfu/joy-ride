import type { PlayerEntryOptions } from '../contracts';

function numberAttribute(
  element: Element,
  name: string,
  fallback: number,
  valid: (value: number) => boolean = () => true,
) {
  const raw = element.getAttribute(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!raw.trim() || !Number.isFinite(value) || !valid(value))
    throw new TypeError(`${name} must be a valid number`);
  return value;
}

/** Read the same data-jr-entry settings used by an embedded page. */
export function entryFromMarker(target: Element): PlayerEntryOptions {
  const angleRad = numberAttribute(target, 'data-jr-entry-angle-rad', 0);
  const distancePx = numberAttribute(target, 'data-jr-entry-distance-px', 185, (n) => n > 0);
  const fadeFraction = numberAttribute(
    target,
    'data-jr-entry-fade-fraction',
    0.5,
    (n) => n >= 0 && n <= 1,
  );
  const steer = numberAttribute(target, 'data-jr-entry-steer', 0.04, (n) => Math.abs(n) <= 1);
  const delayMs = numberAttribute(target, 'data-jr-entry-delay-ms', 0, (n) => n >= 0);
  const speed = target.getAttribute('data-jr-entry-speed-mps');
  const initialSpeedMps =
    speed === null
      ? undefined
      : numberAttribute(target, 'data-jr-entry-speed-mps', 0, (n) => n > 0);
  return {
    target,
    delayMs,
    approach: {
      angleRad,
      distancePx,
      fadeFraction,
      ...(initialSpeedMps ? { initialSpeedMps } : {}),
    },
    handbrake: { steer },
  };
}

/** The first marked element owns the initial destination. */
export function markedInitialArrival(root: Document): PlayerEntryOptions | null {
  const target = root.querySelector('[data-jr-entry]');
  return target ? entryFromMarker(target) : null;
}
