import type { LiquidDefinitionOptions } from '@joy-ride/engine/playground';

export const liquidChoices = ['oil', 'water', 'mud', 'paint'] as const;
export type HomeLiquid = (typeof liquidChoices)[number];

/** The live demo and displayed JavaScript share these exact recipes. */
export const homeLiquidDefinitions = {
  'demo-oil': {
    base: 'oil',
    color: '#151919',
    thickness: 0.86,
    burnable: true,
    effect: { lifetime: { unit: 'seconds', amount: 4 }, modifiers: { grip: 0.28 } },
  },
  'demo-water': {
    base: 'water',
    color: '#74acc4',
    thickness: 0.14,
    conductive: true,
    opacity: 0.52,
  },
  'demo-mud': {
    base: 'mud',
    color: '#795538',
    thickness: 0.9,
    effect: { lifetime: { unit: 'seconds', amount: 3 }, modifiers: { grip: 0.65, speed: 0.8 } },
  },
  'demo-paint': { base: 'paint', color: '#e86d9a', thickness: 0.72, deformation: 1.2 },
} satisfies Record<string, LiquidDefinitionOptions>;

export function homeLiquidId(liquid: HomeLiquid): keyof typeof homeLiquidDefinitions {
  return `demo-${liquid}`;
}

export function homeLiquidSlot<T>(
  liquid: HomeLiquid,
  resolve: (id: keyof typeof homeLiquidDefinitions) => T,
) {
  return { 1: { action: 'eject' as const, liquid: resolve(homeLiquidId(liquid)) } };
}

export const liquidDescriptions = {
  oil: 'Burnable. Reduces grip for four seconds.',
  water: 'Thin, translucent, and conductive.',
  mud: 'Thick. Reduces grip and speed for three seconds.',
  paint: 'Any color, with tire pickup and pigment mixing.',
};

export const homeDefinitions = { liquids: homeLiquidDefinitions };
