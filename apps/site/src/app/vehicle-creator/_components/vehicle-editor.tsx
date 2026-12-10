import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CrosshairIcon,
  CaretDownIcon,
  DownloadSimpleIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import {
  Button,
  Input,
  Checkbox,
  NativeSelect,
  NativeSelectOption,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from '@joy-ride/ui/controls';
import {
  copyVehiclePreset,
  isCustomVehicle,
  isOverriddenVehicle,
  parseVehiclePreset,
  serviceBrakeDeceleration,
  vehicleFromSpriteAlpha,
  vehicleLightMounts,
  vehicleExhaustMounts,
  type VehiclePreset,
  type VehicleTool,
  vehicleTools,
} from '@joy-ride/engine/vehicles';

import { VehiclePreview, type VehiclePoint } from '@joy-ride/ui';
import { overlayZIndex } from '@joy-ride/engine/rendering';
import { useVehicleSetup } from './use-vehicle-setup';
import { useTestDrive } from './use-test-drive';
import { portablePreset, vehicleFilename, downloadFile } from './vehicle-export';

type Tool = VehiclePoint;
type NumericField = { path: string; label: string; min: number; max: number; step?: number };
const field = (
  path: string,
  label: string,
  min: number,
  max: number,
  step = 0.01,
): NumericField => ({ path, label, min, max, step });
const fields: Record<'handling' | 'power' | 'weapons' | 'sound', NumericField[]> = {
  handling: [
    field('corneringAccelerationMps2', 'Cornering · m/s²', 1, 100),
    field('lateralResistance', 'Lateral resistance', 1, 10000, 1),
    field('maxSteerAngleRad', 'Max steer · rad', 0.05, 1.4),
    field('handbrakeStrength', 'Handbrake strength', 0, 2),
    field('handbrakeDecelerationMps2', 'Handbrake decel · m/s²', 0, 30),
    field('serviceBrakeDecelerationMps2', 'Service brake · m/s²', 0, 30),
    field('drift.entrySpeedMps', 'Drift entry · m/s', 0.2, 30),
    field('drift.slipAngleRad', 'Drift slip · rad', 0.05, 1.2),
  ],
  power: [
    field('engineForceN', 'Engine force · N', 100, 100000, 10),
    field('reversePowerRatio', 'Reverse power ratio', 0.05, 2),
    field('maxReverseSpeedMps', 'Reverse limit · m/s', 1, 30),
    field('rollingResistance', 'Rolling resistance', 0.1, 10000),
    field('coastDecelerationMps2', 'Coast decel · m/s²', 0, 30),
    field('launch.minRpm', 'Launch RPM', 0, 12000, 10),
    field('launch.boostMps', 'Launch gain · m/s', 0, 20),
    field('launch.boostedBoostMps', 'Boosted launch · m/s', 0, 30),
    field('launch.assistDurationSeconds', 'Launch assist · s', 0.05, 10),
    field('launch.burnoutRampSeconds', 'Burnout ramp · s', 0.1, 10),
    field('launch.chargedSpinSeconds', 'Charged tire spin · s', 0, 20),
    field('launch.fireLifetimeSeconds', 'Fire lifetime · s', 0, 30),
  ],
  weapons: [
    field('driveBoost.gainMps', 'Boost gain · m/s', 0, 30),
    field('driveBoost.durationSeconds', 'Boost capacity · s', 0.05, 10),
    field('roofRocket.xM', 'Roof hatch X · m', -5, 5),
    field('roofRocket.yM', 'Roof hatch Y · m', -2, 2),
    field('roofRocket.sizeM', 'Roof hatch size · m', 0.1, 2),
    field('machineGuns.xM', 'Door / guns X · m', -5, 5),
    field('machineGuns.revealM', 'Panel reveal · m', 0.12, 0.5),
    field('machineGuns.roundsPerSecond', 'Bullets per second', 2, 20),
    field('machineGuns.bulletSpeedMps', 'Bullet speed · m/s', 20, 150),
    field('machineGuns.bulletLifetimeSeconds', 'Bullet lifetime · s', 0.25, 3),
    field('flamethrower.rangeM', 'Flame range · m', 1, 12),
    field('flamethrower.ignitionSeconds', 'Ignition · s', 0.1, 10),
    field('flamethrower.spreadSeconds', 'Fire spread · s', 0.5, 30),
    field('flamethrower.spreadRadiusPx', 'Fire spread gap · px', 0, 96),
    field('flamethrower.burnSeconds', 'Burn duration · s', 0.5, 30),
    field('flamethrower.smokePerSecond', 'Smoke output', 0, 50),
    field('flamethrower.jetWidthM', 'Flame width · m', 0.2, 0.9),
    field('flamethrower.flowRate', 'Flame flow', 0.2, 2),
    field('rockets.roundsPerSecond', 'Rockets per second', 0.25, 5),
    field('rockets.launchSpeedMps', 'Rocket launch · m/s', 5, 60),
    field('rockets.accelerationMps2', 'Rocket acceleration', 0, 100),
    field('rockets.maxSpeedMps', 'Rocket max speed · m/s', 10, 100),
    field('rockets.lifetimeSeconds', 'Rocket lifetime · s', 0.5, 8),
    field('rockets.smokePerSecond', 'Rocket smoke output', 0, 60),
  ],
  sound: [
    field('sound.horn.lowHz', 'Horn low · Hz', 80, 1200, 1),
    field('sound.horn.highHz', 'Horn high · Hz', 80, 1600, 1),
    field('sound.horn.level', 'Horn level', 0, 2),
  ],
};

function valueAt(object: VehiclePreset, path: string): unknown {
  if (path.startsWith('lights.')) object = { ...object, lights: vehicleLightMounts(object) };
  return path
    .split('.')
    .reduce<unknown>(
      (item, key) =>
        item && typeof item === 'object' ? (item as Record<string, unknown>)[key] : undefined,
      object,
    );
}
function updated(preset: VehiclePreset, path: string, value: unknown): VehiclePreset {
  const next = structuredClone(preset);
  if (path.startsWith('lights.')) next.lights = vehicleLightMounts(preset);
  const keys = path.split('.');
  let object = next as unknown as Record<string, unknown>;
  for (const key of keys.slice(0, -1)) {
    if (!object[key] || typeof object[key] !== 'object') object[key] = {};
    object = object[key] as Record<string, unknown>;
  }
  object[keys.at(-1)!] = value;
  return next;
}
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

async function vehicleImage(file: File, preset: VehiclePreset): Promise<VehiclePreset> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 15_000_000)
    throw Error('Choose a PNG, JPEG, or WebP image under 15 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw Error('Could not process this image.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/webp', 0.86);
    if (data.length > 2_500_000) throw Error('This image is too large for browser storage.');
    return vehicleFromSpriteAlpha(
      preset,
      data,
      canvas.width,
      canvas.height,
      context.getImageData(0, 0, canvas.width, canvas.height).data,
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function VehicleEditor({
  preset,
  imagePrompt,
  library,
  status,
  createNew = false,
  garage,
  onSave,
  onDelete,
  onClose,
  availableTools = vehicleTools.map((tool) => tool.id),
}: {
  preset: VehiclePreset;
  imagePrompt: string;
  library: ReactNode;
  status: string;
  createNew?: boolean;
  garage: readonly VehiclePreset[];
  onSave: (value: VehiclePreset) => void | Promise<void>;
  onDelete: (id: string) => void;
  onClose: () => void;
  availableTools?: readonly VehicleTool[];
}) {
  const showGuns = availableTools.includes('machineGun');
  const showFlames = availableTools.includes('flamethrower');
  const showRockets = availableTools.includes('rocket');
  const [draft, setDraft] = useState<VehiclePreset>(() =>
    createNew ? copyVehiclePreset(preset) : structuredClone(preset),
  );
  const [tool, setTool] = useState<Tool | null>(null);
  const [exhaustIndex, setExhaustIndex] = useState(0);
  const [hoveredTool, setHoveredTool] = useState<Tool | null>(null);
  const selectedExhaustIndex = Math.min(
    exhaustIndex,
    Math.max(0, vehicleExhaustMounts(draft).length - 1),
  );
  useEffect(() => {
    if ((tool === 'roof' && !showRockets) || (tool === 'door' && !showGuns && !showFlames))
      setTool(null);
  }, [tool, showRockets, showGuns, showFlames]);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [debug, setDebug] = useState(false);
  const [pointsOpen, setPointsOpen] = useState(false);
  const [floatingEnd, setFloatingEnd] = useState(false);
  const test = useTestDrive(draft, debug, setError);
  useEffect(() => {
    if (!test.testing || !test.trigger.current) {
      setFloatingEnd(false);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setFloatingEnd(!entry.isIntersecting), {
      rootMargin: '-90px 0px 0px 0px',
    });
    observer.observe(test.trigger.current);
    return () => observer.disconnect();
  }, [test.testing, test.trigger]);
  const imageInput = useRef<HTMLInputElement>(null);
  const jsonInput = useRef<HTMLInputElement>(null);
  const set = (path: string, value: unknown) =>
    setDraft((current) => updated(current, path, value));
  const place = (xM: number, yM: number) =>
    setDraft((current) => {
      if (!tool) return current;
      const next = structuredClone(current);
      const geometry = next.geometry;
      const halfLength = geometry.lengthM / 2;
      if (tool === 'front' || tool === 'rear') {
        const front = tool === 'front';
        const otherX = front
          ? (geometry.rearAxleXM ?? -geometry.wheelbaseM / 2)
          : (geometry.frontAxleXM ?? geometry.wheelbaseM / 2);
        const x = front
          ? clamp(xM, otherX + 0.5, halfLength - 0.1)
          : clamp(xM, -halfLength + 0.1, otherX - 0.5);
        const track = clamp(Math.abs(yM) * 2, 0.3, geometry.widthM);
        if (front) {
          geometry.frontAxleXM = x;
          geometry.frontTrackWidthM = track;
        } else {
          geometry.rearAxleXM = x;
          geometry.rearTrackWidthM = track;
        }
        geometry.wheelbaseM =
          (geometry.frontAxleXM ?? geometry.wheelbaseM / 2) -
          (geometry.rearAxleXM ?? -geometry.wheelbaseM / 2);
      } else if (tool === 'exhaust') {
        const outlets = vehicleExhaustMounts(next);
        if (!outlets.length) outlets.push({ xM: -halfLength, yM: 0 });
        outlets[Math.min(exhaustIndex, outlets.length - 1)] = {
          xM: clamp(xM, -halfLength - 0.25, halfLength + 0.25),
          yM: clamp(yM, -geometry.widthM / 2 - 0.25, geometry.widthM / 2 + 0.25),
        };
        next.exhaust.outlets = outlets;
      } else if (tool === 'headlights' || tool === 'taillights')
        next.lights = {
          ...vehicleLightMounts(next),
          [tool]: {
            xM: clamp(xM, -halfLength, halfLength),
            yM: clamp(Math.abs(yM), 0, geometry.widthM / 2),
          },
        };
      else if (tool === 'door')
        next.machineGuns = {
          ...next.machineGuns,
          xM: clamp(xM, -halfLength + 0.5, halfLength - 0.5),
        };
      else
        next.roofRocket = {
          ...next.roofRocket,
          xM: clamp(xM, -halfLength + 0.1, halfLength - 0.1),
          yM: clamp(yM, -geometry.widthM / 2 + 0.1, geometry.widthM / 2 - 0.1),
        };
      return next;
    });
  const upload = async (file?: File) => {
    if (!file) return;
    try {
      const next = await vehicleImage(file, draft);
      setDraft(next);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Image upload failed.');
    }
    if (imageInput.current) imageInput.current.value = '';
  };
  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      setDraft(parseVehiclePreset(JSON.parse(await file.text())));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Invalid vehicle file.');
    }
    if (jsonInput.current) jsonInput.current.value = '';
  };
  const download = async (kind: 'json' | 'image') => {
    setExporting(true);
    try {
      const validated = parseVehiclePreset(draft);
      const name = vehicleFilename(validated);
      if (kind === 'image') {
        if (!validated.image) throw Error('Add a vehicle image first.');
        const response = await fetch(validated.image.src);
        if (!response.ok) throw Error('Could not download the vehicle image.');
        const blob = await response.blob();
        const extension =
          blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : 'webp';
        downloadFile(`${name}.${extension}`, blob);
      } else {
        const portable = await portablePreset(validated);
        downloadFile(
          `${name}.json`,
          new Blob([JSON.stringify(portable, null, 2)], {
            type: 'application/json',
          }),
        );
      }
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };
  const save = async () => {
    try {
      await onSave(await portablePreset(parseVehiclePreset(draft)));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save vehicle.');
    }
  };
  const numericFields = (group: keyof typeof fields) => (
    <div className="grid grid-cols-2 gap-2">
      {fields[group]
        .filter(({ path }) => {
          if (path.startsWith('roofRocket.') || path.startsWith('rockets.')) return showRockets;
          if (path.startsWith('machineGuns.'))
            return (
              showGuns || (showFlames && ['machineGuns.xM', 'machineGuns.revealM'].includes(path))
            );
          if (path.startsWith('flamethrower.')) return showFlames;
          if (path.startsWith('driveBoost.')) return availableTools.includes('boost');
          return true;
        })
        .map(({ path, label, min, max, step }) => (
          <label key={path} className="grid gap-1.5 text-xs font-medium text-muted-foreground">
            {path === 'machineGuns.xM' && !showGuns ? 'Side tool X · m' : label}
            <Input
              type="number"
              min={min}
              max={max}
              step={step}
              value={
                typeof valueAt(draft, path) === 'number'
                  ? (valueAt(draft, path) as number)
                  : path === 'health'
                    ? 100
                    : path === 'serviceBrakeDecelerationMps2'
                      ? serviceBrakeDeceleration(draft)
                      : ''
              }
              onChange={(event) => {
                if (event.target.value === '') return;
                set(path, clamp(Number(event.target.value), min, max));
              }}
            />
          </label>
        ))}
    </div>
  );
  const setup = useVehicleSetup({
    draft,
    imagePrompt,
    onReplaceImage: () => imageInput.current?.click(),
    onDownloadImage: () => void download('image'),
  });
  const pointLabels: Record<Tool, string> = {
    front: 'Front wheels',
    rear: 'Rear wheels',
    door: 'Side panels',
    roof: 'Rocket hatch',
    headlights: 'Headlights',
    taillights: 'Taillights',
    exhaust: 'Exhaust outlets',
  };
  return (
    <div className="grid gap-8 text-sm">
      <div className="grid min-w-0 gap-6">
        <fieldset
          disabled={test.testing}
          className="m-0 flex min-w-0 flex-wrap items-center justify-between gap-3 border-0 border-b border-solid border-border p-0 pb-4"
          data-jr-ui=""
        >
          {library}
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => jsonInput.current?.click()}>
              <UploadSimpleIcon /> Import JSON
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={exporting}
              onClick={() => void download('json')}
            >
              <DownloadSimpleIcon /> Export JSON
            </Button>
          </div>
        </fieldset>
        <p className="m-0 text-xs text-muted-foreground" role="status">
          {status}
        </p>
        <input
          ref={imageInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => void upload(event.target.files?.[0])}
        />
        <input
          ref={jsonInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => void importJson(event.target.files?.[0])}
        />
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
          <section className="grid min-w-0 gap-5">
            <div ref={test.anchor}>
              {test.testing ? (
                <div
                  className="flex flex-col items-center justify-end gap-2 pb-4 text-center text-muted-foreground"
                  style={{ height: test.previewHeight }}
                  role="status"
                >
                  <p>{test.ready ? 'Your vehicle is on the page.' : 'Starting test drive…'}</p>
                  <p className="text-xs">
                    Drive with WASD or the arrow keys. End the test drive or press Esc to keep
                    editing.
                  </p>
                </div>
              ) : (
                <VehiclePreview
                  preset={draft}
                  point={hoveredTool ?? tool}
                  exhaustIndex={selectedExhaustIndex}
                  onPlace={tool ? place : undefined}
                  availableTools={availableTools}
                  debug={debug}
                  onDebugChange={setDebug}
                />
              )}
            </div>
            <Collapsible
              open={pointsOpen}
              onOpenChange={(open) => {
                setPointsOpen(open);
                setTool(open ? 'front' : null);
                setHoveredTool(null);
              }}
              className="grid gap-3"
              data-jr-ui=""
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  ref={test.trigger}
                  disabled={!draft.image}
                  className={test.testing ? 'bg-red-600 text-white hover:bg-red-700' : ''}
                  onClick={() => (test.testing ? test.stop() : test.start())}
                >
                  {test.testing ? 'End test drive' : 'Start test drive'}
                </Button>
                <CollapsibleTrigger render={<Button variant="outline" disabled={test.testing} />}>
                  <CrosshairIcon /> Place vehicle points
                  <CaretDownIcon className={pointsOpen ? 'rotate-180' : ''} />
                </CollapsibleTrigger>
              </div>
              <p className="m-0 text-xs text-muted-foreground">
                Position wheels, lights, exhaust, and tools on the car.
              </p>
              <CollapsibleContent>
                <fieldset disabled={test.testing} className="m-0 grid min-w-0 gap-3 border-0 p-0">
                  <p className="text-xs text-muted-foreground">
                    Select a part, then click its position on the car. Paired points mirror
                    automatically. Exhaust outlets are placed individually.
                  </p>
                  <div className="flex flex-wrap gap-2" onMouseLeave={() => setHoveredTool(null)}>
                    {(
                      [
                        'front',
                        'rear',
                        'headlights',
                        'taillights',
                        'exhaust',
                        'door',
                        'roof',
                      ] as const
                    )
                      .filter(
                        (name) =>
                          (name !== 'roof' || showRockets) &&
                          (name !== 'door' || showGuns || showFlames),
                      )
                      .map((name) => (
                        <Button
                          key={name}
                          variant={tool === name ? 'secondary' : 'outline'}
                          size="sm"
                          aria-pressed={tool === name}
                          onMouseEnter={() => setHoveredTool(name)}
                          onFocus={() => setHoveredTool(name)}
                          onBlur={() => setHoveredTool(null)}
                          onClick={() => setTool(tool === name ? null : name)}
                        >
                          {pointLabels[name]}
                        </Button>
                      ))}
                  </div>
                  {tool && (
                    <p role="status" className="text-xs text-muted-foreground">
                      Click to place {pointLabels[tool].toLowerCase()}.{' '}
                      <Button
                        variant="link"
                        size="sm"
                        onClick={() => {
                          setPointsOpen(false);
                          setTool(null);
                          setHoveredTool(null);
                        }}
                      >
                        Done
                      </Button>
                    </p>
                  )}
                  <label className="grid gap-1.5 text-xs text-muted-foreground">
                    Exhaust placement
                    <NativeSelect
                      value={draft.exhaust.layout}
                      onChange={(event) => {
                        set('exhaust', { layout: event.target.value });
                        setExhaustIndex(0);
                      }}
                    >
                      <NativeSelectOption value="left">Left</NativeSelectOption>
                      <NativeSelectOption value="right">Right</NativeSelectOption>
                      <NativeSelectOption value="center">Center</NativeSelectOption>
                      <NativeSelectOption value="left-right">Left and right</NativeSelectOption>
                    </NativeSelect>
                  </label>
                  {tool === 'exhaust' && (
                    <div className="grid gap-2">
                      <div className="flex flex-wrap gap-2">
                        {vehicleExhaustMounts(draft).map((_, index) => (
                          <Button
                            key={index}
                            size="sm"
                            variant={selectedExhaustIndex === index ? 'secondary' : 'outline'}
                            aria-pressed={selectedExhaustIndex === index}
                            onClick={() => setExhaustIndex(index)}
                          >
                            Outlet {index + 1}
                          </Button>
                        ))}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={vehicleExhaustMounts(draft).length >= 8}
                          onClick={() => {
                            const outlets = vehicleExhaustMounts(draft);
                            outlets.push({ xM: -draft.geometry.lengthM / 2, yM: 0 });
                            set('exhaust.outlets', outlets);
                            setExhaustIndex(outlets.length - 1);
                          }}
                        >
                          Add outlet
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!vehicleExhaustMounts(draft).length}
                          onClick={() => {
                            const outlets = vehicleExhaustMounts(draft);
                            outlets.splice(Math.min(exhaustIndex, outlets.length - 1), 1);
                            set('exhaust.outlets', outlets);
                            setExhaustIndex(Math.max(0, outlets.length - 1));
                          }}
                        >
                          Remove outlet
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Select an outlet, then click its exact position. Changing the layout resets
                        custom positions.
                      </p>
                    </div>
                  )}
                </fieldset>
              </CollapsibleContent>
            </Collapsible>
            <fieldset disabled={test.testing} className="m-0 min-w-0 border-0 p-0">
              {setup.imageStep}
            </fieldset>
          </section>
          <fieldset
            disabled={test.testing}
            className="m-0 grid min-w-0 gap-5 border-0 p-0"
            data-jr-ui=""
          >
            <div className="grid grid-cols-2 gap-3">
              {(['name', 'make', 'model', 'year'] as const).map((key) => (
                <label
                  key={key}
                  className={`grid gap-1.5 text-xs font-medium text-muted-foreground ${key === 'name' ? 'col-span-2' : ''}`}
                >
                  {key === 'name' ? 'Display name' : key[0].toUpperCase() + key.slice(1)}
                  <Input
                    value={draft[key] ?? ''}
                    onChange={(event) => set(key, event.target.value)}
                  />
                </label>
              ))}
            </div>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Engine sound
              <NativeSelect
                value={draft.sound.engineId}
                onChange={(event) => {
                  const reference = garage.find(
                    (item) => item.sound.engineId === event.target.value,
                  );
                  if (reference)
                    set('sound', { ...structuredClone(reference.sound), horn: draft.sound.horn });
                }}
              >
                {Array.from(
                  new Map([...garage, draft].map((item) => [item.sound.engineId, item])).values(),
                ).map((item) => (
                  <NativeSelectOption key={item.sound.engineId} value={item.sound.engineId}>
                    {item.sound.engineLabel}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">
              Horn
              <NativeSelect
                value={draft.sound.horn.tone}
                onChange={(event) => set('sound.horn.tone', event.target.value)}
              >
                <NativeSelectOption value="disc">Disc</NativeSelectOption>
                <NativeSelectOption value="trumpet">Trumpet</NativeSelectOption>
                <NativeSelectOption value="electronic">Electronic</NativeSelectOption>
              </NativeSelect>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={!!draft.sound.turbo}
                onCheckedChange={(checked) => set('sound.turbo', checked)}
              />{' '}
              Turbo
            </label>
            <section className="grid gap-3" aria-label="Advanced tuning">
              <h2 className="m-0 text-lg font-semibold tracking-tight">Advanced tuning</h2>
              <Tabs defaultValue="handling">
                <TabsList className="w-full">
                  <TabsTrigger value="handling">Handling</TabsTrigger>
                  <TabsTrigger value="power">Power</TabsTrigger>
                  <TabsTrigger value="weapons">Tools</TabsTrigger>
                  <TabsTrigger value="sound">Sound</TabsTrigger>
                </TabsList>
                {Object.keys(fields).map((group) => (
                  <TabsContent key={group} value={group}>
                    {numericFields(group as keyof typeof fields)}
                  </TabsContent>
                ))}
              </Tabs>
            </section>
          </fieldset>
        </div>
        <fieldset
          disabled={test.testing}
          className="m-0 flex min-w-0 flex-wrap items-center gap-2 border-0 border-t border-solid border-border p-0 pt-4"
          data-jr-ui=""
        >
          <span
            role="status"
            className={`min-w-0 basis-full text-xs sm:basis-auto sm:flex-1 ${error ? 'text-destructive' : 'text-muted-foreground'}`}
          >
            {error || 'Saving is optional. Test drive and code use your current edits.'}
          </span>
          {!createNew && (isCustomVehicle(preset.id) || isOverriddenVehicle(preset.id)) && (
            <Button variant="ghost" size="sm" onClick={() => onDelete(preset.id)}>
              {isCustomVehicle(preset.id) ? 'Delete vehicle' : 'Restore original'}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>
            Discard changes
          </Button>
          <Button variant="outline" size="sm" onClick={() => void save()}>
            Save vehicle
          </Button>
        </fieldset>
      </div>
      {setup.useSteps}
      {test.simulation}
      {test.testing && floatingEnd && (
        <div
          className="fixed right-5 top-[calc(var(--site-nav-height)_+_12px)] flex items-center gap-3 rounded-lg border border-border bg-background p-2 shadow-lg"
          style={{ zIndex: overlayZIndex('dialog') }}
          data-jr-ui=""
        >
          <Button className="bg-red-600 text-white hover:bg-red-700" onClick={test.stop}>
            End test drive
          </Button>
        </div>
      )}
    </div>
  );
}
