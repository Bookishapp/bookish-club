import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
const root = new URL('../', import.meta.url);
test('loader waits for load, tags visits, and scrubs search without losing campaigns', () => {
  const file = new URL('public/js/posthog.js', root);
  assert.ok(fs.existsSync(file), 'website analytics loader must exist');
  for (const pathname of ['/', '/lunair/', '/lunair/gallery/']) {
    let load;
    const window = { addEventListener(event, callback) { assert.equal(event, 'load'); load = callback; } };
    const document = { currentScript: { dataset: { key: 'phc_test', host: 'https://us.i.posthog.com' } }, readyState: 'loading', createElement() { return {}; }, getElementsByTagName() { return [{ parentNode: { insertBefore() {} } }]; } };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), { window, document, location: { hostname: 'meetbookish.com', pathname }, URL });
    assert.equal(window.posthog, undefined);
    load();
    const config = window.posthog._i[0][1];
    assert.equal(config.cookieless_mode, 'always');
    assert.equal(config.autocapture, false);
    assert.equal(config.disable_session_recording, true);
    assert.equal(config.disable_surveys, true);
    const registration = window.posthog.find(command => command[0] === 'register')[1];
    assert.equal(registration.site, 'meetbookish.com');
    assert.equal(registration.section, pathname.startsWith('/lunair/') ? 'lunair' : undefined);
    const event = config.before_send({ properties: { $current_url: 'https://meetbookish.com/?q=private&utm_source=email', $referrer: 'https://meetbookish.com/?q=secret&utm_campaign=launch' } });
    assert.equal(event.properties.$current_url, 'https://meetbookish.com/?utm_source=email');
    assert.equal(event.properties.$referrer, 'https://meetbookish.com/?utm_campaign=launch');
  }
});
test('artifact gate rejects missing loader, empty key, missing asset, and uncovered nested pages', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookish-analytics-'));
  try {
    const run = () => spawnSync(process.execPath, [new URL('scripts/check-dist.mjs', root).pathname, dir], { encoding: 'utf8', env: { ...process.env, SITE_URL: 'https://meetbookish.com' } });
    fs.writeFileSync(path.join(dir, 'index.html'), '<html><head></head></html>');
    let result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /analytics script missing/);
    fs.writeFileSync(path.join(dir, 'index.html'), '<script src="/js/posthog.js" data-key="" data-host="https://us.i.posthog.com" defer></script>');
    assert.match(run().stderr, /project key missing/);
    fs.writeFileSync(path.join(dir, 'index.html'), '<script src="/js/posthog.js" data-key="phc_test" data-host="https://us.i.posthog.com" defer></script>');
    assert.match(run().stderr, /asset missing/);
    fs.mkdirSync(path.join(dir, 'js'));
    fs.copyFileSync(new URL('public/js/posthog.js', root), path.join(dir, 'js/posthog.js'));
    assert.equal(run().status, 0);
    fs.mkdirSync(path.join(dir, 'lunair'));
    fs.writeFileSync(path.join(dir, 'lunair/index.html'), '<html></html>');
    assert.match(run().stderr, /lunair\/index.html: analytics script missing/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
