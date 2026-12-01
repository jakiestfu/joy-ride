import { afterEach, expect, test, vi } from 'vitest';
import { PlaygroundObjectives } from '../packages/engine/src/authoring/interactions/objectives';
import { PlaygroundZones } from '../packages/engine/src/authoring/interactions/zones';
import { validateObjectiveSpec } from '../packages/engine/src/authoring/config/objective-validation';
import { definePlayground } from '../packages/engine/src/authoring/config/definitions';
import {
  createPlaygroundConfiguration,
  parsePlaygroundConfiguration,
} from '../packages/engine/src/authoring/config/configuration';
import type {
  PlaygroundRegistry,
  PlaygroundObject,
} from '../packages/engine/src/authoring/bindings/registry';
import type {
  ObjectiveEventDetail,
  PlaygroundDefinitions,
} from '../packages/engine/src/authoring/config/contracts';

class Target extends EventTarget {
  attrs = new Map<string, string>();
  children: Target[] = [];
  parentElement: Target | null = null;
  getAttribute(name: string) {
    return this.attrs.get(name) ?? null;
  }
  hasAttribute(name: string) {
    return this.attrs.has(name);
  }
  matches(selector: string) {
    return selector.startsWith('[') && this.hasAttribute(selector.slice(1, -1));
  }
  querySelectorAll(selector: string): Target[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
}
afterEach(() => vi.unstubAllGlobals());
function scene(definitions: PlaygroundDefinitions = {}) {
  vi.stubGlobal('Element', Target);
  const root = new Target();
  const changes = new Set<() => void>();
  const errors: unknown[] = [];
  const registry = {
    root,
    definitions,
    objects: [],
    subscribe: (fn: () => void) => {
      changes.add(fn);
      return () => changes.delete(fn);
    },
    report: (error: unknown) => errors.push(error),
  } as unknown as PlaygroundRegistry;
  const zones = new PlaygroundZones(registry);
  const objectives = new PlaygroundObjectives(registry, zones);
  const progress: ObjectiveEventDetail[] = [],
    completed: ObjectiveEventDetail[] = [];
  root.addEventListener('joyride:objective:progress', (event) =>
    progress.push((event as CustomEvent<ObjectiveEventDetail>).detail),
  );
  root.addEventListener('joyride:objective:complete', (event) =>
    completed.push((event as CustomEvent<ObjectiveEventDetail>).detail),
  );
  return { root, zones, objectives, progress, completed, errors, changes };
}
const target = (id: string, enabled = true) =>
  ({ id, spec: { enabled }, target: new Target(), revision: 1 }) as unknown as PlaygroundObject;

test.each(['collect', 'crush', 'break', 'ignite'] as const)(
  '%s objectives count distinct targets, filter IDs, and complete once',
  (type) => {
    const s = scene();
    const handle = s.objectives.objective('goal', { type, count: 2, targets: ['a', 'b', 'c'] });
    s.objectives.record(type, target('other'), 'player');
    s.objectives.record(type, target('c', false), 'player');
    expect(handle.state[0].current).toBe(0);
    s.objectives.record(type, target('a'), 'player');
    s.objectives.record(type, target('a'), 'other');
    expect(handle.state[0].current).toBe(1);
    s.objectives.record(type, target('b'), 'other');
    s.objectives.record(type, target('c'), 'player');
    expect(handle.state[0]).toEqual({ vehicleId: 'scene', current: 2, target: 2, complete: true });
    expect(s.progress).toHaveLength(2);
    expect(s.completed).toHaveLength(1);
    expect(Object.isFrozen(s.completed[0].objective)).toBe(true);
    handle.reset();
    s.objectives.record(type, target('a'), 'player');
    expect(handle.state[0].current).toBe(1);
    handle.dispose();
    s.objectives.record(type, target('b'), 'player');
    expect(s.completed).toHaveLength(1);
    s.objectives.dispose();
    s.zones.dispose();
  },
);

test('vehicle progress isolates target counts and ignores unattributed events', () => {
  const s = scene();
  const handle = s.objectives.objective('cars', { type: 'ignite', count: 2, progress: 'vehicle' });
  s.objectives.record('ignite', target('a'));
  expect(handle.state).toEqual([]);
  for (const id of ['first', 'second']) s.objectives.record('ignite', target('a'), id);
  s.objectives.record('ignite', target('b'), 'first');
  expect(handle.state.map((row) => row.current)).toEqual([2, 1]);
  expect(s.completed[0].vehicle?.id).toBe('first');
});

test('score goals track the shared threshold, clamp progress and latch completion', () => {
  const s = scene();
  const handle = s.objectives.objective('score', {
    type: 'score',
    points: 100,
    event: 'score-earned',
  });
  let custom = 0;
  s.root.addEventListener('joyride:score-earned', () => custom++);
  for (const points of [0, 25, 25, 60]) s.objectives.updateScore(points);
  expect(handle.state[0].current).toBe(60);
  expect(s.progress).toHaveLength(2);
  s.objectives.updateScore(150);
  s.objectives.updateScore(200);
  s.objectives.updateScore(0);
  expect(handle.state[0]).toEqual({
    vehicleId: 'scene',
    current: 100,
    target: 100,
    complete: true,
  });
  expect(custom).toBe(1);
  handle.reset();
  s.objectives.updateScore(150);
  expect(custom).toBe(2);
});

test('checkpoints restore counts and seen targets silently while preserving live handles', () => {
  const s = scene();
  const handle = s.objectives.objective('goal', { type: 'break', count: 3 });
  s.objectives.record('break', target('a'));
  const saved = s.objectives.captureState();
  s.objectives.record('break', target('b'));
  s.objectives.record('break', target('c'));
  const emissions = s.completed.length;
  s.objectives.restoreState(saved);
  expect(handle.state[0].current).toBe(1);
  expect(s.completed).toHaveLength(emissions);
  s.objectives.record('break', target('a'));
  expect(handle.state[0].current).toBe(1);
  s.objectives.record('break', target('b'));
  expect(handle.state[0].current).toBe(2);
  s.objectives.reset();
  expect(handle.state[0].current).toBe(0);
  expect(saved[0].rows.get('scene')!.current).toBe(1);
});

test('objectives created by completion callbacks start with the next gameplay event', () => {
  const s = scene();
  s.objectives.objective('first', { type: 'collect', count: 1 });
  s.root.addEventListener('joyride:objective:complete', () => {
    if (!s.zones.hasObjective('next'))
      s.objectives.objective('next', { type: 'collect', count: 1 });
  });
  s.objectives.record('collect', target('a'));
  expect(s.completed).toHaveLength(1);
  s.objectives.record('collect', target('b'));
  expect(s.completed).toHaveLength(2);
});

test('definitions, explicit objectives and zone sequences export and validate together', () => {
  const definitions = definePlayground({
    objectives: { seeded: { type: 'crush', count: 2 }, delivery: { steps: ['start', 'finish'] } },
  });
  const s = scene(definitions as PlaygroundDefinitions);
  s.objectives.objective('collect-supplies', { type: 'collect', count: 3 });
  const sequence = s.objectives.objective('stops', {
    steps: ['a', { target: 'b', when: 'stop' }],
    order: 'ordered',
  });
  expect(sequence.state).toEqual([{ vehicleId: 'scene', current: 0, target: 2, complete: false }]);
  const goals = s.objectives.exportObjectives();
  expect(Object.keys(goals).sort()).toEqual(['collect-supplies', 'stops']);
  const configuration = createPlaygroundConfiguration({ definitions, objectives: goals });
  expect(parsePlaygroundConfiguration(JSON.parse(JSON.stringify(configuration)))).toEqual(
    configuration,
  );
  expect(() => s.objectives.objective('stops', { type: 'score', points: 10 })).toThrow(
    /already exists/,
  );
  expect(() => s.zones.route('seeded', { stops: ['a'] })).toThrow(/already exists/);
});

test('declarative goals update atomically and release IDs when removed', () => {
  const s = scene();
  const goal = new Target();
  goal.attrs = new Map([
    ['data-jr-objective', 'cleanup'],
    ['data-jr-objective-type', 'crush'],
    ['data-jr-objective-count', '2'],
  ]);
  let completed = 0;
  goal.addEventListener('joyride:objective:complete', () => completed++);
  s.root.children.push(goal);
  s.changes.forEach((fn) => fn());
  s.objectives.sync();
  s.objectives.record('crush', target('a'));
  goal.attrs.set('data-jr-objective-count', 'bad');
  s.changes.forEach((fn) => fn());
  s.objectives.sync();
  expect(s.errors).toHaveLength(1);
  s.objectives.record('crush', target('b'));
  expect(completed).toBe(1);
  expect(s.zones.hasObjective('cleanup')).toBe(true);
  s.root.children = [];
  s.changes.forEach((fn) => fn());
  s.objectives.sync();
  expect(s.zones.hasObjective('cleanup')).toBe(false);
});

test.each([
  { type: 'collect', count: 0 },
  { type: 'break', count: 1.5 },
  { type: 'ignite', count: Infinity },
  { type: 'collect', count: 3, targets: ['a', 'b'] },
  { type: 'crush', count: 1, targets: ['a', 'a'] },
  { type: 'score', points: -1 },
  { type: 'score', points: 50, progress: 'vehicle' },
  { type: 'missing', count: 1 },
  { steps: [] },
  { steps: ['a'], stops: ['b'] },
  { type: 'collect', count: 1, unknown: true },
])('invalid objective declarations fail before registration: %j', (value) => {
  expect(() => validateObjectiveSpec(value)).toThrow();
});
