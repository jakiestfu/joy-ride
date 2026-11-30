import type { StatusEffectDefinition } from '../../vehicle/status-effects';

export type LiquidFamily = 'oil' | 'water' | 'paint' | 'mud';
export type ConceptLiquidKind =
  | 'concept-water'
  | 'concept-oil'
  | 'concept-syrup'
  | 'concept-clay'
  | 'concept-lava'
  | 'concept-acid'
  | 'concept-paint';
export type BuiltinLiquidKind =
  LiquidFamily | 'iridescent-oil' | 'clear-water' | 'wet-clay' | ConceptLiquidKind;
export type CustomLiquidKind = `custom:${string}`;
export type LiquidKind = BuiltinLiquidKind | CustomLiquidKind;
export type LiquidColor = readonly [number, number, number];
export type LiquidColorInput = LiquidColor | `#${string}`;
export type LiquidDefinition = { readonly kind: LiquidKind };
export type LiquidSource = LiquidKind | LiquidDefinition;
export type LiquidPourOptions = {
  at: { x: number; y: number };
  amount?: number;
  color?: LiquidColorInput;
  /** Recreated when the scene is reset or effects are cleared. */
  initial?: boolean;
};
export type LiquidProperties = {
  family: LiquidFamily;
  conductive: boolean;
  burnable: boolean;
  thickness: number;
  /** Tire-driven deformation multiplier, 0–4. Zero leaves the liquid outline undisturbed. */
  deformation: number;
  alpha: number;
  color: LiquidColor;
  effectDistanceM: number;
  treadDistanceM: number;
  minimumGrip: number;
  speedFactor?: number;
  driveForceFactor?: number;
  contactGrip?: number;
  contactSpeedFactor?: number;
  contactDriveForceFactor?: number;
  burnSeconds?: number;
  /** Seconds of fuel at each ignited surface location, independently of contact effects. */
  burnLifetime?: number;
  fireSpreadMps?: number;
};

export function liquidColor(color: LiquidColorInput): LiquidColor {
  if (typeof color === 'string') {
    if (!/^#[\da-f]{6}$/i.test(color))
      throw new RangeError('Use a six-digit hex color or an RGB tuple.');
    return [1, 3, 5].map((start) =>
      parseInt(color.slice(start, start + 2), 16),
    ) as unknown as LiquidColor;
  }
  if (
    !Array.isArray(color) ||
    color.length !== 3 ||
    color.some((n) => !Number.isFinite(n) || n < 0 || n > 255)
  )
    throw new RangeError('RGB channels must be finite numbers from 0 to 255.');
  return [...color] as unknown as LiquidColor;
}
export function liquidKind(source: LiquidSource): LiquidKind {
  const kind = typeof source === 'string' ? source : source.kind;
  if (!Object.hasOwn(liquidConfig, kind)) throw new Error(`Unknown liquid: ${kind}`);
  return kind;
}

/** Material settings for the shared liquid shape and drive-over effects. */
const classicLiquids = {
  oil: {
    family: 'oil',
    conductive: false,
    burnable: true,
    deformation: 1,
    thickness: 0.86,
    alpha: 1,
    color: [5, 8, 9],
    effectDistanceM: 30,
    treadDistanceM: 30,
    minimumGrip: 0.28,
    burnSeconds: 12,
    burnLifetime: 12,
    fireSpreadMps: 3.2,
  },
  water: {
    family: 'water',
    conductive: true,
    burnable: false,
    deformation: 1,
    thickness: 0.14,
    alpha: 0.52,
    color: [116, 172, 196],
    effectDistanceM: 0,
    treadDistanceM: 15,
    minimumGrip: 1,
  },
  paint: {
    family: 'paint',
    conductive: false,
    burnable: false,
    deformation: 1,
    thickness: 0.78,
    // Fresh tracks and the puddle must resolve to the same pigment color.
    alpha: 1,
    color: [205, 49, 57],
    effectDistanceM: 0,
    treadDistanceM: 30,
    minimumGrip: 1,
  },
  mud: {
    family: 'mud',
    conductive: false,
    burnable: false,
    deformation: 1,
    thickness: 0.98,
    alpha: 1,
    color: [104, 72, 45],
    effectDistanceM: 18,
    treadDistanceM: 34,
    minimumGrip: 0.45,
    speedFactor: 0.78,
    driveForceFactor: 0.82,
    contactGrip: 0.52,
    contactSpeedFactor: 0.72,
    contactDriveForceFactor: 0.8,
  },
} as const;

/** Optical controls only: no additional simulation fields or render passes.
 * Film is thin-film color strength; relief shapes reflections; grain adds sediment.
 */
export type LiquidFinish = {
  gloss: number;
  relief: number;
  film: number;
  grain: number;
  fineSpray: number;
};
const plain: LiquidFinish = { gloss: 0, relief: 0, film: 0, grain: 0, fineSpray: 1 };
const builtinLiquidConfig = {
  ...classicLiquids,
  'iridescent-oil': { ...classicLiquids.oil, color: [22, 29, 31] as const },
  'clear-water': { ...classicLiquids.water, color: [115, 173, 187] as const },
  'wet-clay': { ...classicLiquids.mud, color: [133, 91, 59] as const },
  'concept-water': { ...classicLiquids.water, color: [104, 151, 159] as const },
  'concept-oil': { ...classicLiquids.oil, color: [17, 22, 24] as const },
  'concept-syrup': { ...classicLiquids.paint, color: [159, 75, 14] as const },
  'concept-clay': { ...classicLiquids.mud, color: [114, 82, 61] as const },
  'concept-lava': { ...classicLiquids.mud, color: [62, 30, 22] as const },
  'concept-acid': { ...classicLiquids.water, alpha: 0.82, color: [137, 182, 31] as const },
  'concept-paint': { ...classicLiquids.paint },
} as const;
export const liquidConfig = builtinLiquidConfig as typeof builtinLiquidConfig &
  Record<CustomLiquidKind, LiquidProperties>;

export const liquidFinishes: Record<LiquidKind, LiquidFinish> = {
  oil: plain,
  water: plain,
  paint: plain,
  mud: plain,
  'iridescent-oil': { gloss: 0.72, relief: 0.7, film: 0.65, grain: 0, fineSpray: 1 },
  'clear-water': { gloss: 0.85, relief: 0.85, film: 0, grain: 0, fineSpray: 1 },
  'wet-clay': { gloss: 0.28, relief: 0.55, film: 0, grain: 0.7, fineSpray: 1 },
  'concept-water': { ...plain, fineSpray: 1 },
  'concept-oil': { ...plain, fineSpray: 1 },
  'concept-syrup': { ...plain, fineSpray: 1 },
  'concept-clay': { ...plain, fineSpray: 1 },
  'concept-lava': { ...plain, fineSpray: 1 },
  'concept-acid': { ...plain, fineSpray: 1 },
  'concept-paint': { ...plain, fineSpray: 1 },
};
/** Variants retain the original washing, grip, burning and coating behavior. */
export function liquidFamily(kind: LiquidKind): LiquidFamily {
  return liquidConfig[kind].family;
}

/** Solver coefficients in field-cell units, tuned for interactive shallow films.
 * These are effective material parameters, not measured SI constants.
 * The material presets share the same solver, optical model and tire coupling.
 */
export type LiquidConceptMaterial = {
  name: string;
  description: string;
  gravity: number;
  viscosity: number;
  cohesion: number;
  yieldStress: number;
  contactDepth: number;
  wetting: number;
  roughness: number;
  absorption: number;
  iridescence: number;
  sediment: number;
  settleSeconds: number;
  mixing?: boolean;
  surface?: {
    microRelief: number;
    heightNormalScale: number;
    clearcoat: number;
  };
  thermal?: readonly [number, number, number, number];
  /** Optional display-only light and vapor; colors use the same 0–255 range as the liquid. */
  atmosphere?: {
    emission: number;
    emissionColor: LiquidColor;
    pulseSeconds: number;
    vaporOpacity: number;
    /** Maximum rise in simulation pixels, independent of the presentation resolution. */
    vaporRise: number;
    vaporColor: LiquidColor;
    embers?: {
      density: number;
      color: LiquidColor;
      rise: number;
      size: number;
      brightness: number;
    };
  };
};
export const liquidConceptMaterials: Record<ConceptLiquidKind, LiquidConceptMaterial> = {
  'concept-water': {
    name: 'Water',
    description: 'Fast spreading · low viscosity · clear wakes',
    gravity: 1800,
    viscosity: 2.5,
    cohesion: 20,
    yieldStress: 0,
    contactDepth: 0.06,
    wetting: 0.3,
    roughness: 0.07,
    absorption: 0.22,
    iridescence: 0,
    sediment: 0,
    settleSeconds: 12,
  },
  'concept-oil': {
    name: 'Motor oil',
    description: 'Slow sheets · high viscosity · persistent tire coating',
    gravity: 650,
    viscosity: 12,
    cohesion: 16,
    yieldStress: 0,
    contactDepth: 0.16,
    wetting: 4,
    roughness: 0.12,
    absorption: 20,
    iridescence: 0.45,
    sediment: 0,
    settleSeconds: 10,
  },
  'concept-syrup': {
    name: 'Amber syrup',
    description: 'Slow leveling · cohesive flow · persistent coating',
    gravity: 220,
    viscosity: 30,
    cohesion: 25,
    yieldStress: 0.05,
    contactDepth: 0.32,
    wetting: 34,
    roughness: 0.09,
    absorption: 1.7,
    iridescence: 0,
    sediment: 0,
    settleSeconds: 10,
  },
  'concept-clay': {
    name: 'Clay slurry',
    description: 'Yield resistance · persistent furrows · suspended sediment',
    gravity: 120,
    viscosity: 22,
    cohesion: 12,
    yieldStress: 0.8,
    contactDepth: 0.22,
    wetting: 18,
    roughness: 0.58,
    absorption: 5,
    iridescence: 0,
    sediment: 0.6,
    settleSeconds: 8,
  },
  'concept-lava': {
    name: 'Basalt lava',
    description: 'High yield resistance · slow transport · heavy spray',
    gravity: 100,
    viscosity: 38,
    cohesion: 30,
    yieldStress: 1.2,
    contactDepth: 0.35,
    wetting: 35,
    roughness: 0.65,
    absorption: 16,
    iridescence: 0,
    sediment: 0.85,
    settleSeconds: 14,
    thermal: [1, 0.9, 0.05, 0],
    atmosphere: {
      emission: 0.65,
      emissionColor: [255, 112, 18],
      pulseSeconds: 7.5,
      vaporOpacity: 0.56,
      vaporRise: 22,
      vaporColor: [207, 104, 40],
      embers: {
        density: 0.45,
        color: [255, 143, 35],
        rise: 20,
        size: 0.7,
        brightness: 0.85,
      },
    },
  },
  'concept-acid': {
    name: 'Acid',
    description: 'Fast wetting · low viscosity · fine spray',
    gravity: 2100,
    viscosity: 1.2,
    cohesion: 14,
    yieldStress: 0,
    contactDepth: 0.045,
    wetting: 0.1,
    roughness: 0.045,
    absorption: 0.65,
    iridescence: 0.08,
    sediment: 0,
    settleSeconds: 12,
    thermal: [0.08, 0, 0.45, 0.8],
    atmosphere: {
      emission: 0.75,
      emissionColor: [168, 255, 38],
      pulseSeconds: 6.5,
      vaporOpacity: 0.58,
      vaporRise: 18,
      vaporColor: [119, 181, 34],
    },
  },
  'concept-paint': {
    name: 'Paint',
    description: 'Opaque pigment · local color mixing · marbled tire pickup',
    gravity: 420,
    viscosity: 18,
    cohesion: 18,
    yieldStress: 0.1,
    contactDepth: 0.2,
    wetting: 9,
    roughness: 0.18,
    absorption: 24,
    iridescence: 0,
    sediment: 0,
    settleSeconds: 12,
    mixing: true,
    surface: { microRelief: 0, heightNormalScale: 2.4, clearcoat: 1 },
  },
};
export function liquidConceptMaterial(kind: LiquidKind): LiquidConceptMaterial | null {
  if (kind.startsWith('custom:')) return customMaterials.get(kind) ?? null;
  const preset =
    kind === 'paint'
      ? 'concept-paint'
      : kind === 'iridescent-oil'
        ? 'concept-oil'
        : kind === 'clear-water'
          ? 'concept-water'
          : kind === 'wet-clay'
            ? 'concept-clay'
            : kind;
  return preset in liquidConceptMaterials
    ? liquidConceptMaterials[preset as ConceptLiquidKind]
    : null;
}

/** Contact residue is a material property shared by pools, spray and tire stamps.
 * No renderer chooses a tread or splatter shape by liquid name.
 */
export type LiquidResidue = {
  coverage: number;
  breakup: number;
  film: number;
  gloss: number;
  iridescence: number;
  grain: number;
  drain: number;
  pitchM: number;
  spray: number;
  impact: number;
  carryM: number;
  emission: number;
};
const waterResidue: LiquidResidue = {
  coverage: 0.5,
  breakup: 0.32,
  film: 0.08,
  gloss: 0.9,
  iridescence: 0,
  grain: 0,
  drain: 2.3,
  pitchM: 0.12,
  spray: 1.1,
  impact: 0.3,
  carryM: 5,
  emission: 0,
};
export const liquidResidues: Record<LiquidFamily, LiquidResidue> = {
  water: waterResidue,
  oil: {
    coverage: 0.82,
    breakup: 0.18,
    film: 0.78,
    gloss: 0.85,
    iridescence: 0.55,
    grain: 0,
    drain: 1.5,
    pitchM: 0.12,
    spray: 0.8,
    impact: 0.6,
    carryM: 23,
    emission: 0,
  },
  paint: {
    coverage: 0.96,
    breakup: 0.08,
    film: 0.94,
    gloss: 0.38,
    iridescence: 0,
    grain: 0,
    drain: 1.15,
    pitchM: 0.12,
    spray: 0.5,
    impact: 0.8,
    carryM: 26,
    emission: 0,
  },
  mud: {
    coverage: 0.92,
    breakup: 0.36,
    film: 0.66,
    gloss: 0.3,
    iridescence: 0,
    grain: 0.9,
    drain: 1.3,
    pitchM: 0.12,
    spray: 0.45,
    impact: 1,
    carryM: 20,
    emission: 0,
  },
};
export function liquidResidue(kind: LiquidKind): LiquidResidue {
  const base = liquidResidues[liquidFamily(kind)];
  const material = liquidConceptMaterial(kind);
  if (!material) return { ...base, gloss: 0, iridescence: 0, emission: 0 };
  return {
    ...base,
    gloss: 0,
    iridescence: 0,
    grain: material.sediment,
    spray: 1 / (1 + material.viscosity * 0.06),
    impact: Math.min(1, material.cohesion / 30),
    emission: 0,
    carryM: Math.min(28, 4 + material.viscosity * 0.7),
    breakup: Math.min(0.65, 0.16 + material.yieldStress * 0.3),
    drain: 1.2 + 2 / (1 + material.viscosity),
  };
}

const customMaterials = new Map<string, LiquidConceptMaterial | null>();
const customEffects = new Map<string, StatusEffectDefinition>();
export function liquidStatusEffect(kind: LiquidKind): StatusEffectDefinition | undefined {
  return customEffects.get(kind);
}
export type DefineLiquidOptions = {
  base: LiquidKind;
  /** Carry a discharge across connected wet cells. Inherited from the base. */
  conductive?: boolean;
  /** Accept ignition and consume fuel through the shared surface-fire system. */
  burnable?: boolean;
  color?: LiquidColorInput;
  thickness?: number;
  /** Tire pull strength, 0–4; defaults to the base material. */
  deformation?: number;
  opacity?: number;
  /** Seconds each part of a burnable surface burns; inherits the base or defaults to 12. */
  burnLifetime?: number;
  /** Speed of the connected surface's fire front in metres per second. */
  fireSpreadMps?: number;
  /** Refreshed on wheel contact; fades after the wheel leaves the pool. */
  effect?: StatusEffectDefinition;
};
/** Register a material once, before constructing scenes that reference it. */
export function defineLiquid(name: string, options: DefineLiquidOptions): LiquidDefinition {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(name))
    throw new Error('Liquid names use lowercase letters, digits and hyphens.');
  const kind: CustomLiquidKind = `custom:${name}`;
  for (const property of ['conductive', 'burnable'] as const)
    if (options[property] !== undefined && typeof options[property] !== 'boolean')
      throw new TypeError(`Liquid ${property} must be a boolean.`);
  if (Object.hasOwn(liquidConfig, kind)) throw new Error(`Liquid already defined: ${name}`);
  if (!Object.hasOwn(liquidConfig, options.base)) throw new Error('Choose a defined base liquid.');
  for (const value of [options.thickness, options.opacity])
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 1))
      throw new RangeError('Thickness and opacity must be between 0 and 1.');
  if (
    options.deformation !== undefined &&
    (!Number.isFinite(options.deformation) || options.deformation < 0 || options.deformation > 4)
  )
    throw new RangeError('Deformation must be between 0 and 4.');
  const effect = options.effect;
  for (const value of [options.burnLifetime, options.fireSpreadMps])
    if (value !== undefined && (!Number.isFinite(value) || value <= 0))
      throw new RangeError(
        'Liquid burn lifetime and fire spread speed must be positive finite numbers.',
      );
  if (
    effect &&
    (!['seconds', 'distanceM'].includes(effect.lifetime.unit) ||
      !Number.isFinite(effect.lifetime.amount) ||
      effect.lifetime.amount <= 0 ||
      Object.values(effect.modifiers).some(
        (n) => n !== undefined && (!Number.isFinite(n) || n < 0),
      ) ||
      Object.values(effect.additiveModifiers ?? {}).some(
        (n) => n !== undefined && !Number.isFinite(n),
      ))
  )
    throw new RangeError('Invalid liquid status effect.');
  const base: LiquidProperties = liquidConfig[options.base];
  const burnable = options.burnable ?? base.burnable;
  const definition: LiquidProperties = {
    ...base,
    conductive: options.conductive ?? base.conductive,
    burnable,
    color: liquidColor(options.color ?? base.color),
    thickness: options.thickness ?? base.thickness,
    deformation: options.deformation ?? base.deformation,
    alpha: options.opacity ?? base.alpha,
    burnLifetime:
      options.burnLifetime ??
      base.burnLifetime ??
      base.burnSeconds ??
      (burnable ? classicLiquids.oil.burnLifetime : undefined),
    fireSpreadMps:
      options.fireSpreadMps ??
      base.fireSpreadMps ??
      (burnable ? classicLiquids.oil.fireSpreadMps : undefined),
  };
  liquidConfig[kind] = Object.freeze(definition);
  liquidFinishes[kind] = { ...liquidFinishes[options.base] };
  const material = liquidConceptMaterial(options.base);
  const thicknessScale = definition.thickness / Math.max(0.05, base.thickness);
  customMaterials.set(
    kind,
    material
      ? {
          ...material,
          viscosity: material.viscosity * Math.max(0.05, thicknessScale),
          yieldStress: material.yieldStress * thicknessScale,
        }
      : null,
  );
  if (effect)
    customEffects.set(kind, {
      ...effect,
      lifetime: { ...effect.lifetime },
      modifiers: { ...effect.modifiers },
      additiveModifiers: effect.additiveModifiers ? { ...effect.additiveModifiers } : undefined,
    });
  return Object.freeze({ kind });
}

/** Scene catalogs own their private registrations and release them with the scene. */
export function disposeLiquid(kind: LiquidKind) {
  if (!kind.startsWith('custom:')) return;
  delete liquidConfig[kind as CustomLiquidKind];
  delete liquidFinishes[kind];
  customMaterials.delete(kind);
  customEffects.delete(kind);
}
