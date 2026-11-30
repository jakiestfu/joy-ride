import { plus, times, v, type Simulation, type Vec2 } from '../../../vehicle/simulation';
import type { VehicleEntity } from '../../../vehicle/vehicle-entity';
import type { Renderer } from '../../../rendering/renderer';
import type { Rect, TextRun } from '../../artwork/artwork-types';
import { letterCollisionRect } from '../../artwork/letter-motion';
import type { VehicleMask } from '../../vehicle/vehicle-mask';
import type { Burnable } from '../../combustion/combustible';
import type { TirePaintSource } from '../../../rendering/marks/tire-paint';
import type { DocumentProjection } from '../../../rendering/scene/page-scene';
import { measureStopZone } from '../../zones/stop-zones';
import { drawArtwork } from '../../artwork/artwork-presentation';
import type { CombustibleObject } from '../combustion/combustible-object';

type HealthObject = Burnable & { element: Element; rect: Rect };
type DomHealthState = {
  combustibles: Iterable<HealthObject>;
  hoveredVehicleId: string | null;
  showHealthBars: boolean;
};
type DomDebugState = {
  walls: readonly { rect: Rect }[];
  liquidElements: readonly { element: Element; rect: Rect; source: TirePaintSource | null }[];
  combustibles: Iterable<HealthObject>;
  runs: readonly TextRun[];
  autoPaintElements?: readonly Element[];
  mask: VehicleMask;
};
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

export function drawDomTargetMask(
  ctx: CanvasRenderingContext2D,
  scroll: Vec2,
  state: {
    crushables: readonly { element: Element; rect: Rect }[];
    crushed: ReadonlyMap<HTMLElement, unknown>;
    combustibles: Iterable<CombustibleObject>;
    runs: readonly TextRun[];
  },
) {
  ctx.save();
  ctx.fillStyle = '#fff';
  for (const zone of state.crushables)
    if (!(zone.element instanceof HTMLElement && state.crushed.has(zone.element)))
      ctx.fillRect(
        zone.rect.x - scroll.x,
        zone.rect.y - scroll.y,
        zone.rect.width,
        zone.rect.height,
      );
  for (const object of state.combustibles)
    if (object.explodedAt === null)
      ctx.fillRect(
        object.rect.x - scroll.x,
        object.rect.y - scroll.y,
        object.rect.width,
        object.rect.height,
      );
  for (const run of state.runs) {
    if (run.kind !== 'destructible') continue;
    for (const glyph of run.glyphs) {
      if (glyph.burnFinished) continue;
      const attached = (glyph.fragments ?? []).some(
        (piece) => !piece.detached && !piece.destroyed && !piece.burnFinished,
      );
      if (attached && glyph.intactBitmap)
        ctx.drawImage(
          glyph.intactBitmap,
          glyph.ink.x - scroll.x,
          glyph.ink.y - scroll.y,
          glyph.ink.width,
          glyph.ink.height,
        );
      for (const piece of glyph.fragments ?? []) {
        if (!piece.detached || piece.destroyed || piece.burnFinished) continue;
        const rect = letterCollisionRect(piece);
        ctx.fillRect(rect.x - scroll.x, rect.y - scroll.y, rect.width, rect.height);
      }
    }
  }
  ctx.restore();
}

export function drawDomArtwork(
  ctx: CanvasRenderingContext2D,
  scroll: Vec2,
  viewport: { width: number; height: number },
  state: Parameters<typeof drawArtwork>[3] & {
    crushed: Iterable<HTMLElement>;
    hasCrushedPaint: (element: HTMLElement) => boolean;
    projection: DocumentProjection;
    offset: Vec2;
  },
) {
  if (typeof HTMLImageElement !== 'undefined') {
    const ratio = state.projection.scale;
    for (const element of state.crushed) {
      if (!state.hasCrushedPaint(element)) continue;
      const images =
        element instanceof HTMLImageElement ? [element] : element.querySelectorAll('img');
      for (const image of images) {
        if (!image.complete || !image.naturalWidth) continue;
        const box = measureStopZone(image);
        if (!box) continue;
        const center = state.projection.viewportRectToDocument(
          { left: box.center.x, top: box.center.y, width: 0, height: 0 },
          state.offset,
        );
        const x = center.x - scroll.x,
          y = center.y - scroll.y;
        if (x < -200 || y < -200 || x > viewport.width + 200 || y > viewport.height + 200) continue;
        ctx.save();
        ctx.globalAlpha = Number(getComputedStyle(element).opacity || 1);
        ctx.transform(
          box.halfX.x / ratio,
          box.halfX.y / ratio,
          box.halfY.x / ratio,
          box.halfY.y / ratio,
          x,
          y,
        );
        ctx.drawImage(image, -1, -1, 2, 2);
        ctx.restore();
      }
    }
  }
  drawArtwork(ctx, scroll, viewport, state);
}

export function drawDomHealthBars(
  state: DomHealthState,
  ctx: CanvasRenderingContext2D,
  scroll: Vec2,
  viewport: { width: number; height: number },
  player?: VehicleEntity,
  renderer?: Renderer,
  otherVehicles: readonly VehicleEntity[] = [],
) {
  ctx.save();
  const drawBar = (
    x: number,
    y: number,
    width: number,
    fraction: number,
    alpha: number,
    label?: string,
    pulse = false,
  ) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(22, 24, 27, 0.82)';
    ctx.beginPath();
    ctx.roundRect(x, y, width, 5, 2);
    ctx.fill();
    ctx.fillStyle = '#f4f4f5';
    if (pulse)
      ctx.globalAlpha = alpha * (0.48 + 0.52 * (0.5 + 0.5 * Math.sin(performance.now() * 0.012)));
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, (width - 2) * Math.max(0, Math.min(1, fraction)), 3, 1);
    ctx.fill();
    if (!label) return;
    ctx.globalAlpha = alpha;
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textWidth = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(22, 24, 27, 0.82)';
    ctx.beginPath();
    ctx.roundRect(x + width + 4, y - 3, textWidth + 8, 11, 2);
    ctx.fill();
    ctx.fillStyle = '#f4f4f5';
    ctx.fillText(label, x + width + 8, y + 2.5);
  };
  // World objects always reveal damage, independently of player HUD preferences.
  for (const object of state.combustibles) {
    if (object.explodedAt !== null || object.health <= 0 || !object.element.isConnected) continue;
    const alpha = object.healthBarAlpha();
    if (alpha <= 0) continue;
    const { rect } = object;
    const width = Math.min(72, Math.max(36, rect.width * 0.8));
    const x = rect.x + (rect.width - width) / 2 - scroll.x;
    const y = rect.y + rect.height + 15 - scroll.y;
    if (x + width < 0 || x > viewport.width || y + 5 < 0 || y > viewport.height) continue;
    drawBar(x, y, width, object.healthFraction, alpha, `${Math.ceil(object.health)} HP`);
  }
  for (const vehicle of player ? [player, ...otherVehicles] : otherVehicles) {
    const sim = vehicle.sim;
    if (sim.mode !== 'car' || !renderer || sim.car.explodedAt !== null) continue;
    const hovered = state.hoveredVehicleId === vehicle.id;
    const center = plus(renderer.documentPoint(sim.body.position), renderer.carVisualOffset(sim));
    const scale = renderer.documentScale();
    const geometry = sim.car.preset.geometry;
    const halfHeight =
      ((Math.abs(Math.sin(sim.body.angle)) * geometry.lengthM +
        Math.abs(Math.cos(sim.body.angle)) * geometry.widthM) *
        scale) /
      2;
    const width = Math.min(72, Math.max(36, geometry.lengthM * scale * 0.55));
    const x = center.x - width / 2 - scroll.x;
    const y = center.y + halfHeight + 15 - scroll.y;
    if (x + width < 0 || x > viewport.width || y + 5 < 0 || y > viewport.height) continue;
    const isPlayer = vehicle === player && vehicle.controlSource === 'player';
    const healthAlpha = !isPlayer
      ? sim.car.healthBarAlpha()
      : state.showHealthBars
        ? hovered
          ? 1
          : sim.car.healthBarAlpha()
        : 0;
    if (healthAlpha > 0) {
      drawBar(x, y, width, sim.car.healthFraction, healthAlpha, `${Math.ceil(sim.car.health)} HP`);
    }
  }
  ctx.restore();
}

export function drawDomCollisionDebug(
  state: DomDebugState,
  ctx: CanvasRenderingContext2D,
  sim: Simulation,
  renderer: Renderer,
) {
  const scroll = renderer.sceneScroll();
  const viewport = renderer.viewportSize();
  const visible: Rect = {
    x: scroll.x,
    y: scroll.y,
    width: viewport.width,
    height: viewport.height,
  };
  ctx.save();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(0, 174, 204, 0.55)';
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(3, 3, viewport.width - 6, viewport.height - 6);
  ctx.setLineDash([]);
  ctx.strokeStyle = '#e69b19';
  for (const wall of state.walls) {
    if (!overlaps(visible, wall.rect)) continue;
    ctx.strokeRect(
      wall.rect.x - scroll.x,
      wall.rect.y - scroll.y,
      wall.rect.width,
      wall.rect.height,
    );
  }
  ctx.strokeStyle = '#00b8a9';
  ctx.fillStyle = 'rgba(0,184,169,.12)';
  ctx.font = '10px ui-monospace, monospace';
  for (const zone of state.liquidElements) {
    if (!zone.source || !overlaps(visible, zone.rect)) continue;
    const { x, y, width, height } = zone.rect;
    ctx.fillRect(x - scroll.x, y - scroll.y, width, height);
    ctx.strokeRect(x - scroll.x, y - scroll.y, width, height);
    ctx.fillStyle = '#007f74';
    ctx.fillText(
      state.autoPaintElements?.includes(zone.element as HTMLElement) ? 'AUTO PAINT' : 'PAINT',
      x - scroll.x + 4,
      y - scroll.y + 12,
    );
    ctx.fillStyle = 'rgba(0,184,169,.12)';
  }
  ctx.strokeStyle = '#f47734';
  for (const object of state.combustibles) {
    if (object.explodedAt !== null || !overlaps(visible, object.rect)) continue;
    ctx.strokeRect(
      object.rect.x - scroll.x,
      object.rect.y - scroll.y,
      object.rect.width,
      object.rect.height,
    );
  }
  ctx.strokeStyle = '#bd4add';
  for (const run of state.runs)
    for (const glyph of run.glyphs) {
      if (glyph.burnFinished) continue;
      const rects =
        run.kind === 'destructible'
          ? (glyph.fragments ?? [])
              .filter((piece) => !piece.destroyed && !piece.burnFinished)
              .map(letterCollisionRect)
          : [letterCollisionRect(glyph)];
      for (const rect of rects) {
        if (!overlaps(visible, rect)) continue;
        ctx.strokeRect(rect.x - scroll.x, rect.y - scroll.y, rect.width, rect.height);
      }
    }
  const mask = state.mask;
  const scale = renderer.documentScale();
  const center = plus(renderer.screen(sim.body.position), renderer.carVisualOffset(sim));
  const forward = v(Math.cos(sim.body.angle), -Math.sin(sim.body.angle));
  const side = v(-forward.y, forward.x);
  const halfLength = (mask.lengthM * scale) / 2;
  const halfWidth = (mask.widthM * scale) / 2;
  const corner = (along: number, across: number) =>
    plus(center, plus(times(forward, along), times(side, across)));
  const corners = [
    corner(-halfLength, -halfWidth),
    corner(halfLength, -halfWidth),
    corner(halfLength, halfWidth),
    corner(-halfLength, halfWidth),
  ];
  ctx.strokeStyle = 'rgba(0, 174, 204, 0.25)';
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  corners.forEach((point, index) =>
    index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y),
  );
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#00d9e8';
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  const { columns, rows, solid } = mask.alpha;
  const edge = (a: Vec2, b: Vec2) => {
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
  };
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const index = row * columns + column;
      if (!solid[index]) continue;
      const left = ((2 * column) / columns - 1) * halfLength;
      const right = ((2 * (column + 1)) / columns - 1) * halfLength;
      const top = ((2 * row) / rows - 1) * halfWidth;
      const bottom = ((2 * (row + 1)) / rows - 1) * halfWidth;
      if (row === 0 || !solid[index - columns]) edge(corner(left, top), corner(right, top));
      if (column === columns - 1 || !solid[index + 1])
        edge(corner(right, top), corner(right, bottom));
      if (row === rows - 1 || !solid[index + columns])
        edge(corner(right, bottom), corner(left, bottom));
      if (column === 0 || !solid[index - 1]) edge(corner(left, bottom), corner(left, top));
    }
  ctx.stroke();
  ctx.restore();
}
