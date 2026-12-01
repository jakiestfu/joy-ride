import type { NextConfig } from 'next';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  basePath,
  watchOptions: process.env.JR_POLLING === '1' ? { pollIntervalMs: 500 } : undefined,
  images: { unoptimized: true },
  transpilePackages: ['@joy-ride/embed'],
};

export default config;
