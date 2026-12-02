import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
  type Ref,
} from 'react';
import {
  listVehiclePresets,
  vehicleImageFootprint,
  type VehiclePreset,
} from '@joy-ride/engine/vehicles';

type ParkingEvent = CustomEvent<{ state: { departed: boolean; inside: boolean } }>;
import type { JoyRideHandle } from '../canvas/JoyRide';
import { centeredVehicleIndex } from './vehicle-showcase-state';
import './VehicleShowcase.css';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type VehicleShowcaseProps = {
  ref?: Ref<VehicleShowcaseHandle>;
  /** Defaults to the public catalog, including saved custom vehicles. */
  vehicles?: readonly VehiclePreset[];
  selectedId?: string;
  defaultSelectedId?: string;
  onSelect?: (vehicle: VehiclePreset) => void;
  /** Match JoyRide's live visibility/input state to this value. */
  driving?: boolean;
  onDrivingChange?: (driving: boolean) => void;
  /** Let the host close dialogs before returning the car. */
  onReturnRequest?: () => void;
  /** Optional integration: align the live car and restore parking on its return. */
  driveRef?: RefObject<JoyRideHandle | null>;
  spawnRef?: RefObject<HTMLDivElement | null>;
  /** Suspend automatic return detection while dialogs are open. */
  returnEnabled?: boolean;
  className?: string;
};

export type VehicleShowcaseHandle = { returnToPicker: () => boolean };

function ParkedVehicle({
  preset,
  pixelsPerMeter,
  scrollRoot,
}: {
  preset: VehiclePreset;
  pixelsPerMeter: number;
  scrollRoot: RefObject<HTMLDivElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    const image = new Image();
    const paint = (state: 'loading' | 'loaded' | 'error') => {
      if (disposed) return;
      const footprint =
        state === 'loaded'
          ? vehicleImageFootprint(preset, image.naturalWidth, image.naturalHeight)
          : null;
      const width = (footprint?.lengthM ?? preset.geometry.lengthM) * pixelsPerMeter;
      const height = (footprint?.widthM ?? preset.geometry.widthM) * pixelsPerMeter;
      canvas.width = Math.ceil(width * 2);
      canvas.height = Math.ceil(height * 2);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(2, 2);
      if (footprint) {
        const s = footprint.source;
        ctx.drawImage(image, s.x, s.y, s.width, s.height, 0, 0, width, height);
      } else if (state === 'error') {
        ctx.fillStyle = '#202322';
        for (const x of [width * 0.18, width * 0.72]) {
          ctx.fillRect(x, 0, width * 0.13, height);
        }
        ctx.fillStyle = preset.visual?.color ?? '#b5bbc0';
        ctx.beginPath();
        ctx.roundRect(0, height * 0.07, width, height * 0.86, height * 0.22);
        ctx.fill();
        ctx.fillStyle = '#293237';
        ctx.beginPath();
        ctx.roundRect(width * 0.35, height * 0.16, width * 0.32, height * 0.68, 4);
        ctx.fill();
      }
    };
    paint('loading');
    image.onload = () => paint('loaded');
    image.onerror = () => paint('error');
    const load = () => {
      if (preset.image?.src) image.src = preset.image.src;
      else paint('error');
    };
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              if (!entries[0]?.isIntersecting) return;
              observer?.disconnect();
              load();
            },
            { root: scrollRoot.current, rootMargin: '0px 250px' },
          );
    if (observer) observer.observe(canvas);
    else load();
    return () => {
      disposed = true;
      observer?.disconnect();
      image.onload = null;
      image.onerror = null;
    };
  }, [preset, pixelsPerMeter, scrollRoot]);
  return <canvas ref={canvasRef} className="jr-showcase-car" aria-hidden="true" />;
}

/** A presentation-only garage: the centered car becomes the next live vehicle. */
export function VehicleShowcase({
  ref,
  vehicles,
  selectedId,
  defaultSelectedId,
  onSelect,
  driving = false,
  onDrivingChange,
  onReturnRequest,
  driveRef,
  spawnRef,
  returnEnabled = true,
  className = '',
}: VehicleShowcaseProps) {
  const [catalog, setCatalog] = useState(listVehiclePresets);
  const [localId, setLocalId] = useState(defaultSelectedId);
  const [pixelsPerMeter, setPixelsPerMeter] = useState(28);
  const [inParkingSpot, setInParkingSpot] = useState(false);
  const [hasDepartedSpot, setHasDepartedSpot] = useState(false);
  const options = vehicles ?? catalog;
  const requestedId = selectedId ?? localId;
  const selected = options.find((vehicle) => vehicle.id === requestedId) ?? options[0];
  const index = options.findIndex((vehicle) => vehicle.id === selected?.id);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const localSpawnRef = useRef<HTMLDivElement>(null);
  const stopZoneRef = useRef<HTMLDivElement>(null);
  const anchorRef = spawnRef ?? localSpawnRef;
  const parkingLength = (selected?.geometry.lengthM ?? 4.5) * pixelsPerMeter + 28;
  const parkingWidth = (selected?.geometry.widthM ?? 1.9) * pixelsPerMeter + 28;
  const latest = useRef({
    selected,
    driving,
    onSelect,
    onDrivingChange,
    onReturnRequest,
    returnEnabled,
  });
  latest.current = {
    selected,
    driving,
    onSelect,
    onDrivingChange,
    onReturnRequest,
    returnEnabled,
  };
  const notifiedId = useRef<string | undefined>(undefined);
  const scrollFrame = useRef(0);
  const labelId = useId();

  useEffect(() => {
    const refresh = () => setCatalog(listVehiclePresets());
    window.addEventListener('joy-ride:vehicles-changed', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('joy-ride:vehicles-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const center = useCallback((at: number, smooth = true) => {
    const scroller = scrollRef.current,
      item = scroller?.children[at] as HTMLElement | undefined;
    if (!scroller || !item) return;
    scroller.scrollTo({
      left: item.offsetLeft + item.offsetWidth / 2 - scroller.clientWidth / 2,
      behavior: smooth && !reducedMotion() ? 'smooth' : 'instant',
    });
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const update = () => {
      const items = Array.from(scroller.children) as HTMLElement[];
      const midpoint = scroller.scrollLeft + scroller.clientWidth / 2;
      const centers = items.map((item) => item.offsetLeft + item.offsetWidth / 2);
      const at = centeredVehicleIndex(centers, midpoint);
      items.forEach((item, i) => {
        const distance = Math.abs(centers[i] - midpoint) / Math.max(1, item.offsetWidth);
        item.style.setProperty('--presence', String(Math.max(0.22, 1 - distance * 0.28)));
        item.style.setProperty('--car-scale', String(Math.max(0.72, 1 - distance * 0.12)));
      });
      const vehicle = options[at];
      if (vehicle && notifiedId.current !== vehicle.id) {
        notifiedId.current = vehicle.id;
        // Browsing is always available. Park the live car before previewing a new
        // choice; the next driving input takes that centered vehicle out.
        if (latest.current.driving && latest.current.selected?.id !== vehicle.id) {
          latest.current.onReturnRequest?.();
          latest.current.driving = false;
          latest.current.onDrivingChange?.(false);
        }
        setLocalId(vehicle.id);
        if (latest.current.selected?.id !== vehicle.id) latest.current.onSelect?.(vehicle);
      }
    };
    const schedule = () => {
      cancelAnimationFrame(scrollFrame.current);
      scrollFrame.current = requestAnimationFrame(update);
    };
    const resize = new ResizeObserver(() => {
      const at = options.findIndex((vehicle) => vehicle.id === latest.current.selected?.id);
      center(Math.max(0, at), false);
      schedule();
    });
    resize.observe(scroller);
    scroller.addEventListener('scroll', schedule, { passive: true });
    return () => {
      resize.disconnect();
      scroller.removeEventListener('scroll', schedule);
      cancelAnimationFrame(scrollFrame.current);
    };
  }, [options, center]);

  useLayoutEffect(() => {
    if (driving || selected?.id !== notifiedId.current) {
      notifiedId.current = selected?.id;
      center(Math.max(0, index), false);
    }
  }, [selected?.id, index, driving, center]);

  useEffect(() => {
    if (!driveRef) return;
    let frame = 0,
      lastPoll = -Infinity;
    const zone = stopZoneRef.current;
    const changed = (event: ParkingEvent) => {
      setHasDepartedSpot(event.detail.state.departed);
      setInParkingSpot(event.detail.state.departed && event.detail.state.inside);
    };
    const stopped = () => {
      const anchor = anchorRef.current;
      if (!anchor || !latest.current.driving || !latest.current.returnEnabled) return;
      const box = anchor.getBoundingClientRect();
      if (
        driveRef.current?.parkAt({
          xPx: box.left + box.width / 2 + window.scrollX,
          yPx: box.top + box.height / 2 + window.scrollY,
          angleRad: Math.PI / 4,
        })
      )
        latest.current.onDrivingChange?.(false);
    };
    zone?.addEventListener('joyride:trigger:change', changed);
    zone?.addEventListener('joyride:trigger:stop', stopped);
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      if (time - lastPoll < 80) return;
      lastPoll = time;
      const drive = driveRef.current,
        anchor = anchorRef.current,
        root = rootRef.current;
      const pose = drive?.getPose(),
        view = drive?.getPathView();
      if (!drive || !pose || !anchor || !root) return;
      if (view && !latest.current.driving)
        setPixelsPerMeter((current) =>
          Math.abs(current - view.pixelsPerMeter) > 0.1 ? view.pixelsPerMeter : current,
        );
      const box = anchor.getBoundingClientRect();
      const target = {
        xPx: box.left + box.width / 2 + window.scrollX,
        yPx: box.top + box.height / 2 + window.scrollY,
        angleRad: Math.PI / 4,
      };
      if (!latest.current.driving) {
        setInParkingSpot(false);
        setHasDepartedSpot(false);
        if (
          Math.hypot(pose.xPx - target.xPx, pose.yPx - target.yPx) > 0.5 ||
          Math.abs(pose.angleRad - target.angleRad) > 0.01
        )
          drive.parkAt(target);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      zone?.removeEventListener('joyride:trigger:change', changed);
      zone?.removeEventListener('joyride:trigger:stop', stopped);
    };
  }, [driveRef, anchorRef]);

  const returnToGarage = () => {
    onReturnRequest?.();
    const anchor = anchorRef.current;
    if (driveRef && anchor) {
      const box = anchor.getBoundingClientRect();
      if (
        !driveRef.current?.parkAt({
          xPx: box.left + box.width / 2 + window.scrollX,
          yPx: box.top + box.height / 2 + window.scrollY,
          angleRad: Math.PI / 4,
        })
      )
        return false;
    }
    onDrivingChange?.(false);
    center(Math.max(0, index), false);
    rootRef.current?.scrollIntoView({
      block: 'center',
      behavior: reducedMotion() ? 'instant' : 'smooth',
    });
    scrollRef.current?.focus({ preventScroll: true });
    return true;
  };

  useImperativeHandle(ref, () => ({ returnToPicker: returnToGarage }));

  return (
    <div ref={rootRef} className={`jr-showcase ${className}`} data-driving={driving}>
      <div className="jr-showcase-header">
        <span id={labelId}>
          Find your ride{' '}
          <span className="jr-showcase-count">/ {String(options.length).padStart(2, '0')}</span>
        </span>
        <span className="jr-showcase-hint">
          Scroll to choose · drive to select <span aria-hidden="true">↔</span>
        </span>
      </div>
      <div className="jr-showcase-stage">
        <div ref={anchorRef} className="jr-showcase-spawn" aria-hidden="true" />
        <div
          ref={stopZoneRef}
          className="jr-showcase-parking-spot"
          data-jr-trigger="parking"
          data-jr-id="vehicle-picker"
          data-jr-trigger-require-exit=""
          data-jr-trigger-reveal="departed"
          data-jr-enabled={driving}
          data-jr-trigger-suspended={!returnEnabled}
          style={{ width: parkingLength, height: parkingWidth }}
          aria-hidden="true"
        >
          <span>P</span>
        </div>
        <div className="jr-showcase-center" aria-hidden="true">
          <span />
        </div>
        <div
          ref={scrollRef}
          className="jr-showcase-scroll"
          role="listbox"
          aria-labelledby={labelId}
          aria-orientation="horizontal"
          aria-activedescendant={selected ? `${labelId}-${selected.id}` : undefined}
          tabIndex={0}
          onKeyDown={(event) => {
            const at =
              event.key === 'ArrowRight'
                ? Math.min(options.length - 1, index + 1)
                : event.key === 'ArrowLeft'
                  ? Math.max(0, index - 1)
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? options.length - 1
                      : null;
            if (at !== null) {
              event.preventDefault();
              event.stopPropagation();
              center(at);
            }
          }}
        >
          {options.map((vehicle) => (
            <div
              key={vehicle.id}
              className="jr-showcase-slot"
              id={`${labelId}-${vehicle.id}`}
              role="option"
              aria-selected={vehicle.id === selected?.id}
              aria-label={vehicle.name}
              onClick={() => {
                center(options.indexOf(vehicle));
              }}
            >
              <div className="jr-showcase-bay" aria-hidden="true" />
              <div className="jr-showcase-sprite">
                <ParkedVehicle
                  preset={vehicle}
                  pixelsPerMeter={pixelsPerMeter}
                  scrollRoot={scrollRef}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="jr-showcase-footer" aria-live="polite" aria-atomic="true">
        <div>
          <span className="jr-showcase-eyebrow">
            {driving
              ? hasDepartedSpot
                ? inParkingSpot
                  ? 'Stop here to choose a vehicle'
                  : 'Scroll to choose another ride'
                : 'Drive away to explore'
              : 'Ready when you are'}
          </span>
          <strong>{selected?.name ?? 'No vehicles available'}</strong>
          {selected && (
            <span className="jr-showcase-meta">{selected.category ?? 'Sports cars'}</span>
          )}
          <span className="jr-showcase-meta">
            {selected
              ? [selected.year, selected.description].filter(Boolean).join(' · ')
              : 'Add a vehicle to the public catalog.'}
          </span>
        </div>
        {options.length > 1 && (
          <div className="jr-showcase-navigation">
            <button
              type="button"
              aria-label="Previous vehicle"
              disabled={index <= 0}
              onClick={() => center(index - 1)}
            >
              ←
            </button>
            <span>
              {String(index + 1).padStart(2, '0')}{' '}
              <span>/ {String(options.length).padStart(2, '0')}</span>
            </span>
            <button
              type="button"
              aria-label="Next vehicle"
              disabled={index >= options.length - 1}
              onClick={() => center(index + 1)}
            >
              →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
