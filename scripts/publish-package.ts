import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

const run = (command: string, args: string[], capture = false): string => {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = capture ? `\n${result.stderr.trim()}` : '';
    throw Object.assign(
      new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}.${detail}`),
      { stdout: result.stdout, stderr: result.stderr },
    );
  }
  return result.stdout;
};

const packageNotFound = (error: unknown): boolean => {
  if (!error || typeof error !== 'object' || !('stdout' in error)) return false;
  if (typeof error.stdout !== 'string') return false;
  try {
    const response = JSON.parse(error.stdout);
    return response?.error?.code === 'E404';
  } catch {
    return false;
  }
};

export const publishPackage = async (command = run) => {
  const {
    name,
    version,
    private: isPrivate,
  } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  if (!name || !version || isPrivate) throw new Error('The root package is not publishable.');

  let versions: unknown;
  try {
    versions = JSON.parse(
      command('npm', ['view', name, 'versions', '--json', '--prefer-online'], true),
    );
  } catch (error) {
    if (packageNotFound(error)) versions = [];
    else
      throw new Error(
        `Could not verify published versions for ${name}; nothing was built or published.`,
        { cause: error },
      );
  }
  if (!Array.isArray(versions) || !versions.every((item) => typeof item === 'string')) {
    throw new Error(
      `npm returned an invalid version list for ${name}; nothing was built or published.`,
    );
  }
  if (versions.includes(version)) {
    throw new Error(
      `${name}@${version} is already published. Update the root package.json version first.`,
    );
  }

  console.log(`Publishing new version ${name}@${version}.`);
  command('pnpm', ['run', 'build:package']);
  command('pnpm', ['run', 'check:package']);
  command('npm', ['publish', './packages/embed/dist', '--access', 'public']);
};

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await publishPackage();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    if (error instanceof Error && error.cause)
      console.error(error.cause instanceof Error ? error.cause.message : error.cause);
    process.exitCode = 1;
  }
}
