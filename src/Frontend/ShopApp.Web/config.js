// Runtime config read by src/app/appConfig.js. Empty here = local development
// (falls back to http://localhost:5048). The Cloudflare Pages build
// (`npm run build:pages`, scripts/build-pages.mjs) writes dist/config.js with the real API URL.
window.__SHOPAPP_CONFIG__ = window.__SHOPAPP_CONFIG__ || {};
