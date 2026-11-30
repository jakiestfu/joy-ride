import type { PlaygroundConfiguration } from '@joy-ride/game/playground';
import { compactEmbedConfiguration } from '../configuration/compact-configuration';

const embedUrl = 'https://unpkg.com/@joy-ride/joy-ride@latest/embed.js';
const moduleUrl = 'https://unpkg.com/@joy-ride/joy-ride@latest/index.js';

/** Resolve authored assets while generating code, before it runs on another host. */
function transportConfiguration(configuration: PlaygroundConfiguration) {
  const compact = compactEmbedConfiguration(configuration);
  const vehicles = compact.definitions?.vehicles;
  if (!vehicles) return compact;
  const base = typeof document !== 'undefined' ? document.baseURI || embedUrl : embedUrl;
  return {
    ...compact,
    definitions: {
      ...compact.definitions,
      vehicles: Object.fromEntries(
        Object.entries(vehicles).map(([name, vehicle]) => [
          name,
          {
            ...vehicle,
            ...(vehicle.image?.src
              ? { image: { ...vehicle.image, src: new URL(vehicle.image.src, base).href } }
              : {}),
          },
        ]),
      ),
    },
  };
}

/** A self-contained bookmark URL that captures the complete configuration. */
export function bookmarkletUrl(configuration: PlaygroundConfiguration): string {
  const url = JSON.stringify(embedUrl);
  const options = JSON.stringify(transportConfiguration(configuration));
  return (
    `javascript:(()=>{const u=${url},o=${options},d=window.JoyRide;` +
    `if(d){d.active?d.active.dispose():d.mount(o);return}` +
    `const s=document.createElement('script');s.type='module';s.src=u;s.async=true;s.charset='utf-8';` +
    `s.onload=()=>window.JoyRide.mount(o);document.head.append(s)})()`
  );
}

function codeOptions(configuration: PlaygroundConfiguration) {
  return JSON.stringify(transportConfiguration(configuration), null, 2)
    .replace(/</g, '\\u003c')
    .replace(/\n/g, '\n  ');
}

/** A declarative CDN embed that mounts from its own attributes. */
export function fullEmbedCode(configuration: PlaygroundConfiguration): string {
  const options = JSON.stringify(transportConfiguration(configuration))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, '&#39;');
  return `<script type="module" src="${embedUrl}" data-jr-mount='${options}'></script>`;
}

/** Browser-native, on-demand CDN loading for a client-side application or React effect. */
export function asyncEmbedCode(configuration: PlaygroundConfiguration): string {
  return `const joyRideOptions = ${codeOptions(configuration)};
const joyRideUrl = ${JSON.stringify(moduleUrl)};
const { default: JoyRide } = await import(
  /* @vite-ignore */ /* webpackIgnore: true */ joyRideUrl
);
const ride = JoyRide.mount(joyRideOptions);
// Call ride.dispose() when the host view is removed.`;
}

/** A bundled client-side entry point, when the host installs the npm package. */
export function npmEmbedCode(configuration: PlaygroundConfiguration): string {
  return `import JoyRide from '@joy-ride/joy-ride';

const joyRideOptions = ${codeOptions(configuration)};
const ride = JoyRide.mount(joyRideOptions);
// Call ride.dispose() when the host view is removed.`;
}
