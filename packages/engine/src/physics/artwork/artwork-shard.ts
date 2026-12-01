import type { TextFragment } from './artwork-types';

const paths = new WeakMap<TextFragment, Path2D>();

/** Fragment edges are fixed at detachment, so their silhouette can be reused. */
export function shardPath(piece: TextFragment): Path2D {
  const cached = paths.get(piece);
  if (cached) return cached;
  const { width: w, height: h, x, y } = piece.source;
  const noise = (n: number) => {
    const value = Math.sin(x * 17.13 + y * 31.71 + n * 47.29) * 43758.5453;
    return value - Math.floor(value);
  };
  const path = new Path2D();
  path.moveTo(w * (0.04 + noise(1) * 0.18), h * (0.02 + noise(2) * 0.08));
  path.lineTo(w * (0.43 + noise(3) * 0.15), h * noise(4) * 0.08);
  path.lineTo(w * (0.82 + noise(5) * 0.16), h * (0.02 + noise(6) * 0.12));
  path.lineTo(w * (0.9 + noise(7) * 0.1), h * (0.42 + noise(8) * 0.19));
  path.lineTo(w * (0.78 + noise(9) * 0.2), h * (0.88 + noise(10) * 0.12));
  path.lineTo(w * (0.36 + noise(11) * 0.24), h * (0.9 + noise(12) * 0.1));
  path.lineTo(w * noise(13) * 0.2, h * (0.76 + noise(14) * 0.2));
  path.lineTo(w * noise(15) * 0.1, h * (0.29 + noise(16) * 0.25));
  path.closePath();
  paths.set(piece, path);
  return path;
}
