import type { TirePaintMark } from '../marks/tire-paint';
import type { Vec2 } from '../../vehicle/simulation';

const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/** The rubber mold stays constant; the liquid controls filling, breakup and sheen.
 * Longitudinal phase is in meters, so tread pitch survives frame rate and zoom.
 * Used by the tile archive, direct renderer and fluid-study preview.
 */
export function drawLiquidTread(
  c: CanvasRenderingContext2D,
  mark: TirePaintMark,
  from: Vec2,
  to: Vec2,
  width: number,
  pixelsPerMeter: number,
  alpha = 1,
) {
  const m = mark.material;
  c.save();
  const lead = mark.exit?.leadInM;
  const leadFade = lead ? Math.max(0.05, lead - Math.max(mark.widthM * 1.5, 0.25)) : 0;
  const t = lead
    ? Math.max(0, Math.min(1, (lead + (mark.exit!.fromM + mark.exit!.toM) * 0.5) / leadFade))
    : 1;
  // The remembered wet path blends in beneath its source rather than introducing a hard
  // cap over DOM paint, which shares the page layer instead of the GPU pool compositor.
  const coverageAlpha = alpha * t * t * (3 - 2 * t);
  c.strokeStyle = mark.color;
  c.fillStyle = mark.color;
  c.globalAlpha = mark.opacity * coverageAlpha;
  if (mark.droplet) {
    c.translate(to.x, to.y);
    c.rotate(mark.angle);
    c.beginPath();
    c.ellipse(0, 0, width / 2, (width * mark.droplet.aspect) / 2, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
    return;
  }
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (!m) {
    c.lineWidth = width;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
    c.restore();
    return;
  }
  c.translate(from.x, from.y);
  c.rotate(length > 0.01 ? Math.atan2(dy, dx) : mark.angle);
  const wet = mark.wetness ?? 1;
  const slip = mark.slip ?? 0;
  const pitch = Math.max(1.5, m.pitchM * pixelsPerMeter);
  const phase = ((mark.phaseM ?? 0) * pixelsPerMeter) % pitch;
  const opacity = mark.opacity * coverageAlpha * m.coverage;
  // The fluid bridges grooves only in the freshest, thickest coating or in a slide.
  let film = Math.min(1, m.film * (0.35 + 0.65 * wet) + slip * 0.3);
  if (mark.exit) {
    const distance = Math.max(0, (mark.exit.fromM + mark.exit.toM) * 0.5);
    const t = Math.min(1, distance / mark.exit.lengthM);
    // A fresh contact film runs continuously from inside the source, then drains
    // into ordinary rubber-mold tread over distance travelled, independent of frame rate.
    film += (1 - film) * (1 - t) * (1 - t);
  }
  if (film > 0.005 && length > 0) {
    c.globalAlpha = opacity * film;
    c.lineWidth = width * 0.88;
    c.lineCap = mark.exit ? 'round' : 'butt';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(length, 0);
    c.stroke();
  }
  const start = length < 0.01 ? 0 : pitch - phase;
  for (let x = start, row = 0; x <= length + 0.001 && row < 256; x += pitch, row++) {
    const serial = Math.round(((mark.phaseM ?? 0) * pixelsPerMeter + x) / pitch);
    for (let rib = 0; rib < 4; rib++) {
      const seed = serial * 17 + rib * 7;
      const variation = random(seed);
      if (variation < m.breakup * (1 - wet * 0.65)) continue;
      const y = (rib - 1.5) * width * 0.245;
      const blockWidth = width * (0.19 + variation * 0.025);
      const blockLength = pitch * (0.5 + slip * 0.35);
      const rake = (rib < 2 ? 1 : -1) * blockWidth * 0.4;
      c.globalAlpha = opacity * (0.62 + variation * 0.38) * (1 - film * 0.65);
      c.fillStyle = mark.color;
      c.beginPath();
      c.moveTo(x - blockLength * 0.5, y - blockWidth * 0.5);
      c.lineTo(x + blockLength * 0.5, y - blockWidth * 0.5 + rake);
      c.lineTo(x + blockLength * 0.5, y + blockWidth * 0.5 + rake);
      c.lineTo(x - blockLength * 0.5, y + blockWidth * 0.5);
      c.closePath();
      c.fill();
      if (m.gloss > 0.1 || m.emission > 0) {
        c.strokeStyle =
          m.emission > 0.5
            ? '#ff9b25'
            : m.iridescence > 0.15
              ? serial % 3
                ? '#7faaa3'
                : '#9d7d99'
              : '#e2e8db';
        c.globalAlpha = opacity * wet * (m.emission > 0.5 ? 0.7 : 0.11 + m.gloss * 0.16);
        c.lineWidth = Math.max(0.2, width * 0.035);
        c.beginPath();
        c.moveTo(x - blockLength * 0.4, y - blockWidth * 0.4);
        c.lineTo(x + blockLength * 0.4, y - blockWidth * 0.4 + rake);
        c.stroke();
      }
      if (m.grain > 0.1 && variation > 0.45) {
        c.globalAlpha = opacity * m.grain * 0.35;
        c.fillStyle = '#372b22';
        c.fillRect(
          x + blockLength * 0.1,
          y,
          Math.max(0.25, width * 0.05),
          Math.max(0.3, width * 0.1),
        );
      }
    }
  }
  c.restore();
}
