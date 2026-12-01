import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export const browserFixtureOrigin = 'http://127.0.0.1:5174';
const root = fileURLToPath(new URL('../tests/browser/', import.meta.url));

/** Start test-owned Vite fixtures, or reuse this checkout's existing fixture server. */
export const startBrowserFixtures = async ({ request = fetch, create = createServer } = {}) => {
  let response;
  try {
    response = await request(`${browserFixtureOrigin}/__joyride_fixtures`, {
      signal: AbortSignal.timeout(1500),
    });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      (error.cause as NodeJS.ErrnoException)?.code !== 'ECONNREFUSED'
    )
      throw error;
  }
  if (response) {
    const identity = response.ok ? await response.json().catch(() => null) : null;
    if (!identity?.root || resolve(identity.root) !== resolve(root))
      throw new Error(
        'Port 5174 is serving another project. Stop it before running browser fixtures.',
      );
    return { origin: browserFixtureOrigin, close: async () => {} };
  }
  const server = await create({
    configFile: fileURLToPath(new URL('../tests/browser/vite.config.ts', import.meta.url)),
  });
  try {
    await server.listen();
  } catch (error) {
    await server.close();
    throw error;
  }
  return { origin: browserFixtureOrigin, close: () => server.close() };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startBrowserFixtures();
  console.log(`Browser fixtures: ${server.origin}/fixtures/scene-capture.html`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => void server.close().finally(() => process.exit(0)));
}
