import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { connectedLiquidRegion } from '../packages/engine/src/rendering/fluid/liquid-field-region';
import { conductLiquidFields } from '../packages/engine/src/rendering/fluid/liquid-conduction';
import { LiquidFire, igniteLiquidFire } from '../packages/engine/src/rendering/fluid/liquid-fire';
import { burningLiquidSources } from '../packages/engine/src/rendering/fluid/liquid-burning-sources';
import { DomBurnSurfaces } from '../packages/engine/src/physics/dom-collisions/combustion/burn-surfaces';
import { flamethrowerDefaults } from '../packages/engine/src/vehicle/presets';
import { FireSourceIndex } from '../packages/engine/src/physics/combustion/fire-source-index';
import {
  boundedFireGrid,
  burningFuelSources,
  fireExposure,
  fireSourcePoints,
  snapshotFireSource,
} from '../packages/engine/src/physics/combustion/fire-transfer';
import { SkidTrackSystem } from '../packages/engine/src/rendering/marks/skid-track-system';
import { RenderCamera } from '../packages/engine/src/rendering/scene/render-camera';
import { LiquidAuthoring } from '../packages/engine/src/rendering/fluid/liquid-authoring';
import { GroundLiquids } from '../packages/engine/src/rendering/fluid/ground-liquids';
import { MaterialInteractions } from '../packages/engine/src/game/material-interactions';

afterEach(() => vi.unstubAllGlobals());

test('page-sized fire footprints have bounded contact work', () => {
  const bounds = { x: 0, y: 0, width: 1_000_000, height: 400_000 };
  assert.ok(boundedFireGrid(bounds, 1).length <= 1024);
  assert.ok(fireSourcePoints({ point: { x: 0, y: 0 }, bounds, radiusPx: 0 }).length <= 1024);
  assert.ok(boundedFireGrid({ x: 0, y: 0, width: 1_000_000, height: 1 }, 1).length <= 1024);
});

test('large burning sheets heat nearby receivers without bridging transparent gaps', () => {
  const mask = {
    rect: { x: 0, y: 0, width: 10_000, height: 10_000 },
    alpha: new Uint8Array(100 * 100).fill(255),
    pixelWidth: 100,
    pixelHeight: 100,
  };
  const origin = { x: 5_000, y: 5_000 };
  const target = { x: 9_850, y: 9_850, width: 10, height: 10 };
  const source = {
    point: origin,
    bounds: mask.rect,
    radiusPx: 24,
    mask: {
      alpha: mask.alpha,
      pixelWidth: mask.pixelWidth,
      pixelHeight: mask.pixelHeight,
      origin,
      frontRadius: Infinity,
    },
  };
  assert.ok(fireExposure(1, source, target, 1) > 0);
  assert.ok(fireSourcePoints(source, target).length > 0);
  const snapshot = snapshotFireSource(source);
  mask.alpha[98 * 100 + 98] = 0;
  assert.equal(fireExposure(1, source, target, 1), 0);
  assert.ok(fireExposure(1, snapshot, target, 1) > 0, 'heat snapshots retain their active mask');
});

test('authored liquid moves with the page without losing its field', () => {
  let scroll = 0;
  const seeded: { id: string; center: { x: number; y: number } }[] = [];
  const removed: string[] = [];
  const liquids = {
    seedShape(id: string, _kind: unknown, _color: unknown, center: { x: number; y: number }) {
      seeded.push({ id, center });
      return true;
    },
    removeSeed(id: string) {
      removed.push(id);
    },
    fieldForSeed: (id: string) => ({ id }),
  };
  const camera = {
    worldFromDocument: ({ x, y }: { x: number; y: number }) => ({ x: x - scroll, y }),
    particlePoint: (point: { x: number; y: number }) => point,
    particleScale: () => 1,
  };
  const authoring = new LiquidAuthoring(liquids as never, camera as never, false);
  const seed = {
    key: {},
    signature: 'square',
    bounds: { x: 100, y: 0, width: 20, height: 20 },
    kind: 'oil',
    color: [0, 0, 0],
    profile: { opacity: 1, deformation: 1, distanceM: 1 },
    contains: () => true,
  };
  authoring.syncElementLiquids([seed] as never);
  authoring.syncElementLiquids([seed] as never);
  assert.equal(seeded.length, 1, 'stable mapping retains the same pool');
  scroll = 50;
  authoring.syncElementLiquids([seed] as never);
  assert.equal(removed.length, 0);
  assert.equal(seeded.length, 2, 'moving the element rerasterizes only its authored contribution');
  assert.equal(seeded[1].id, seeded[0].id, 'the same field retains its deposited liquid');
  assert.equal(seeded[1].center.x, seeded[0].center.x - 50);
});

test('document-space liquid does not rerasterize when only the camera moves', () => {
  let scroll = 0;
  const centers: { x: number; y: number }[] = [];
  const liquids = {
    seedShape(_id: string, _kind: unknown, _color: unknown, center: { x: number; y: number }) {
      centers.push(center);
      return true;
    },
    removeSeed() {},
    fieldForSeed: (id: string) => ({ id }),
  };
  const camera = {
    worldFromDocument: ({ x, y }: { x: number; y: number }) => ({
      x: x - scroll + scroll * Number.EPSILON,
      y,
    }),
    particlePoint: ({ x, y }: { x: number; y: number }) => ({ x: x + scroll, y }),
    particleScale: () => 28,
  };
  const authoring = new LiquidAuthoring(liquids as never, camera as never, true);
  const seed = {
    key: {},
    signature: 'square',
    bounds: { x: 100, y: 200, width: 20, height: 30 },
    kind: 'paint',
    color: [224, 49, 57],
    profile: { opacity: 1, deformation: 1, distanceM: 1 },
    contains: () => true,
  };
  authoring.syncElementLiquids([seed] as never);
  for (let frame = 1; frame <= 180; frame++) {
    scroll = frame * 37.13;
    authoring.syncElementLiquids([seed] as never);
  }
  assert.deepEqual(centers, [{ x: 110, y: 215 }]);
  seed.bounds.x += 5;
  authoring.syncElementLiquids([seed] as never);
  assert.deepEqual(centers[1], { x: 115, y: 215 });
});

test('moving an authored source leaves its deposited liquid and fire in world space', () => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, remove() {} }),
  });
  const liquids = new GroundLiquids();
  const fire = { rect: { x: 40, y: 10, width: 20, height: 20 } };
  assert.equal(
    liquids.seedShape(
      'oil',
      'oil',
      [5, 8, 9],
      { x: 50, y: 20 },
      6,
      10,
      (point) => Math.abs(point.x - 50) < 3 && Math.abs(point.y - 20) < 3,
    ),
    true,
  );
  const field = liquids.fieldForSeed('oil')!;
  const fluid = field.fluid;
  field.fire = fire as never;
  fluid.pour(1, 0, { x: 192, y: 192 }, 3, { x: 0, y: 0 });
  assert.equal(
    liquids.seedShape(
      'oil',
      'oil',
      [5, 8, 9],
      { x: 60, y: 20 },
      6,
      10,
      (point) => Math.abs(point.x - 60) < 3 && Math.abs(point.y - 20) < 3,
    ),
    true,
  );
  assert.equal(liquids.fieldForSeed('oil'), field);
  assert.deepEqual(field.center, { x: 50, y: 20 });
  assert.deepEqual(fire.rect, { x: 40, y: 10, width: 20, height: 20 });
  assert.equal(field.fluid, fluid);
  assert.ok(liquids.contacts('oil', [{ x: 50, y: 20 }])[0] > 0, 'old deposit remains wet');
  assert.ok(liquids.contacts('oil', [{ x: 60, y: 20 }])[0] > 0, 'authored fill moves');
  liquids.reset();
});

test('registered conductive materials join discharges and checkpoint validation', () => {
  const ignited: number[] = [];
  const empty = {
    points: [],
    contains: () => false,
    intersects: () => false,
    pathTo: () => [],
  };
  const materials = new MaterialInteractions(
    {} as never,
    {
      conductLightning: (sources: readonly { x: number; y: number }[]) =>
        sources.some((point) => point.x === 20 || point.x === 120)
          ? {
              points: [
                { x: 30, y: 0 },
                { x: 130, y: 0 },
              ],
              contains: (point: { x: number; y: number }) => [20, 30, 120, 130].includes(point.x),
              intersects: () => false,
              pathTo: (point: { x: number; y: number }) =>
                point.x > 80
                  ? [
                      { x: 120, y: 0 },
                      { x: 130, y: 0 },
                    ]
                  : [
                      { x: 20, y: 0 },
                      { x: 30, y: 0 },
                    ],
            }
          : empty,
      igniteConductedLiquids: () => {},
    } as never,
  );
  const previous = materials.captureState();
  const unregister = materials.registerConductiveDomain({
    id: 'metal',
    conduct: () => ({
      points: [{ x: 20, y: 0 }],
      contains: (point) => point.x === 20,
      intersects: (rect) => rect.x <= 20 && rect.x + rect.width >= 20,
      pathTo: () => [{ x: 20, y: 0 }],
    }),
    ignite: (points) => ignited.push(points.length),
  });
  const unregisterOther = materials.registerConductiveDomain({
    id: 'metal-other',
    conduct: () => ({
      points: [{ x: 120, y: 0 }],
      contains: (point) => point.x === 120,
      intersects: () => false,
      pathTo: () => [{ x: 120, y: 0 }],
    }),
  });
  assert.throws(() => materials.validateState(previous), /registry changed/);
  const connection = materials.conduct([{ x: 0, y: 0 }], 1);
  assert.equal(connection.contains({ x: 20, y: 0 }), true);
  assert.equal(connection.contains({ x: 30, y: 0 }), true, 'electricity crosses into liquid');
  assert.equal(connection.contains({ x: 130, y: 0 }), true);
  assert.deepEqual(
    connection.pathTo({ x: 30, y: 0 }).map((point) => point.x),
    [0, 20, 30],
    'the visible discharge includes its metal and liquid segments',
  );
  assert.deepEqual(
    connection.pathTo({ x: 130, y: 0 }).map((point) => point.x),
    [0, 120, 130],
    'disconnected wet patches keep their own upstream bridge',
  );
  materials.igniteConducted(connection.points, 1);
  assert.deepEqual(ignited, [4]);
  unregister();
  unregisterOther();
  materials.validateState(previous);
});

test('conductive relays keep a small contact reached after more than 2048 wet cells', () => {
  const wetPoints = Array.from({ length: 4096 }, (_, x) => ({ x, y: 0 }));
  const materials = new MaterialInteractions(
    {} as never,
    {
      conductLightning: () => {
        return {
          points: wetPoints,
          contains: (point: { x: number; y: number }) => point.x <= 4095,
          intersects: () => true,
          pathTo: () => [wetPoints[0], wetPoints[4095]],
        };
      },
    } as never,
  );
  materials.registerConductiveDomain({
    id: 'small-metal-contact',
    conduct: (sources) =>
      sources.some((point) => point.x === 4095)
        ? {
            points: [{ x: 5000, y: 0 }],
            contains: (point) => point.x === 5000,
            intersects: () => false,
            pathTo: () => [wetPoints[4095], { x: 5000, y: 0 }],
          }
        : null,
  });
  const connection = materials.conduct([{ x: 0, y: 0 }], 1);
  assert.equal(connection.contains({ x: 5000, y: 0 }), true);
});

test('wet propagation crosses more than 24 connected patches without bridging a dry gap', () => {
  const fields = Array.from({ length: 32 }, (_, id) => ({
    id,
    kind: 'water' as const,
    center: { x: id * 40 + 20, y: 20 },
    extentM: 4,
    pixelsPerMeter: 10,
    resolution: 32,
    fluid: { captureFuel: () => new Float32Array(32 * 32).fill(1) },
  }));
  const source = { x: 5, y: 20 };
  assert.equal(connectedLiquidRegion(fields, [source]).length, 32);
  const electric = conductLiquidFields(fields as never, [source]);
  assert.equal(electric.contains({ x: 1275, y: 20 }), true);
  const fire = fields.map(
    (field) =>
      new LiquidFire(
        field.fluid.captureFuel(),
        32,
        { x: field.center.x - 20, y: 0, width: 40, height: 40 },
        5,
        3,
        10,
      ),
  );
  igniteLiquidFire(fire, source, 0, 0);
  assert.ok(fire[31].starts.some(Number.isFinite));
  fields[16].center.y += 120;
  assert.equal(connectedLiquidRegion(fields, [source]).length, 16);
  assert.equal(conductLiquidFields(fields as never, [source]).contains({ x: 1275, y: 20 }), false);
});

test('a burning liquid field exposes its outer edge without heating distant objects', () => {
  const density = new Float32Array(192 * 192).fill(1);
  const fire = new LiquidFire(density, 192, { x: 0, y: 0, width: 4, height: 4 }, 5, 3, 48);
  fire.starts.fill(0);
  fire.ends.fill(5);
  const sources = burningLiquidSources([{ kind: 'oil', fire } as never], 1, 24 / 28);
  assert.ok(sources.some((point) => point.x > 3.9 && point.y > 1.5 && point.y < 2.5));
  assert.ok(sources.every((point) => point.x <= 4 && point.y <= 4));
  assert.ok(sources.length < fire.fuel.length / 2, 'interior cells remain sparsely sampled');
});

test('sparse fuel artwork publishes heat only from its painted footprint', () => {
  const alpha = new Uint8Array(100 * 100);
  alpha[10 * 100 + 10] = 255;
  const mask = {
    rect: { x: 0, y: 0, width: 100, height: 100 },
    alpha,
    pixelWidth: 100,
    pixelHeight: 100,
  };
  const sources = burningFuelSources(mask, flamethrowerDefaults);
  assert.equal(sources.length, 1);
  assert.ok(sources[0].point.x < 20 && sources[0].point.y < 20);
  mask.rect.x = 100;
  assert.ok(burningFuelSources(mask, flamethrowerDefaults)[0].point.x > 100);
});

test('large fire sources and targets use bounded contact queries', () => {
  const source = snapshotFireSource({
    point: { x: 0, y: 0 },
    bounds: { x: 0, y: 0, width: 100_000, height: 100_000 },
    radiusPx: 24,
  });
  const index = new FireSourceIndex([source]);
  assert.deepEqual([...index.near({ x: 99_990, y: 99_990, width: 10, height: 10 })], [source]);
  assert.deepEqual([...index.near({ x: -20, y: -20, width: 100_100, height: 100_100 })], [source]);
  assert.deepEqual([...index.near({ x: 200_000, y: 0, width: 10, height: 10 })], []);
  assert.throws(() => snapshotFireSource({ point: { x: 0, y: 0 }, radiusPx: Infinity }));
  assert.equal(
    snapshotFireSource({ point: { x: 0, y: 0 }, radiusPx: 8, spreadSeconds: 0 }).spreadSeconds,
    0,
  );
});

test('active skid paths preserve identity across checkpoints', () => {
  const tracks = new SkidTrackSystem();
  const path = {
    points: [{ x: 0, y: 0 }],
    stamps: [],
    contactStamps: 0,
    nextStamp: 0,
    widthM: 0.2,
    widthPx: 6,
    opacity: 1,
    bounds: { left: 0, right: 0, bottom: 0, top: 0 },
  };
  const state = tracks.captureState();
  state.paths.push(path);
  state.previous.set(0, { path, time: 0 });
  const view = {
    pixelSpace: false,
    zoom: 28,
    width: 100,
    height: 100,
    screen: (point: { x: number; y: number }) => point,
  };
  tracks.restoreState(state, view, false);
  const saved = tracks.captureState();
  assert.equal(saved.previous.get(0)?.path, saved.paths[0]);
  tracks.restoreState(saved, view, false);
  const restored = tracks.captureState();
  assert.equal(restored.previous.get(0)?.path, restored.paths[0]);
});

test('nonoverlay document coordinates invert correctly after page scroll', () => {
  vi.stubGlobal('window', { scrollX: 340, scrollY: 510 });
  const camera = new RenderCamera(false, false, () => {});
  camera.width = 800;
  camera.height = 600;
  const world = { x: 2, y: -3 };
  const documentPoint = camera.documentPoint(world);
  const restored = camera.worldFromDocument(documentPoint);
  assert.ok(Math.abs(restored.x - world.x) < 1e-8);
  assert.ok(Math.abs(restored.y - world.y) < 1e-8);
});

test('painted rounded HTML surface burns locally, moves with its element, and restores its style', () => {
  class ElementStub {
    isConnected = true;
    style = { opacity: '' };
  }
  vi.stubGlobal('HTMLElement', ElementStub);
  vi.stubGlobal('getComputedStyle', () => ({
    backgroundColor: 'rgb(220, 32, 30)',
    backgroundImage: 'none',
    borderTopWidth: '0px',
    borderRightWidth: '0px',
    borderBottomWidth: '0px',
    borderLeftWidth: '0px',
  }));
  const element = new ElementStub();
  const surfaces = new DomBurnSurfaces();
  const profile = {
    ...flamethrowerDefaults,
    ignitionSeconds: 0.01,
    spreadSeconds: 0.1,
    spreadRadiusPx: 8,
    burnSeconds: 2,
  };
  let x = 0;
  const measure = () => ({
    rect: { x, y: 0, width: 80, height: 40 },
    geometry: {
      shape: {
        width: 80,
        height: 40,
        corners: [
          { x: 16, y: 16 },
          { x: 16, y: 16 },
          { x: 16, y: 16 },
          { x: 16, y: 16 },
        ] as const,
      },
      box: { center: { x: x + 40, y: 20 }, halfX: { x: 40, y: 0 }, halfY: { x: 0, y: 20 } },
    },
  });
  surfaces.sync([element as never], measure, () => profile);
  const mask = surfaces.captureState()[0];
  assert.equal(mask.alpha[0], 0, 'rounded corner stays outside the fire mask');
  assert.equal(mask.alpha[20 * mask.pixelWidth + 40], 255);
  let ignitions = 0;
  surfaces.exposeSegment({ x: -10, y: 20 }, { x: 12, y: 20 }, 8, 0.1, () => ignitions++);
  assert.equal(ignitions, 1, 'a direct flame lights a plain colored div');
  const sources = surfaces.burningSources();
  assert.ok(sources.some((source) => source.point.x < 20));
  assert.ok(
    sources.every((source) => source.point.x < 30),
    'the far edge has not lit instantly',
  );
  surfaces.advance(0.2, { emitSceneFire() {} } as never);
  assert.notEqual(element.style.opacity, '');
  const saved = surfaces.captureState();
  x = 100;
  surfaces.sync([element as never], measure, () => profile);
  assert.ok(surfaces.burningSources().every((source) => source.point.x >= 100));
  surfaces.reset();
  assert.equal(element.style.opacity, '');
  surfaces.restoreState(saved);
  assert.notEqual(element.style.opacity, '');
  surfaces.reset();
  assert.equal(element.style.opacity, '');
});
