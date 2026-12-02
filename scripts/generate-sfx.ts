import { createHash } from 'node:crypto';
import { access, lstat, mkdir, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const api = 'https://api.stability.ai/v2beta/audio';
const model = 'stable-audio-3';
const help = `Generate a sound effect with the hosted Stable Audio API.

Usage: pnpm run generate:sfx "prompt" output.mp3 [options]

  --duration <seconds>  Clip length, 1–380 (default: 3)
  --seed <number>       Seed, 0–4294967294 (default: 0, random)
  --force               Replace existing audio and provenance files
  --help                Show this help

Requires STABILITY_API_KEY and API credits. Output must end in .mp3 or .wav.
Saves provenance to <output>.json. Generation does not automatically license audio as CC0.`;

function numberOption(value: string, name: string, min: number, max: number, integer = false) {
  const number = Number(value);
  if (
    !value.trim() ||
    !Number.isFinite(number) ||
    number < min ||
    number > max ||
    (integer && !Number.isInteger(number))
  ) {
    throw new Error(
      `${name} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}.`,
    );
  }
  return number;
}

async function checkOutput(path: string, force: boolean) {
  const entry = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (entry && (!force || !entry.isFile())) {
    throw new Error(
      `${path} already exists. Choose another path or use --force to replace a file.`,
    );
  }
}

async function httpError(response: Response, apiKey: string) {
  const detail = (await response.text()).replaceAll(apiKey, '[redacted]').slice(0, 1000);
  return new Error(`Stable Audio HTTP ${response.status}: ${detail || response.statusText}`);
}

function validateAudio(bytes: Buffer, format: 'mp3' | 'wav') {
  const valid =
    format === 'wav'
      ? bytes.length >= 12 &&
        bytes.toString('ascii', 0, 4) === 'RIFF' &&
        bytes.toString('ascii', 8, 12) === 'WAVE'
      : bytes.length >= 3 &&
        (bytes.toString('ascii', 0, 3) === 'ID3' ||
          (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0));
  if (!valid)
    throw new Error(
      `Stable Audio returned invalid ${format.toUpperCase()} data; no output was saved.`,
    );
}

/** Also callable by tests without submitting a paid request at import time. */
export async function main(args = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      duration: { type: 'string', default: '3' },
      seed: { type: 'string', default: '0' },
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    console.log(help);
    return;
  }
  if (positionals.length !== 2) throw new Error(help);
  const [prompt, outputPath] = positionals;
  if (!prompt.trim() || prompt.length > 10_000)
    throw new Error('Prompt must contain 1–10,000 characters.');
  const format = extname(outputPath).slice(1).toLowerCase();
  if (format !== 'mp3' && format !== 'wav')
    throw new Error('Output path must end in .mp3 or .wav.');
  const duration = numberOption(values.duration, '--duration', 1, 380);
  const seed = numberOption(values.seed, '--seed', 0, 4294967294, true);
  const apiKey = process.env.STABILITY_API_KEY?.trim();
  if (!apiKey) throw new Error('Set STABILITY_API_KEY before generating sound effects.');
  const output = resolve(outputPath);
  const provenance = `${output}.json`;
  await Promise.all([checkOutput(output, values.force), checkOutput(provenance, values.force)]);
  await mkdir(dirname(output), { recursive: true });
  await access(dirname(output), constants.W_OK);

  const signal = AbortSignal.timeout(10 * 60_000);
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'audio/*',
    'stability-client-id': 'joy-ride-sfx',
  };
  const body = new FormData();
  for (const [key, value] of Object.entries({
    prompt,
    model,
    duration,
    seed,
    output_format: format,
  })) {
    body.set(key, String(value));
  }
  // Never automatically retry submission: doing so could pay for a second generation.
  const submitted = await fetch(`${api}/stable-audio/text-to-audio`, {
    method: 'POST',
    headers,
    body,
    signal,
  });
  if (submitted.status !== 202) throw await httpError(submitted, apiKey);
  const job: unknown = await submitted.json();
  if (
    !job ||
    typeof job !== 'object' ||
    !('id' in job) ||
    typeof job.id !== 'string' ||
    job.id.length !== 64
  ) {
    throw new Error('Stable Audio did not return a valid generation ID.');
  }
  console.error(
    `Stable Audio generation ${job.id}. Waiting for ${duration}s of ${format.toUpperCase()} audio…`,
  );

  while (true) {
    signal.throwIfAborted();
    const result = await fetch(`${api}/results/${encodeURIComponent(job.id)}`, { headers, signal });
    if (result.status === 202 || result.status === 429) {
      await result.body?.cancel();
      await delay(result.status === 429 ? 60_000 : 10_000, undefined, { signal });
      continue;
    }
    if (result.status !== 200) throw await httpError(result, apiKey);
    const finishReason = result.headers.get('finish-reason');
    if (finishReason && finishReason !== 'SUCCESS')
      throw new Error(`Stable Audio generation ended with ${finishReason}.`);
    const bytes = Buffer.from(await result.arrayBuffer());
    validateAudio(bytes, format);
    const returnedSeed = result.headers.get('seed');
    const metadata = {
      provider: 'Stability AI',
      model,
      generationId: job.id,
      generatedAt: new Date().toISOString(),
      prompt,
      durationSeconds: duration,
      requestedSeed: seed,
      seed: returnedSeed === null ? seed || null : Number(returnedSeed),
      file: basename(output),
      sha256: createHash('sha256').update(bytes).digest('hex'),
      terms: 'https://stability.ai/terms-of-service',
      usagePolicy:
        'https://kb.stability.ai/knowledge-base/stable-audio-commerical-and-usage-licensing',
    };
    const options = { flag: values.force ? 'w' : 'wx' };
    await writeFile(output, bytes, options);
    await writeFile(provenance, `${JSON.stringify(metadata, null, 2)}\n`, options);
    console.log(`Saved ${output} (${bytes.length} bytes)\nProvenance: ${provenance}`);
    return;
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
