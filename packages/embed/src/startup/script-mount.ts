import type { MountOptions } from '../contracts';
import { getMountPreset } from '../configuration/presets';
import type JoyRide from '../index';

const selector = 'script[data-jr-mount]';

function containsMountScript(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(selector) || !!element.querySelector(selector);
}

export function parseScriptMountOptions(
  script: Pick<HTMLScriptElement, 'getAttribute' | 'hasAttribute'>,
): MountOptions | null {
  const value = script.getAttribute('data-jr-mount');
  if (value === 'false') return null;
  if (value === null) return null;
  const options = !value || value === 'true' ? {} : JSON.parse(value);
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new TypeError('data-jr-mount must be true or a JSON object');
  const preset = script.getAttribute('data-jr-mount-preset');
  const mounted = preset
    ? getMountPreset(preset, options as MountOptions)
    : (options as MountOptions);
  const theme = script.getAttribute('data-jr-dialog-theme');
  if (theme !== null) {
    if (theme !== 'auto' && theme !== 'light' && theme !== 'dark')
      throw new TypeError('data-jr-dialog-theme must be auto, light, or dark');
    mounted.dialog = { ...mounted.dialog, dialogTheme: theme };
  }
  const accentColor = script.getAttribute('data-jr-accent-color');
  const dialogFontFamily = script.getAttribute('data-jr-dialog-font-family');
  if (accentColor !== null || dialogFontFamily !== null) {
    if (accentColor !== null && !/^#[\da-f]{6}$/i.test(accentColor))
      throw new TypeError('data-jr-accent-color must be six-digit hex');
    if (dialogFontFamily !== null && !dialogFontFamily.trim())
      throw new TypeError('data-jr-dialog-font-family must be a CSS font-family value');
    mounted.dialog = {
      ...mounted.dialog,
      ...(accentColor !== null ? { accentColor } : {}),
      ...(dialogFontFamily !== null ? { dialogFontFamily } : {}),
    };
  }
  for (const [key, attribute] of [
    ['vehicle', 'data-jr-persist-vehicle'],
    ['audio', 'data-jr-persist-audio'],
  ] as const) {
    const value = script.getAttribute(attribute);
    if (value === null) continue;
    if (value !== '' && value !== 'true' && value !== 'false')
      throw new TypeError(`${attribute} must be true or false`);
    mounted.persist = { ...mounted.persist, [key]: value !== 'false' };
  }
  return mounted;
}

export function parseScriptUnmountOptions(script: Pick<HTMLScriptElement, 'getAttribute'>): {
  route: boolean;
  remove: boolean;
} {
  const value = script.getAttribute('data-jr-unmount');
  if (value === null || value === 'false' || value === 'none')
    return { route: false, remove: false };
  if (value === '' || value === 'true') return { route: true, remove: true };
  const modes = value.trim().split(/[\s,]+/);
  if (modes.some((mode) => mode !== 'route' && mode !== 'remove'))
    throw new TypeError('data-jr-unmount accepts route, remove, or both');
  return { route: modes.includes('route'), remove: modes.includes('remove') };
}

/** History API navigation has no native push/replace event, so observe both methods while mounted. */
function watchRouteChange(win: Window, onChange: () => void): () => void {
  const start = win.location.href;
  const history = win.history;
  const pushState = history.pushState;
  const replaceState = history.replaceState;
  let active = true;
  const check = () => {
    if (active && win.location.href !== start) onChange();
  };
  const patchedPushState: History['pushState'] = function (this: History, ...args) {
    pushState.apply(this, args);
    check();
  };
  const patchedReplaceState: History['replaceState'] = function (this: History, ...args) {
    replaceState.apply(this, args);
    check();
  };
  history.pushState = patchedPushState;
  history.replaceState = patchedReplaceState;
  win.addEventListener('popstate', check);
  win.addEventListener('hashchange', check);
  return () => {
    active = false;
    win.removeEventListener('popstate', check);
    win.removeEventListener('hashchange', check);
    if (history.pushState === patchedPushState) history.pushState = pushState;
    if (history.replaceState === patchedReplaceState) history.replaceState = replaceState;
  };
}

/** Keep one declarative mount at a time, including when a SPA reinserts the cached module script. */
export function installDeclarativeMounts(
  api: typeof JoyRide,
  doc: Document = document,
  win: Window = window,
): void {
  const used = new WeakSet<HTMLScriptElement>();
  let current:
    | {
        script: HTMLScriptElement;
        controller: NonNullable<typeof api.active>;
        remove: boolean;
        route: boolean;
        href: string;
      }
    | undefined;
  let observer: MutationObserver | undefined;

  const tryMount = () => {
    if (api.active) return;
    for (const script of doc.querySelectorAll<HTMLScriptElement>(selector)) {
      if (used.has(script) || !script.isConnected) continue;
      try {
        const options = parseScriptMountOptions(script);
        const unmount = parseScriptUnmountOptions(script);
        used.add(script);
        if (!options) continue;
        const controller = api.mount(options);
        current = {
          script,
          controller,
          remove: unmount.remove,
          route: unmount.route,
          href: win.location.href,
        };
        const stopRoute = unmount.route
          ? watchRouteChange(win, () => controller.dispose())
          : () => {};
        controller.on('dispose', () => {
          stopRoute();
          if (current?.controller === controller) current = undefined;
          queueMicrotask(tryMount);
        });
        if ((unmount.route || unmount.remove) && !observer) {
          observer = new MutationObserver((records) => {
            if (current?.route && win.location.href !== current.href) current.controller.dispose();
            if (current?.remove && !current.script.isConnected) current.controller.dispose();
            if (
              !api.active &&
              records.some((record) => [...record.addedNodes].some(containsMountScript))
            )
              tryMount();
          });
          observer.observe(doc.documentElement, { childList: true, subtree: true });
        }
        break;
      } catch (error) {
        used.add(script);
        console.error('Joy Ride could not mount from script attributes', error);
      }
    }
  };

  if (doc.readyState === 'loading')
    doc.addEventListener('DOMContentLoaded', tryMount, { once: true });
  else queueMicrotask(tryMount);
}
