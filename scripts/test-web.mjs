import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { JSDOM } from '../app/node_modules/jsdom/lib/api.js';
const root = new URL('../dist/', import.meta.url);

test('every generated Bookish page offers working routes without launch placeholders', () => {
  for (const entry of fs.readdirSync(root, { recursive: true })) {
    if (!entry.endsWith('.html')) continue;
    const body = fs.readFileSync(new URL(entry, root), 'utf8');
    const content = body.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    assert.equal(content.match(/coming soon|waitlist/i)?.[0] ?? null, null, entry);
    assert.doesNotMatch(content, /\$\d|data-checkout|stripe\.com|buy\.stripe/i, entry);
  }
  const doc = new JSDOM(fs.readFileSync(new URL('index.html', root), 'utf8')).window.document;
  assert.ok(doc.querySelector('a[href$="/app/"]'), 'landing must open the functional web app');
  const storeLinks = [...doc.querySelectorAll('a[href*="apps.apple.com"]')];
  assert.equal(storeLinks.length, 2, 'homepage preserves the hero badge and shared download block');
  for (const link of storeLinks) {
    assert.equal(link.href, 'https://apps.apple.com/us/app/bookish-book-club-night/id6823470101');
    assert.equal(link.querySelector('img')?.alt, 'Download on the App Store');
  }
  assert.ok(storeLinks[0].closest('.hero-actions'), 'first download badge belongs in the hero');
  assert.ok(storeLinks[1].closest('[data-store-downloads]'), 'second download belongs in the shared block');
  assert.ok(doc.querySelector('[data-store-downloads] + footer'), 'download appears above the footer');
  assert.equal(doc.querySelector('meta[name="apple-itunes-app"]')?.content, 'app-id=6823470101');
  const playLinks = [...doc.querySelectorAll('a[href*="play.google.com"]')];
  assert.equal(playLinks.length, 2, 'homepage offers Google Play in the hero and shared block');
  for (const link of playLinks) {
    assert.equal(link.href, 'https://play.google.com/store/apps/details?id=com.meetbookish.app');
    assert.equal(link.querySelector('img')?.alt, 'Get it on Google Play');
  }
  assert.ok(playLinks[0].closest('.hero-actions'));
  assert.equal(playLinks[0].parentElement, storeLinks[0].parentElement, 'hero badges share a wrapping row');
  assert.ok(playLinks[1].closest('[data-store-downloads]'));
});

test('deployed web app has its own bundle and all local assets resolve under its prefix', () => {
  const file = new URL('app/index.html', root);
  assert.ok(fs.existsSync(file), 'web app must be deployed');
  const doc = new JSDOM(fs.readFileSync(file, 'utf8')).window.document;
  const base = doc.querySelector('meta[name="bookish-base"]').content;
  const site = new JSDOM(fs.readFileSync(new URL('index.html', root), 'utf8')).window.document;
  assert.equal(base, site.documentElement.dataset.base + '/app/', 'app assets must use the deployed site prefix');
  for (const el of doc.querySelectorAll('script[src],link[href]')) {
    const asset = el.getAttribute('src') || el.getAttribute('href');
    if (/^https?:/.test(asset)) continue;
    assert.ok(asset.startsWith(base), `local asset escapes app prefix: ${asset}`);
    assert.ok(fs.existsSync(new URL('app/' + asset.slice(base.length), root)), asset);
  }
  for (const file of fs.readdirSync(new URL('app/assets/', root))) {
    if (!file.endsWith('.css')) continue;
    const css = fs.readFileSync(new URL('app/assets/' + file, root), 'utf8');
    for (const [, value] of css.matchAll(/url\(([^)]+)\)/g)) {
      const asset = value.replace(/^['"]|['"]$/g, '');
      if (asset.startsWith('data:') || /^https?:/.test(asset)) continue;
      assert.ok(asset.startsWith(base), `CSS asset escapes app prefix: ${asset}`);
      assert.ok(fs.existsSync(new URL('app/' + asset.slice(base.length), root)), asset);
    }
  }
  for (const name of ['clubs', 'books', 'community']) {
    assert.ok(fs.existsSync(new URL(`app/data/${name}.json`, root)), name);
  }
});
