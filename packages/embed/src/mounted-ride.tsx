import { BrowserResources } from '@joy-ride/browser/lifecycle';
import type { GameWorld } from '@joy-ride/engine/engine';
import { driveHereArrival, markedInitialArrival } from '@joy-ride/browser';
import { resolvePersistOptions } from '@joy-ride/browser';
import {
  parsePlaygroundConfiguration,
  type PlaygroundConfiguration,
  PlaygroundRegistry,
  validatePlayerConfiguration,
  validatePortableEntry,
} from '@joy-ride/engine/playground';
import { listVehiclePresets } from '@joy-ride/engine/vehicles';
import { JoyRide, VehicleHint, type JoyRideHandle } from '@joy-ride/ui/embed-core';
import { shadowCss, syncShadowTheme } from '@joy-ride/ui/theme';
import rawThemeCss from '@joy-ride/ui/theme.css?inline';
import { createRef, lazy, Suspense, type ReactNode } from 'react';
import {
  mountOptionNames,
  validateMountHost,
  type RideController,
  type MountOptions,
} from './contracts';
import { createEmbedRuntime } from './controller/controller-runtime';
import {
  arrivalTargetPoint,
  defaultInitialArrival,
  followInitialArrivalTarget,
  waitForInitialArrivalDelay,
  waitForInitialArrivalTarget,
} from './startup/initial-arrival';
const themeCss = shadowCss(rawThemeCss);
const VehiclePopover = lazy(() =>
  import('@joy-ride/ui/vehicle-popover').then((module) => ({ default: module.VehiclePopover })),
);
let active: RideController | undefined;
let focusScopeSequence = 0;
export const getActive = () => active;
type RidePresentation = { render: (children: ReactNode) => void; unmount: () => void };
type CreatePresentation = (
  target: HTMLElement | ShadowRoot,
  onError: (error: unknown) => void,
) => RidePresentation;

/** The imperative API and native React component share one controller and presentation. */
export const createMountedRide = (
  input: MountOptions | PlaygroundConfiguration,
  createPresentation: CreatePresentation,
): RideController => {
  const mountedAt = performance.now();
  const parsed = 'format' in input ? parsePlaygroundConfiguration(input) : input;
  const {
    format: _format,
    version: _version,
    ...raw
  } = parsed as MountOptions & { format?: string; version?: number };
  const allowed = new Set(mountOptionNames);
  for (const key of Object.keys(raw))
    if (!allowed.has(key)) throw new TypeError(`Unknown mount option: ${key}`);
  const options = raw as MountOptions;
  resolvePersistOptions(options.persist);
  if (options.host !== undefined) validateMountHost(options.host);
  if (options.entry !== undefined) {
    const target = options.entry.target;
    validatePortableEntry({
      ...options.entry,
      target: target instanceof Element ? { xPx: 0, yPx: 0 } : target,
    });
  }
  if (typeof options.entry?.target === 'string' && !document.querySelector(options.entry.target))
    throw new Error(`Entry target not found: ${options.entry.target}`);
  if (options.entry?.target instanceof Element && !options.entry.target.isConnected)
    throw new Error('Entry target is not connected');
  const initialEntry = options.entry ?? markedInitialArrival(document);
  if (options.audioSet !== undefined && !/^[a-z0-9][a-z0-9_-]*$/.test(options.audioSet))
    throw new TypeError('Audio set must be a folder name');
  if (active)
    throw new Error(
      'JoyRide is already mounted. Dispose the current playground before mounting another.',
    );
  const resources = new BrowserResources();
  try {
    const registry = new PlaygroundRegistry(document, options.definitions);
    resources.own(() => registry.dispose());
    if (options.player) {
      const player = validatePlayerConfiguration(options.player);
      registry.resolveVehicle(player.vehicle);
      for (const slot of Object.values(player.slots ?? {}))
        if (slot && slot.action === 'eject') registry.resolveLiquid(slot.liquid);
    }
    const driveRef = createRef<JoyRideHandle>();
    let arrivalWorld: GameWorld | undefined;
    let arrivalAbort: AbortController | undefined;
    resources.own(() => arrivalAbort?.abort());
    let hintActive = false;
    let hasInteracted = false;
    let stopFollowingArrival = () => {};
    resources.own(() => stopFollowingArrival());
    let render = () => {};
    const runtime = createEmbedRuntime({
      options,
      registry,
      resources,
      getDrive: () => driveRef.current,
      render: () => render(),
      onDisposed: (controller) => {
        if (active === controller) active = undefined;
      },
    });
    const { controller, events, audio } = runtime;
    const host = document.createElement('div');
    resources.own(() => host.remove());
    host.dataset.jrEmbed = '';
    const focusScope = `joy-ride-embed-${++focusScopeSequence}`;
    host.dataset.jrFocusScope = focusScope;
    host.style.display = 'contents';
    const shadow = options.host?.shadowDom === false ? null : host.attachShadow({ mode: 'open' });
    if (shadow) {
      const style = document.createElement('style');
      style.textContent = themeCss;
      shadow.append(style);
    }
    let themeMode = runtime.presentation().settings.dialogTheme;
    let stopThemeSync = shadow ? syncShadowTheme(host, themeMode) : () => {};
    resources.own(() => stopThemeSync());
    document.body.append(host);
    const reactRoot = createPresentation(shadow ?? host, runtime.onReactError);
    resources.own(() => reactRoot.unmount());
    render = () => {
      if (runtime.stopped) return;
      const presentation = runtime.presentation();
      const { preset, popover } = presentation;
      if (shadow && themeMode !== presentation.settings.dialogTheme) {
        stopThemeSync();
        themeMode = presentation.settings.dialogTheme;
        stopThemeSync = syncShadowTheme(host, themeMode);
      }
      reactRoot.render(
        <Suspense fallback={null}>
          <JoyRide
            {...presentation.settings}
            ref={driveRef}
            focusScope={focusScope}
            playground={registry}
            initialArrivalPending
            onReady={(world) => {
              if (arrivalWorld === world || runtime.stopped) return;
              arrivalWorld = world;
              arrivalAbort?.abort();
              arrivalAbort = new AbortController();
              stopFollowingArrival();
              hintActive = false;
              const signal = arrivalAbort.signal;
              void Promise.resolve(runtime.onReady()).then((ready) => {
                if (ready === false || runtime.stopped || signal.aborted || arrivalWorld !== world)
                  return;
                return startInitialArrival(world, signal);
              }, runtime.onReactError);
            }}
            overlay
            overlayRoot={shadow ?? undefined}
            onControlsHelp={() => {
              const anchor = driveRef.current?.getCarAnchor();
              if (anchor) {
                stopFollowingArrival();
                hasInteracted = true;
                runtime.updateUi({ popoverAnchor: anchor, popoverTab: 'controls' });
              }
            }}
            mode="car"
            preset={preset}
            canPlaceManually={options.host?.canPlaceManually}
            audioEngine={audio}
            paused={!!popover.anchor}
            onLightingChange={(lighting) => runtime.applySettings({ lighting })}
            onAudioInteraction={runtime.onAudioInteraction}
            onDriveInput={() => {
              stopFollowingArrival();
              if (!hasInteracted) {
                arrivalAbort?.abort();
                if (arrivalWorld) {
                  arrivalWorld.sim.paused = false;
                  arrivalWorld.renderer.setVehicleArrivalOpacity(1);
                }
              }
              let changed = !hasInteracted;
              hasInteracted = true;
              if (hintActive) {
                const hint = runtime.presentation().settings.hint;
                if (hint !== false && (hint.dismiss ?? 'move') === 'move') {
                  hintActive = false;
                  changed = true;
                }
              }
              if (changed) render();
            }}
            onToggleMute={runtime.toggleMute}
            showHealthBars={hasInteracted && presentation.settings.showHealthBars}
            screenShakeProfiles={options.host?.screenShakeProfiles}
            bindings={options.bindings}
            foregroundSelector={options.host?.foregroundSelector}
            onCarClick={(anchor) => {
              stopFollowingArrival();
              hasInteracted = true;
              const hint = runtime.presentation().settings.hint;
              if (hint !== false && hint.dismiss === 'click') hintActive = false;
              runtime.updateUi({
                popoverAnchor: runtime.ui.popoverAnchor ? null : anchor,
                popoverTab: 'vehicle',
              });
            }}
            onStateChange={() => events.emitStateChange(controller.state)}
            onExit={() => {
              controller.dispose();
            }}
          />
          <VehicleHint
            hint={presentation.settings.hint}
            active={hintActive && !presentation.settings.requireFocus}
            getAnchor={() => driveRef.current?.getCarAnchor() ?? null}
            overlayRoot={shadow ?? undefined}
          />
          {popover.anchor && (
            <Suspense fallback={null}>
              <VehiclePopover
                focusScope={focusScope}
                objects={driveRef.current?.getPlayground()?.objects}
                onDriveToObject={(target) => {
                  const origin = driveRef.current?.getPose() ?? null;
                  runtime.updateUi({ popoverAnchor: null });
                  requestAnimationFrame(() => {
                    target.scrollIntoView({
                      block: 'center',
                      inline: 'center',
                      behavior: 'instant',
                    });
                    void driveRef.current?.enterAt(driveHereArrival(target, origin));
                  });
                }}
                {...presentation.settings}
                preset={preset}
                slots={controller.player?.state.slots}
                presets={listVehiclePresets()}
                options={presentation.settings}
                initialTab={popover.tab}
                embed={{
                  ...presentation.embed,
                  onConfigure: (next) => runtime.updateUi({ embedSettings: next }),
                }}
                onSelectPreset={(next) => runtime.selectPreset(next.id)}
                onChange={(changes) => runtime.applySettings(changes)}
                onClose={() => {
                  runtime.updateUi({ popoverAnchor: null });
                  if (runtime.presentation().settings.requireFocus) driveRef.current?.focus();
                }}
                onReset={() => driveRef.current?.reset()}
                onQuit={() => queueMicrotask(() => controller.dispose())}
              />
            </Suspense>
          )}
        </Suspense>,
      );
    };
    // React Strict Mode can replace a ready session after its entrance has started.
    // Each world owns its entrance; stale sessions must not reveal or pause the replacement.
    const startInitialArrival = async (world: GameWorld, signal: AbortSignal) => {
      const isCancelled = () =>
        runtime.stopped || signal.aborted || world !== driveRef.current?.getPlayground()?.world;
      try {
        const target =
          typeof initialEntry?.target === 'string'
            ? document.querySelector(initialEntry.target)
            : initialEntry?.target;
        const settled =
          target instanceof Element
            ? await waitForInitialArrivalTarget(target, isCancelled)
            : !!target;
        if (isCancelled()) return;
        const arrival = settled
          ? { ...initialEntry!, target: target! }
          : defaultInitialArrival(window);
        const elapsed = await waitForInitialArrivalDelay(arrival.delayMs ?? 0, mountedAt, signal);
        if (isCancelled() || !elapsed) return;
        const drive = driveRef.current;
        if (!drive) return;
        const markerPoint =
          settled && target instanceof Element ? arrivalTargetPoint(target, arrival.stopAt) : null;
        world.sim.paused = false;
        const result = await drive.enterAt({ ...arrival, delayMs: 0 });
        if (isCancelled()) return;
        if (result === 'completed') {
          if (!hasInteracted && markerPoint && target instanceof Element)
            stopFollowingArrival = followInitialArrivalTarget(
              target,
              arrival.stopAt,
              markerPoint,
              drive,
              () => isCancelled() || hasInteracted,
            );
          hintActive = true;
          render();
        }
      } catch (error) {
        if (!isCancelled()) registry.report(error);
      } finally {
        if (!isCancelled()) {
          world.sim.paused = false;
          world.renderer.setVehicleArrivalOpacity(1);
        }
      }
    };
    runtime.connect();
    active = controller;
    render();
    return controller;
  } catch (error) {
    resources.dispose();
    throw error;
  }
};
