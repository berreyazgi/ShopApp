// Browser E2E against a running production-mode API (compose.production.yml).
//   E2E_API_URL      API the built frontend talks to (default http://localhost:8080)
//   E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD   seeded admin (admin tests skip when unset)
//   E2E_CHANNEL      'chrome' to use the installed Google Chrome instead of `npx playwright install chromium`
// The frontend under test is the real Pages output (dist/), with config.js pointed at E2E_API_URL.
import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_WEB_PORT || 3000);

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { channel: process.env.E2E_CHANNEL || undefined, baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: {
    // -s = single-page fallback, the same behaviour Cloudflare Pages uses without a 404.html
    command: `node build-dist.js && npx -y serve@14.2.8 -s .dist -l ${PORT} --no-clipboard`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
