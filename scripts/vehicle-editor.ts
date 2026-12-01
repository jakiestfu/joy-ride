import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const editorRoot = fileURLToPath(new URL('../apps/vehicle-editor', import.meta.url));
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
export const vehicleEditorUrl = 'http://127.0.0.1:5175/';

/** Reuse this checkout's editor server; never choose a second port. */
export async function launchVehicleEditor(
  { open = true } = {},
  {
    request = fetch,
    run = spawn,
    pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  const running = async () => {
    let response;
    try {
      response = await request('http://127.0.0.1:5175/__joyride_editor', {
        signal: AbortSignal.timeout(1500),
      });
    } catch (error) {
      if (error instanceof Error && (error.cause as NodeJS.ErrnoException)?.code === 'ECONNREFUSED')
        return false;
      throw error;
    }
    const identity = response.ok ? await response.json().catch(() => null) : null;
    if (!identity?.root || resolve(identity.root) !== resolve(editorRoot))
      throw new Error(
        'Port 5175 is serving another project. Stop that server before opening the vehicle editor.',
      );
    return true;
  };
  let server = null;
  if (!(await running())) {
    server = run(
      process.execPath,
      [vite, '--host', '127.0.0.1', '--port', '5175', '--strictPort'],
      {
        cwd: editorRoot,
        stdio: 'inherit',
      },
    );
    let failure;
    server.once('error', (error) => {
      failure = error;
    });
    server.once('exit', (code) => {
      failure = new Error(`Editor server exited (${code}).`);
    });
    try {
      const deadline = Date.now() + 30_000;
      while (!(await running())) {
        if (failure) throw failure;
        if (Date.now() >= deadline)
          throw new Error('The editor server did not start within 30 seconds.');
        await pause(200);
      }
    } catch (error) {
      server.kill();
      throw error;
    }
  }
  console.log(`Vehicle editor: ${vehicleEditorUrl}`);
  if (open) {
    const [command, args] =
      process.platform === 'darwin'
        ? ['open', [vehicleEditorUrl]]
        : process.platform === 'win32'
          ? ['cmd', ['/c', 'start', '', vehicleEditorUrl]]
          : ['xdg-open', [vehicleEditorUrl]];
    const browser = run(command, args, { detached: true, stdio: 'ignore' });
    browser.once('error', () => console.error(`Open ${vehicleEditorUrl} in your browser.`));
    browser.unref();
  }
  return server;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const server = await launchVehicleEditor({ open: !process.argv.includes('--no-open') });
    if (server) {
      for (const signal of ['SIGINT', 'SIGTERM'] as const)
        process.once(signal, () => server.kill(signal));
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
