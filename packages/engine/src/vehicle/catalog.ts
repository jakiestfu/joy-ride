import { vehicleCategories, vehiclePresets, type VehiclePreset } from './presets';

const storageKey = 'joy-ride:vehicles:v1';
const builtIns: VehiclePreset[] = Object.values(vehiclePresets);

function storedVehicles(): VehiclePreset[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(data)
      ? data.flatMap((item) => {
          try {
            return [parseVehiclePreset(item)];
          } catch {
            return [];
          }
        })
      : [];
  } catch {
    return [];
  }
}

/** Full tuning and presentation data for a host-owned vehicle selector. */
export function listVehiclePresets(): VehiclePreset[] {
  const saved = storedVehicles();
  return [
    ...builtIns.map((preset) => saved.find((item) => item.id === preset.id) ?? preset),
    ...saved.filter((preset) => isCustomVehicle(preset.id)),
  ].sort(
    (a, b) =>
      vehicleCategories.indexOf(a.category ?? 'Sports cars') -
      vehicleCategories.indexOf(b.category ?? 'Sports cars'),
  );
}

export function getVehiclePreset(id: string): VehiclePreset | undefined {
  return listVehiclePresets().find((preset) => preset.id === id);
}

export function isCustomVehicle(id: string): boolean {
  return id.startsWith('custom-');
}

export function isOverriddenVehicle(id: string): boolean {
  return (
    builtIns.some((preset) => preset.id === id) &&
    storedVehicles().some((preset) => preset.id === id)
  );
}

export function copyVehiclePreset(preset: VehiclePreset): VehiclePreset {
  const nonce =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return { ...structuredClone(preset), id: `custom-${nonce}`, name: `${preset.name} Custom` };
}

function finite(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

/** Validate disk imports and saved presets before they reach physics or canvas. */
export function parseVehiclePreset(value: unknown): VehiclePreset {
  if (!value || typeof value !== 'object') throw Error('Invalid vehicle file.');
  const car = { ...value } as VehiclePreset;
  const geometry = car.geometry;
  if (
    typeof car.id !== 'string' ||
    !(isCustomVehicle(car.id) || builtIns.some((preset) => preset.id === car.id)) ||
    car.id.length > 100 ||
    typeof car.name !== 'string' ||
    !car.name.trim() ||
    car.name.length > 100 ||
    typeof car.description !== 'string' ||
    (car.category !== undefined && !vehicleCategories.includes(car.category)) ||
    !geometry ||
    !car.roofRocket ||
    !car.sound ||
    !car.sound.horn ||
    !car.exhaust ||
    !car.drift ||
    !car.launch ||
    !car.driveBoost ||
    typeof car.sound.engineId !== 'string' ||
    !car.sound.engineId ||
    typeof car.sound.vehicleId !== 'string' ||
    !car.sound.vehicleId ||
    typeof car.sound.engineLabel !== 'string' ||
    !['left', 'right', 'center', 'left-right'].includes(car.exhaust.layout) ||
    !finite(car.massKg, 50, 10000) ||
    !finite(geometry.lengthM, 1, 15) ||
    !finite(geometry.widthM, 0.5, 6) ||
    !finite(geometry.wheelbaseM, 0.5, geometry.lengthM) ||
    !finite(geometry.trackWidthM, 0.3, geometry.widthM) ||
    !finite(geometry.tireLengthM, 0.1, 2) ||
    !finite(geometry.tireWidthM, 0.05, 1) ||
    !finite(car.engineForceN, 100, 100000) ||
    !finite(car.rollingResistance, 0.1, 10000) ||
    !finite(car.maxSteerAngleRad, 0.05, 1.4) ||
    !finite(car.roofRocket.xM, -geometry.lengthM / 2, geometry.lengthM / 2) ||
    !finite(car.roofRocket.yM, -geometry.widthM / 2, geometry.widthM / 2) ||
    !finite(car.roofRocket.sizeM, 0.1, geometry.widthM) ||
    (car.image &&
      (!/^(data:image\/(?:png|webp|jpeg);base64,|https?:\/\/|\/)/i.test(car.image.src) ||
        car.image.src.length > 3_000_000))
  )
    throw Error('Invalid vehicle geometry or settings.');
  const required = [
    [car.reversePowerRatio, 0.05, 2],
    [car.coastDecelerationMps2, 0, 30],
    [car.handbrakeDecelerationMps2, 0, 30],
    [car.lateralResistance, 1, 10000],
    [car.corneringAccelerationMps2, 1, 100],
    [car.handbrakeStrength, 0, 2],
    [car.drift.entrySpeedMps, 0.2, 30],
    [car.drift.slipAngleRad, 0.05, 1.2],
    [car.launch.minRpm, 0, 12000],
    [car.launch.boostMps, 0, 20],
    [car.launch.boostedBoostMps, 0, 30],
    [car.launch.assistDurationSeconds, 0.05, 10],
    [car.launch.burnoutRampSeconds, 0.1, 10],
    [car.launch.chargedSpinSeconds, 0, 20],
    [car.launch.fireLifetimeSeconds, 0, 30],
    [car.driveBoost.gainMps, 0, 30],
    [car.driveBoost.durationSeconds, 0.05, 10],
    [car.sound.horn.lowHz, 80, 1200],
    [car.sound.horn.highHz, 80, 1600],
    [car.sound.horn.level, 0, 2],
  ] as const;
  if (
    required.some(([number, min, max]) => !finite(number, min, max)) ||
    !['disc', 'trumpet', 'electronic'].includes(car.sound.horn.tone) ||
    (car.frontWeightFraction !== undefined && !finite(car.frontWeightFraction, 0.1, 0.9)) ||
    (car.maxReverseSpeedMps !== undefined && !finite(car.maxReverseSpeedMps, 1, 30)) ||
    (car.health !== undefined && !finite(car.health, 1, 10000)) ||
    (geometry.frontTrackWidthM !== undefined &&
      !finite(geometry.frontTrackWidthM, 0.3, geometry.widthM)) ||
    (geometry.rearTrackWidthM !== undefined &&
      !finite(geometry.rearTrackWidthM, 0.3, geometry.widthM)) ||
    (car.image?.scale !== undefined && !finite(car.image.scale, 0.5, 1.5)) ||
    (car.image?.bodyWidthRatio !== undefined &&
      (!finite(car.image.bodyWidthRatio, 0, 1) || car.image.bodyWidthRatio === 0))
  )
    throw Error('Invalid vehicle tuning.');
  const outlets = car.exhaust.outlets;
  if (
    outlets !== undefined &&
    (!Array.isArray(outlets) ||
      outlets.length > 8 ||
      outlets.some(
        (mount) =>
          !mount ||
          typeof mount !== 'object' ||
          !finite(mount.xM, -geometry.lengthM / 2 - 0.25, geometry.lengthM / 2 + 0.25) ||
          !finite(mount.yM, -geometry.widthM / 2 - 0.25, geometry.widthM / 2 + 0.25),
      ))
  )
    throw Error('Invalid vehicle exhaust points.');
  const crop = car.image?.crop;
  if (car.lightning !== undefined) {
    if (!car.lightning || typeof car.lightning !== 'object' || Array.isArray(car.lightning))
      throw Error('Invalid lightning settings.');
    const bounds: Record<string, readonly [number, number]> = {
      rangeM: [1, 30],
      forwardBias: [0, 4],
      chargeSeconds: [0.1, 10],
      statusSeconds: [0.1, 30],
      speedFactor: [0.1, 1],
      impactRadiusM: [0.1, 10],
      damage: [0, 10000],
      impulse: [0, 4],
    };
    for (const [key, value] of Object.entries(car.lightning)) {
      if (key === 'ignite') {
        if (typeof value !== 'boolean') throw Error('Invalid lightning ignition.');
      } else if (!bounds[key] || !finite(value, ...bounds[key]))
        throw Error('Invalid lightning settings.');
    }
  }
  if (car.lights !== undefined) {
    if (!car.lights || typeof car.lights !== 'object' || Array.isArray(car.lights))
      throw Error('Invalid vehicle light points.');
    for (const name of ['headlights', 'taillights'] as const) {
      const mount = car.lights[name];
      if (
        mount !== undefined &&
        (!mount ||
          !finite(mount.xM, -geometry.lengthM / 2, geometry.lengthM / 2) ||
          !finite(mount.yM, 0, geometry.widthM / 2))
      )
        throw Error('Invalid vehicle light points.');
    }
  }
  if (
    crop &&
    (!finite(crop.x, 0, 1) ||
      !finite(crop.y, 0, 1) ||
      !finite(crop.width, 0.01, 1) ||
      !finite(crop.height, 0.01, 1) ||
      crop.x + crop.width > 1.001 ||
      crop.y + crop.height > 1.001)
  )
    throw Error('Invalid vehicle image crop.');
  if (
    geometry.frontAxleXM !== undefined &&
    !finite(geometry.frontAxleXM, -geometry.lengthM / 2, geometry.lengthM / 2)
  )
    throw Error('Invalid front axle.');
  if (
    geometry.rearAxleXM !== undefined &&
    !finite(geometry.rearAxleXM, -geometry.lengthM / 2, geometry.lengthM / 2)
  )
    throw Error('Invalid rear axle.');
  const inspect = (node: unknown): boolean => {
    if (typeof node === 'number') return Number.isFinite(node);
    if (node === null || typeof node === 'boolean' || typeof node === 'string') return true;
    if (typeof node !== 'object') return false;
    return Object.values(node).every(inspect);
  };
  if (!inspect(car)) throw Error('Invalid vehicle settings.');
  return car;
}

export function saveVehiclePreset(value: VehiclePreset): VehiclePreset {
  const preset = parseVehiclePreset(value);
  if (typeof localStorage === 'undefined') throw Error('Browser storage is unavailable.');
  const next = storedVehicles().filter((item) => item.id !== preset.id);
  next.push(preset);
  localStorage.setItem(storageKey, JSON.stringify(next));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('joy-ride:vehicles-changed'));
  return preset;
}

export function deleteVehiclePreset(id: string): void {
  if (
    !(isCustomVehicle(id) || builtIns.some((preset) => preset.id === id)) ||
    typeof localStorage === 'undefined'
  )
    return;
  localStorage.setItem(
    storageKey,
    JSON.stringify(storedVehicles().filter((item) => item.id !== id)),
  );
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('joy-ride:vehicles-changed'));
}

/** Compact data for menus and pickers. */
export function listVehicleOptions() {
  return listVehiclePresets().map(({ id, name, make, model, year, category, image }) => ({
    id,
    name,
    make,
    model,
    year,
    category: category ?? 'Sports cars',
    image: image?.src,
  }));
}
