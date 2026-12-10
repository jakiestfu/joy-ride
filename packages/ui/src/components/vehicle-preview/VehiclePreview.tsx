import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from 'react';
import {
  MoonIcon,
  SunIcon,
  EngineIcon,
  SpeakerHighIcon,
  CircleNotchIcon,
} from '@phosphor-icons/react';
import { Renderer } from '@joy-ride/engine/rendering';
import { EngineAudio } from '@joy-ride/engine/audio';
import { Simulation, magnitude } from '@joy-ride/engine/simulation';
import { VehicleEntity, type VehiclePreset, type VehicleTool } from '@joy-ride/engine/vehicles';

import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import { vehiclePreviewInput } from './vehicle-preview-input';
import { vehiclePreviewScale } from './vehicle-preview-framing';
import { VehiclePreviewAudioMotion } from './vehicle-preview-audio';

import { vehiclePreviewPoints, type VehiclePoint } from './vehicle-preview-points';
export type { VehiclePoint } from './vehicle-preview-points';
type PreviewState = 'idle' | 'boosting' | 'firing' | 'rocket';
const previewStates: { value: PreviewState; label: string; tool?: VehicleTool }[] = [
  { value: 'idle', label: 'Idle' },
  { value: 'boosting', label: 'Boosting', tool: 'boost' },
  { value: 'firing', label: 'Firing', tool: 'machineGun' },
  { value: 'rocket', label: 'Rocket open', tool: 'rocket' },
];

/** One production renderer, reused for browsing and editing; no global driving inputs. */
export function VehiclePreview({
  preset,
  point = null,
  exhaustIndex = 0,
  onPlace,
  availableTools,
  masterVolume = 1,
  showVehicleNames = true,
  debug = false,
  onDebugChange,
}: {
  preset: VehiclePreset;
  point?: VehiclePoint | null;
  exhaustIndex?: number;
  onPlace?: (x: number, y: number) => void;
  availableTools: readonly VehicleTool[];
  masterVolume?: number;
  showVehicleNames?: boolean;
  debug?: boolean;
  onDebugChange?: (enabled: boolean) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtime = useRef<{
    renderer: Renderer;
    vehicle: VehicleEntity;
    sound: EngineAudio | null;
    audioMotion: VehiclePreviewAudioMotion;
  } | null>(null);
  const [dark, setDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
  );
  useLayoutEffect(() => {
    const root = canvasRef.current?.getRootNode();
    const themeElement = root instanceof ShadowRoot ? root.host : document.documentElement;
    const sync = () => setDark(themeElement.classList.contains('dark'));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(themeElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  const [state, setState] = useState<PreviewState>('idle');
  const [held, setHeld] = useState<'engine' | 'horn' | null>(null);
  const [previewSpeed, setPreviewSpeed] = useState(0);
  const [readyImage, setReadyImage] = useState<string | null>(null);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const readyImageRef = useRef<string | null>(null);
  const failedImageRef = useRef<string | null>(null);
  const imageSource = preset.image?.src ?? null;
  const imageFailed = !!imageSource && failedImage === imageSource;
  const imageLoading = !!imageSource && readyImage !== imageSource && !imageFailed;
  const soundKey = useRef('');
  const previewVolume = masterVolume > 0 ? masterVolume : 0.65;
  const states = previewStates.filter(({ tool }) => !tool || availableTools.includes(tool));
  const activeState = states.some(({ value }) => value === state) ? state : 'idle';
  const live = useRef({ preset, point, exhaustIndex, dark, state, held, masterVolume, debug });
  live.current = {
    preset,
    point,
    exhaustIndex,
    dark,
    state: activeState,
    held,
    masterVolume: previewVolume,
    debug,
  };
  useEffect(() => {
    runtime.current?.renderer.setDebugEnabled(debug);
  }, [debug]);
  const stop = () => {
    setHeld(null);
    runtime.current?.sound?.setHorn(false);
  };
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const sim = new Simulation();
    sim.setMode('car');
    sim.setPreset(live.current.preset);
    sim.barrier = false;
    const vehicle = new VehicleEntity('preview', sim);
    const renderer = new Renderer(canvas, false, 'high', true);
    renderer.setDebugEnabled(live.current.debug);
    renderer.deadZone = false;
    renderer.cameraSmoothing = 0;
    renderer.setTireSmokeEnabled(false);
    renderer.setScreenShakeEnabled(false);
    const audioMotion = new VehiclePreviewAudioMotion(live.current.preset);
    runtime.current = { renderer, vehicle, sound: null, audioMotion };
    let frame = 0,
      last = 0,
      lastReadout = 0,
      burst = 0;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      if (document.hidden || !canvas.clientWidth || !canvas.clientHeight) {
        last = time;
        return;
      }
      const dt = Math.min(1 / 30, Math.max(0, (time - (last || time)) / 1000));
      last = time;
      const current = live.current;
      const sound = runtime.current?.sound;
      const moving = current.state === 'boosting' || current.held === 'engine';
      const controls = vehiclePreviewInput(moving, current.dark);
      // Drive the real simulation beneath a following camera. Resetting its pose
      // or zeroing velocity here piles every exhaust stamp onto the same pixel.
      if (!moving) sim.body.velocity = { x: 0, y: 0 };
      else if (current.state === 'boosting')
        sim.body.velocity = {
          x: sim.body.velocity.x + (24 - sim.body.velocity.x) * (1 - Math.exp(-dt * 5)),
          y: 0,
        };
      sim.tick(controls, dt, sound?.rpm);
      const speed = magnitude(sim.body.velocity);
      if (time - lastReadout >= 100) {
        setPreviewSpeed(Math.round(speed * 2.236936));
        lastReadout = time;
      }
      sim.body.angle = 0;
      sim.body.spin = 0;
      const audio = audioMotion.step(
        dt,
        current.held,
        current.state === 'boosting',
        sound?.rpm != null,
      );
      sound?.setActive(audio.active);
      sound?.setMasterVolume(current.masterVolume);
      sound?.setHorn(current.held === 'horn');
      sound?.update(dt, audio.controls, audio.speedMps);
      if (sound) renderer.queueExhaustPops(sound.takeExhaustPops());
      sim.lastInput = { ...controls, machineGun: current.state === 'firing' };
      vehicle.weapons.rocket.previewOpen = current.state === 'rocket';
      burst += dt;
      if (current.state === 'boosting' && burst >= 0.08) {
        renderer.queueExhaustPops([0.95]);
        burst = 0;
      }
      renderer.setSurfaceTone(current.dark ? 'dark' : 'light');
      const scale = vehiclePreviewScale(current.preset, canvas.clientWidth, canvas.clientHeight);
      renderer.setCanvasWorldScale(scale, 4);
      renderer.advanceEffects(vehicle, dt, { driven: false });
      const imageState = renderer.vehicleImageLoadState(current.preset);
      if (imageState === 'ready') {
        renderer.render(vehicle, time);
        if (current.preset.image?.src && readyImageRef.current !== current.preset.image.src) {
          readyImageRef.current = current.preset.image.src;
          setReadyImage(current.preset.image.src);
        }
      } else if (imageState === 'failed' && current.preset.image?.src) {
        const source = current.preset.image.src;
        if (failedImageRef.current !== source) {
          failedImageRef.current = source;
          setFailedImage(source);
        }
      }
      if (current.point) {
        const context = canvas.getContext('2d')!;
        context.save();
        context.setTransform(
          canvas.width / canvas.clientWidth,
          0,
          0,
          canvas.height / canvas.clientHeight,
          0,
          0,
        );
        for (const { x, y, selected } of vehiclePreviewPoints(
          current.preset,
          current.point,
          current.exhaustIndex,
        )) {
          const p = renderer.viewportFromDocument(renderer.documentPoint(sim.body.world({ x, y })));
          context.beginPath();
          context.arc(p.x, p.y, selected ? 7 : 4, 0, Math.PI * 2);
          context.fillStyle = selected ? '#fff' : '#9ca3af';
          context.fill();
          context.strokeStyle = '#18181b';
          context.lineWidth = 2;
          context.stroke();
          context.beginPath();
          context.arc(p.x, p.y, selected ? 12 : 8, 0, Math.PI * 2);
          context.strokeStyle = current.dark ? '#fff9' : '#18181b88';
          context.lineWidth = 1;
          context.stroke();
        }
        context.restore();
      }
    };
    frame = requestAnimationFrame(draw);
    const release = () => {
      setHeld(null);
      runtime.current?.sound?.setHorn(false);
    };
    const cancel = () => {
      release();
      audioMotion.reset(live.current.preset);
      runtime.current?.sound?.setActive(false);
    };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      document.removeEventListener('visibilitychange', cancel);
      runtime.current?.sound?.dispose();
      renderer.dispose();
      vehicle.dispose();
      runtime.current = null;
    };
  }, []);
  useEffect(() => {
    stop();
    const r = runtime.current;
    if (!r) return;
    r.vehicle.setPreset(preset);
    r.audioMotion.reset(preset);
    r.sound?.setActive(false);
    const key = JSON.stringify(preset.sound);
    if (soundKey.current !== key) {
      r.sound?.setPreset(preset);
      soundKey.current = key;
    }
  }, [preset]);
  const start = (kind: 'engine' | 'horn') => {
    const r = runtime.current;
    if (!r) return;
    if (!r.sound)
      r.sound = new EngineAudio(preset, { idleSound: false, masterVolume: previewVolume });
    if (kind === 'engine') r.audioMotion.rev();
    r.sound.setActive(true);
    void r.sound.start();
    r.sound.setHorn(kind === 'horn');
    setHeld(kind);
  };
  const holdProps = (kind: 'engine' | 'horn') => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      start(kind);
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onLostPointerCapture: stop,
    onBlur: stop,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) start(kind);
      }
    },
    onKeyUp: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        stop();
      }
    },
    'aria-pressed': held === kind,
  });
  return (
    <div className="grid min-w-0 gap-3">
      {states.length > 1 && (
        <Tabs
          value={activeState}
          onValueChange={(value) => {
            stop();
            setState(value as PreviewState);
          }}
        >
          <TabsList className="w-full" aria-label="Vehicle preview state">
            {states.map(({ value, label }) => (
              <TabsTrigger key={value} value={value}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <div
        className="relative overflow-hidden rounded-xl border border-border"
        style={{
          colorScheme: dark ? 'dark' : 'light',
          backgroundColor: dark ? '#171b1d' : '#fafbfc',
        }}
      >
        <canvas
          ref={canvasRef}
          className={`block w-full ${debug ? 'h-[360px] max-sm:h-[320px]' : 'h-[220px] max-sm:h-[190px]'} ${onPlace && point ? 'cursor-crosshair' : ''}`}
          style={{ visibility: imageLoading || imageFailed ? 'hidden' : 'visible' }}
          role="img"
          aria-label={`${showVehicleNames ? preset.name : 'Vehicle'} ${activeState} preview${point ? `; place ${point}` : ''}`}
          onClick={(event) => {
            if (!onPlace || !point || !runtime.current) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const r = runtime.current.renderer;
            const p = r.worldFromDocument(
              r.documentFromViewport({
                x: ((event.clientX - rect.left) / rect.width) * event.currentTarget.clientWidth,
                y: ((event.clientY - rect.top) / rect.height) * event.currentTarget.clientHeight,
              }),
            );
            const g = preset.geometry;
            const body = runtime.current.vehicle.sim.body;
            const x = p.x - body.position.x,
              y = p.y - body.position.y;
            const margin = point === 'exhaust' ? 0.25 : 0;
            if (Math.abs(x) <= g.lengthM / 2 + margin && Math.abs(y) <= g.widthM / 2 + margin)
              onPlace(x, y);
          }}
        />
        {imageLoading && (
          <div
            className="absolute inset-0 grid place-items-center"
            role="status"
            aria-label="Loading vehicle preview"
          >
            <CircleNotchIcon
              className="h-8 w-8 animate-spin text-muted-foreground"
              aria-hidden="true"
            />
          </div>
        )}
        {imageFailed && (
          <div
            className="absolute inset-0 grid place-items-center text-xs text-muted-foreground"
            role="status"
          >
            Preview unavailable
          </div>
        )}
        <Button
          variant="outline"
          size="icon-sm"
          className="absolute right-3 top-3 bg-background text-foreground"
          onClick={() => setDark(!dark)}
          aria-label={dark ? 'Use light preview surface' : 'Use dark preview surface'}
        >
          {dark ? <SunIcon /> : <MoonIcon />}
        </Button>
        <span
          className="pointer-events-none absolute bottom-3 left-3 text-[10px]"
          style={{ color: dark ? '#aaa' : '#737373' }}
        >
          {dark ? 'Night · lights auto' : 'Day · lights auto'}
        </span>
        {(activeState === 'boosting' || held === 'engine') && (
          <output
            aria-label="Simulated speed"
            className={`pointer-events-none absolute right-3 text-[10px] tabular-nums ${onDebugChange ? 'bottom-10' : 'bottom-3'}`}
            style={{ color: dark ? '#aaa' : '#737373' }}
          >
            {previewSpeed} mph
          </output>
        )}
        {onDebugChange && (
          <label
            className="absolute bottom-3 right-3 flex cursor-pointer items-center gap-2 text-xs"
            style={{ color: dark ? '#aaa' : '#737373' }}
          >
            <Checkbox checked={debug} onCheckedChange={(value) => onDebugChange(!!value)} />
            Debug
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="touch-none select-none"
          {...holdProps('engine')}
        >
          <EngineIcon /> Engine
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="touch-none select-none"
          {...holdProps('horn')}
        >
          <SpeakerHighIcon /> Horn
        </Button>
        <span className="text-xs text-muted-foreground">Press and hold to listen</span>
      </div>
    </div>
  );
}
