import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = fileURLToPath(new URL('../node_modules/knip/bin/knip.js', import.meta.url));
const baseline = fileURLToPath(new URL('../knip-baseline.json', import.meta.url));
const result = spawnSync(process.execPath, [cli, '--reporter', 'json'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 10 * 1024 * 1024,
});

if (result.error || (result.status !== 0 && result.status !== 1)) {
  process.stderr.write(result.stderr || String(result.error ?? `Knip exited ${result.status}`));
  process.exit(1);
}

type KnipItem = { name: string } | Record<string, { name: string }>;
type KnipIssue = { file: string; [category: string]: string | KnipItem[] };
let report: { issues: KnipIssue[] };
try {
  report = JSON.parse(result.stdout);
} catch {
  process.stderr.write(result.stderr || 'Knip did not return a JSON report.\n');
  process.exit(1);
}

const findings = report.issues
  .flatMap(({ file, ...categories }) =>
    Object.entries(categories).flatMap(([category, items]) =>
      (Array.isArray(items) ? items : []).map((item) => {
        const name =
          typeof item.name === 'string'
            ? item.name
            : Object.values(item)
                .map((member) => (typeof member === 'string' ? member : member.name))
                .sort()
                .join(' + ');
        return `${category}:${file}:${name}`;
      }),
    ),
  )
  .sort();

if (process.argv.includes('--update')) {
  writeFileSync(baseline, `${JSON.stringify(findings, null, 2)}\n`);
  console.log(`Saved ${findings.length} Knip findings to knip-baseline.json.`);
  process.exit(0);
}

const accepted: string[] = JSON.parse(readFileSync(baseline, 'utf8'));
const acceptedSet = new Set(accepted);
const findingSet = new Set(findings);
const added = findings.filter((finding) => !acceptedSet.has(finding));
const resolved = accepted.filter((finding) => !findingSet.has(finding));

if (added.length || resolved.length) {
  for (const finding of added) console.error(`New: ${finding}`);
  for (const finding of resolved) console.error(`Resolved: ${finding}`);
  console.error('Review the changes, then run pnpm knip:update to refresh the baseline.');
  process.exit(1);
}

console.log(
  `Knip passed: no new findings (${accepted.length} tracked export, type, and duplicate findings).`,
);
