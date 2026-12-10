import { parseVehiclePreset, vehiclePresets, type VehiclePreset } from '@joy-ride/engine/vehicles';
import type { MountOptions } from '@joy-ride/embed';

export function vehicleFilename(preset: VehiclePreset) {
  return (
    preset.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vehicle'
  );
}

export async function imageDataUri(source: string): Promise<string> {
  if (source.startsWith('data:')) return source;
  const response = await fetch(source);
  if (!response.ok) throw Error('Could not include the vehicle image.');
  const blob = await response.blob();
  if (blob.size > 2_000_000) throw Error('This vehicle image is too large for browser storage.');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error('Could not include the vehicle image.'));
    reader.readAsDataURL(blob);
  });
}

export async function portablePreset(preset: VehiclePreset): Promise<VehiclePreset> {
  return preset.image
    ? { ...preset, image: { ...preset.image, src: await imageDataUri(preset.image.src) } }
    : preset;
}

function differences(value: unknown, base: unknown): unknown {
  if (JSON.stringify(value) === JSON.stringify(base)) return undefined;
  if (
    value &&
    base &&
    typeof value === 'object' &&
    typeof base === 'object' &&
    !Array.isArray(value)
  ) {
    return Object.fromEntries(
      Object.entries(value).flatMap(([key, item]) => {
        const changed = differences(item, (base as Record<string, unknown>)[key]);
        return changed === undefined ? [] : [[key, changed]];
      }),
    );
  }
  return value;
}

export function vehicleImageFilename(preset: VehiclePreset) {
  const source = preset.image?.src ?? '';
  const extension = /^data:image\/png|\.png(?:[?#]|$)/i.test(source)
    ? 'png'
    : /^data:image\/jpe?g|\.jpe?g(?:[?#]|$)/i.test(source)
      ? 'jpg'
      : 'webp';
  return `${vehicleFilename(preset)}.${extension}`;
}

/** Use the public mount format; internal preset IDs are not portable definitions. */
export function vehicleConfiguration(
  input: VehiclePreset,
  imageSrc = input.image?.src,
): MountOptions {
  const preset = parseVehiclePreset(input);
  const { id, ...definition } = preset;
  const builtIns = Object.values(vehiclePresets);
  const base =
    builtIns.find((item) => item.id === id) ??
    builtIns.find((item) => item.sound.engineId === preset.sound.engineId) ??
    vehiclePresets.porsche911997;
  const changed = differences(definition, base) as Partial<Omit<VehiclePreset, 'id'>>;
  return {
    definitions: {
      vehicles: {
        'my-vehicle': {
          base: base.id,
          ...changed,
          name: preset.name,
          ...(preset.image ? { image: { ...(changed.image ?? {}), src: imageSrc! } } : {}),
        },
      },
    },
    player: { vehicle: 'my-vehicle' },
    game: { requireFocus: true },
    persist: { vehicle: false },
  };
}

export function vehicleCode(
  preset: VehiclePreset,
  {
    imageSrc = preset.image?.src,
    format = 'javascript',
  }: { imageSrc?: string; format?: 'javascript' | 'html' } = {},
) {
  const { definitions, ...options } = vehicleConfiguration(preset, imageSrc);
  let definition = JSON.stringify(definitions!.vehicles!['my-vehicle'], null, 2);
  if (imageSrc?.startsWith('./')) {
    definition = definition.replace(
      `"src": ${JSON.stringify(imageSrc)}`,
      `"src": new URL(${JSON.stringify(imageSrc)}, import.meta.url).href`,
    );
  }
  const mountOptions = JSON.stringify(
    { definitions: { vehicles: { 'my-vehicle': '__VEHICLE__' } }, ...options },
    null,
    2,
  ).replace('"__VEHICLE__"', 'vehicle');
  const module =
    format === 'html' ? 'https://unpkg.com/@joy-ride/game@latest/index.js' : '@joy-ride/game';
  return `import { mount } from '${module}';

const vehicle = ${definition};

// Click or Tab to the vehicle to drive. Tab back to the page to stop controlling it.
export const ride = mount(${mountOptions});
`;
}

export function downloadFile(filename: string, contents: Blob) {
  const url = URL.createObjectURL(contents);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
