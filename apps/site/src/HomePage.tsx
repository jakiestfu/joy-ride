import { useEffect, useRef, useState } from 'react';
import { JoyRide, VehicleHint, type JoyRideHandle } from '@joy-ride/ui';
import { type CarAnchor, type SceneObjectInspector } from '@joy-ride/browser';
import { readRidePreferences, saveAudioPreference, saveVehiclePreference } from '@joy-ride/browser';
import { VehiclePopover, type VehiclePopoverTab } from '@joy-ride/ui';
import { listVehiclePresets, type VehiclePreset, vehiclePresets } from '@joy-ride/game/vehicles';

import {
  asyncEmbedCode,
  bookmarkletUrl,
  fullEmbedCode,
  npmEmbedCode,
} from '@joy-ride/embed/bookmarklet';
import {
  createPlaygroundConfiguration,
  defaultDriveSettings,
  type DriveSettings,
  runtimeOptions,
  updateRuntimeOptions,
  type RuntimeOptionsPatch,
} from '@joy-ride/game/playground';

import { useDemoTheme } from './theme';
import { driveHereArrival, entryFromMarker } from '@joy-ride/browser';
import { HomeContent } from './HomeContent';
import {
  homeDefinitions,
  homeLiquidDefinitions,
  homeLiquidId,
  homeLiquidSlot,
  type HomeLiquid,
} from './home/liquids';

const homepageDriveSettings: DriveSettings = {
  ...defaultDriveSettings,
  hint: { text: 'Click to configure', placement: 'bottom' },
};
const initialDriveSettings = { ...homepageDriveSettings, masterVolume: 0 };

export function HomePage() {
  const [initialPreferences] = useState(readRidePreferences);
  const [presets, setPresets] = useState(listVehiclePresets);
  const initialPresetId =
    initialPreferences.vehicle && presets.some((item) => item.id === initialPreferences.vehicle)
      ? initialPreferences.vehicle
      : vehiclePresets.porsche911997.id;
  const [sceneObjects, setSceneObjects] = useState<SceneObjectInspector>();
  useEffect(() => {
    const refresh = () => setPresets(listVehiclePresets());
    window.addEventListener('joy-ride:vehicles-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('joy-ride:vehicles-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const [popoverAnchor, setPopoverAnchor] = useState<CarAnchor | null>(null);
  const [driveEnabled, setDriveEnabled] = useState(true);
  const [hasDriven, setHasDriven] = useState(false);
  const [emitter, setEmitter] = useState<HomeLiquid>('oil');
  const [runId, setRunId] = useState(0);
  const surfaceRef = useRef<HTMLElement>(null);
  const [pickerDriving, setPickerDriving] = useState(true);
  const [vehicleVisible, setVehicleVisible] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [popoverTab, setPopoverTab] = useState<VehiclePopoverTab>('vehicle');
  const [embedOptions, setMountOptions] = useState<RuntimeOptionsPatch>({});
  const [theme, toggleTheme] = useDemoTheme();
  const [presetId, setPresetId] = useState<string>(initialPresetId);
  const [settings, setSettings] = useState<DriveSettings>(() => ({ ...initialDriveSettings }));
  const lastVolumeRef = useRef(
    initialPreferences.audio?.lastAudibleVolume ?? defaultDriveSettings.masterVolume,
  );
  const autoUnmutePendingRef = useRef(
    (initialPreferences.audio?.masterVolume ?? defaultDriveSettings.masterVolume) > 0,
  );
  const preset: VehiclePreset =
    presets.find((item) => item.id === presetId) ?? vehiclePresets.porsche911997;
  const { id: _presetId, ...exportPreset } = preset;
  const builtInVehicle = Object.values(vehiclePresets).some((vehicle) => vehicle.id === preset.id);
  const configuration = createPlaygroundConfiguration({
    audioSet: 'default',
    definitions: {
      ...(emitter === 'oil'
        ? {}
        : { liquids: { [homeLiquidId(emitter)]: homeLiquidDefinitions[homeLiquidId(emitter)] } }),
      ...(builtInVehicle
        ? {}
        : {
            vehicles: {
              selected: {
                base: vehiclePresets.porsche911997.id,
                ...exportPreset,
              },
            },
          }),
    },
    player: {
      vehicle: builtInVehicle ? preset.id : 'selected',
      ...(emitter === 'oil' ? {} : { slots: homeLiquidSlot(emitter, (id) => id) }),
    },
    ...runtimeOptions(updateRuntimeOptions(defaultDriveSettings, embedOptions)),
  });
  const previewRef = useRef<HTMLDivElement>(null);
  const driveRef = useRef<JoyRideHandle>(null);
  const introPendingRef = useRef(true);
  const configurationTrigger = useRef<HTMLElement | null>(null);
  const pendingConfiguration = useRef<VehiclePopoverTab | null>(
    new URLSearchParams(window.location.search).get('jr-embed') === '1' ? 'embed' : null,
  );
  const popoverFromButtonRef = useRef(false);
  useEffect(() => {
    if (settings.masterVolume > 0) lastVolumeRef.current = settings.masterVolume;
  }, [settings.masterVolume]);

  const changeSettings = (changes: Partial<DriveSettings>) => {
    if (changes.masterVolume !== undefined) autoUnmutePendingRef.current = false;
    if (changes.masterVolume !== undefined) {
      if (changes.masterVolume > 0) lastVolumeRef.current = changes.masterVolume;
      saveAudioPreference({
        masterVolume: changes.masterVolume,
        lastAudibleVolume: lastVolumeRef.current,
      });
    }
    if (
      changes.masterVolume !== undefined &&
      changes.masterVolume > 0 &&
      settings.masterVolume <= 0
    )
      driveRef.current?.startAudio();
    setSettings((current) => ({ ...current, ...changes }));
  };
  const toggleMute = () =>
    changeSettings({
      masterVolume: settings.masterVolume > 0 ? 0 : lastVolumeRef.current,
    });
  const selectVehicle = (id: string) => {
    setPresetId(id);
    saveVehiclePreference(id);
  };
  const closeConfiguration = () => {
    setPopoverAnchor(null);
    if (popoverAnchor && popoverFromButtonRef.current)
      requestAnimationFrame(() =>
        configurationTrigger.current?.focus({
          preventScroll: true,
        }),
      );
  };
  const showConfiguration = (tab: VehiclePopoverTab) => {
    const anchor = driveRef.current?.getCarAnchor();
    if (!anchor) return false;
    popoverFromButtonRef.current = true;
    setPopoverTab(tab);
    setPopoverAnchor(anchor);
    return true;
  };
  const openConfiguration = (tab: VehiclePopoverTab = 'vehicle') => {
    let trigger = document.activeElement;
    while (trigger?.shadowRoot?.activeElement) trigger = trigger.shadowRoot.activeElement;
    configurationTrigger.current = trigger instanceof HTMLElement ? trigger : null;
    setDriveEnabled(true);
    pendingConfiguration.current = showConfiguration(tab) ? null : tab;
  };
  const enterDriving = () => {
    setDriveEnabled(true);
    setPickerDriving(true);
    setPopoverAnchor(null);
    setHasDriven(true);
  };
  const startPlaying = () => {
    introPendingRef.current = false;
    setVehicleVisible(true);
    if (settings.hint !== false && (settings.hint.dismiss ?? 'move') === 'move') setShowHint(false);
    enterDriving();
    if (autoUnmutePendingRef.current) toggleMute();
    else if (settings.masterVolume > 0) driveRef.current?.startAudio();
    requestAnimationFrame(() => surfaceRef.current?.focus({ preventScroll: true }));
  };
  const resetPlayground = () => {
    introPendingRef.current = true;
    setVehicleVisible(false);
    setShowHint(false);
    setPopoverAnchor(null);
    setDriveEnabled(true);
    setPickerDriving(true);
    setRunId((current) => current + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    requestAnimationFrame(() => surfaceRef.current?.focus({ preventScroll: true }));
  };

  return (
    <>
      <div id="top" className="home-page" data-jr-theme={theme}>
        <HomeContent
          theme={theme}
          onTheme={toggleTheme}
          driveEnabled={driveEnabled}
          muted={settings.masterVolume <= 0}
          showHint={showHint}
          emitter={emitter}
          onEmitterChange={(liquid) => {
            setEmitter(liquid);
            const vehicle = driveRef.current?.getVehicle();
            const registry = driveRef.current?.getPlayground()?.registry;
            if (vehicle && registry)
              vehicle.slots = homeLiquidSlot(liquid, (id) => registry.resolveLiquid(id));
          }}
          onDriveHere={(surface) => {
            const origin = driveRef.current?.getPose() ?? null;
            introPendingRef.current = false;
            setShowHint(false);
            enterDriving();
            requestAnimationFrame(() => {
              void driveRef.current?.enterAt(driveHereArrival(surface, origin));
              setVehicleVisible(true);
            });
            surfaceRef.current?.focus({ preventScroll: true });
          }}
          onEmbed={() => openConfiguration('embed')}
          onMute={toggleMute}
          onReset={resetPlayground}
          onClear={() => driveRef.current?.reset()}
          onDebrisGust={(target) =>
            driveRef.current?.getPlayground()?.gustDebris(target, { x: 300, y: -65 })
          }
          onDebrisReset={(target) => driveRef.current?.getPlayground()?.resetDebris(target)}
          resetKey={runId}
          onEjectLiquid={() => {
            startPlaying();
            const registry = driveRef.current?.getPlayground()?.registry;
            const source = registry?.resolveLiquid(homeLiquidId(emitter));
            if (source) driveRef.current?.ejectLiquid(source);
          }}
          spawnRef={previewRef}
          surfaceRef={surfaceRef}
        />

        {driveEnabled && (
          <JoyRide
            {...settings}
            key={runId}
            ref={driveRef}
            definitions={homeDefinitions}
            onReady={(world, registry) => {
              setSceneObjects(driveRef.current?.getPlayground()?.objects);
              world.primaryVehicle.slots = homeLiquidSlot(emitter, (id) =>
                registry.resolveLiquid(id),
              );
              if (introPendingRef.current) {
                introPendingRef.current = false;
                requestAnimationFrame(() => {
                  if (previewRef.current)
                    void driveRef.current
                      ?.enterAt(entryFromMarker(previewRef.current))
                      .then((result) => {
                        if (result !== 'completed') return;
                        setShowHint(true);
                      });
                  setVehicleVisible(true);
                });
              }
              const pending = pendingConfiguration.current;
              if (pending && showConfiguration(pending)) pendingConfiguration.current = null;
            }}
            overlay
            mode="car"
            preset={preset}
            spawnTarget={previewRef}
            initialAngle={Math.PI / 4}
            showVehicle={pickerDriving && vehicleVisible}
            paused={!!popoverAnchor || !pickerDriving}
            onStartRequest={startPlaying}
            audioEnabled={pickerDriving || !!popoverAnchor}
            onToggleMute={toggleMute}
            onAudioInteraction={() => {
              setHasDriven(true);
              setPickerDriving(true);
              if (autoUnmutePendingRef.current) toggleMute();
            }}
            onDriveInput={() => {
              setHasDriven(true);
              if (settings.hint !== false && (settings.hint.dismiss ?? 'move') === 'move')
                setShowHint(false);
            }}
            showTouchControls={false}
            onExit={() => {
              introPendingRef.current = false;
              setVehicleVisible(false);
              setShowHint(false);
              setPopoverAnchor(null);
              setDriveEnabled(false);
              setPickerDriving(false);
            }}
            onControlsHelp={() => openConfiguration('controls')}
            showHealthBars={hasDriven && settings.showHealthBars}
            showVehicleMarkers={hasDriven && settings.showVehicleMarkers}
            surfaceTone={settings.surfaceTone === 'auto' ? theme : settings.surfaceTone}
            onLightingChange={(lighting) => changeSettings({ lighting })}
            onCarClick={(anchor) => {
              setHasDriven(true);
              setShowHint(false);
              popoverFromButtonRef.current = false;
              setPopoverTab('vehicle');
              setPopoverAnchor((current) => (current ? null : anchor));
            }}
          />
        )}
        {driveEnabled && (
          <VehicleHint
            hint={
              settings.hint === false ? false : { ...settings.hint, text: 'Click to configure' }
            }
            active={showHint}
            getAnchor={() => driveRef.current?.getCarAnchor() ?? null}
          />
        )}
        {driveEnabled && popoverAnchor && (
          <VehiclePopover
            objects={sceneObjects}
            onDriveToObject={(target) => {
              const origin = driveRef.current?.getPose() ?? null;
              closeConfiguration();
              requestAnimationFrame(() => {
                target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
                void driveRef.current?.enterAt(driveHereArrival(target, origin));
              });
            }}
            preset={preset}
            slots={driveRef.current?.getPlayground()?.player?.state.slots}
            presets={presets}
            initialTab={popoverTab}
            embed={{
              bookmarklet: bookmarkletUrl(configuration),
              html: fullEmbedCode(configuration),
              async: asyncEmbedCode(configuration),
              npm: npmEmbedCode(configuration),
              configuration: embedOptions,
              onConfigure: setMountOptions,
            }}
            options={settings}
            onSelectPreset={(next) => selectVehicle(next.id)}
            onChange={changeSettings}
            onClose={closeConfiguration}
            onReset={() => driveRef.current?.reset()}
            onQuit={() => {
              setPopoverAnchor(null);
              setDriveEnabled(false);
              setPickerDriving(false);
            }}
          />
        )}
      </div>
    </>
  );
}
