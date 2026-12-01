import type { ObjectiveSpec } from './contracts';
import { fields, record, string, oneOf, positive, fail, keys } from './validation-values';
import { validateRoute } from './validation';

export function validateObjective(input: unknown, path: string) {
  const value = record(input, path);
  if (Object.hasOwn(value, 'steps')) {
    keys(value, ['steps', 'order', 'progress', 'event'], path);
    const { steps, ...options } = value;
    validateRoute({ ...options, stops: steps }, path);
    return;
  }
  const common = {
    event: string,
    progress: (v: unknown, p: string) => oneOf(v, ['vehicle', 'scene'], p),
  };
  if (value.type === 'score') {
    fields(value, { ...common, type: (v, p) => oneOf(v, ['score'], p), points: positive }, path);
    positive(value.points, `${path}.points`);
    if (value.progress === 'vehicle')
      fail(`${path}.progress`, 'score objectives use the shared scene score');
    return;
  }
  fields(
    value,
    {
      ...common,
      type: (v, p) => oneOf(v, ['collect', 'crush', 'break', 'ignite'], p),
      count: (v, p) => {
        positive(v, p);
        if (!Number.isInteger(v)) fail(p, 'expected a positive whole number');
      },
      targets: (raw, p) => {
        if (!Array.isArray(raw) || !raw.length) fail(p, 'expected at least one object ID');
        const ids = new Set<string>();
        for (const [index, rawId] of (raw as unknown[]).entries()) {
          const id = string(rawId, `${p}.${index}`);
          if (ids.has(id)) fail(p, `duplicate target ${id}`);
          ids.add(id);
        }
        if (typeof value.count === 'number' && value.count > ids.size)
          fail(p, 'count exceeds the number of distinct targets');
      },
    },
    path,
  );
  oneOf(value.type, ['collect', 'crush', 'break', 'ignite'], `${path}.type`);
  positive(value.count, `${path}.count`);
  if (!Number.isInteger(value.count)) fail(`${path}.count`, 'expected a positive whole number');
}
export function validateObjectiveSpec(input: unknown): ObjectiveSpec {
  validateObjective(input, 'objective');
  return structuredClone(input) as ObjectiveSpec;
}
