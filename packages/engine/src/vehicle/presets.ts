import porsche997Image from '../assets/vehicles/porsche-911-997-top.webp?no-inline';
import fordMustangImage from '../assets/vehicles/ford-mustang-gt-top.webp?no-inline';
import bmwM4Image from '../assets/vehicles/bmw-m4-top.webp?no-inline';
import jeepWranglerImage from '../assets/vehicles/jeep-wrangler-top.webp?no-inline';
import subaruWrxImage from '../assets/vehicles/subaru-wrx-top.webp?no-inline';
import audiRs3Image from '../assets/vehicles/audi-rs3-top.webp?no-inline';
import lamborghiniHuracanImage from '../assets/vehicles/lamborghini-huracan-evo-top.webp?no-inline';
import supraA80Image from '../assets/vehicles/toyota-supra-a80-top.webp?no-inline';
import rx7FdImage from '../assets/vehicles/mazda-rx7-fd-top.webp?no-inline';
import grCorollaImage from '../assets/vehicles/toyota-gr-corolla-top.webp?no-inline';
import mx5NdImage from '../assets/vehicles/mazda-mx5-nd-top.webp?no-inline';
import ram2500Image from '../assets/vehicles/ram-2500-top.webp?no-inline';
import gtrR35Image from '../assets/vehicles/nissan-gtr-r35-top.webp?no-inline';
import mclaren720sImage from '../assets/vehicles/mclaren-720s-top.webp?no-inline';
import corvetteZ06Image from '../assets/vehicles/chevrolet-corvette-c8-z06-top.webp?no-inline';
import ferrari812Image from '../assets/vehicles/ferrari-812-superfast-top.webp?no-inline';
import type { LightningProfile } from './lightning';

export type VehicleGeometry = {
  /** Layout/physics dimensions; image alpha defines DOM collision when supplied. */
  lengthM: number;
  widthM: number;
  wheelbaseM: number;
  /** Optional independent axle centers, measured from the body center toward the nose. */
  frontAxleXM?: number;
  rearAxleXM?: number;
  trackWidthM: number;
  /** Optional axle-specific widths for sprites whose body tapers. */
  frontTrackWidthM?: number;
  rearTrackWidthM?: number;
  tireLengthM: number;
  tireWidthM: number;
};

/** A square roof hatch in body-local simulation metres; +x points toward the nose. */
export type RoofRocketMount = {
  xM: number;
  yM: number;
  sizeM: number;
  panelColor: string;
};

/** Twin side mounts. Omitted values use the common arcade gun profile. */
export type MachineGunProfile = {
  /** Longitudinal position of each gun in body-local metres. */
  xM?: number;
  /** How far the body-side panel slides outward, exposing the fixed gun. */
  revealM?: number;
  /** Rounds per second from each gun. */
  roundsPerSecond?: number;
  bulletSpeedMps?: number;
  bulletLifetimeSeconds?: number;
};

const machineGunDefaults: Required<MachineGunProfile> = {
  xM: -0.22,
  revealM: 0.36,
  roundsPerSecond: 11,
  bulletSpeedMps: 72,
  bulletLifetimeSeconds: 1.35,
};

export function machineGunProfile(preset: VehiclePreset): Required<MachineGunProfile> {
  const supplied = { ...machineGunDefaults, ...preset.machineGuns };
  const bounded = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  return {
    xM: bounded(
      supplied.xM,
      machineGunDefaults.xM,
      -preset.geometry.lengthM / 2 + 0.5,
      preset.geometry.lengthM / 2 - 0.5,
    ),
    revealM: bounded(supplied.revealM, machineGunDefaults.revealM, 0.12, 0.5),
    roundsPerSecond: bounded(supplied.roundsPerSecond, machineGunDefaults.roundsPerSecond, 2, 20),
    bulletSpeedMps: bounded(supplied.bulletSpeedMps, machineGunDefaults.bulletSpeedMps, 20, 150),
    bulletLifetimeSeconds: bounded(
      supplied.bulletLifetimeSeconds,
      machineGunDefaults.bulletLifetimeSeconds,
      0.25,
      3,
    ),
  };
}

export type FlamethrowerProfile = {
  rangeM?: number;
  ignitionSeconds?: number;
  /** Time for fire to travel between touching destructible pieces or objects. */
  spreadSeconds?: number;
  /** Largest edge-to-edge gap fire can cross between destructible objects. */
  spreadRadiusPx?: number;
  burnSeconds?: number;
  smokePerSecond?: number;
  jetWidthM?: number;
  /** Continuous flame output; scales heat exposure and fluid smoke. */
  flowRate?: number;
};
export const flamethrowerDefaults: Required<FlamethrowerProfile> = {
  rangeM: 6.5,
  ignitionSeconds: 0.45,
  spreadSeconds: 2.2,
  spreadRadiusPx: 24,
  burnSeconds: 4,
  smokePerSecond: 13,
  jetWidthM: 0.5,
  flowRate: 1,
};
export function flamethrowerProfile(preset: VehiclePreset): Required<FlamethrowerProfile> {
  const supplied = { ...flamethrowerDefaults, ...preset.flamethrower };
  const bound = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  return {
    rangeM: bound(supplied.rangeM, flamethrowerDefaults.rangeM, 1, 12),
    ignitionSeconds: bound(supplied.ignitionSeconds, flamethrowerDefaults.ignitionSeconds, 0.1, 10),
    spreadSeconds: bound(supplied.spreadSeconds, flamethrowerDefaults.spreadSeconds, 0.5, 30),
    spreadRadiusPx: bound(supplied.spreadRadiusPx, flamethrowerDefaults.spreadRadiusPx, 0, 96),
    burnSeconds: bound(supplied.burnSeconds, flamethrowerDefaults.burnSeconds, 0.5, 30),
    smokePerSecond: bound(supplied.smokePerSecond, flamethrowerDefaults.smokePerSecond, 0, 50),
    jetWidthM: bound(supplied.jetWidthM, flamethrowerDefaults.jetWidthM, 0.2, 0.9),
    flowRate: bound(supplied.flowRate, flamethrowerDefaults.flowRate, 0.2, 2),
  };
}

export type RocketWeaponProfile = {
  roundsPerSecond?: number;
  launchSpeedMps?: number;
  accelerationMps2?: number;
  maxSpeedMps?: number;
  lifetimeSeconds?: number;
  smokePerSecond?: number;
};
const rocketDefaults: Required<RocketWeaponProfile> = {
  roundsPerSecond: 1.25,
  launchSpeedMps: 18,
  accelerationMps2: 24,
  maxSpeedMps: 44,
  lifetimeSeconds: 3.1,
  smokePerSecond: 22,
};
export function rocketProfile(preset: VehiclePreset): Required<RocketWeaponProfile> {
  const supplied = { ...rocketDefaults, ...preset.rockets };
  const bound = (value: number, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  return {
    roundsPerSecond: bound(supplied.roundsPerSecond, rocketDefaults.roundsPerSecond, 0.25, 5),
    launchSpeedMps: bound(supplied.launchSpeedMps, rocketDefaults.launchSpeedMps, 5, 60),
    accelerationMps2: bound(supplied.accelerationMps2, rocketDefaults.accelerationMps2, 0, 100),
    maxSpeedMps: bound(supplied.maxSpeedMps, rocketDefaults.maxSpeedMps, 10, 100),
    lifetimeSeconds: bound(supplied.lifetimeSeconds, rocketDefaults.lifetimeSeconds, 0.5, 8),
    smokePerSecond: bound(supplied.smokePerSecond, rocketDefaults.smokePerSecond, 0, 60),
  };
}

/** Stylized dual-note horn. Frequencies are inspired by automotive horn pairs, not OEM measurements. */
export type HornProfile = {
  lowHz: number;
  highHz: number;
  tone: 'disc' | 'trumpet' | 'electronic';
  level: number;
};

export type ExhaustLayout = 'left' | 'right' | 'center' | 'left-right';
export const vehicleCategories = [
  'Classics',
  'Sports cars',
  'Trucks & off-road',
  'Supercars',
] as const;
export type VehicleCategory = (typeof vehicleCategories)[number];
/** One lamp in a mirrored pair. Body-local metres: +X nose, +Y left. */
export type VehicleLightMount = { xM: number; yM: number };
export type VehicleLightMounts = { headlights: VehicleLightMount; taillights: VehicleLightMount };

export function vehicleLightMounts(preset: VehiclePreset): VehicleLightMounts {
  return {
    headlights: {
      xM: preset.geometry.lengthM * 0.4,
      yM: preset.geometry.widthM * 0.3,
      ...preset.lights?.headlights,
    },
    taillights: {
      xM: -preset.geometry.lengthM * 0.43,
      yM: preset.geometry.widthM * 0.3,
      ...preset.lights?.taillights,
    },
  };
}

/** Physics values are tuned for the arcade model, not manufacturer specifications. */
export type VehiclePreset = {
  id: string;
  name: string;
  description: string;
  category?: VehicleCategory;
  make?: string;
  model?: string;
  year?: string;
  massKg: number;
  /** Maximum vehicle health. Omitted presets use the shared vehicle default. */
  health?: number;
  /** Arcade static balance. The remainder rests on the rear axle. */
  frontWeightFraction?: number;
  geometry: VehicleGeometry;
  /** Tailpipe positions on the rear edge, viewed with the nose facing right. */
  exhaust: { layout: ExhaustLayout };
  /** Lamp locations shared by sprite bloom, ground spill, smoke lighting, and the point editor. */
  lights?: Partial<VehicleLightMounts>;
  roofRocket: RoofRocketMount;
  machineGuns?: MachineGunProfile;
  flamethrower?: FlamethrowerProfile;
  rockets?: RocketWeaponProfile;
  lightning?: LightningProfile;
  /** Engine_Sim sound and drivetrain profiles. */
  sound: {
    engineId: string;
    vehicleId: string;
    engineLabel: string;
    turbo?: boolean;
    horn: HornProfile;
  };
  /** Canvas fallback when no top-down image is supplied. */
  visual?: { color: string; shape: 'coupe' | 'sedan' | 'suv' | 'supercar' };
  engineForceN: number;
  reversePowerRatio: number;
  /** Arcade top speed while backing up. Defaults to 7 m/s. */
  maxReverseSpeedMps?: number;
  rollingResistance: number;
  /** Arcade deceleration when the driver releases the throttle, in m/s². */
  coastDecelerationMps2: number;
  /** Additional deceleration while the handbrake is held, in m/s². */
  handbrakeDecelerationMps2: number;
  /** Longitudinal service braking, separate from the drift handbrake. */
  serviceBrakeDecelerationMps2?: number;
  lateralResistance: number;
  /** Arcade lateral acceleration budget for fast corners, in m/s². */
  corneringAccelerationMps2: number;
  maxSteerAngleRad: number;
  handbrakeStrength: number;
  /** Steerable handbrake drift shared by every vehicle. */
  drift: {
    entrySpeedMps: number;
    slipAngleRad: number;
  };
  /** Brake-held launch. Hold Shift for a full burnout ramp to arm the fiery launch. */
  launch: {
    minRpm: number;
    /** Extra speed budget spread over the launch assist window. */
    boostMps: number;
    boostedBoostMps: number;
    assistDurationSeconds: number;
    burnoutRampSeconds: number;
    chargedSpinSeconds: number;
    fireLifetimeSeconds: number;
  };
  /** Held Shift boost: speed gain over the configured duration. */
  driveBoost: { gainMps: number; durationSeconds: number };
  /** Optional transparent, top-down image with its nose facing right. */
  image?: {
    src: string;
    /** Normalized visible-content rectangle, so transparent padding is not stretched. */
    crop?: { x: number; y: number; width: number; height: number };
    /** Uniform visual scale for aligning painted fenders with the simulated wheels. */
    scale?: number;
    /** Image-specific wheel reveal scale; omitted images use the standard fender fit. */
    wheelVisualScale?: { length: number; width: number };
    /** Visible body half-width at each axle, sampled from the cutout alpha. */
    wheelEdgeHalfWidthM?: { front: number; rear: number };
  };
};

const defaultServiceBrakeDecelerationMps2 = 12;
export function serviceBrakeDeceleration(preset: VehiclePreset) {
  return preset.serviceBrakeDecelerationMps2 ?? defaultServiceBrakeDecelerationMps2;
}

const originalVehiclePresets = {
  porsche911997: {
    id: 'porsche-911-997',
    name: 'Porsche 911 (997)',
    category: 'Classics',
    description:
      'A quick, responsive rear-engine 911 with a naturally aspirated flat-six sound profile.',
    make: 'Porsche',
    model: '911 (997)',
    year: '2004–2012',
    massKg: 1380,
    frontWeightFraction: 0.4,
    sound: {
      engineId: 'flat6',
      vehicleId: 'sports',
      engineLabel: 'Simulated flat-six · 3.8 L',
      horn: { lowHz: 335, highHz: 400, tone: 'disc', level: 0.88 },
    },
    geometry: {
      lengthM: 4.43,
      widthM: 2.03,
      wheelbaseM: 2.35,
      trackWidthM: 1.68,
      frontTrackWidthM: 1.62,
      rearTrackWidthM: 1.74,
      tireLengthM: 0.67,
      tireWidthM: 0.29,
    },
    exhaust: { layout: 'left-right' },
    lights: { headlights: { xM: 1.728, yM: 0.608 }, taillights: { xM: -1.927, yM: 0.649 } },
    roofRocket: { xM: -0.16, yM: 0, sizeM: 0.76, panelColor: '#a8b0b3' },
    machineGuns: { xM: -0.14 },
    engineForceN: 18500,
    reversePowerRatio: 0.72,
    rollingResistance: 39,
    coastDecelerationMps2: 4.0,
    handbrakeDecelerationMps2: 10.5,
    lateralResistance: 1750,
    corneringAccelerationMps2: 40,
    maxSteerAngleRad: 0.67,
    handbrakeStrength: 0.68,
    drift: { entrySpeedMps: 4.5, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2200,
      boostMps: 0.6,
      boostedBoostMps: 1.8,
      assistDurationSeconds: 0.7,
      burnoutRampSeconds: 1.05,
      chargedSpinSeconds: 1.35,
      fireLifetimeSeconds: 5.3,
    },
    driveBoost: { gainMps: 5.2, durationSeconds: 2.6 },
    image: {
      src: porsche997Image,
      crop: { x: 90 / 1774, y: 74 / 887, width: 1602 / 1774, height: 733 / 887 },
      wheelEdgeHalfWidthM: { front: 0.885, rear: 0.944 },
    },
  },
  fordMustangGt: {
    id: 'ford-mustang-gt-2024',
    name: 'Ford Mustang GT',
    category: 'Sports cars',
    description: 'A burbling V8 muscle car with strong acceleration and a willing rear axle.',
    make: 'Ford',
    model: 'Mustang GT',
    year: '2024',
    massKg: 1730,
    frontWeightFraction: 0.54,
    sound: {
      engineId: 'v8cross',
      vehicleId: 'muscle',
      engineLabel: 'Simulated cross-plane V8 · 5.0 L',
      horn: { lowHz: 330, highHz: 430, tone: 'trumpet', level: 1 },
    },
    visual: { color: '#cc6249', shape: 'coupe' },
    geometry: {
      lengthM: 4.81,
      widthM: 1.92,
      wheelbaseM: 2.72,
      trackWidthM: 1.59,
      tireLengthM: 0.72,
      tireWidthM: 0.3,
    },
    exhaust: { layout: 'left-right' },
    lights: { headlights: { xM: 1.826, yM: 0.576 }, taillights: { xM: -1.998, yM: 0.538 } },
    roofRocket: { xM: -0.1, yM: 0, sizeM: 0.82, panelColor: '#777d80' },
    engineForceN: 19500,
    reversePowerRatio: 0.7,
    rollingResistance: 42,
    coastDecelerationMps2: 3.7,
    handbrakeDecelerationMps2: 9.2,
    lateralResistance: 1580,
    corneringAccelerationMps2: 35,
    maxSteerAngleRad: 0.6,
    handbrakeStrength: 0.72,
    drift: { entrySpeedMps: 4, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2600,
      boostMps: 0.5,
      boostedBoostMps: 1.6,
      assistDurationSeconds: 0.75,
      burnoutRampSeconds: 1.2,
      chargedSpinSeconds: 1.5,
      fireLifetimeSeconds: 5.6,
    },
    driveBoost: { gainMps: 4.3, durationSeconds: 2.8 },
    image: {
      src: fordMustangImage,
      crop: { x: 41 / 1774, y: 64 / 887, width: 1687 / 1774, height: 754 / 887 },
      wheelEdgeHalfWidthM: { front: 0.868, rear: 0.87 },
    },
  },
  bmwM4: {
    id: 'bmw-m4-2024',
    name: 'BMW M4',
    category: 'Sports cars',
    description:
      'A quick turbo straight-six coupe that rotates cleanly and rewards precise countersteer.',
    make: 'BMW',
    model: 'M4',
    year: '2024',
    massKg: 1750,
    frontWeightFraction: 0.52,
    sound: {
      engineId: 'i6',
      vehicleId: 'sports',
      engineLabel: 'Simulated turbo inline-six · 3.0 L',
      turbo: true,
      horn: { lowHz: 345, highHz: 415, tone: 'disc', level: 0.86 },
    },
    visual: { color: '#587d9a', shape: 'coupe' },
    geometry: {
      lengthM: 4.79,
      widthM: 1.89,
      wheelbaseM: 2.86,
      trackWidthM: 1.54,
      tireLengthM: 0.71,
      tireWidthM: 0.29,
    },
    exhaust: { layout: 'left-right' },
    lights: { headlights: { xM: 1.876, yM: 0.661 }, taillights: { xM: -1.941, yM: 0.661 } },
    roofRocket: { xM: -0.12, yM: 0, sizeM: 0.8, panelColor: '#6c7d88' },
    engineForceN: 22500,
    reversePowerRatio: 0.72,
    rollingResistance: 42,
    coastDecelerationMps2: 4.2,
    handbrakeDecelerationMps2: 10,
    lateralResistance: 1900,
    corneringAccelerationMps2: 39,
    maxSteerAngleRad: 0.64,
    handbrakeStrength: 0.65,
    drift: { entrySpeedMps: 4.5, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2300,
      boostMps: 0.7,
      boostedBoostMps: 1.8,
      assistDurationSeconds: 0.7,
      burnoutRampSeconds: 1.1,
      chargedSpinSeconds: 1.35,
      fireLifetimeSeconds: 5.1,
    },
    driveBoost: { gainMps: 4.8, durationSeconds: 2.6 },
    image: {
      src: bmwM4Image,
      crop: { x: 22 / 1774, y: 47 / 887, width: 1731 / 1774, height: 795 / 887 },
      scale: 1.06,
      wheelEdgeHalfWidthM: { front: 0.842, rear: 0.851 },
    },
  },
  jeepWrangler: {
    id: 'jeep-wrangler-2026',
    name: 'Jeep Wrangler',
    category: 'Trucks & off-road',
    description: 'A tall, heavy four-door SUV with deliberate steering and a wide, steady slide.',
    make: 'Jeep',
    model: 'Wrangler',
    year: '2026',
    massKg: 2050,
    frontWeightFraction: 0.53,
    sound: {
      engineId: 'v6',
      vehicleId: 'truck',
      engineLabel: 'Simulated V6 · 3.6 L',
      horn: { lowHz: 300, highHz: 400, tone: 'trumpet', level: 1 },
    },
    visual: { color: '#7d8060', shape: 'suv' },
    geometry: {
      lengthM: 4.78,
      widthM: 1.88,
      wheelbaseM: 3.01,
      trackWidthM: 1.58,
      tireLengthM: 0.76,
      tireWidthM: 0.32,
    },
    exhaust: { layout: 'right' },
    lights: { headlights: { xM: 1.818, yM: 0.645 }, taillights: { xM: -1.947, yM: 0.645 } },
    roofRocket: { xM: 0, yM: 0, sizeM: 0.9, panelColor: '#777a65' },
    engineForceN: 12500,
    reversePowerRatio: 0.73,
    rollingResistance: 58,
    coastDecelerationMps2: 4.8,
    handbrakeDecelerationMps2: 11.5,
    lateralResistance: 1850,
    corneringAccelerationMps2: 28,
    maxSteerAngleRad: 0.53,
    handbrakeStrength: 0.64,
    drift: { entrySpeedMps: 4.2, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2200,
      boostMps: 0,
      boostedBoostMps: 0.8,
      assistDurationSeconds: 0.8,
      burnoutRampSeconds: 1.35,
      chargedSpinSeconds: 1.65,
      fireLifetimeSeconds: 5.8,
    },
    driveBoost: { gainMps: 2.8, durationSeconds: 3 },
    image: {
      src: jeepWranglerImage,
      crop: { x: 52 / 1774, y: 47 / 887, width: 1720 / 1774, height: 786 / 887 },
      scale: 1.04,
      wheelEdgeHalfWidthM: { front: 0.869, rear: 0.874 },
    },
  },
  subaruWrx: {
    id: 'subaru-wrx-2024',
    name: 'Subaru WRX',
    category: 'Sports cars',
    description: 'A compact turbo boxer sedan with brisk turn-in and a playful handbrake slide.',
    make: 'Subaru',
    model: 'WRX',
    year: '2024',
    massKg: 1550,
    frontWeightFraction: 0.54,
    sound: {
      engineId: 'boxer4',
      vehicleId: 'sports',
      engineLabel: 'Simulated turbo flat-four · 2.4 L',
      turbo: true,
      horn: { lowHz: 370, highHz: 450, tone: 'disc', level: 0.88 },
    },
    visual: { color: '#547aaf', shape: 'sedan' },
    geometry: {
      lengthM: 4.67,
      widthM: 1.83,
      wheelbaseM: 2.67,
      trackWidthM: 1.48,
      tireLengthM: 0.69,
      tireWidthM: 0.27,
    },
    exhaust: { layout: 'left-right' },
    lights: { headlights: { xM: 1.665, yM: 0.635 }, taillights: { xM: -1.784, yM: 0.616 } },
    roofRocket: { xM: -0.1, yM: 0, sizeM: 0.78, panelColor: '#60758d' },
    engineForceN: 16600,
    reversePowerRatio: 0.73,
    rollingResistance: 39,
    coastDecelerationMps2: 4,
    handbrakeDecelerationMps2: 10,
    lateralResistance: 1740,
    corneringAccelerationMps2: 38,
    maxSteerAngleRad: 0.65,
    handbrakeStrength: 0.69,
    drift: { entrySpeedMps: 4, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2400,
      boostMps: 0.4,
      boostedBoostMps: 1.3,
      assistDurationSeconds: 0.7,
      burnoutRampSeconds: 1.1,
      chargedSpinSeconds: 1.25,
      fireLifetimeSeconds: 4.8,
    },
    driveBoost: { gainMps: 3.8, durationSeconds: 2.8 },
    image: {
      src: subaruWrxImage,
      crop: { x: 45 / 1774, y: 48 / 887, width: 1684 / 1774, height: 793 / 887 },
      scale: 1.02,
      wheelEdgeHalfWidthM: { front: 0.801, rear: 0.811 },
    },
  },
  audiRs3: {
    id: 'audi-rs3-2024',
    name: 'Audi RS 3',
    category: 'Sports cars',
    description:
      'A sharp five-cylinder sport sedan with punchy acceleration and fast grip recovery.',
    make: 'Audi',
    model: 'RS 3',
    year: '2024',
    massKg: 1580,
    frontWeightFraction: 0.57,
    sound: {
      engineId: 'i5',
      vehicleId: 'sports',
      engineLabel: 'Simulated turbo inline-five · 2.5 L',
      turbo: true,
      horn: { lowHz: 400, highHz: 500, tone: 'disc', level: 0.91 },
    },
    visual: { color: '#5e7275', shape: 'sedan' },
    geometry: {
      lengthM: 4.54,
      widthM: 1.85,
      wheelbaseM: 2.63,
      trackWidthM: 1.52,
      tireLengthM: 0.7,
      tireWidthM: 0.28,
    },
    exhaust: { layout: 'left-right' },
    lights: { headlights: { xM: 1.64, yM: 0.61 }, taillights: { xM: -1.738, yM: 0.61 } },
    roofRocket: { xM: -0.12, yM: 0, sizeM: 0.76, panelColor: '#667377' },
    engineForceN: 21000,
    reversePowerRatio: 0.72,
    rollingResistance: 40,
    coastDecelerationMps2: 4.4,
    handbrakeDecelerationMps2: 10.4,
    lateralResistance: 1950,
    corneringAccelerationMps2: 40,
    maxSteerAngleRad: 0.63,
    handbrakeStrength: 0.66,
    drift: { entrySpeedMps: 4.5, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2200,
      boostMps: 0.6,
      boostedBoostMps: 1.7,
      assistDurationSeconds: 0.7,
      burnoutRampSeconds: 1.05,
      chargedSpinSeconds: 1.35,
      fireLifetimeSeconds: 5.1,
    },
    driveBoost: { gainMps: 4.3, durationSeconds: 2.7 },
    image: {
      src: audiRs3Image,
      crop: { x: 38 / 1774, y: 34 / 887, width: 1699 / 1774, height: 805 / 887 },
      wheelEdgeHalfWidthM: { front: 0.826, rear: 0.83 },
    },
  },
  lamborghiniHuracanEvo: {
    id: 'lamborghini-huracan-evo-2023',
    name: 'Lamborghini Huracán EVO',
    category: 'Supercars',
    description:
      'A low V10 supercar with fierce acceleration, quick response, and a high-revving voice.',
    make: 'Lamborghini',
    model: 'Huracán EVO',
    year: '2023',
    massKg: 1450,
    frontWeightFraction: 0.43,
    sound: {
      engineId: 'v10',
      vehicleId: 'supercar',
      engineLabel: 'Simulated V10 · 5.2 L',
      horn: { lowHz: 405, highHz: 515, tone: 'trumpet', level: 0.92 },
    },
    visual: { color: '#e0a84b', shape: 'supercar' },
    geometry: {
      lengthM: 4.52,
      widthM: 1.93,
      wheelbaseM: 2.62,
      trackWidthM: 1.49,
      frontTrackWidthM: 1.43,
      rearTrackWidthM: 1.54,
      tireLengthM: 0.69,
      tireWidthM: 0.3,
    },
    exhaust: { layout: 'center' },
    lights: { headlights: { xM: 1.567, yM: 0.675 }, taillights: { xM: -1.72, yM: 0.695 } },
    roofRocket: { xM: -0.16, yM: 0, sizeM: 0.7, panelColor: '#b79c57' },
    engineForceN: 26500,
    reversePowerRatio: 0.68,
    rollingResistance: 43,
    coastDecelerationMps2: 4.7,
    handbrakeDecelerationMps2: 11,
    lateralResistance: 2250,
    corneringAccelerationMps2: 44,
    maxSteerAngleRad: 0.63,
    handbrakeStrength: 0.7,
    drift: { entrySpeedMps: 5, slipAngleRad: 0.3 },
    launch: {
      minRpm: 2800,
      boostMps: 0.9,
      boostedBoostMps: 2.1,
      assistDurationSeconds: 0.65,
      burnoutRampSeconds: 0.95,
      chargedSpinSeconds: 1.5,
      fireLifetimeSeconds: 5.6,
    },
    driveBoost: { gainMps: 5.7, durationSeconds: 2.5 },
    image: {
      src: lamborghiniHuracanImage,
      crop: { x: 46 / 1774, y: 13 / 887, width: 1687 / 1774, height: 852 / 887 },
      wheelEdgeHalfWidthM: { front: 0.792, rear: 0.847 },
    },
  },
} as const satisfies Record<string, VehiclePreset>;

export const vehiclePresets = {
  ...originalVehiclePresets,
  toyotaSupraA80: {
    ...originalVehiclePresets.bmwM4,
    id: 'toyota-supra-a80-1993',
    name: 'Toyota Supra A80 Twin Turbo',
    description: '2JZ twin turbos and rear-drive balance.',
    category: 'Classics',
    make: 'Toyota',
    model: 'Supra RZ',
    year: '1993',
    massKg: 1490,
    frontWeightFraction: 0.53,
    exhaust: { layout: 'right' },
    visual: { color: '#bfc3c8', shape: 'coupe' },
    sound: {
      engineId: 'i6tt',
      vehicleId: 'sports',
      engineLabel: 'Simulated 2JZ-GTE inline-six · 3.0 L',
      turbo: true,
      horn: { lowHz: 350, highHz: 430, tone: 'disc', level: 0.9 },
    },
    geometry: {
      lengthM: 4.52,
      widthM: 1.81,
      wheelbaseM: 2.55,
      trackWidthM: 1.52,
      tireLengthM: 0.7,
      tireWidthM: 0.29,
    },
    lights: { headlights: { xM: 1.83, yM: 0.62 }, taillights: { xM: -1.89, yM: 0.64 } },
    engineForceN: 22000,
    image: { src: supraA80Image },
  },
  mazdaRx7Fd: {
    ...originalVehiclePresets.porsche911997,
    id: 'mazda-rx7-fd-1999',
    name: 'Mazda RX-7 FD Type R',
    description: 'A light, sharp twin-turbo rotary coupe.',
    category: 'Classics',
    make: 'Mazda',
    model: 'RX-7 FD Type R',
    year: '1999',
    massKg: 1270,
    frontWeightFraction: 0.5,
    exhaust: { layout: 'right' },
    visual: { color: '#b8202b', shape: 'coupe' },
    sound: {
      engineId: 'rotary2',
      vehicleId: 'sports',
      engineLabel: 'Simulated 13B-REW twin-rotor · 1.3 L',
      turbo: true,
      horn: { lowHz: 360, highHz: 440, tone: 'disc', level: 0.86 },
    },
    geometry: {
      lengthM: 4.29,
      widthM: 1.76,
      wheelbaseM: 2.43,
      trackWidthM: 1.48,
      tireLengthM: 0.67,
      tireWidthM: 0.28,
    },
    lights: { headlights: { xM: 1.74, yM: 0.58 }, taillights: { xM: -1.81, yM: 0.61 } },
    engineForceN: 18800,
    image: { src: rx7FdImage },
  },
  toyotaGrCorolla: {
    ...originalVehiclePresets.subaruWrx,
    id: 'toyota-gr-corolla-2026',
    name: 'Toyota GR Corolla',
    description: 'A turbo three with all-wheel-drive grip.',
    category: 'Sports cars',
    make: 'Toyota',
    model: 'GR Corolla',
    year: '2026',
    massKg: 1475,
    frontWeightFraction: 0.59,
    exhaust: { layout: 'left-right' },
    visual: { color: '#eceeef', shape: 'sedan' },
    sound: {
      engineId: 'i3',
      vehicleId: 'hatch',
      engineLabel: 'Simulated turbo inline-three · 1.6 L',
      turbo: true,
      horn: { lowHz: 375, highHz: 455, tone: 'disc', level: 0.87 },
    },
    geometry: {
      lengthM: 4.41,
      widthM: 1.85,
      wheelbaseM: 2.64,
      trackWidthM: 1.58,
      tireLengthM: 0.67,
      tireWidthM: 0.28,
    },
    lights: { headlights: { xM: 1.75, yM: 0.62 }, taillights: { xM: -1.78, yM: 0.63 } },
    engineForceN: 18700,
    image: { src: grCorollaImage },
  },
  mazdaMx5Nd: {
    ...originalVehiclePresets.porsche911997,
    id: 'mazda-mx5-nd-2019',
    name: 'Mazda MX-5 ND',
    description: 'A light roadster with a free-revving four.',
    category: 'Sports cars',
    make: 'Mazda',
    model: 'MX-5 ND 2.0',
    year: '2019',
    massKg: 1080,
    frontWeightFraction: 0.52,
    exhaust: { layout: 'left' },
    visual: { color: '#b71125', shape: 'coupe' },
    sound: {
      engineId: 'i4',
      vehicleId: 'sports',
      engineLabel: 'Simulated inline-four · 2.0 L',
      horn: { lowHz: 365, highHz: 445, tone: 'disc', level: 0.84 },
    },
    geometry: {
      lengthM: 3.92,
      widthM: 1.74,
      wheelbaseM: 2.31,
      trackWidthM: 1.47,
      tireLengthM: 0.63,
      tireWidthM: 0.26,
    },
    lights: { headlights: { xM: 1.55, yM: 0.57 }, taillights: { xM: -1.58, yM: 0.59 } },
    engineForceN: 15500,
    image: { src: mx5NdImage },
  },
  ram2500: {
    ...originalVehiclePresets.jeepWrangler,
    id: 'ram-2500-cummins-2026',
    name: 'Ram 2500 Cummins',
    description: 'A heavy-duty diesel with huge low-end torque.',
    category: 'Trucks & off-road',
    make: 'Ram',
    model: '2500 Cummins',
    year: '2026',
    massKg: 3400,
    frontWeightFraction: 0.57,
    exhaust: { layout: 'right' },
    visual: { color: '#1e4173', shape: 'suv' },
    sound: {
      engineId: 'i6diesel',
      vehicleId: 'truck',
      engineLabel: 'Simulated turbo diesel inline-six · 6.7 L',
      turbo: true,
      horn: { lowHz: 290, highHz: 370, tone: 'trumpet', level: 1 },
    },
    geometry: {
      lengthM: 6.03,
      widthM: 2.02,
      wheelbaseM: 3.78,
      trackWidthM: 1.69,
      tireLengthM: 0.87,
      tireWidthM: 0.34,
    },
    lights: { headlights: { xM: 2.47, yM: 0.7 }, taillights: { xM: -2.55, yM: 0.73 } },
    engineForceN: 26000,
    rollingResistance: 92,
    corneringAccelerationMps2: 24,
    image: { src: ram2500Image },
  },
  nissanGtrR35: {
    ...originalVehiclePresets.bmwM4,
    id: 'nissan-gtr-r35-2007',
    name: 'Nissan GT-R R35',
    description: 'A twin-turbo V6 with tenacious all-wheel grip.',
    category: 'Sports cars',
    make: 'Nissan',
    model: 'GT-R R35',
    year: '2007',
    massKg: 1740,
    frontWeightFraction: 0.54,
    exhaust: { layout: 'left-right' },
    visual: { color: '#dde0e2', shape: 'coupe' },
    sound: {
      engineId: 'v6tt',
      vehicleId: 'sports',
      engineLabel: 'Simulated VR38 twin-turbo V6 · 3.8 L',
      turbo: true,
      horn: { lowHz: 340, highHz: 420, tone: 'disc', level: 0.9 },
    },
    geometry: {
      lengthM: 4.66,
      widthM: 1.9,
      wheelbaseM: 2.78,
      trackWidthM: 1.6,
      tireLengthM: 0.72,
      tireWidthM: 0.3,
    },
    lights: { headlights: { xM: 1.87, yM: 0.65 }, taillights: { xM: -1.92, yM: 0.66 } },
    engineForceN: 24900,
    image: { src: gtrR35Image },
  },
  mclaren720s: {
    ...originalVehiclePresets.lamborghiniHuracanEvo,
    id: 'mclaren-720s-2017',
    name: 'McLaren 720S',
    description: 'A light mid-engine supercar with a turbo V8.',
    category: 'Supercars',
    make: 'McLaren',
    model: '720S',
    year: '2017',
    massKg: 1419,
    frontWeightFraction: 0.42,
    exhaust: { layout: 'center' },
    visual: { color: '#e9790a', shape: 'supercar' },
    sound: {
      engineId: 'v8tt',
      vehicleId: 'supercar',
      engineLabel: 'Simulated twin-turbo V8 · 4.0 L',
      turbo: true,
      horn: { lowHz: 390, highHz: 480, tone: 'trumpet', level: 0.9 },
    },
    geometry: {
      lengthM: 4.54,
      widthM: 1.93,
      wheelbaseM: 2.67,
      trackWidthM: 1.55,
      tireLengthM: 0.7,
      tireWidthM: 0.3,
    },
    lights: { headlights: { xM: 1.85, yM: 0.62 }, taillights: { xM: -1.91, yM: 0.68 } },
    engineForceN: 26000,
    image: { src: mclaren720sImage },
  },
  chevroletCorvetteC8Z06: {
    ...originalVehiclePresets.lamborghiniHuracanEvo,
    id: 'chevrolet-corvette-c8-z06-2023',
    name: 'Corvette C8 Z06',
    description: 'A wide mid-engine chassis and a flat-plane V8.',
    category: 'Supercars',
    make: 'Chevrolet',
    model: 'Corvette C8 Z06',
    year: '2023',
    massKg: 1665,
    frontWeightFraction: 0.4,
    exhaust: { layout: 'center' },
    visual: { color: '#346db0', shape: 'supercar' },
    sound: {
      engineId: 'v8flat',
      vehicleId: 'supercar',
      engineLabel: 'Simulated LT6 flat-plane V8 · 5.5 L',
      horn: { lowHz: 385, highHz: 475, tone: 'trumpet', level: 0.94 },
    },
    geometry: {
      lengthM: 4.69,
      widthM: 2.03,
      wheelbaseM: 2.72,
      trackWidthM: 1.64,
      tireLengthM: 0.74,
      tireWidthM: 0.32,
    },
    lights: { headlights: { xM: 1.91, yM: 0.7 }, taillights: { xM: -1.95, yM: 0.72 } },
    engineForceN: 29600,
    image: { src: corvetteZ06Image },
  },
  ferrari812Superfast: {
    ...originalVehiclePresets.lamborghiniHuracanEvo,
    id: 'ferrari-812-superfast-2017',
    name: 'Ferrari 812 Superfast',
    description: 'A long-hood V12 grand tourer.',
    category: 'Supercars',
    make: 'Ferrari',
    model: '812 Superfast',
    year: '2017',
    massKg: 1630,
    frontWeightFraction: 0.47,
    exhaust: { layout: 'left-right' },
    visual: { color: '#c70d20', shape: 'supercar' },
    sound: {
      engineId: 'v12',
      vehicleId: 'supercar',
      engineLabel: 'Simulated V12 · 6.5 L',
      horn: { lowHz: 400, highHz: 500, tone: 'trumpet', level: 0.93 },
    },
    geometry: {
      lengthM: 4.66,
      widthM: 1.97,
      wheelbaseM: 2.72,
      trackWidthM: 1.6,
      tireLengthM: 0.73,
      tireWidthM: 0.31,
    },
    lights: { headlights: { xM: 1.89, yM: 0.68 }, taillights: { xM: -1.92, yM: 0.7 } },
    engineForceN: 30500,
    image: { src: ferrari812Image },
  },
} as const satisfies Record<string, VehiclePreset>;

export function minimumTurnRadius(preset: VehiclePreset): number {
  return preset.geometry.wheelbaseM / Math.tan(preset.maxSteerAngleRad);
}
