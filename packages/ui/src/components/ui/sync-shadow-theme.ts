import { optionDefaults, type RuntimeOptions } from '@joy-ride/engine/playground';
export { shadowCss } from './shadow-css';

function preferredDialogTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light';
  const root = document.documentElement;
  const explicit = root.dataset.jrTheme ?? root.dataset.theme;
  if (explicit === 'light' || explicit === 'dark') return explicit;
  if (root.classList.contains('dark')) return 'dark';
  if (root.classList.contains('light')) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Keep isolated controls in step with the demo or an embedding page's theme. */
export type DialogThemeMode = RuntimeOptions['dialog']['dialogTheme'];
export function syncShadowTheme(host: HTMLElement, mode: DialogThemeMode = optionDefaults.dialog.dialogTheme) {
  if (mode !== 'auto') {
    host.classList.toggle('dark', mode === 'dark');
    return () => {};
  }
  const update = () => host.classList.toggle('dark', preferredDialogTheme() === 'dark');
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  update();
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-jr-theme', 'data-theme'],
  });
  media.addEventListener('change', update);
  return () => {
    observer.disconnect();
    media.removeEventListener('change', update);
  };
}
