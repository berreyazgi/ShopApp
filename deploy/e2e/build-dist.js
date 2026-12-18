import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildPages } from '../../src/Frontend/ShopApp.Web/scripts/build-pages.mjs';

// Run by playwright.config.js before serving (webServer starts before globalSetup).
{
  const root = fileURLToPath(new URL('../../src/Frontend/ShopApp.Web/', import.meta.url));
  const out = fileURLToPath(new URL('./.dist/', import.meta.url));
  buildPages(root, out, 'https://api.placeholder.invalid');   // real Pages build...
  const api = process.env.E2E_API_URL || 'http://localhost:8080';
  writeFileSync(`${out}/config.js`, `window.__SHOPAPP_CONFIG__ = ${JSON.stringify({ apiBaseUrl: api })};\n`); // ...pointed at the local API
}
