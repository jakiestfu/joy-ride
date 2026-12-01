import { BrowserSession } from '../../../packages/browser/src/session/browser-session';
import type { GameWorld } from '../../../packages/engine/src/game/game-world';
import { flamethrowerDefaults } from '../../../packages/engine/src/vehicle/presets';
import type { ObjectiveEventDetail } from '../../../packages/engine/src/authoring/config/contracts';

let world: GameWorld | undefined;
const session = new BrowserSession(document.querySelector<HTMLCanvasElement>('#canvas')!, {
  overlay: true,
  spawnTarget: { current: document.querySelector<HTMLElement>('#spawn') },
  initialAngle: 0,
  quality: 'medium',
  audioEnabled: false,
  masterVolume: 0,
  autoPaint: false,
  onReady: (value) => {
    world = value;
  },
});
while (!world) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const game = world;
const scene = session.handle.getPlayground()!;
const goals = {
  collect: scene.objective('collect', { type: 'collect', count: 3 }),
  crush: scene.objective('crush', { type: 'crush', count: 2, targets: ['crate-a', 'crate-b'] }),
  break: scene.objective('break', { type: 'break', count: 2, targets: ['sign-a', 'sign-b'] }),
  ignite: scene.objective('ignite', { type: 'ignite', count: 2, targets: ['fire-a', 'fire-b'] }),
  score: scene.objective('score', { type: 'score', points: 100 }),
};
const completed: string[] = [];
document.addEventListener('joyride:objective:progress', (event) => {
  const { objective } = (event as CustomEvent<ObjectiveEventDetail>).detail;
  const output = document.querySelector(`#goal-${objective.id}`);
  if (output) {
    output.textContent = `${objective.type} ${objective.current} / ${objective.target}`;
    output.classList.toggle('done', objective.complete);
  }
});
document.addEventListener('joyride:objective:complete', (event) =>
  completed.push((event as CustomEvent<ObjectiveEventDetail>).detail.objective.id),
);
const wait = async (predicate: () => boolean) => {
  const end = performance.now() + 8000;
  while (!predicate()) {
    if (performance.now() > end) throw new Error('Objective demo timed out');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
};
const park = (xPx: number, yPx: number) => session.handle.parkAt({ xPx, yPx, angleRad: 0 });
async function run() {
  park(100, 300);
  session.update({ automatedInput: { throttle: 1, steer: 0, action: false } });
  await wait(() => goals.collect.state[0].complete);
  session.update({ automatedInput: { throttle: 0, steer: 0, action: false } });
  for (const x of [300, 500]) {
    park(x, 500);
    await wait(() => goals.crush.state[0].current >= (x === 300 ? 1 : 2));
  }
  for (const x of [300, 500]) {
    game.collisions.applyAreaImpact?.(
      { x, y: 672 },
      { radiusPx: 55, coreRadiusPx: 55, damage: 100, impulse: 0, ignite: false },
    );
    await wait(() => goals.break.state[0].current >= (x === 300 ? 1 : 2));
  }
  for (const x of [700, 900]) {
    for (let exposure = 0; exposure < 8; exposure++)
      game.collisions.flameContact(
        { x: x - 55, y: 675 },
        { x: x + 55, y: 675 },
        30,
        0.25,
        flamethrowerDefaults,
      );
    await wait(() => goals.ignite.state[0].current >= (x === 700 ? 1 : 2));
  }
  for (const x of [800, 1000]) {
    park(x, 500);
    await wait(
      () =>
        completed.includes('delivery') ||
        document.querySelector('#goal-delivery')?.textContent?.includes('1 / 2') === true,
    );
  }
  await wait(() => completed.includes('delivery'));
}
const objectiveReview = { session, world: game, scene, goals, completed, run };
Object.assign(window, { objectiveReview });
export type ObjectiveReview = typeof objectiveReview;
document.querySelector('#run')!.addEventListener('click', () => {
  void run();
});
window.addEventListener('pagehide', () => session.dispose());
