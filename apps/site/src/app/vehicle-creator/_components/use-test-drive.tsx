import { useCallback, useEffect, useRef, useState } from 'react';
import { JoyRide } from '@joy-ride/ui';
import { parseVehiclePreset, type VehiclePreset } from '@joy-ride/engine/vehicles';

/** A draft-only simulation; React owns cleanup when stopped or navigated away. */
export function useTestDrive(
  draft: VehiclePreset,
  debug: boolean,
  onError: (message: string) => void,
) {
  const [snapshot, setSnapshot] = useState<VehiclePreset | null>(null);
  const [ready, setReady] = useState(false);
  const [previewHeight, setPreviewHeight] = useState(320);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  const stop = useCallback(() => {
    pending.current?.abort();
    setSnapshot(null);
    setReady(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }, []);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!snapshot) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stop();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [snapshot, stop]);
  const start = () => {
    if (snapshot) return;
    try {
      setPreviewHeight(anchor.current?.getBoundingClientRect().height || 320);
      setSnapshot(structuredClone(parseVehiclePreset(draft)));
      pending.current = new AbortController();
      setReady(false);
      onError('');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not start the test drive.');
    }
  };
  const simulation = snapshot ? (
    <JoyRide
      preset={snapshot}
      overlay
      spawnTarget={anchor}
      initialAngle={0}
      requireFocus
      autoFocus
      viewportWalls
      autoPaint={false}
      toolsEnabled={false}
      vehicleDestructible={false}
      showToolbar={false}
      hint={false}
      masterVolume={0}
      audioEnabled={false}
      debug={debug}
      onExit={stop}
      onReady={(world) => {
        const signal = pending.current!.signal;
        void world.renderer.loadVehicleImage(snapshot, signal).then(
          () => {
            if (!signal.aborted) setReady(true);
          },
          (error) => {
            if (signal.aborted) return;
            stop();
            onError(error instanceof Error ? error.message : 'Could not load the vehicle.');
          },
        );
      }}
    />
  ) : null;
  return { testing: !!snapshot, ready, previewHeight, anchor, trigger, start, stop, simulation };
}
