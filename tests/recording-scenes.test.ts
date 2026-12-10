import { test, expect } from 'vitest';
import { recordingScenes } from '../scenes/index.ts';
import { selectScenes } from '../scripts/scenes/catalog.ts';
import { SceneTimeline, hold } from '../scripts/scenes/model.ts';

test('recording scenes are uniquely named, serializable, selectable, and framed through completion', () => {
  expect(new Set(recordingScenes.map((scene) => scene.name)).size).toBe(recordingScenes.length);
  expect(JSON.parse(JSON.stringify(recordingScenes))).toEqual(recordingScenes);
  expect(selectScenes('all')).toEqual(recordingScenes);
  expect(selectScenes('weapons')).toHaveLength(6);
  expect(selectScenes('features')).toHaveLength(8);
  expect(selectScenes('rocket,machine-gun,rocket').map((scene) => scene.name)).toEqual([
    'rocket',
    'machine-gun',
  ]);
  expect(() => selectScenes('missing')).toThrow('Unknown scene');
  for (const scene of recordingScenes) {
    expect(scene.atMs).toBeGreaterThan(0);
    expect(scene.atMs).toBeLessThanOrEqual(scene.durationMs);
    for (const command of scene.commands)
      expect(command.atMs).toBeLessThanOrEqual(scene.durationMs);
    const timeline = new SceneTimeline(scene.commands);
    expect(() => timeline.advanceTo(scene.durationMs)).not.toThrow();
  }
});

test('timelines preserve input state, apply one-shot effects once, and replay after reset', () => {
  const commands = [
    { atMs: 0, input: { throttle: 0.5 } },
    ...hold('machineGun', 100, 400),
    { atMs: 100, effect: 'oil' as const },
    { atMs: 500, input: { throttle: 0, brake: 1 } },
  ];
  const replay = (times: number[]) => {
    const timeline = new SceneTimeline(commands);
    const effects: string[] = [];
    for (const time of times) timeline.advanceTo(time, (effect) => effects.push(effect));
    return { timeline, effects, input: { ...timeline.input } };
  };
  const dense = replay(Array.from({ length: 61 }, (_, i) => i * 10));
  const sparse = replay([0, 200, 600]);
  expect(dense.input).toEqual(sparse.input);
  expect(dense.effects).toEqual(['oil']);
  expect(sparse.effects).toEqual(['oil']);
  expect(dense.input).toMatchObject({ throttle: 0, brake: 1, machineGun: false });
  expect(() => dense.timeline.advanceTo(100)).toThrow('Reset');
  dense.timeline.reset();
  expect(dense.timeline.advanceTo(0)).toEqual({ throttle: 0.5, steer: 0, action: false });
  expect(() => new SceneTimeline([{ atMs: -1 }])).toThrow();
});

test('slow-motion commands dispatch once independently of capture cadence', () => {
  const scene = selectScenes('slow-mo')[0];
  const play = (times: number[]) => {
    const timeline = new SceneTimeline(scene.commands);
    const transitions: boolean[] = [];
    for (const time of times)
      timeline.advanceTo(time, undefined, (command) => {
        if (command.slowMo) transitions.push(command.slowMo.active);
      });
    return transitions;
  };
  expect(play([scene.durationMs])).toEqual([true, false]);
  expect(play(Array.from({ length: 61 }, (_, i) => (i * scene.durationMs) / 60))).toEqual([
    true,
    false,
  ]);
  for (const feature of selectScenes('features'))
    expect(Object.keys(feature.expect ?? {}).length).toBeGreaterThan(0);
});
