import type { FireMask } from './fire-mask';

const minimumBatchSize = 64;
const batchable = (mask: FireMask) =>
  mask.width > 0 &&
  mask.height > 0 &&
  mask.width <= 64 &&
  mask.height <= 64 &&
  mask.pixelWidth <= 128 &&
  mask.pixelHeight <= 128 &&
  mask.fixedRadius === undefined &&
  mask.blastAge === undefined &&
  !mask.smokeOnly;

type Batch = { key: object; alpha: Uint8Array; revision: number };

/** Coalesce small burning fragments into a few viewport masks before GPU injection. */
export class FireMaskBatch {
  private groups = new Map<number, Batch>();

  combine(masks: readonly FireMask[], width: number, height: number): FireMask[] {
    const small = masks.filter(batchable);
    if (small.length < minimumBatchSize) return [...masks];
    const pixelWidth = Math.ceil(width / 2);
    const pixelHeight = Math.ceil(height / 2);
    const output = masks.filter((mask) => !batchable(mask));
    const byAge = new Map<number, FireMask[]>();
    for (const mask of small) {
      const progress = Math.max(0, Math.min(0.999, mask.age / Math.max(0.01, mask.burnSeconds)));
      const band = Math.floor(progress * 4);
      const group = byAge.get(band) ?? [];
      group.push(mask);
      byAge.set(band, group);
    }
    for (const [band, group] of byAge) {
      let batch = this.groups.get(band);
      if (!batch || batch.alpha.length !== pixelWidth * pixelHeight) {
        batch = { key: {}, alpha: new Uint8Array(pixelWidth * pixelHeight), revision: 0 };
        this.groups.set(band, batch);
      }
      batch.alpha.fill(0);
      let visible = false;
      for (const mask of group)
        visible =
          this.rasterize(batch.alpha, pixelWidth, pixelHeight, mask, width, height) || visible;
      if (!visible) continue;
      batch.revision++;
      const progress =
        group.reduce((sum, mask) => sum + mask.age / Math.max(0.01, mask.burnSeconds), 0) /
        group.length;
      output.push({
        key: batch.key,
        alpha: batch.alpha,
        pixelWidth,
        pixelHeight,
        x: 0,
        y: 0,
        width,
        height,
        origin: { x: width / 2, y: height / 2 },
        age: progress,
        farthest: Math.max(width, height),
        spreadSeconds: 0,
        burnSeconds: 1,
        smokeRate: group.reduce((sum, mask) => sum + (mask.smokeRate ?? 13), 0) / group.length,
        revision: batch.revision,
      });
    }
    return output;
  }

  private rasterize(
    output: Uint8Array,
    pixelWidth: number,
    pixelHeight: number,
    mask: FireMask,
    width: number,
    height: number,
  ) {
    const scaleX = pixelWidth / width;
    const scaleY = pixelHeight / height;
    const cx = mask.x + mask.width / 2;
    const cy = mask.y + mask.height / 2;
    const cosine = Math.cos(mask.angle ?? 0);
    const sine = Math.sin(mask.angle ?? 0);
    const radius = Math.hypot(mask.width, mask.height) / 2;
    const left = Math.max(0, Math.floor((cx - radius) * scaleX));
    const right = Math.min(pixelWidth - 1, Math.ceil((cx + radius) * scaleX));
    const top = Math.max(0, Math.floor((cy - radius) * scaleY));
    const bottom = Math.min(pixelHeight - 1, Math.ceil((cy + radius) * scaleY));
    let visible = false;
    for (let y = top; y <= bottom; y++) {
      const dy = (y + 0.5) / scaleY - cy;
      for (let x = left; x <= right; x++) {
        const dx = (x + 0.5) / scaleX - cx;
        const localX = dx * cosine + dy * sine + mask.width / 2;
        const localY = -dx * sine + dy * cosine + mask.height / 2;
        if (localX < 0 || localX >= mask.width || localY < 0 || localY >= mask.height) continue;
        const sourceX = Math.floor((localX / mask.width) * mask.pixelWidth);
        const sourceY = Math.floor((localY / mask.height) * mask.pixelHeight);
        const alpha = Math.round(
          (mask.alpha[sourceY * mask.pixelWidth + sourceX] ?? 0) * (mask.intensity ?? 1),
        );
        const index = y * pixelWidth + x;
        if (alpha > output[index]) output[index] = alpha;
        visible ||= alpha > 0;
      }
    }
    return visible;
  }
}
