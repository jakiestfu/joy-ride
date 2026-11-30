/** Registered @property initial values are not applied by stylesheets inside shadow roots.
 * Initialize Tailwind's non-inherited properties locally, in its lowest-priority layer,
 * so borders, transforms and rings work without depending on the embedding page's CSS.
 */
export function shadowCss(css: string) {
  const defaults: string[] = [];
  for (const rule of css.matchAll(/@property\s+(--tw-[\w-]+)\s*\{([^}]+)\}/g)) {
    if (!/inherits:\s*false/.test(rule[2])) continue;
    const initial = rule[2].match(/initial-value:\s*([^;]+)[;}]?/);
    if (initial) defaults.push(`${rule[1]}:${initial[1].trim()};`);
  }
  return `${css}\n@layer properties { :host, *, ::before, ::after, ::backdrop { ${defaults.join('')} } }`;
}
