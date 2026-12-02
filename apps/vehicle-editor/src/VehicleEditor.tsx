import { useEffect, useRef, useState } from 'react';
import { DownloadSimpleIcon, UploadSimpleIcon } from '@phosphor-icons/react';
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
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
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

async function portablePreset(preset: VehiclePreset): Promise<VehiclePreset> {
  if (!preset.image || preset.image.src.startsWith('data:')) return preset;
  const response = await fetch(preset.image.src);
  if (!response.ok) throw Error('Could not include the vehicle image in the JSON file.');
  const blob = await response.blob();
  if (blob.size > 2_000_000) throw Error('This vehicle image is too large for browser storage.');
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('Could not include the vehicle image.'));
    reader.readAsDataURL(blob);
  });
  return updated(preset, 'image.src', src);
}

export function VehicleEditor({
  preset,
  createNew = false,
  garage,
  onSave,
  onDelete,
  onClose,
  availableTools = vehicleTools.map((tool) => tool.id),
}: {
  preset: VehiclePreset;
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
  const download = async () => {
    try {
      const portable = await portablePreset(parseVehiclePreset(draft));
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(portable, null, 2)], { type: 'application/json' }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = `${draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'vehicle'}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Export failed.');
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
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid items-start gap-4 p-4 md:grid-cols-[minmax(0,1.35fr)_minmax(230px,.8fr)]">
          <section className="grid min-w-0 gap-4">
            <VehiclePreview
              preset={draft}
              point={hoveredTool ?? tool}
              exhaustIndex={selectedExhaustIndex}
              onPlace={tool ? place : undefined}
              availableTools={availableTools}
            />
            <Accordion
              onValueChange={(value) => {
                if (!value.includes('points')) {
                  setTool(null);
                  setHoveredTool(null);
                }
              }}
            >
              <AccordionItem value="points">
                <AccordionTrigger>Place vehicle points</AccordionTrigger>
                <AccordionContent className="grid gap-3">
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
                </AccordionContent>
              </AccordionItem>
            </Accordion>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => imageInput.current?.click()}>
                <UploadSimpleIcon /> Replace image
              </Button>
              <Button size="sm" variant="ghost" onClick={() => jsonInput.current?.click()}>
                Import JSON
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void download()}>
                <DownloadSimpleIcon /> Export JSON
              </Button>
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
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Top-down image, nose facing right. Body size comes from the cutout.
            </p>
          </section>
          <section className="grid min-w-0 gap-5">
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
            <Collapsible className="grid gap-3">
              <CollapsibleTrigger
                render={<Button variant="ghost" className="justify-between px-0" />}
              >
                Advanced tuning <span aria-hidden="true">⌄</span>
              </CollapsibleTrigger>
              <CollapsibleContent>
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
              </CollapsibleContent>
            </Collapsible>
          </section>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-4">
        <span role="status" className="min-w-0 flex-1 text-xs text-destructive">
          {error}
        </span>
        {!createNew && (isCustomVehicle(preset.id) || isOverriddenVehicle(preset.id)) && (
          <Button variant="ghost" size="sm" onClick={() => onDelete(preset.id)}>
            {isCustomVehicle(preset.id) ? 'Delete vehicle' : 'Restore original'}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => void save()}>
          Save vehicle
        </Button>
      </div>
    </div>
  );
}
