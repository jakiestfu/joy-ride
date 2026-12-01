import type { OptionEntry, OptionCategory } from '../packages/engine/src/options/catalog.ts';
import { format, resolveConfig } from 'prettier';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const optionAnchor = (entry: OptionEntry) =>
  `jr-doc-option-${entry.category}-${entry.key.toLowerCase()}`;
const description = (entry: OptionEntry) => entry.description ?? entry.help ?? `${entry.label}.`;

/** Copyable defaults and reference rows come from the runtime's shared catalog. */
export function optionReference(entries: readonly OptionEntry[]) {
  const headings: Record<OptionCategory, string> = {
    game: 'Game settings',
    dialog: 'Dialog settings',
  };
  const categories = [...new Set(entries.map((entry) => entry.category))];
  const code = [
    'JoyRide.mount({',
    ...categories.flatMap((category) => [
      `  // ${headings[category] ?? category}.`,
      `  ${category}: {`,
      ...entries
        .filter((entry) => entry.category === category)
        .flatMap((entry) => [
          `    // ${description(entry)}`,
          `    ${entry.key}: ${entry.default === undefined ? 'undefined' : JSON.stringify(entry.default)},`,
          '',
        ]),
      '  },',
      '',
    ]),
    '});',
  ].join('\n');
  const tables = categories
    .map((category) => {
      const rows = entries
        .filter((entry) => entry.category === category)
        .map((entry) => {
          const value =
            entry.control === 'tabs'
              ? 'All tabs'
              : entry.default === undefined
                ? 'Unset'
                : `\`${JSON.stringify(entry.default)}\``;
          const choices =
            entry.control === 'select'
              ? ` ${entry.choices!.map((value) => `\`${value}\``).join(', ')}.`
              : '';
          const bounds = entry.control === 'number' ? ` ${entry.min}–${entry.max}.` : '';
          return `| [\`${entry.category}.${entry.key}\`](#${optionAnchor(entry)}) | ${value} | ${description(entry)}${choices}${bounds} |`;
        });
      return `### ${headings[category] ?? category}\n\n| Option | Default | Meaning |\n| --- | --- | --- |\n${rows.join('\n')}`;
    })
    .join('\n\n');
  return `### All options\n\nEvery shared setting is shown below with its default. Omit settings you do not need. Click a property name to jump to its reference. \`undefined\` leaves optional styling unset; \`hint: false\` keeps the hint off.\n\n\`\`\`js\n${code}\n\`\`\`\n\n${tables}`;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { coreOptionEntries } = await import('../packages/engine/src/options/catalog.ts');
  const path = new URL('../packages/ui/src/documentation/api.md', import.meta.url);
  const source = await readFile(path, 'utf8');
  const generated = `<!-- options:start -->\n${optionReference(coreOptionEntries)}\n<!-- options:end -->`;
  if (!source.includes('<!-- options:start -->'))
    throw new Error('Missing option reference markers');
  const replaced = source.replace(/<!-- options:start -->[\s\S]*?<!-- options:end -->/, generated);
  const output = await format(replaced, {
    ...(await resolveConfig(fileURLToPath(path))),
    parser: 'markdown',
  });
  if (process.argv.includes('--check')) {
    if (source !== output) throw new Error('Option reference is stale. Run pnpm docs:options.');
  } else await writeFile(path, output);
}
