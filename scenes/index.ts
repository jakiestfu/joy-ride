import { arrival } from './arrival.ts';
import machineGun from './weapons/machine-gun.ts';
import flamethrower from './weapons/flamethrower.ts';
import rocket from './weapons/rocket.ts';
import ghostMode from './weapons/ghost-mode.ts';
import oilSlick from './weapons/oil-slick.ts';
import boost from './weapons/boost.ts';
import paintMixing from './features/paint-mixing.ts';
import paintBurnout from './features/paint-burnout.ts';
import chargedLaunch from './features/charged-launch.ts';
import slowMo from './features/slow-mo.ts';
import paintableHtml from './features/paintable-html.ts';
import breakableText from './features/breakable-text.ts';
import crushables from './features/crushables.ts';
import pushables from './features/pushables.ts';
import type { RecordingScene } from '../scripts/scenes/model.ts';

export const recordingScenes: readonly RecordingScene[] = [
  arrival,
  oilSlick,
  machineGun,
  flamethrower,
  rocket,
  ghostMode,
  boost,
  paintMixing,
  paintBurnout,
  chargedLaunch,
  slowMo,
  paintableHtml,
  breakableText,
  crushables,
  pushables,
];
