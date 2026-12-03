import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const tireLoopRegion = { start: 0.981, end: 1.4505, crossfade: 0.04 } as const;

/** Prepare the circular overlap once, outside the downloaded runtime. */
export function createTireLoop(input: Float32Array, sampleRate: number): Float32Array {
  const start = Math.round(tireLoopRegion.start * sampleRate);
  const end = Math.round(tireLoopRegion.end * sampleRate);
  const overlap = Math.round(tireLoopRegion.crossfade * sampleRate);
  if (input.length < end) throw new Error('Tire source is shorter than its loop region.');
  const output = new Float32Array(end - start - overlap);
  let mean = 0;
  for (let i = start; i < end; i++) mean += input[i];
  mean /= end - start;
  let headPower = 0,
    tailPower = 0,
    product = 0;
  for (let i = 0; i < overlap; i++) {
    const head = input[start + i] - mean;
    const tail = input[end - overlap + i] - mean;
    headPower += head * head;
    tailPower += tail * tail;
    product += head * tail;
  }
  const correlation = Math.max(0, Math.min(1, product / Math.sqrt(headPower * tailPower || 1)));
  for (let i = 0; i < output.length - overlap; i++) output[i] = input[start + overlap + i] - mean;
  for (let i = 0; i < overlap; i++) {
    const angle = (i / (overlap - 1)) * Math.PI * 0.5;
    const a = Math.cos(angle),
      b = Math.sin(angle);
    output[output.length - overlap + i] =
      ((input[end - overlap + i] - mean) * a + (input[start + i] - mean) * b) /
      Math.sqrt(1 + 2 * correlation * a * b);
  }
  return output;
}

const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const recipe = {
  version: 3,
  codec: 'opus',
  container: 'ogg',
  channels: 1,
  vbr: true,
  compressionLevel: 10,
  application: 'audio',
  sampleRate: 48000,
  bitrateKbps: 64,
  targetLufs: -20,
  limiterPeakDb: -3,
  maximumTruePeakDb: -1.5,
};
const pcmInput = ['-f', 'f32le', '-ac', '1', '-ar', String(recipe.sampleRate), '-i', 'pipe:0'];

function ffmpeg(args: string[], input: Uint8Array) {
  const result = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], {
    input,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error)
    throw new Error('Install FFmpeg to regenerate prepared audio.', { cause: result.error });
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result;
}

function measure(input: Uint8Array, encoded = false) {
  const result = ffmpeg(
    [
      ...(encoded ? ['-i', 'pipe:0'] : pcmInput),
      '-af',
      'loudnorm=I=-20:TP=-3:LRA=11:print_format=json',
      '-f',
      'null',
      '-',
    ],
    input,
  );
  const match = result.stderr.toString().match(/\{[\s\S]*\}/);
  if (!match) throw new Error('FFmpeg did not return loudness measurements.');
  const stats = JSON.parse(match[0]);
  const levels = { lufs: Number(stats.input_i), truePeakDb: Number(stats.input_tp) };
  if (!Number.isFinite(levels.lufs) || !Number.isFinite(levels.truePeakDb))
    throw new Error('Audio has no measurable signal.');
  return levels;
}

function normalize(pcm: Buffer) {
  const before = measure(pcm);
  let gainDb = recipe.targetLufs - before.lufs;
  let output = pcm;
  for (let attempt = 0; attempt < 6; attempt++) {
    output = ffmpeg(
      [
        ...pcmInput,
        '-af',
        `volume=${gainDb}dB,aresample=192000,` +
          `alimiter=limit=${10 ** (recipe.limiterPeakDb / 20)}:level=false:attack=1:release=30:latency=true,` +
          `aresample=${recipe.sampleRate}`,
        '-f',
        'f32le',
        'pipe:1',
      ],
      pcm,
    ).stdout;
    const difference = recipe.targetLufs - measure(output).lufs;
    if (Math.abs(difference) < 0.3) break;
    gainDb += difference;
  }
  return { output, before, gainDb };
}

async function prepareAudio() {
  const root = new URL('../packages/engine/src/assets/audio/default/', import.meta.url);
  const manifestUrl = new URL('processing.json', root);
  const records = JSON.parse(await readFile(manifestUrl, 'utf8'));
  let changed = false;
  for (const name of Object.keys(records).sort()) {
    const source = await readFile(new URL(`source/${name}.opus`, root));
    const masterSha256 = hash(source);
    const preparation = { ...recipe, ...(name === 'tires' ? { loop: tireLoopRegion } : {}) };
    const preparedRecipeSha256 = hash(JSON.stringify({ masterSha256, ...preparation }));
    const target = new URL(`${name}.opus`, root);
    let existing: Buffer | undefined;
    try {
      existing = await readFile(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (
      !process.argv.includes('--force') &&
      existing &&
      records[name].preparation.fingerprint === preparedRecipeSha256 &&
      records[name].output.sha256 === hash(existing)
    )
      continue;
    if (process.argv.includes('--check'))
      throw new Error(`${name}.opus is stale. Run pnpm prepare:audio.`);
    let pcm = ffmpeg(
      ['-i', 'pipe:0', '-ac', '1', '-ar', String(recipe.sampleRate), '-f', 'f32le', 'pipe:1'],
      source,
    ).stdout;
    if (name === 'tires') {
      const samples = new Float32Array(pcm.length / 4);
      for (let i = 0; i < samples.length; i++) samples[i] = pcm.readFloatLE(i * 4);
      const loop = createTireLoop(samples, recipe.sampleRate);
      pcm = Buffer.alloc(loop.length * 4);
      for (let i = 0; i < loop.length; i++) pcm.writeFloatLE(loop[i], i * 4);
    }
    const { output, before, gainDb } = normalize(pcm);
    const encode = (trimDb: number) =>
      ffmpeg(
        [
          '-y',
          ...pcmInput,
          '-af',
          `volume=${trimDb}dB`,
          '-map_metadata',
          '-1',
          '-codec:a',
          'libopus',
          '-vbr',
          recipe.vbr ? 'on' : 'off',
          '-compression_level',
          String(recipe.compressionLevel),
          '-application',
          recipe.application,
          '-fflags',
          '+bitexact',
          '-flags:a',
          '+bitexact',
          '-b:a',
          `${recipe.bitrateKbps}k`,
          fileURLToPath(target),
        ],
        output,
      );
    encode(0);
    let bytes = await readFile(target);
    let after = measure(bytes, true);
    const encoderTrimDb = Math.min(0, recipe.maximumTruePeakDb - after.truePeakDb - 0.1);
    if (encoderTrimDb < 0) {
      encode(encoderTrimDb);
      bytes = await readFile(target);
      after = measure(bytes, true);
    }
    if (
      after.truePeakDb > recipe.maximumTruePeakDb ||
      Math.abs(after.lufs - recipe.targetLufs) > 1.5
    )
      throw new Error(`${name}.opus failed level checks: ${JSON.stringify(after)}`);
    changed = true;
    records[name] = {
      source: { ...records[name].source, sha256: masterSha256 },
      output: {
        file: `${name}.opus`,
        sha256: hash(bytes),
        bytes: bytes.length,
        durationSeconds: output.length / 4 / recipe.sampleRate,
      },
      preparation: { ...preparation, fingerprint: preparedRecipeSha256 },
      loudness: { before, after, gainDb, encoderTrimDb },
    };
    console.log(
      `${name}.opus: ${before.lufs.toFixed(1)} → ${after.lufs.toFixed(1)} LUFS; peak ${after.truePeakDb.toFixed(1)} dBTP; ${bytes.length} bytes`,
    );
  }
  if (changed) await writeFile(manifestUrl, `${JSON.stringify(records, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await prepareAudio();
