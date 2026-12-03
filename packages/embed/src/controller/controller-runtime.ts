import type { CarAnchor } from '@joy-ride/browser';
import { BrowserResources, invokeHost } from '@joy-ride/browser/lifecycle';
import {
  readRidePreferences,
  resolvePersistOptions,
  saveAudioPreference,
  saveVehiclePreference,
} from '@joy-ride/browser';
import { EngineAudio } from '@joy-ride/engine/audio';
import {
  createPlaygroundConfiguration,
  defaultDriveSettings,
  NonSerializableDependencyError,
  runtimeOptions,
  updateRuntimeOptions,
  type DriveSettings,
  type PlaygroundConfiguration,
  type RuntimeOptionsPatch,
  type PlaygroundRegistry,
} from '@joy-ride/engine/playground';
import {
  getVehiclePreset,
  isCustomVehicle,
  isOverriddenVehicle,
  vehiclePresets,
} from '@joy-ride/engine/vehicles';
import type { JoyRideHandle, VehiclePopoverTab } from '@joy-ride/ui';
import { mountHostFields, type RideController, type MountOptions } from '../contracts';
import { EmbedEvents } from './events';
import { embedPresentationSnapshot } from './presentation-state';

type EmbedRuntimeDependencies = {
  options: MountOptions;
  registry: PlaygroundRegistry;
  resources: BrowserResources;
  getDrive: () => JoyRideHandle | null;
  render: () => void;
  onDisposed: (controller: RideController) => void;
};

export function createEmbedRuntime({
  options,
  registry,
  resources,
  getDrive,
  render,
  onDisposed,
}: EmbedRuntimeDependencies) {
  const persist = resolvePersistOptions(options.persist);
  const preferences = readRidePreferences();
  const savedPreset =
    persist.vehicle && preferences.vehicle ? getVehiclePreset(preferences.vehicle) : undefined;
  let settings = updateRuntimeOptions(defaultDriveSettings, {
    game: options.game,
    dialog: options.dialog,
  });
  if (persist.audio && preferences.audio)
    settings = updateRuntimeOptions(settings, {
      game: { masterVolume: preferences.audio.masterVolume },
    });
  let resolveReady!: (controller: RideController) => void;
  let rejectReady!: (error: unknown) => void;
  const ready = new Promise<RideController>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  void ready.catch(() => {});
  let stopped = false;
  let initialized = false;
  let readyGeneration = 0;
  const readyAbort = new AbortController();
  resources.own(() => readyAbort.abort());
  const events = new EmbedEvents(
    registry.root,
    (error) => registry.report(error),
    () => stopped,
  );
  resources.own(() => events.clear());

  const initialPreset = savedPreset ?? vehiclePresets.porsche911997;
  const requestedVolume = settings.masterVolume;
  let autoUnmutePending = requestedVolume > 0;
  settings = { ...settings, masterVolume: 0 };
  let lastAudibleVolume =
    (persist.audio && preferences.audio?.lastAudibleVolume) || requestedVolume || 1;
  let ui: {
    popoverAnchor: CarAnchor | null;
    popoverTab: VehiclePopoverTab;
    embedSettings?: RuntimeOptionsPatch;
  } = { popoverAnchor: null, popoverTab: 'vehicle' };
  const audio = new EngineAudio(initialPreset, {
    idleSound: settings.idleSound,
    masterVolume: settings.masterVolume,
    audioSet: options.audioSet,
  });
  resources.own(() => audio.stop());

  const scene = () => {
    if (stopped) throw new Error('Playground is disposed');
    const runtime = getDrive()?.getPlayground();
    if (!runtime)
      throw new Error('Playground is initializing; await ride.ready before issuing this command');
    return runtime;
  };
  const updateUi = (changes: Partial<typeof ui>) => {
    ui = { ...ui, ...changes };
    render();
  };
  const applySettings = (
    changes: Partial<DriveSettings>,
    volumeExplicit = changes.masterVolume !== undefined,
  ) => {
    if (stopped) throw new Error('Playground is disposed');
    if (volumeExplicit) autoUnmutePending = false;
    const wasMuted = settings.masterVolume <= 0;
    settings = updateRuntimeOptions(settings, runtimeOptions({ ...settings, ...changes }));
    if (settings.masterVolume > 0) lastAudibleVolume = settings.masterVolume;
    if (volumeExplicit && persist.audio)
      saveAudioPreference({ masterVolume: settings.masterVolume, lastAudibleVolume });
    audio.setMasterVolume(settings.masterVolume);
    if (wasMuted && settings.masterVolume > 0) void audio.start();
    audio.setIdleSound(settings.idleSound);
    render();
  };
  let editorVersion = 0;
  const selectPreset = (id: string) => {
    const found = getVehiclePreset(id);
    if (!found) return false;
    const name =
      isCustomVehicle(id) || isOverriddenVehicle(id)
        ? registry.registerVehiclePreset(`editor-${++editorVersion}`, found)
        : id;
    scene().player?.update({ vehicle: name });
    if (persist.vehicle) saveVehiclePreference(id);
    render();
    return true;
  };
  const controller: RideController = {
    ready,
    bind: (target, spec) => registry.bind(target, spec),
    inspect: (target) => registry.get(target) ?? null,
    inspectById: (id) => registry.objects.find((object) => object.id === id) ?? null,
    on: (event, listener) => events.on(event, listener),
    spawnVehicle: (options) => scene().spawnVehicle(options),
    pour: (liquid, options) => scene().pour(liquid, options),
    debris: (target, options) => scene().debris(target, options),
    route: (id, options) => scene().route(id, options),
    objective: (id, options) => scene().objective(id, options),
    reset: () => scene().reset(),
    dispose() {
      if (stopped) return;
      stopped = true;
      invokeHost(
        (error) => registry.report(error),
        () => events.emitDispose(),
      );
      rejectReady(new Error('Playground disposed before initialization completed'));
      resources.dispose();
    },
    updateSettings(patch) {
      if (stopped) throw new Error('Playground is disposed');
      applySettings(updateRuntimeOptions(settings, patch), patch.game?.masterVolume !== undefined);
    },
    get settings() {
      return runtimeOptions({
        ...settings,
        masterVolume: autoUnmutePending ? lastAudibleVolume : settings.masterVolume,
      });
    },
    exportConfiguration() {
      const runtime = scene();
      const dependencies: { path: string; reason: string }[] = mountHostFields
        .filter((key) => options[key] !== undefined)
        .map((key) => ({
          path: key,
          reason: 'this host presentation override is not part of portable playground authoring',
        }));
      if (dependencies.length) throw new NonSerializableDependencyError(dependencies);
      const player = runtime.player?.state;
      const playerEntity = runtime.world.playerVehicle;
      return createPlaygroundConfiguration({
        audioSet: options.audioSet,
        persist: options.persist,
        definitions: registry.exportDefinitions(),
        player:
          player && playerEntity
            ? {
                vehicle: registry.vehicleName(playerEntity.sim.car.preset.id),
                appearance: player.appearance,
                slots: player.slots,
              }
            : undefined,
        bindings: registry.exportBindings(),
        routes: runtime.zones.exportRoutes(),
        objectives: runtime.objectives.exportObjectives(),
        entry: options.entry as PlaygroundConfiguration['entry'],
        ...controller.settings,
      });
    },
    openConfigure() {
      scene();
      const anchor = getDrive()?.getCarAnchor();
      if (!anchor || stopped) return false;
      updateUi({ popoverAnchor: anchor, popoverTab: 'vehicle' });
      return true;
    },
    startAudio: () => {
      scene();
      return audio.start();
    },
    async setSlowMo(active, options) {
      await ready;
      scene();
      getDrive()?.setSlowMo(active, options);
    },
    getCarAnchor: () => getDrive()?.getCarAnchor() ?? null,
    async enterAt(options) {
      await ready;
      scene();
      return getDrive()?.enterAt(options) ?? 'unavailable';
    },
    getVehicle: (id) => scene().getVehicle(id),
    get player() {
      return initialized && !stopped ? (getDrive()?.getPlayground()?.player ?? null) : null;
    },
    get state() {
      if (!initialized || stopped) return null;
      const runtime = getDrive()?.getPlayground();
      if (!runtime) return null;
      return Object.freeze({
        playerId: runtime.world.playerVehicle?.id ?? null,
        focusVehicleId: runtime.world.cameraVehicle?.id ?? null,
        player: runtime.player?.state ?? null,
        points: runtime.world.points,
      });
    },
  };

  return {
    controller,
    events,
    audio,
    get stopped() {
      return stopped;
    },
    get ui() {
      return ui;
    },
    presentation() {
      return embedPresentationSnapshot({
        options,
        settings,
        preset: getDrive()?.getPlayground()?.world.focusVehicle?.sim.car.preset ?? initialPreset,
        ...ui,
        requestedMasterVolume:
          ui.embedSettings && getDrive()?.getPlayground()
            ? controller.settings.game.masterVolume
            : settings.masterVolume,
        exportConfiguration: getDrive()?.getPlayground()
          ? () => controller.exportConfiguration()
          : undefined,
      });
    },
    applySettings,
    selectPreset,
    updateUi,
    toggleMute() {
      applySettings({ masterVolume: settings.masterVolume > 0 ? 0 : lastAudibleVolume });
    },
    onAudioInteraction() {
      if (autoUnmutePending) {
        autoUnmutePending = false;
        applySettings({ masterVolume: lastAudibleVolume }, false);
      }
    },
    async onReady() {
      const generation = ++readyGeneration;
      try {
        if (options.player) scene().player?.update(options.player);
        if (savedPreset) selectPreset(savedPreset.id);
        for (const [id, route] of Object.entries(options.routes ?? {})) scene().route(id, route);
        for (const [id, objective] of Object.entries(options.objectives ?? {}))
          scene().objective(id, objective);
        const world = scene().world;
        await world.renderer.loadVehicleImage(world.sim.car.preset, readyAbort.signal);
        if (stopped || readyAbort.signal.aborted || generation !== readyGeneration) return false;
        initialized = true;
        resolveReady(controller);
        render();
        return true;
      } catch (error) {
        if (stopped || readyAbort.signal.aborted || generation !== readyGeneration) return false;
        rejectReady(error);
        queueMicrotask(() => controller.dispose());
        return false;
      }
    },
    onReactError(error: unknown) {
      rejectReady(error);
      queueMicrotask(() => controller.dispose());
    },
    connect() {
      const refreshVehicle = () => render();
      registry.root.addEventListener('joyride:vehicle:change', refreshVehicle);
      resources.own(() =>
        registry.root.removeEventListener('joyride:vehicle:change', refreshVehicle),
      );
      resources.own(() => {
        stopped = true;
        rejectReady(new Error('Playground disposed before initialization completed'));
        onDisposed(controller);
      });
    },
  };
}
