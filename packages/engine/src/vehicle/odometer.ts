const storageKey = 'joy-ride-odometer-v1';
const dpiStorageKey = 'joy-ride-distance-dpi-v1';
const metersPerMile = 1609.344;
export const distanceDpi = { screen: 96, print: 300 } as const;
export type DistanceDpiMode = keyof typeof distanceDpi;
const metersPerInch = 0.0254;

function browserStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export type DistanceTotal = { pixels: number };
export type DistanceReadout = {
  pixels: number;
  kilometers: number;
  miles: number;
  dpi: number;
  dpiMode: DistanceDpiMode;
};
export const emptyDistanceReadout: DistanceReadout = {
  pixels: 0,
  kilometers: 0,
  miles: 0,
  dpi: distanceDpi.print,
  dpiMode: 'print',
};

function validDistance(value: unknown): value is DistanceTotal {
  if (!value || typeof value !== 'object') return false;
  const distance = value as Partial<DistanceTotal>;
  return Number.isFinite(distance.pixels) && (distance.pixels ?? -1) >= 0;
}

export function formatDistancePixels(pixels: number) {
  const rounded = Math.round(pixels);
  if (rounded < 1_000) return rounded.toLocaleString('en-US');
  const unit = rounded >= 1_000_000_000 ? 1_000_000_000 : rounded >= 1_000_000 ? 1_000_000 : 1_000;
  const suffix = unit === 1_000_000_000 ? 'b' : unit === 1_000_000 ? 'm' : 'k';
  return `${Math.round((rounded / unit) * 10) / 10}${suffix}`;
}

export function formatFullDistancePixels(pixels: number) {
  return `${Math.round(pixels).toLocaleString('en-US')} px driven`;
}

/** Counts simulated travel; callers exclude manual placement. */
export class Odometer {
  readonly total: DistanceTotal;
  private dirty = false;
  private mode: DistanceDpiMode = 'print';

  constructor(
    private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null = browserStorage(),
  ) {
    let saved: unknown = null;
    try {
      saved = JSON.parse(this.store?.getItem(storageKey) ?? 'null');
    } catch {
      /* Storage may be disabled. */
    }
    this.total = validDistance(saved) ? { pixels: saved.pixels } : { pixels: 0 };
    try {
      if (this.store?.getItem(dpiStorageKey) === 'screen') this.mode = 'screen';
    } catch {
      /* Storage may be disabled. */
    }
  }

  add(distanceM: number, pixelsPerMeter: number) {
    if (
      !Number.isFinite(distanceM) ||
      !Number.isFinite(pixelsPerMeter) ||
      distanceM <= 0 ||
      pixelsPerMeter <= 0
    )
      return;
    this.total.pixels += distanceM * pixelsPerMeter;
    this.dirty = true;
  }

  reset() {
    this.total.pixels = 0;
    this.dirty = true;
    this.flush();
  }

  get dpiMode() {
    return this.mode;
  }
  captureState() {
    return { pixels: this.total.pixels, mode: this.mode };
  }
  restoreState(state: ReturnType<Odometer['captureState']>) {
    if (!Number.isFinite(state.pixels) || state.pixels < 0 || !(state.mode in distanceDpi))
      throw new Error('Invalid odometer checkpoint');
    this.total.pixels = state.pixels;
    this.mode = state.mode;
    this.dirty = true;
    this.flush();
    try {
      this.store?.setItem(dpiStorageKey, this.mode);
    } catch {
      /* Optional. */
    }
  }
  get dpi() {
    return distanceDpi[this.mode];
  }

  cycleDpi() {
    this.mode = this.mode === 'print' ? 'screen' : 'print';
    try {
      this.store?.setItem(dpiStorageKey, this.mode);
    } catch {
      /* Keep the in-memory preference when storage is unavailable. */
    }
    return this.readout;
  }

  flush() {
    if (!this.dirty) return;
    try {
      this.store?.setItem(storageKey, JSON.stringify(this.total));
      this.dirty = false;
    } catch {
      /* Keep the in-memory total when storage is unavailable. */
    }
  }

  get kilometers() {
    return ((this.total.pixels / this.dpi) * metersPerInch) / 1000;
  }
  get miles() {
    return ((this.total.pixels / this.dpi) * metersPerInch) / metersPerMile;
  }
  get readout(): DistanceReadout {
    return {
      pixels: this.total.pixels,
      kilometers: this.kilometers,
      miles: this.miles,
      dpi: this.dpi,
      dpiMode: this.mode,
    };
  }
}
