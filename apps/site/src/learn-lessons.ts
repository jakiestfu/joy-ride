import {
  holdFor,
  until,
  sequence,
  type CanvasTutorialStep,
  type TutorialAction,
} from '@joy-ride/game/tutorial';
import { worldToScene } from '@joy-ride/game/engine';
import type { CanvasWorld, CanvasLevel, LevelObject } from '@joy-ride/game';
import { joyRideLogo } from '@joy-ride/ui';

export const learningLevel: CanvasLevel = {
  version: 1,
  seed: 17,
  spawn: { position: { x: 0, y: 0 }, angle: Math.PI / 2 },
  objects: [],
};
type Point = { x: number; y: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const speed = (r: CanvasWorld) =>
  Math.hypot(r.world.sim.body.velocity.x, r.world.sim.body.velocity.y);
const target = (id: string, x: number, y: number, health = 480): LevelObject => ({
  id,
  position: { x, y },
  shape: { type: 'rectangle', width: 3.6, height: 1.8 },
  appearance: 'crate',
  breakable: { health },
  points: 50,
});
const cleared = (ids: readonly string[]) =>
  until<CanvasWorld>(
    `Destroy all ${ids.length} targets`,
    (r) => ids.filter((id) => r.scene.getObject(id)?.destroyed).length / ids.length,
  );
const travel = (
  metres: number,
  predicate: (r: CanvasWorld) => boolean = () => true,
): TutorialAction<CanvasWorld> => ({
  label: `Drive ${metres} metres`,
  create(r) {
    let previous = { ...r.world.sim.body.position },
      travelled = 0;
    return () => {
      const position = r.world.sim.body.position;
      if (predicate(r)) travelled += distance(previous, position);
      previous = { ...position };
      return travelled / metres;
    };
  },
});

/** Scene-local markers use the same world coordinates as objects and liquids. */
function marker(
  ctx: CanvasRenderingContext2D,
  scroll: Point,
  point: Point,
  label: string,
  radius = 1.8,
) {
  const p = worldToScene(point),
    edge = worldToScene({ x: radius, y: 0 });
  ctx.save();
  ctx.translate(p.x - scroll.x, p.y - scroll.y);
  ctx.strokeStyle = '#dc3027';
  ctx.fillStyle = '#dc302712';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, Math.abs(edge.x), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#dc3027';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '12px ui-monospace, monospace';
  ctx.fillText(label, 0, 0);
  ctx.restore();
}
function route(points: readonly Point[], radius = 4.8) {
  let next = 0;
  return {
    drawGround(ctx, scroll) {
      points.forEach((point, index) => {
        if (index >= next) marker(ctx, scroll, point, String(index + 1), radius);
      });
    },
    action: {
      label: `Collect all ${points.length} markers`,
      create(r) {
        next = 0;
        return () => {
          if (next < points.length && distance(r.world.sim.body.position, points[next]) < radius)
            next++;
          return next / points.length;
        };
      },
    },
  } satisfies Pick<CanvasTutorialStep, 'action' | 'drawGround'>;
}

/** Every visit recreates evaluators; scenes and sequence objectives reset independently. */
export function createDrivingLessons(): CanvasTutorialStep[] {
  const collectRoute = route([
    { x: 0, y: 14 },
    { x: -5, y: 30 },
    { x: 6, y: 47 },
    { x: -3, y: 64 },
    { x: 0, y: 82 },
  ]);
  const gunPositions = [
    { x: 0, y: 9 },
    { x: -6, y: 13 },
    { x: 6, y: 13 },
    { x: -3, y: 20 },
    { x: 3, y: 20 },
  ];
  const gunIds = gunPositions.map((_, i) => `gun-target-${i}`);
  const barrelPositions = [
    { x: 0, y: 10 },
    { x: -5, y: 15 },
    { x: 5, y: 15 },
  ];
  const barrelIds = barrelPositions.map((_, i) => `rocket-target-${i}`);
  let oilPoint: Point | null = null;
  return [
    {
      id: 'welcome',
      title: 'Welcome to Joy Ride',
      body: 'This is a browser toy. No score to chase: just a car, a few tools, and room to make a mess. Try a lesson, skip one, or jump around below. Honk with H when you’re ready to move on.',
      keys: ['H · honk to continue'],
      duration: 1.2,
    },
    {
      id: 'drive',
      title: 'Drive and stop',
      body: 'Hold W to get moving. Make an easy turn with A or D, then use S to slow to a stop. Take as much room as you need.',
      keys: ['W ↑', 'A ←', 'S ↓', 'D →'],
      action: sequence('Get moving, turn, and stop', [
        travel(12, (r) => speed(r) > 1 && r.world.sim.lastInput.throttle > 0),
        holdFor<CanvasWorld>(
          'Make a gentle turn',
          1,
          (r) => speed(r) > 1 && Math.abs(r.world.sim.lastInput.steer) > 0.2,
        ),
        until<CanvasWorld>(
          'Brake to a stop with S',
          (r) => speed(r) < 1.5 && r.world.sim.lastInput.throttle < 0,
        ),
      ]),
    },
    {
      id: 'drift',
      title: 'Drift and recover',
      body: 'Get rolling, then hold Space and steer while accelerating. Feel the car slide for 2 seconds. Release Space and ease off the steering to recover.',
      keys: ['W + SPACE + A / D', 'release SPACE · recover'],
      action: sequence('Drift and recover', [
        holdFor<CanvasWorld>('Slide for 2 seconds', 2, (r) => r.world.sim.car.fastDrifting),
        holdFor<CanvasWorld>(
          'Release Space and recover',
          0.6,
          (r) =>
            !r.world.sim.car.fastDrifting &&
            !r.world.sim.lastInput.action &&
            Math.abs(r.world.sim.lastInput.steer) < 0.2 &&
            speed(r) > 1,
          { continuous: true },
        ),
      ]),
    },
    {
      id: 'donut',
      title: 'Make a donut',
      body: 'Find an open patch. From a stop, hold W and A or D without Space. Let the car draw one full circle wherever it settles, then release the steering to pull away.',
      keys: ['W + A / D', 'release A / D · pull away'],
      action: sequence('One donut, then pull away', [
        {
          label: 'Make one full donut',
          create(r) {
            let angle = r.world.sim.body.angle,
              rotation = 0;
            return () => {
              const next = r.world.sim.body.angle;
              if (r.world.sim.car.donuting)
                rotation += Math.atan2(Math.sin(next - angle), Math.cos(next - angle));
              angle = next;
              return Math.abs(rotation) / (Math.PI * 2);
            };
          },
        },
        holdFor<CanvasWorld>(
          'Release the steering and pull away',
          0.6,
          (r) =>
            !r.world.sim.car.donuting &&
            Math.abs(r.world.sim.lastInput.steer) < 0.2 &&
            speed(r) > 1,
        ),
      ]),
    },
    {
      id: 'burnout',
      title: 'Burnout and launch',
      body: 'Hold W and Space from a stop to spin the tires for 2 seconds. Keep W down and release Space to launch. Enjoy the burst as you pull away.',
      keys: ['W + SPACE', 'release SPACE · keep W'],
      action: sequence('Burnout into a launch', [
        holdFor<CanvasWorld>('Burn out for 2 seconds', 2, (r) => r.world.sim.car.burnout, {
          continuous: true,
        }),
        travel(10, (r) => !r.world.sim.lastInput.action && speed(r) > 3),
      ]),
    },
    {
      id: 'boost',
      title: 'Boost and brake',
      body: 'Get rolling with W, then hold Shift for a burst of speed. Let go of Shift and brake with S until the car stops.',
      keys: ['W + SHIFT · boost', 'S · brake'],
      action: sequence('Boost, then brake', [
        holdFor<CanvasWorld>(
          'Try a burst of boost',
          1.2,
          (r) => r.world.sim.car.boostActive && speed(r) > 2,
        ),
        until<CanvasWorld>(
          'Release Shift and brake to a stop',
          (r) =>
            !r.world.sim.lastInput.boost && speed(r) < 1.5 && r.world.sim.lastInput.throttle < 0,
        ),
      ]),
    },
    {
      id: 'machine-guns',
      title: 'Machine guns',
      body: 'Hold 2 to deploy the machine guns. Clear all five reinforced crates. Your guns point where the car points: move and turn to line up each shot.',
      keys: ['2 · fire', 'W A S D · aim the car'],
      onBeforeStep: (r) => gunPositions.forEach((p, i) => r.addObject(target(gunIds[i], p.x, p.y))),
      action: cleared(gunIds),
    },
    {
      id: 'flames',
      title: 'Flamethrowers',
      body: 'Hold 3 to ignite the logo. Release 3 and reverse with S to a safe distance. The artwork keeps burning away after you let go.',
      keys: ['3 · flames', 'S · reverse'],
      onBeforeStep: (r) =>
        r.addObject({
          id: 'flame-target',
          position: { x: 0, y: 7.5 },
          shape: { type: 'rectangle', width: 14, height: 9 },
          graphic: {
            path: joyRideLogo.path,
            viewBox: [9, 147, 389, 250],
            layers: [
              { path: joyRideLogo.wordmarkPath, color: '#fff' },
              { path: joyRideLogo.crownPath, color: '#dc3027' },
            ],
          },
          burnable: { spreadSeconds: 0.7 },
          points: 0,
        }),
      action: sequence('Ignite the logo and get clear', [
        until<CanvasWorld>(
          'Set the logo on fire',
          (r) => r.scene.getObject('flame-target')?.burnStage === 'burning',
        ),
        until<CanvasWorld>(
          'Back away from the flames',
          (r) => r.world.sim.body.position.y < -5 && !r.world.sim.lastInput.flamethrower,
        ),
      ]),
    },
    {
      id: 'rockets',
      title: 'Rockets',
      body: 'Hold 4 to open the roof launcher. Blow up all three fuel barrels. Steer to line them up and give each barrel a little space before firing.',
      keys: ['4 · launch', 'W A S D · reposition'],
      onBeforeStep: (r) =>
        barrelPositions.forEach((p, i) =>
          r.addObject({
            id: barrelIds[i],
            position: p,
            shape: { type: 'circle', radius: 1.1 },
            appearance: 'barrel',
            combustible: { health: 220 },
            points: 100,
          }),
        ),
      action: cleared(barrelIds),
    },
    {
      id: 'paint',
      title: 'Mix paint',
      body: 'Drive through the red pool, then the blue one. Your tires pick up and mix the colours. Leave both pools and draw 12 metres of painted tracks.',
      keys: ['W A S D'],
      onBeforeStep: (r) => {
        r.addLiquid('paint', { at: { x: 0, y: 7 }, amount: 28, color: '#dc3027' });
        r.addLiquid('paint', { at: { x: 5, y: 17 }, amount: 28, color: '#395be0' });
      },
      drawGround: (ctx, scroll) => {
        marker(ctx, scroll, { x: 0, y: 7 }, '1 · RED', 3);
        marker(ctx, scroll, { x: 5, y: 17 }, '2 · BLUE', 3);
      },
      action: sequence('Pick up, mix, and paint', [
        until<CanvasWorld>(
          'Pick up red paint',
          (r) =>
            distance(r.world.sim.body.position, { x: 0, y: 7 }) < 4 && r.isTouchingLiquid('paint'),
        ),
        until<CanvasWorld>(
          'Mix in the blue pool',
          (r) =>
            distance(r.world.sim.body.position, { x: 5, y: 17 }) < 4 && r.isTouchingLiquid('paint'),
        ),
        travel(
          12,
          (r) =>
            !r.isTouchingLiquid('paint') &&
            [0, 1, 2, 3].some((i) => !!r.world.primaryVehicle.tirePaint.coating(i)),
        ),
      ]),
    },
    {
      id: 'collect',
      title: 'Collect markers',
      body: 'Cruise through five wide markers in order. Look ahead and make relaxed turns between them. Take your time exploring the lot.',
      keys: ['W A S D'],
      ...collectRoute,
    },
    {
      id: 'oil',
      title: 'Drop oil',
      body: 'Hold 1 for a second to pour oil. Release 1 and drive at least 10 metres away. Turn around and drive back through your own puddle to feel the grip disappear.',
      keys: ['1 · pour', 'release 1 · loop back'],
      onBeforeStep: () => {
        oilPoint = null;
      },
      drawGround: (ctx, scroll) => {
        if (oilPoint) marker(ctx, scroll, oilPoint, 'YOUR OIL', 3);
      },
      action: sequence('Pour, leave, and loop back', [
        holdFor<CanvasWorld>(
          'Pour oil for 1 second',
          1,
          (r) => {
            if (!r.world.sim.lastInput.eject) return false;
            oilPoint = { ...r.world.sim.body.position };
            return true;
          },
          { continuous: true },
        ),
        until<CanvasWorld>(
          'Release 1 and drive 10m away',
          (r) =>
            !!oilPoint &&
            !r.world.sim.lastInput.eject &&
            distance(r.world.sim.body.position, oilPoint) > 10,
        ),
        until<CanvasWorld>(
          'Drive back through your oil',
          (r) =>
            !!oilPoint &&
            distance(r.world.sim.body.position, oilPoint) < 5 &&
            !r.world.sim.lastInput.eject &&
            speed(r) > 1 &&
            r.isTouchingLiquid('oil'),
        ),
      ]),
    },
    {
      id: 'ghost',
      title: 'Ghost mode',
      body: 'Hold 5 while driving through the barrier. Once the whole car is clear, release 5 to become solid again, then brake to a stop wherever you like.',
      keys: ['W + 5 · phase', 'release 5 · S to stop'],
      onBeforeStep: (r) =>
        r.addObject({
          id: 'ghost-wall',
          position: { x: 0, y: 8 },
          shape: { type: 'rectangle', width: 30, height: 0.8 },
          appearance: 'barrier',
        }),
      action: sequence('Phase through and become solid', [
        until<CanvasWorld>(
          'Cross the barrier with 5 held',
          (r) =>
            !!r.world.sim.lastInput.ghost &&
            r.world.sim.body.position.y > 11 &&
            Math.abs(r.world.sim.body.position.x) < 13,
        ),
        until<CanvasWorld>(
          'Release 5 and brake to a stop',
          (r) => !r.world.sim.lastInput.ghost && r.world.sim.body.position.y > 11 && speed(r) < 1.5,
        ),
      ]),
    },
    {
      id: 'finish',
      title: 'Go play',
      body: 'That’s your toolbox. Combine the moves, mix some paint, lay a slippery trap, or just drive. Pick a lesson below whenever you want another go.',
      keys: ['H · keep playing'],
      duration: 1.2,
    },
  ];
}
