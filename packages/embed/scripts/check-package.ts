import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual } from 'node:util';
import { rolldown } from 'rolldown';

interface PackedArchive {
  filename: string;
  files: { path: string }[];
}

interface InstalledManifest {
  name: string;
  version: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  packageManager?: string;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  exports: Record<string, Record<string, string>>;
}

const root = resolve(import.meta.dirname, '../../..');
const packageRoot = resolve(root, 'packages/embed/dist');
const { version: releaseVersion } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const temp = await mkdtemp(join(tmpdir(), 'joy-ride-package-'));
const env = {
  ...process.env,
  npm_config_cache: join(temp, 'npm-cache'),
  npm_config_dry_run: 'false',
};

try {
  const [packed]: PackedArchive[] = JSON.parse(
    execFileSync('npm', ['pack', '--json', '--pack-destination', temp], {
      cwd: packageRoot,
      env,
      encoding: 'utf8',
    }),
  );
  const paths = new Set(packed.files.map((file) => file.path));
  for (const required of [
    'index.js',
    'embed.js',
    'react.js',
    'bookmarklet.js',
    'index.d.ts',
    'react.d.ts',
    'bookmarklet.d.ts',
    'README.md',
    'LICENSE.md',
    'THIRD_PARTY_NOTICES.md',
    'package.json',
  ]) {
    if (!paths.has(required)) throw new Error(`Packed package is missing ${required}`);
  }
  if (paths.has('npm.js')) throw new Error('The retired host-React root entry must not ship');
  if (![...paths].some((path) => path.startsWith('embed-assets/')))
    throw new Error('Packed package has no browser assets');
  for (const path of paths) {
    if (path.endsWith('.js')) {
      const source = await readFile(join(packageRoot, path), 'utf8');
      if (source.includes('__vite__mapDeps'))
        throw new Error(`Vite's browser preload dependency map must not ship in npm chunk ${path}`);
    }
    if (
      !path.startsWith('embed-assets/') &&
      !path.startsWith('embed-chunks/') &&
      !path.startsWith('npm-chunks/') &&
      !/^[\w-]+\.(?:js|d\.ts)$/.test(path) &&
      !['README.md', 'LICENSE.md', 'THIRD_PARTY_NOTICES.md', 'package.json'].includes(path)
    )
      throw new Error(`Unexpected repository file in npm package: ${path}`);
  }

  const tarball = join(temp, packed.filename);
  execFileSync(
    'npm',
    ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarball],
    {
      cwd: temp,
      env,
      stdio: 'pipe',
    },
  );
  const installed: InstalledManifest = JSON.parse(
    await readFile(join(temp, 'node_modules/@joy-ride/game/package.json'), 'utf8'),
  );
  if (installed.version !== releaseVersion)
    throw new Error(
      `Packed package version ${installed.version} differs from root ${releaseVersion}`,
    );
  if (
    installed.name !== '@joy-ride/game' ||
    installed.private ||
    installed.dependencies ||
    installed.devDependencies ||
    installed.scripts ||
    installed.packageManager
  )
    throw new Error('The public package must contain release metadata without workspace tooling');
  if (
    installed.peerDependencies?.react !== '^19.0.0' ||
    installed.peerDependencies?.['react-dom'] !== '^19.0.0' ||
    !installed.peerDependenciesMeta?.react?.optional ||
    !installed.peerDependenciesMeta?.['react-dom']?.optional
  )
    throw new Error('The React entry must share the host React 19 runtime through optional peers');
  const expectedExports = {
    '.': { types: './index.d.ts', import: './index.js', default: './index.js' },
    './react': { types: './react.d.ts', import: './react.js', default: './react.js' },
    './embed': { types: './index.d.ts', import: './embed.js', default: './embed.js' },
    './bookmarklet': {
      types: './bookmarklet.d.ts',
      import: './bookmarklet.js',
      default: './bookmarklet.js',
    },
  };
  if (!isDeepStrictEqual(installed.exports, expectedExports))
    throw new Error(
      'Public exports must be the self-contained root, React, embed, and bookmarklet',
    );
  for (const entry of Object.values(installed.exports)) {
    for (const target of Object.values(entry)) {
      if (!paths.has(target.replace(/^\.\//, '')))
        throw new Error(`Package export is missing from the tarball: ${target}`);
    }
  }

  for (const dependency of ['react', 'react-dom'])
    if (existsSync(join(temp, 'node_modules', dependency)))
      throw new Error('A vanilla installation must not install host React');
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
import JoyRide, { mount } from '@joy-ride/game';
import { bookmarkletUrl } from '@joy-ride/game/bookmarklet';
if (typeof mount !== 'function' || mount !== JoyRide.mount || typeof bookmarkletUrl !== 'function')
  throw new Error('Standalone JavaScript must import without React or browser globals');
try {
  await import('@joy-ride/game/js');
  throw new Error('The retired /js alias must not resolve');
} catch (error) {
  if (error.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') throw error;
}
`,
    ],
    { cwd: temp, env, stdio: 'pipe' },
  );
  await writeFile(
    join(temp, 'vanilla.ts'),
    `
import { mount, type MountOptions } from '@joy-ride/game';
import { bookmarkletUrl } from '@joy-ride/game/bookmarklet';
const options: MountOptions = { game: { masterVolume: 0 } };
void mount;
void bookmarkletUrl;
void options;
`,
  );
  execFileSync(
    resolve(root, 'node_modules/.bin/tsc'),
    [
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      'false',
      '--module',
      'ESNext',
      '--moduleResolution',
      'Bundler',
      '--target',
      'ES2022',
      'vanilla.ts',
    ],
    { cwd: temp, env, stdio: 'pipe' },
  );
  // Supply an existing host's React installation without fetching anything from npm.
  const hostRequire = createRequire(
    await realpath(join(root, 'node_modules/react-dom/package.json')),
  );
  for (const dependency of ['react', 'react-dom', 'scheduler']) {
    const source = dirname(hostRequire.resolve(`${dependency}/package.json`));
    await cp(source, join(temp, 'node_modules', dependency), { recursive: true });
  }
  for (const dependency of ['@types/react', '@types/react-dom'])
    await cp(
      await realpath(join(root, 'node_modules', dependency)),
      join(temp, 'node_modules', dependency),
      { recursive: true },
    );
  const reactTypes = createRequire(
    await realpath(join(root, 'node_modules/@types/react/package.json')),
  );
  await cp(
    dirname(reactTypes.resolve('csstype/package.json')),
    join(temp, 'node_modules/csstype'),
    { recursive: true },
  );
  await writeFile(
    join(temp, 'consumer.ts'),
    `import JoyRide from '@joy-ride/game';
import EmbeddedJoyRide from '@joy-ride/game/embed';
import { mount, define } from '@joy-ride/game';
import ReactJoyRide, { JoyRide as Component, type JoyRideProps } from '@joy-ride/game/react';
import { createElement } from 'react';
import { bookmarkletUrl } from '@joy-ride/game/bookmarklet';
import type { MountOptions, MountPreset, PlayerEntryOptions, PlaygroundConfiguration } from '@joy-ride/game';
const options: MountOptions = {
  game: {
    quality: 'medium',
    tireSmoke: false,
    vehicleShadows: false,
    underglow: '#123456',
    hint: { text: 'Drive' },
    toolsEnabled: false,
    showToolbar: false,
  },
  dialog: {
    showGameSettings: false,
    showVehicleNames: false,
    showTouchControls: false,
  },
};
// @ts-expect-error Quality choices survive declaration bundling.
const invalid: MountOptions = { game: { quality: 'ultra' } };
void invalid;
// @ts-expect-error Underglow is an optional color, never a boolean.
const booleanGlow: MountOptions = { game: { underglow: true } };
// @ts-expect-error Preferences were merged into game.
const oldGroup: MountOptions = { settings: { preferences: { quality: 'high' } } };
void booleanGlow;
void oldGroup;
// @ts-expect-error The vehicle hover toolbar belongs to game.
const dialogToolbar: MountOptions = { dialog: { showToolbar: false } };
void dialogToolbar;
const arrival: PlayerEntryOptions = {
  target: { xPx: 0, yPx: 0 },
  approach: { angleRad: 0, distancePx: 150, fadeFraction: 0.5 },
};
const ride = () => JoyRide.mount(options).enterAt(arrival);
const bookmark = (config: PlaygroundConfiguration) => bookmarkletUrl(config);
const embedded: typeof JoyRide = EmbeddedJoyRide;
void ride;
void bookmark;
void embedded;
const preset: MountPreset = 'sfw';
const componentProps: JoyRideProps = { preset, initialOptions: options, settings: { game: { masterVolume: 0 } }, onReady: (ride) => ride.dispose() };
// @ts-expect-error Only registered preset names are accepted.
const invalidPreset: JoyRideProps = { preset: 'unknown' };
void invalidPreset;
createElement(Component, componentProps);
const sameAPI: typeof JoyRide = ReactJoyRide;
void sameAPI;
void mount;
void define;
`,
  );
  await writeFile(
    join(temp, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        lib: ['ES2022', 'DOM'],
        strict: true,
        noEmit: true,
        skipLibCheck: false,
      },
      include: ['consumer.ts'],
    }),
  );
  execFileSync(resolve(root, 'node_modules/.bin/tsc'), ['--project', 'tsconfig.json'], {
    cwd: temp,
    env,
    stdio: 'pipe',
  });
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { existsSync } from 'node:fs';
globalThis.window = {};
let autoStartListeners = 0;
globalThis.document = {
  querySelector: (selector) => selector.startsWith('script') ? {} : null,
  createElement: () => ({ dataset: {} }),
  head: { append() {} },
  readyState: 'loading',
  addEventListener: () => { autoStartListeners++; },
};
const { default: JoyRide } = await import('@joy-ride/game');
if (autoStartListeners || window.JoyRide) process.exit(1);
for (const preset of JoyRide.listVehiclePresets()) {
  if (preset.image && !existsSync(new URL(preset.image.src)))
    throw new Error('An installed vehicle sprite is missing: ' + preset.id);
}
const { default: ReactJoyRide, JoyRide: Component, mount: reactMount } = await import('@joy-ride/game/react');
if (ReactJoyRide === JoyRide || reactMount !== ReactJoyRide.mount || typeof Component !== 'function')
  throw new Error('React must use its own host-React build of the controller API');
if (autoStartListeners || window.JoyRide)
  throw new Error('Importing the root or React entry must not install automatic startup');
const { default: EmbeddedJoyRide } = await import('@joy-ride/game/embed');
const { bookmarkletUrl } = await import('@joy-ride/game/bookmarklet');
if (typeof JoyRide.mount !== 'function' || EmbeddedJoyRide !== JoyRide ||
    typeof bookmarkletUrl !== 'function' || window.JoyRide !== JoyRide ||
    autoStartListeners !== 1) process.exit(1);`,
    ],
    { cwd: temp, env, stdio: 'pipe' },
  );
  const bundledEntry = join(temp, 'consumer-runtime.js');
  // Loading the initial API misses CommonJS externals used only by the lazy menu.
  // Node's ESM environment, like a browser, has no global require function.
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const directory = resolve('node_modules/@joy-ride/game/npm-chunks');
const menu = readdirSync(directory).find(name => /^vehicle-popover-.*\\.js$/.test(name));
if (!menu) throw new Error('The installed npm package has no lazy vehicle menu');
await import(pathToFileURL(resolve(directory, menu)).href);`,
    ],
    { cwd: temp, env, stdio: 'pipe' },
  );
  await writeFile(
    bundledEntry,
    `import JoyRide from '@joy-ride/game';
export const mount = JoyRide.mount;
`,
  );
  const verifyConsumer = async (kind: string, source: string, peers = false, helper = false) => {
    await writeFile(bundledEntry, source);
    const bundle = await rolldown({
      input: bundledEntry,
      onwarn: (warning, warn) => {
        if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') warn(warning);
      },
      external: peers ? /^react(?:-dom)?(?:\/|$)/ : undefined,
    });
    try {
      const result = await bundle.generate({ format: 'es', minify: true });
      if (!result.output.some((file) => file.type === 'chunk'))
        throw new Error('A bundler could not import the package entry');
      const chunks = new Map(
        result.output
          .filter((file) => file.type === 'chunk')
          .map((chunk) => [chunk.fileName, chunk]),
      );
      // Rolldown can emit orphan dynamic chunks from an unused barrel branch.
      // Only modules reachable from the consumer entry can load in that consumer.
      const reachable = new Set<string>();
      const visitReachable = (name: string) => {
        if (reachable.has(name) || !chunks.has(name)) return;
        reachable.add(name);
        const chunk = chunks.get(name)!;
        for (const dependency of [...chunk.imports, ...chunk.dynamicImports])
          visitReachable(dependency);
      };
      for (const chunk of chunks.values()) if (chunk.isEntry) visitReachable(chunk.fileName);
      const loadedChunks = [...reachable].map((name) => chunks.get(name)!);
      const externals = loadedChunks
        .flatMap((chunk) => chunk.imports)
        .filter((name) => !chunks.has(name));
      if (peers && !externals.some((name) => name.startsWith('react')))
        throw new Error('The React consumer must share host React');
      if (!peers && externals.length)
        throw new Error(
          'Standalone consumers must not require external modules: ' + externals.join(', '),
        );
      if (helper && loadedChunks.some((chunk) => chunk.dynamicImports.length))
        throw new Error('Pure helpers must not load engine or UI chunks');
      // Consumers may merge static imports, so check the complete startup and engine
      // closures as well as every emitted chunk. Other async features can share loaded code.
      for (const chunk of chunks.values()) {
        const closure = new Set<string>();
        const visit = (name: string) => {
          if (closure.has(name) || !chunks.has(name)) return;
          closure.add(name);
          for (const dependency of chunks.get(name)!.imports) visit(dependency);
        };
        visit(chunk.fileName);
        const bytes = brotliCompressSync(chunk.code).byteLength;
        if (bytes > 230_000)
          throw new Error(
            `Consumer chunk ${chunk.fileName}: ${bytes} bytes Brotli exceeds 230000-byte budget`,
          );
        if (
          reachable.has(chunk.fileName) &&
          (chunk.isEntry ||
            /(?:^|[~/-])(?:browser-session-core|renderer|JoyRideView)[~-]/.test(chunk.fileName))
        ) {
          const source = [...closure].map((name) => chunks.get(name)!.code).join('\n');
          const closureBytes = brotliCompressSync(source).byteLength;
          if (closureBytes > (helper ? 25_000 : 230_000))
            throw new Error(
              `Consumer static import closure ${chunk.fileName}: ${closureBytes} bytes Brotli exceeds ${helper ? 25_000 : 230_000}-byte budget`,
            );
          if (
            chunk.isEntry &&
            [...closure].some((name) => /^(?:browser-session-core|renderer)-/.test(name))
          )
            throw new Error('The startup chunk must not statically import the session or renderer');
          console.log(
            `Consumer ${kind} / ${chunk.fileName}: ${closureBytes} bytes Brotli including static imports`,
          );
        }
      }
      if (!helper && !loadedChunks.some((chunk) => chunk.dynamicImports.length >= 2))
        throw new Error(
          'The runtime must preserve separate dynamic imports for session and rendering',
        );
    } finally {
      await bundle.close();
    }
  };
  await verifyConsumer('JavaScript root', "export { mount } from '@joy-ride/game';");
  await verifyConsumer('React', "export { JoyRide } from '@joy-ride/game/react';", true);
  await verifyConsumer('CDN', "export { mount } from '@joy-ride/game/embed';");
  await verifyConsumer(
    'bookmarklet',
    "export { bookmarkletUrl } from '@joy-ride/game/bookmarklet';",
    false,
    true,
  );
  for (const name of [
    'define',
    'keyboardControls',
    'overlayZIndex',
    'publicDataAttributes',
    'getMountPreset',
    'listVehicleOptions',
    'vehicleTools',
  ]) {
    await verifyConsumer(
      `named helper ${name}`,
      `export { ${name} } from '@joy-ride/game';`,
      false,
      true,
    );
  }
  process.stdout.write(
    `Verified @joy-ride/game@${installed.version} from an isolated npm install\n`,
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
