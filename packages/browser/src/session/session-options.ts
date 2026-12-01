import { resolveCoreOptions } from '@joy-ride/engine/playground';
import type { BrowserSessionOptions, BrowserSessionUpdate } from '../contracts';
import {
  sessionMountFields,
  sessionOptionDefaults,
  sessionOptionPolicy,
} from './session-option-policy';

export function normalizeSessionOptions(input: BrowserSessionOptions) {
  for (const key of Object.keys(input))
    if (!Object.hasOwn(sessionOptionPolicy, key))
      throw new TypeError(`Unknown browser session option: ${key}`);
  const authored = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as BrowserSessionOptions;
  const core = resolveCoreOptions(authored);
  const options = {
    ...sessionOptionDefaults,
    ...authored,
    ...core,
    initialAngle:
      input.initialAngle ?? ((input.overlay ?? sessionOptionDefaults.overlay) ? -Math.PI / 2 : 0),
  };
  return options;
}

export function resolveSessionUpdate(
  authored: BrowserSessionOptions,
  previous: ReturnType<typeof normalizeSessionOptions>,
  patch: BrowserSessionUpdate,
) {
  const nextAuthored = { ...authored, ...patch };
  const options = normalizeSessionOptions(nextAuthored);
  for (const field of sessionMountFields) {
    if (options[field] !== previous[field])
      throw new TypeError(
        `Browser session option ${field} is fixed at mount; create a new session to change it`,
      );
  }
  return { authored: nextAuthored, options };
}
