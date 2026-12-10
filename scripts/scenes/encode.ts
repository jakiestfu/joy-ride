import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

/** Centisecond delay distribution preserves average timing, including 24/30/60 fps. */
export async function encodeWebP(
  frames: readonly string[],
  output: string,
  fps: number,
  once: boolean,
  holdMs = 0,
) {
  if (!frames.length) throw new Error('Cannot encode an empty scene.');
  const args = frames.flatMap((frame, index) => [
    '-delay',
    String(
      Math.max(1, Math.round(((index + 1) * 100) / fps) - Math.round((index * 100) / fps)) +
        (index === frames.length - 1 ? Math.round(holdMs / 10) : 0),
    ),
    frame,
  ]);
  await run('magick', [
    ...args,
    '-loop',
    once ? '1' : '0',
    '-quality',
    '84',
    '-define',
    'webp:method=5',
    output,
  ]);
}
