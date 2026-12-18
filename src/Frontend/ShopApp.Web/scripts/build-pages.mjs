// Cloudflare Pages build: writes a clean dist/ with only the files the browser needs
// (index.html, generated config.js, and allowlisted asset types under src/).
// SHOPAPP_API_BASE_URL is public by nature: never put secrets in it.
import { rmSync, mkdirSync, copyFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED = new Set(['.js', '.css', '.png', '.webp', '.jpg', '.jpeg', '.gif', '.svg', '.ico', '.woff', '.woff2']);

export function buildConfigSource(rawUrl) {
  const url = new URL(rawUrl ?? '');          // throws on missing/invalid value
  if (url.protocol !== 'https:') throw new Error('SHOPAPP_API_BASE_URL must use https://');
  const apiBaseUrl = url.origin + url.pathname.replace(/\/+$/, '');
  return `window.__SHOPAPP_CONFIG__ = ${JSON.stringify({ apiBaseUrl })};\n`;
}

export function buildPages(root, outDir, apiUrl) {
  const config = buildConfigSource(apiUrl);   // validate before touching outDir
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  copyFileSync(join(root, 'index.html'), join(outDir, 'index.html'));
  writeFileSync(join(outDir, 'config.js'), config);
  let count = 2;
  for (const rel of readdirSync(join(root, 'src'), { recursive: true })) {
    const relPath = join('src', String(rel));
    if (!ALLOWED.has(extname(relPath).toLowerCase())) continue;
    mkdirSync(dirname(join(outDir, relPath)), { recursive: true });
    copyFileSync(join(root, relPath), join(outDir, relPath));
    count++;
  }
  return count;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const count = buildPages(root, join(root, 'dist'), process.env.SHOPAPP_API_BASE_URL);
  console.log(`dist/ built: ${count} files, API ${process.env.SHOPAPP_API_BASE_URL}`);
}
