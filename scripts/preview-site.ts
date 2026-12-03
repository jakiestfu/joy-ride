import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.opus': 'audio/ogg',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
};
createServer(async (request, response) => {
  try {
    const pathname =
      decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname).replace(
        /^\/joy-ride(?=\/|$)/,
        '',
      ) || '/';
    const path = resolve(root, `.${pathname}${pathname.endsWith('/') ? 'index.html' : ''}`);
    if (!path.startsWith(`${resolve(root)}${sep}`)) throw new Error('Invalid path');
    response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch {
    response.writeHead(404).end('Not found');
  }
}).listen(5173, '127.0.0.1', () => console.log('Static preview: http://127.0.0.1:5173/'));
