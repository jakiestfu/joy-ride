import { readOnly } from '../state/read-only';

export const dialogTabs = [
  'vehicle',
  'objects',
  'weapons',
  'controls',
  'settings',
  'embed',
  'documentation',
] as const;
export type DialogTab = (typeof dialogTabs)[number];
export const vehicleHintPlacements = ['bottom', 'top', 'left', 'right'] as const;
export const vehicleHintDismissModes = ['move', 'click'] as const;
export type VehicleHintOptions = {
  showAfter?: number;
  placement?: (typeof vehicleHintPlacements)[number];
  text?: string;
  dismiss?: (typeof vehicleHintDismissModes)[number];
};
export const defaultVehicleHint: Required<VehicleHintOptions> = Object.freeze({
  showAfter: 1000,
  placement: 'bottom',
  text: '↑  ←  ↓  →',
  dismiss: 'move',
});
export const defaultFocusHint: Required<VehicleHintOptions> = Object.freeze({
  ...defaultVehicleHint,
  showAfter: 0,
  text: 'Click or Tab to the vehicle to drive',
  dismiss: 'click',
});
export type OptionCategory = keyof typeof optionDefinitions;
export const optionGroups = ['game', 'dialog'] as const;
type Storage = 'field' | 'lighting';
export type OptionGroup = (typeof optionGroups)[number];
type OptionControl = 'toggle' | 'select' | 'number' | 'text' | 'color' | 'tabs' | 'hint';
type Metadata = {
  readonly label: string;
  readonly help?: string;
  /** Short explanation for the generated reference and annotated example. */
  readonly description?: string;
  /** False limits this control to the embed configuration editor. */
  readonly visitor?: boolean;
};
type Definition<T, G extends Storage> = Metadata & {
  readonly storage: G;
  readonly default: T;
  readonly control: OptionControl;
  readonly choices?: readonly string[];
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly valid: (value: unknown) => boolean;
};
function toggle<G extends Storage>(
  storage: G,
  value: boolean,
  metadata: Metadata,
): Definition<boolean, G> {
  return {
    storage,
    default: value,
    control: 'toggle',
    valid: (v) => typeof v === 'boolean',
    ...metadata,
  };
}
function select<G extends Storage, const C extends readonly string[]>(
  storage: G,
  value: C[number],
  choices: C,
  metadata: Metadata,
): Definition<C[number], G> {
  return {
    storage,
    default: value,
    choices,
    control: 'select',
    valid: (v) => typeof v === 'string' && choices.includes(v),
    ...metadata,
  };
}
function number<G extends Storage>(
  storage: G,
  value: number,
  min: number,
  max: number,
  step: number,
  metadata: Metadata,
): Definition<number, G> {
  return {
    storage,
    default: value,
    min,
    max,
    step,
    control: 'number',
    valid: (v) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max,
    ...metadata,
  };
}
function text<G extends Storage>(
  storage: G,
  value: string,
  metadata: Metadata,
  color = false,
): Definition<string, G> {
  return {
    storage,
    default: value,
    control: color ? 'color' : 'text',
    valid: (v) => typeof v === 'string' && (color ? /^#[\da-f]{6}$/i.test(v) : !!v.trim()),
    ...metadata,
  };
}
function optionalText<G extends Storage>(
  storage: G,
  metadata: Metadata,
  color = false,
): Definition<string | undefined, G> {
  return {
    ...text(storage, '', metadata, color),
    default: undefined,
    valid: (v) =>
      v === undefined || (typeof v === 'string' && (color ? /^#[\da-f]{6}$/i.test(v) : !!v.trim())),
  };
}
function multiple<G extends Storage, const C extends readonly string[]>(
  storage: G,
  values: C,
  control: 'tabs',
  metadata: Metadata,
): Definition<readonly C[number][], G> {
  return {
    storage,
    default: values,
    choices: values,
    control,
    valid: (v) =>
      Array.isArray(v) && v.every((item) => typeof item === 'string' && values.includes(item)),
    ...metadata,
  };
}
function validHint(value: unknown) {
  if (value === false) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const hint = value as VehicleHintOptions;
  return (
    Object.keys(hint).every((key) => ['showAfter', 'placement', 'text', 'dismiss'].includes(key)) &&
    (hint.showAfter === undefined ||
      (typeof hint.showAfter === 'number' &&
        Number.isFinite(hint.showAfter) &&
        hint.showAfter >= 0)) &&
    (hint.placement === undefined || vehicleHintPlacements.includes(hint.placement)) &&
    (hint.text === undefined || typeof hint.text === 'string') &&
    (hint.dismiss === undefined || vehicleHintDismissModes.includes(hint.dismiss))
  );
}

/** The single definition of shared settings: values, defaults, validation and editor metadata. */
export const optionDefinitions = {
  game: {
    masterVolume: number('field', 1, 0, 1, 0.05, {
      label: 'Volume',
      description: 'Set the master audio volume.',
    }),
    idleSound: toggle('field', true, {
      label: 'Idle sound',
      description: 'Play engine audio while the vehicle is idle.',
    }),
    quality: select('field', 'high', ['high', 'medium', 'low'], {
      label: 'Quality',
      description: 'Choose the rendering quality for smoke, fire, and liquids.',
    }),
    tireSmoke: toggle('field', true, {
      label: 'Tire smoke',
      description: 'Show smoke from the tires.',
    }),
    vehicleShadows: toggle('field', true, {
      label: 'Vehicle shadows',
      description: 'Draw shadows beneath vehicles.',
    }),
    sparks: toggle('field', true, {
      label: 'Collision sparks',
      description: 'Show sparks when vehicles collide.',
    }),
    deform: toggle('field', true, {
      label: 'Vehicle deformation',
      help: 'Visual body deformation from collisions.',
    }),
    screenShake: toggle('field', true, {
      label: 'Screen shake',
      description: 'Shake the view during impacts and tool effects.',
    }),
    surfaceTone: select('field', 'auto', ['auto', 'light', 'dark'], {
      label: 'Surface contrast',
      description: 'Adapt tire marks to light or dark page backgrounds.',
    }),
    debug: toggle('field', false, {
      label: 'Diagnostics',
      description: 'Show renderer diagnostics.',
    }),
    showHealthBars: toggle('field', true, {
      label: 'Health bars',
      description: 'Show vehicle health bars.',
    }),
    showVehicleMarkers: toggle('field', true, {
      label: 'Offscreen vehicle pointers',
      description: 'Point toward vehicles outside the view.',
    }),
    underglow: optionalText(
      'lighting',
      {
        label: 'Underglow',
        description: 'Set a six-digit hex glow color, or leave unset to disable it.',
      },
      true,
    ),
    underglowOpacity: number('lighting', 0.6, 0, 1, 0.05, {
      label: 'Glow opacity',
      description: 'Set the strength of the underglow.',
    }),
    headlights: toggle('lighting', true, {
      label: 'Headlights',
      description: 'Enable the front lights.',
    }),
    taillights: toggle('lighting', true, {
      label: 'Taillights',
      description: 'Enable the rear lights.',
    }),
    brakeLights: toggle('lighting', true, {
      label: 'Brake lights',
      description: 'Brighten the rear lights while braking.',
    }),
    vehicleDestructible: toggle('field', true, {
      label: 'Vehicle damage',
      description: 'Allow vehicles to take damage.',
    }),
    toolsEnabled: toggle('field', true, {
      label: 'Tools',
      description: 'Enable or disable vehicle tools. Boost stays available.',
    }),
    viewportWalls: toggle('field', true, {
      label: 'Viewport walls',
      help: 'Keep vehicles inside the visible screen.',
    }),
    autoPaint: toggle('field', false, {
      label: 'Automatic paint',
      help: 'Turn small colored page elements into paint.',
    }),
    showToolbar: toggle('field', true, {
      label: 'Vehicle hover toolbar',
      description: 'Show quick controls when hovering over the vehicle.',
      visitor: false,
    }),
    requireFocus: {
      storage: 'field',
      default: false as boolean | VehicleHintOptions,
      control: 'hint',
      label: 'Require focus',
      description:
        'Drive only while focused; Escape and C remain available outside the vehicle. Use true without a hint, or a hint object for guidance.',
      visitor: false,
      valid: (value) => typeof value === 'boolean' || validHint(value),
    } satisfies Definition<boolean | VehicleHintOptions, 'field'>,
    autoFocus: toggle('field', false, {
      label: 'Autofocus',
      description:
        'Focus the driving area once on mount without scrolling. Later updates do not reclaim focus.',
      visitor: false,
    }),
    hint: {
      storage: 'field',
      default: false as false | VehicleHintOptions,
      control: 'hint',
      label: 'Vehicle hint',
      description: 'Show a hint after arrival, or false to keep it hidden.',
      visitor: false,
      valid: validHint,
    } satisfies Definition<false | VehicleHintOptions, 'field'>,
  },
  dialog: {
    showTouchControls: toggle('field', true, {
      label: 'Touch controls',
      description: 'Show the driving controls on touch devices.',
      visitor: false,
    }),
    dialogTheme: select('field', 'auto', ['auto', 'light', 'dark'], {
      label: 'Theme',
      description: 'Match the page theme or choose light or dark.',
      visitor: false,
    }),
    showGameSettings: toggle('field', true, {
      label: 'Show game settings',
      help: 'Show the settings tab. Vehicle switching, driving, and reset stay available when off.',
      visitor: false,
    }),
    vehicleTabs: multiple('field', dialogTabs, 'tabs', {
      label: 'Visible tabs',
      description: 'Choose which tabs appear in the vehicle dialog.',
      visitor: false,
    }),
    showLogo: toggle('field', true, {
      label: 'Joy Ride logo',
      description: 'Show the Joy Ride logo in the dialog.',
      visitor: false,
    }),
    showGithub: toggle('field', true, {
      label: 'GitHub link',
      description: 'Show the GitHub link in the dialog.',
      visitor: false,
    }),
    accentColor: optionalText(
      'field',
      {
        label: 'Accent color',
        description: 'Set the dialog accent using six-digit hex.',
        visitor: false,
      },
      true,
    ),
    dialogFontFamily: optionalText('field', {
      label: 'Dialog font',
      description: 'Set a CSS font family; inherit uses the page font.',
      visitor: false,
    }),
    showVehicleNames: toggle('field', true, {
      label: 'Vehicle names',
      description: 'Show vehicle names in the dialog.',
      visitor: false,
    }),
  },
} as const;

type Definitions = typeof optionDefinitions.game & typeof optionDefinitions.dialog;
type CoreOptionKey = keyof Definitions;
type Value<K extends CoreOptionKey> = Definitions[K]['default'];
type OptionalKey = { [K in CoreOptionKey]: undefined extends Value<K> ? K : never }[CoreOptionKey];
type LightingKey = {
  [K in CoreOptionKey]: Definitions[K]['storage'] extends 'lighting' ? K : never;
}[CoreOptionKey];
type Values<K extends CoreOptionKey> = { [P in Exclude<K, OptionalKey>]: Value<P> } & {
  [P in Extract<K, OptionalKey>]?: Value<P>;
};
export type RuntimeOptions = {
  [G in OptionGroup]: Values<keyof (typeof optionDefinitions)[G] & CoreOptionKey>;
};
export type RuntimeOptionsPatch = { [G in OptionGroup]?: Partial<RuntimeOptions[G]> };
/** Flat engine/component view, derived from the same catalog as portable settings. */
export type DriveSettings = Values<Exclude<CoreOptionKey, LightingKey>> & {
  lighting?: Values<LightingKey>;
};
export type CoreOptionsPatch = Omit<Partial<DriveSettings>, 'lighting'> & {
  lighting?: Partial<NonNullable<DriveSettings['lighting']>>;
};
export type OptionEntry = Definition<unknown, Storage> & {
  readonly key: CoreOptionKey;
  readonly category: OptionCategory;
};
export const coreOptionEntries: readonly OptionEntry[] = Object.entries(optionDefinitions).flatMap(
  ([category, entries]) =>
    Object.entries(entries).map(([key, entry]) => ({
      ...entry,
      key: key as CoreOptionKey,
      category: category as OptionCategory,
    })),
);

export const optionDefaults = readOnly(
  Object.fromEntries(
    optionGroups.map((group) => [
      group,
      Object.fromEntries(
        coreOptionEntries
          .filter((entry) => entry.category === group)
          .map((entry) => [entry.key, structuredClone(entry.default)]),
      ),
    ]),
  ) as RuntimeOptions,
);

readOnly(optionDefinitions);
readOnly(coreOptionEntries);
