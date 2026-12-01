import type { HudField } from '../config/contracts';
import {
  fail,
  boolean,
  positive,
  nonnegative,
  unit,
  type RecordValue,
} from '../config/validation-values';
import {
  liquidElementRules,
  breakableRules,
  burnableRules,
  combustibleRules,
  crushableRules,
  triggerRules,
} from '../config/capability-rules';

const camel = (name: string) => name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const attributeRules = new Map<
  string,
  { path: string[]; kind: 'boolean' | 'number' | 'string' | 'root' | 'list' }
>();
const add = (
  name: string,
  path: string[],
  kind: 'boolean' | 'number' | 'string' | 'root' | 'list',
) => attributeRules.set(`data-jr-${name}`, { path, kind });
for (const name of ['solid', 'pushable', 'enabled']) add(name, [name], 'boolean');
for (const name of ['id', 'object']) add(name, [name], 'string');
add('pickup-effect-color', ['pickupEffectColor'], 'string');
for (const name of ['points']) add(name, [name], 'number');
const numericRules = new Set<unknown>([
  positive,
  nonnegative,
  unit,
  liquidElementRules.deformation,
]);
function addOptions(prefix: string, path: string[], rules: Record<string, unknown>) {
  for (const [key, rule] of Object.entries(rules))
    add(
      `${prefix}-${kebab(key)}`,
      [...path, key],
      rule === boolean ? 'boolean' : numericRules.has(rule) ? 'number' : 'string',
    );
}
for (const [name, rules] of Object.entries({
  breakable: breakableRules,
  burnable: burnableRules,
  combustible: combustibleRules,
  crushable: crushableRules,
})) {
  add(name, [name], 'root');
  addOptions(name, [name], rules);
}
add('liquid', ['liquid', 'kind'], 'string');
const { kind: _kind, ...liquidOptions } = liquidElementRules;
addOptions('liquid', ['liquid'], liquidOptions);
add('debris', ['debris'], 'root');
for (const name of ['anchor', 'color']) add(`debris-${name}`, ['debris', name], 'string');
for (const name of ['amount', 'spread', 'seed']) add(`debris-${name}`, ['debris', name], 'number');
add('debris-kinds', ['debris', 'kinds'], 'list');
add('debris-wind-x', ['debris', 'wind', 'x'], 'number');
add('debris-wind-y', ['debris', 'wind', 'y'], 'number');
add('trigger', ['trigger'], 'root');
addOptions('trigger', ['trigger'], triggerRules);
const hudFields: readonly HudField[] = ['fps', 'speed', 'rpm', 'gear', 'health', 'points'];
const hudAttributeNames = ['data-jr-hud', 'data-jr-hud-unit', 'data-jr-hud-precision'];
export const attributeNames: readonly string[] = Object.freeze([
  ...attributeRules.keys(),
  ...hudAttributeNames,
]);
export const playgroundSelector = attributeNames.map((name) => `[${name}]`).join(',');
function parseBoolean(raw: string, path: string): boolean {
  if (raw === '' || raw === 'true') return true;
  if (raw === 'false') return false;
  return fail(path, 'use an empty marker, true, or false');
}
function setAttributePath(output: RecordValue, path: string[], value: unknown, attribute: string) {
  let parent = output;
  for (let index = 0; index < path.length - 1; index++) {
    const key = path[index];
    const old = parent[key];
    if (old === false) fail(attribute, 'options require an enabled capability');
    if (!old || typeof old !== 'object')
      parent[key] = typeof old === 'string' ? { preset: old } : {};
    parent = parent[key] as RecordValue;
  }
  parent[path[path.length - 1]] = value;
}
/** Canonical data-jr authoring only. HUD, route, and internal markers are separate consumers. */
export function parsePlaygroundAttributes(
  element: Pick<Element, 'attributes'>,
): Record<string, unknown> | null {
  const output: RecordValue = {};
  let matched = false;
  const hud: RecordValue = {};
  let disabledHud = false;
  const attributes = Array.from(element.attributes).sort(
    (a, b) => a.name.split('-').length - b.name.split('-').length,
  );
  for (const { name, value: raw } of attributes) {
    if (hudAttributeNames.includes(name)) {
      matched = true;
      if (name === 'data-jr-hud-unit') hud.unit = raw;
      else if (name === 'data-jr-hud-precision') {
        if (!raw.trim() || !Number.isFinite(Number(raw))) fail(name, 'expected a finite number');
        hud.precision = Number(raw);
      } else if (raw === 'false') disabledHud = true;
      else if (hudFields.includes(raw as HudField)) hud.field = raw;
      else fail(name, `expected ${hudFields.join(', ')}, or false`);
      continue;
    }
    if (name.startsWith('data-jr-meta-')) {
      const key = camel(name.slice('data-jr-meta-'.length));
      if (!key || ['__proto__', 'prototype', 'constructor'].includes(key))
        fail(name, 'invalid metadata key');
      output.meta ??= {};
      (output.meta as RecordValue)[key] = raw;
      matched = true;
      continue;
    }
    const descriptor = attributeRules.get(name);
    if (!descriptor) continue;
    matched = true;
    let value: unknown = raw;
    if (descriptor.kind === 'list') value = raw.split(/[\s,]+/).filter(Boolean);
    else if (descriptor.kind === 'boolean') value = parseBoolean(raw, name);
    else if (descriptor.kind === 'number') {
      if (!raw.trim()) fail(name, 'expected a number');
      value = Number(raw);
      if (!Number.isFinite(value)) fail(name, 'expected a finite number');
    } else if (descriptor.kind === 'root')
      value =
        raw === '' || raw === 'true' || raw === 'false'
          ? parseBoolean(raw, name)
          : name === 'data-jr-debris'
            ? { kinds: raw.split(/[\s,]+/).filter(Boolean) }
            : raw;
    setAttributePath(output, descriptor.path, value, name);
  }
  if (disabledHud && Object.keys(hud).length)
    fail('data-jr-hud', 'false cannot be combined with HUD options');
  if (Object.keys(hud).length) output.hud = hud;
  else if (disabledHud) output.hud = false;
  return matched ? output : null;
}
