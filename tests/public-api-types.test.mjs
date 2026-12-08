import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from 'typescript';
import { approvedEntries } from './public-api-policy.mjs';
test('public api types regressions', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const forbiddenPaths = [
    '@joy-ride/ui/components/JoyRide',
    '@joy-ride/ui/components/VehiclePopover',
    '@joy-ride/ui/components/ui/button',
    '@joy-ride/ui/runtime/browser-runtime',
    '@joy-ride/engine/rendering/renderer',
    '@joy-ride/engine/rendering/render-camera',
    '@joy-ride/engine/rendering/webgl-fluid/solver',
    '@joy-ride/engine/vendor/engine-sim/engine-sim',
    '@joy-ride/engine/playground/schema',
    '@joy-ride/browser/browser-session',
    '@joy-ride/browser/browser-pointer',
    '@joy-ride/embed/contracts',
    '@joy-ride/embed/mount',
  ];
  const entries = [];
  for (const [name, expected] of Object.entries(approvedEntries)) {
    const manifest = JSON.parse(
      await readFile(path.join(root, 'packages', name, 'package.json'), 'utf8'),
    );
    assert.deepEqual(
      Object.keys(manifest.exports).sort(),
      [...expected].sort(),
      `${name} has only deliberate public entry points`,
    );
    for (const entry of expected)
      entries.push(entry === '.' ? manifest.name : `${manifest.name}${entry.slice(1)}`);
  }
  // This file exists only in the compiler host, next to a real consumer package. Its package
  // resolution uses actual workspace links and exports maps; no paths aliases bypass boundaries.
  const fixtureName = path.join(root, 'packages/embed/src/__public_api_contract__.tsx');
  const supportedImports = entries
    .filter((entry) => !entry.endsWith('.css'))
    .map(
      (entry, index) =>
        `import * as PublicEntry${index} from '${entry}';\nvoid PublicEntry${index};`,
    )
    .join('\n');
  const mountOnlyAssignments = {
    overlay: 'true',
    playground: 'undefined',
    definitions: '{}',
    audioEngine: 'undefined',
    initialMode: "'car'",
    initialAngle: '0',
    spawnTarget: '{ current: null }',
    initialPuddles: '[]',
    initialGroundMarks: '[]',
  };
  const mountOnlyContracts = Object.entries(mountOnlyAssignments)
    .map(
      ([name, value]) => `
// @ts-expect-error ${name} is readonly once initial options are authored.
initial.${name} = ${value};
// @ts-expect-error ${name} is absent from live session updates.
const forbiddenUpdate_${name}: BrowserSessionUpdate = { ${name}: ${value} };
`,
    )
    .join('\n');
  const fixture = `${supportedImports}
import JoyRide, { type RideController, type MountOptions, type MountHostOptions, type PageTarget, type PlaygroundEventMap, type PlayerEntryOptions, type PlayerEntryResult, type ObjectiveSpec, type ObjectiveHandle } from '@joy-ride/embed';
import { BrowserSession, type BrowserSessionOptions, type BrowserSessionUpdate } from '@joy-ride/browser';
import { JoyRide as ReactJoyRide, type JoyRideProps } from '@joy-ride/ui';
import { Button } from '@joy-ride/ui/controls';
import { syncShadowTheme } from '@joy-ride/ui/theme';
import { Debris } from '@joy-ride/engine/debris';
import { fullEmbedCode, bookmarkletUrl } from '@joy-ride/embed/bookmarklet';
import { type ObjectSpec, type PlayerConfiguration } from '@joy-ride/engine';

function expectType<T>(_value: T): void {}
function engagementTypes(ride: RideController) {
  ride.on('engagement:start', detail => expectType<null>(detail));
  ride.on('engagement:stop', detail => {
    expectType<number>(detail.durationSeconds);
    expectType<'idle' | 'blur' | 'exit' | 'dispose'>(detail.reason);
    // @ts-expect-error Engagement events do not contain a visitor identity.
    detail.userId;
  });
}
void engagementTypes;
function objectiveTypes(ride: RideController) {
  const goal: ObjectiveHandle = ride.objective('supplies', {type: 'collect', count: 3});
  ride.on('objective:progress', detail => expectType<number>(detail.objective.current));
  goal.reset(); goal.dispose();
}
void objectiveTypes;
const collectGoal: ObjectiveSpec = {type: 'collect', count: 3};
const damageGoal: ObjectiveSpec = {type: 'break', count: 2, targets: ['a','b']};
const scoreGoal: ObjectiveSpec = {type: 'score', points: 100};
const stopGoal: ObjectiveSpec = {steps: ['a', {target: 'b', when: 'stop'}]};
// @ts-expect-error Score uses the shared score, not a vehicle-local counter.
const invalidScoreGoal: ObjectiveSpec = {type: 'score', points: 100, progress: 'vehicle'};
void collectGoal; void damageGoal; void scoreGoal; void stopGoal; void invalidScoreGoal;
const timber: ObjectSpec = { breakable: true, burnable: { burnSeconds: 12 } };
const fuel: ObjectSpec = { combustible: true, crushable: { scale: 0.2 } };
const readout: ObjectSpec = { hud: { field: 'speed', unit: 'kmh', precision: 1 } };
const paint: ObjectSpec = { liquid: { kind: 'paint', color: '#5271ff' }, trigger: 'pickup' };
const player: PlayerConfiguration = { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject', liquid: 'mud' }, 2: { action: 'rocket' } } };
// @ts-expect-error Fuel cannot also fragment.
const fragmentedFuel: ObjectSpec = { combustible: true, breakable: true };
const ordinaryBurningFuel: ObjectSpec = { combustible: true, burnable: true };
// @ts-expect-error Crushing and fragmentation are mutually exclusive.
const crushedFragments: ObjectSpec = { crushable: true, breakable: true };
// @ts-expect-error Crushing cannot also be explicitly blocking.
const crushedWall: ObjectSpec = { crushable: true, solid: true };
// @ts-expect-error HUD content cannot also fragment.
const fragileHud: ObjectSpec = { hud: { field: 'fps' }, breakable: true };
// @ts-expect-error HUD content cannot also burn.
const burningHud: ObjectSpec = { hud: { field: 'fps' }, burnable: true };
// @ts-expect-error HUD content cannot also be pushed.
const pushedHud: ObjectSpec = { hud: { field: 'fps' }, pushable: true };
// @ts-expect-error HUD content cannot also be painted.
const paintedHud: ObjectSpec = { hud: { field: 'fps' }, liquid: { kind: 'paint' } };
// @ts-expect-error Speed units belong only to the speed readout.
const fpsUnits: ObjectSpec = { hud: { field: 'fps', unit: 'mph' } };
// @ts-expect-error Vehicles have a separate lifetime and configuration.
const htmlVehicle: ObjectSpec = { vehicle: 'mazda-mx5-nd-2019' };
// @ts-expect-error Only liquid emitters accept liquid assignments.
const liquidRocket: PlayerConfiguration = { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'rocket', liquid: 'mud' } } };
// @ts-expect-error Emitters require a liquid.
const emptyEmitter: PlayerConfiguration = { vehicle: 'mazda-mx5-nd-2019', slots: { 1: { action: 'eject' } } };

const initial: BrowserSessionOptions = { overlay: true, initialMode: 'car', definitions: {}, initialPuddles: [] };
// @ts-expect-error Resource identity is readonly after authoring.
initial.overlay = false;
// @ts-expect-error Definitions are a mount-only resource.
initial.definitions = {};
${mountOnlyContracts}
const live: BrowserSessionUpdate = { masterVolume: 0.5, paused: false, toolsEnabled: false };
const sharedMountOptions: MountOptions = {
  game: { autoPaint: true, showToolbar: false }, dialog: { showLogo: false, dialogTheme: 'dark', accentColor: '#e8c344', dialogFontFamily: 'inherit' },
  bindings: [{ target: '.timber', spec: { breakable: true } }],
  host: { foregroundSelector: '.foreground', canPlaceManually: true },
};
void sharedMountOptions;
// @ts-expect-error Mount inputs put game and dialog directly at the top level.
const nestedSettings: MountOptions = { settings: { game: { quality: 'low' } } };
// @ts-expect-error Vehicle names belong to dialog.
const gameLabels: MountOptions = { game: { showVehicleNames: false } };
// @ts-expect-error The vehicle hint belongs to game.
const dialogHint: MountOptions = { dialog: { hint: false } };
// @ts-expect-error The vehicle hover toolbar belongs to game.
const dialogToolbar: MountOptions = { dialog: { showToolbar: false } };
void dialogToolbar;
void nestedSettings; void gameLabels; void dialogHint;

// @ts-expect-error Legacy runtime option groups were removed.
const legacyGroups: MountOptions = { game: { rendering: { quality: 'low' } } };
// @ts-expect-error Nested work-mode configuration was removed.
const legacyWorkMode: BrowserSessionOptions = { workMode: { toolsEnabled: false } };
// @ts-expect-error Runtime vehicle editing was removed.
const legacyEditing: MountOptions = { dialog: { allowVehicleEditing: false } };
void legacyGroups; void legacyWorkMode; void legacyEditing;

const hostOptions: MountHostOptions = { shadowDom: false };
const pageTarget: PageTarget = { xPx: 20, yPx: 40 };
void hostOptions;
// @ts-expect-error Dialog theme belongs under dialog.
const topLevelDialogTheme: MountOptions = { dialogTheme: 'dark' };
// @ts-expect-error Auto paint belongs under game.
const topLevelAutoPaint: MountOptions = { autoPaint: true };
// @ts-expect-error Overlay ownership cannot change in a live session.
const moveHost: BrowserSessionUpdate = { overlay: false };
// @ts-expect-error Definitions cannot change in a live session.
const replaceRecipes: BrowserSessionUpdate = { definitions: {} };
// @ts-expect-error Spawn placement is initial state, not a live option.
const replaceSpawn: BrowserSessionUpdate = { spawnTarget: { current: null } };
// @ts-expect-error Initial puddles are a mount-time fixture.
const replaceFixtures: BrowserSessionUpdate = { initialPuddles: [] };
// @ts-expect-error Initial driver mode is mount-only.
const replaceInitialMode: BrowserSessionUpdate = { initialMode: 'car' };

declare const canvas: HTMLCanvasElement;
const session = new BrowserSession(canvas, initial);
session.update(live);
// @ts-expect-error The session API rejects mount-only options as well as the update type.
session.update({ overlay: true });
session.handle.reset();
session.dispose();
const reactProps: JoyRideProps = { overlay: true };
void ReactJoyRide;
void Button;
void syncShadowTheme;

void timber; void fuel; void readout; void paint; void player; void reactProps;

// Consumers augment the supported root module, never an implementation path.
declare module '@joy-ride/embed' {
  interface PlaygroundEventMap {
    'pickup-collected': { readonly pickupId: string; readonly value: number };
  }
}
declare const ride: RideController;
ride.pour('water', { at: pageTarget });
ride.spawnVehicle({ vehicle: 'mazda-mx5-nd-2019', at: pageTarget });
const arrivalOptions: PlayerEntryOptions = { target: { xPx: 200, yPx: 300 }, delayMs: 1000, approach: { angleRad: 0, distancePx: 180, fadeFraction: 0.5 } };
expectType<Promise<PlayerEntryResult>>(ride.enterAt(arrivalOptions));
const litter = ride.debris('.track', { anchor: 'top-right', amount: 35, kinds: ['paper', 'leaf'], wind: { x: 7, y: -2 } });
litter.gust({ x: 300, y: -65 }); litter.reset(); litter.dispose();
const particles = new Debris();
particles.scatter({ x: 0, y: 0, width: 640, height: 640 }, { kinds: ['leaf'], color: '#ab7645' });
ride.bind('.track', { debris: { amount: 20, anchor: 'fill' } });
// @ts-expect-error Debris kinds come from the supported material catalog.
ride.debris('.track', { kinds: ['glitter'] });
// @ts-expect-error Debris anchors are explicit positions.
ride.debris('.track', { anchor: 'somewhere' });
// @ts-expect-error Counts are numbers rather than strings.
ride.debris('.track', { amount: '20' });
// @ts-expect-error Bindings use the same typed debris options.
ride.bind('.track', { debris: { kinds: ['glitter'] } });
ride.on('pickup-collected', detail => {
  expectType<string>(detail.pickupId);
  expectType<number>(detail.value);
  // @ts-expect-error Custom payloads retain their declared property types.
  expectType<number>(detail.pickupId);
  // @ts-expect-error Custom event payloads do not become any.
  detail.missing;
});
expectType<PlaygroundEventMap['pickup-collected']>({ pickupId: 'gold', value: 1 });
// @ts-expect-error Listener parameters must match the custom payload.
ride.on('pickup-collected', (detail: { pickupId: number }) => {});
// @ts-expect-error Unregistered event names remain rejected.
ride.on('not-a-registered-event', detail => {});
ride.on('object:break', detail => expectType<string>(detail.object.id));
ride.bind('.timber', { breakable: true, burnable: true });
declare const timberElement: Element;
ride.inspect(timberElement);
ride.inspectById('timber');
// @ts-expect-error inspect accepts an Element, not an ID or selector.
ride.inspect('timber');
JoyRide.getMountPreset('sfw');
JoyRide.listVehiclePresets();
// @ts-expect-error Mount presets use their explicit name.
JoyRide.getPreset('sfw');
// @ts-expect-error Vehicle presets use their explicit name.
JoyRide.listPresets();
ride.bind('.fuel', { combustible: true, burnable: true });
// @ts-expect-error Vehicle updates preserve action-specific slot options.
ride.player?.update({ slots: { 1: { action: 'rocket', liquid: 'mud' } } });
const kit = JoyRide.define({ objects: { timber } });
// @ts-expect-error Shared definitions are deeply readonly after validation.
kit.objects!.timber.breakable = false;
// @ts-expect-error Runtime snapshots are deeply readonly.
ride.settings.game.masterVolume = 0;
if (ride.player) {
  // @ts-expect-error Vehicle observation cannot mutate physics state.
  ride.player.state.position.x = 0;
}
const configuration = ride.exportConfiguration();
expectType<string>(fullEmbedCode(configuration));
expectType<string>(bookmarkletUrl(configuration));
expectType<RideController>(JoyRide.mount(configuration));
`;
  const configFile = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  assert.equal(configFile.error, undefined);
  const config = ts.parseJsonConfigFileContent(configFile.config, ts.sys, root);
  const options = { ...config.options, noEmit: true };
  const host = ts.createCompilerHost(options);
  const originalGetSourceFile = host.getSourceFile.bind(host);
  const originalFileExists = host.fileExists.bind(host);
  const originalReadFile = host.readFile.bind(host);
  host.fileExists = (name) => path.resolve(name) === fixtureName || originalFileExists(name);
  host.readFile = (name) => (path.resolve(name) === fixtureName ? fixture : originalReadFile(name));
  host.getSourceFile = (name, languageVersion, onError, shouldCreateNewSourceFile) =>
    path.resolve(name) === fixtureName
      ? ts.createSourceFile(name, fixture, languageVersion, true, ts.ScriptKind.TSX)
      : originalGetSourceFile(name, languageVersion, onError, shouldCreateNewSourceFile);
  const resolvedEntries = new Map();
  for (const entry of entries.filter((entry) => !entry.endsWith('.css'))) {
    const resolved = ts.resolveModuleName(entry, fixtureName, options, host).resolvedModule;
    assert(resolved, `supported entry resolves: ${entry}`);
    resolvedEntries.set(entry, resolved.resolvedFileName);
  }
  for (const entry of forbiddenPaths)
    assert.equal(
      ts.resolveModuleName(entry, fixtureName, options, host).resolvedModule,
      undefined,
      `implementation path is inaccessible: ${entry}`,
    );
  const program = ts.createProgram([fixtureName], options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    console.error(
      ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCurrentDirectory: () => root,
        getCanonicalFileName: (name) => name,
        getNewLine: () => '\n',
      }),
    );
    throw new Error('Regression assertions failed; see diagnostics above.');
  } else {
    const checker = program.getTypeChecker();
    const uiModule = program.getSourceFile(resolvedEntries.get('@joy-ride/ui'));
    const uiExports = checker
      .getExportsOfModule(checker.getSymbolAtLocation(uiModule))
      .map((symbol) => symbol.name);
    const forbiddenNames = [
      'EngineAudio',
      'getVehiclePreset',
      'listVehiclePresets',
      'listVehicleOptions',
      'copyVehiclePreset',
      'parseVehiclePreset',
      'saveVehiclePreset',
      'deleteVehiclePreset',
      'isCustomVehicle',
      'isOverriddenVehicle',
      'vehiclePresets',
      'liquidConfig',
      'Simulation',
      'GameWorld',
    ];
    for (const name of forbiddenNames)
      assert(!uiExports.includes(name), `UI must not reexport ${name}`);
    const negativeContracts = (fixture.match(/@ts-expect-error/g) ?? []).length;
    console.log(
      `Public API types passed: ${entries.length} deliberate entries (${resolvedEntries.size} typed modules), ${forbiddenPaths.length} inaccessible implementation paths, ${forbiddenNames.length} absent UI aliases/engine exports, ${negativeContracts} enforced negative contracts and root-module custom event augmentation.`,
    );
  }
});
