import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { buildConfigSource, buildPages } from '../src/Frontend/ShopApp.Web/scripts/build-pages.mjs';

const WEB_ROOT = path.resolve('src/Frontend/ShopApp.Web');

test('buildConfigSource emits the API origin without a trailing slash', () => {
  assert.equal(
    buildConfigSource('https://api.example.com/'),
    'window.__SHOPAPP_CONFIG__ = {"apiBaseUrl":"https://api.example.com"};\n');
});

test('buildConfigSource rejects missing, invalid and non-https URLs', () => {
  assert.throws(() => buildConfigSource(undefined));
  assert.throws(() => buildConfigSource('not a url'));
  assert.throws(() => buildConfigSource('http://api.example.com'), /https/);
});

test('buildConfigSource output cannot break out of the JS literal', () => {
  const src = buildConfigSource('https://api.example.com/a\'";alert(1)//');
  assert.doesNotThrow(() => new Function('window', src)({}));
});

test('buildPages writes a clean dist with only browser files and the injected API URL', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'shopapp-dist-'));
  fs.writeFileSync(path.join(out, 'stale.txt'), 'old build');
  try {
    buildPages(WEB_ROOT, out, 'https://api.example.com');
    const files = fs.readdirSync(out, { recursive: true }).map(String);

    assert.ok(files.includes('index.html'));
    assert.match(fs.readFileSync(path.join(out, 'config.js'), 'utf8'), /"apiBaseUrl":"https:\/\/api\.example\.com"/);
    assert.ok(files.includes(path.join('src', 'app', 'bootstrap.js')));
    assert.ok(files.some((f) => f.endsWith('.css')));
    assert.ok(files.some((f) => f.endsWith('.webp')));
    assert.ok(!files.includes('stale.txt'), 'old output must be removed');
    assert.ok(!files.includes('404.html'), 'a 404.html would disable Pages SPA fallback');
    const forbidden = files.filter((f) => /(^|[\\/])(package\.json|scripts|node_modules|\.env)|\.(md|mjs|json|cs|sql|ya?ml)$/i.test(f));
    assert.deepEqual(forbidden, []);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('buildPages fails before deleting anything when the API URL is missing', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'shopapp-dist-'));
  fs.writeFileSync(path.join(out, 'keep.txt'), 'x');
  try {
    assert.throws(() => buildPages(WEB_ROOT, out, undefined));
    assert.ok(fs.existsSync(path.join(out, 'keep.txt')));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
