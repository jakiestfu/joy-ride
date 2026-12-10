import type { RecordingScene } from '../scripts/scenes/model.ts';
export const arrival: RecordingScene = {
  name: 'scene-1',
  description: 'Handbrake arrival, braking smoke, and tire marks.',
  group: 'arrival',
  viewport: { width: 1200, height: 800 },
  atMs: 360,
  durationMs: 1200,
  spawn: { x: 510, y: 460, angleDeg: 45 },
  targets: [],
  commands: [],
};

/** The browser arrival controller owns its braking assist; the recipe owns its inputs. */
export const arrivalEntry = {
  target: '#arrival',
  approach: { angleRad: -0.12, distancePx: 380, initialSpeedMps: 31, fadeFraction: 0.5 },
  handbrake: { steer: -0.16 },
};
