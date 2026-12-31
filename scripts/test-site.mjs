// Read-only checks of the actual generated pages. Build with local fixtures first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from '../app/node_modules/jsdom/lib/api.js';
const root = new URL('../dist/', import.meta.url);
const html = fs.readFileSync(new URL('index.html', root), 'utf8');
const document = new JSDOM(html).window.document;
const base = document.documentElement.dataset.base;

test('approved landing has a single semantic hero and all four product sections', () => {
  assert.equal(document.querySelectorAll('h1').length, 1);
  assert.equal(document.querySelector('h1').textContent, 'Your book club, just more fun.');
  for (const copy of ['Leave a bookmark for your friends.', 'Spoilers stay sealed.', 'Read together, at your own pace.', 'DNF is welcome here.']) {
    assert.ok([...document.querySelectorAll('h2,h3')].some(h => h.textContent === copy), copy);
  }
  assert.match(html, /Bricolage Grotesque/);
  assert.match(html, /Shantell Sans/);
  assert.ok(!html.includes('@import'), 'all landing fonts must be self-contained');
  assert.ok(!html.includes('\u2014'));
});

test('landing links, fragments, and artwork resolve without placeholder actions', () => {
  for (const link of document.querySelectorAll('a[href]')) {
    const href = link.getAttribute('href');
    assert.notEqual(href, '#', link.textContent);
    if (!href.startsWith('/') && !href.startsWith('#')) continue;
    const [pathname, fragment] = href.split('#');
    const rel = pathname ? pathname.slice(base.length).replace(/^\//, '') : '';
    let file = new URL(rel || 'index.html', root);
    if (pathname?.endsWith('/')) file = new URL(rel + 'index.html', root);
    assert.ok(fs.existsSync(file), href);
    if (fragment) {
      const target = new JSDOM(fs.readFileSync(file, 'utf8')).window.document;
      if (pathname === base + '/app/' && ['welcome', 'find'].includes(fragment)) {
        const bundle = target.querySelector('script[type="module"]').getAttribute('src');
        assert.ok(fs.readFileSync(new URL(bundle.slice(base.length + 1), root), 'utf8').includes('#' + fragment), href);
      } else assert.ok(target.getElementById(fragment), href);
    }
  }
  for (const [, asset] of html.matchAll(/url\(([^)]+)\)/g)) {
    if (asset.startsWith('/')) assert.ok(fs.existsSync(new URL(asset.slice(base.length).replace(/^\//, ''), root)), asset);
  }
  for (const img of document.querySelectorAll('img')) {
    assert.ok(img.hasAttribute('alt'), img.src);
    assert.ok(fs.existsSync(new URL(img.getAttribute('src').slice(base.length).replace(/^\//, ''), root)), img.src);
  }
});

test('existing search contract, directory, app routes, and forms remain available', () => {
  for (const selector of ['#search', '#q', '#genre', '#suggest', '#results']) assert.ok(document.querySelector(selector), selector);
  for (const route of ['book-clubs', 'read-next', 'resources', 'start', 'claim', 'join', 'privacy', 'terms', 'hosts', 'press', 'about']) {
    assert.ok(fs.existsSync(new URL(route + '/index.html', root)), route);
  }
  const hosts = new JSDOM(fs.readFileSync(new URL('hosts/index.html', root), 'utf8')).window.document;
  assert.equal(hosts.querySelector('form[data-kind="waitlist"]'), null);
  assert.ok(hosts.querySelector(`a[href="${base}/start/"]`));
  assert.ok(hosts.querySelector(`a[href="${base}/claim/"]`));
  for (const route of ['start','claim']) {
    const page = new JSDOM(fs.readFileSync(new URL(route + '/index.html', root), 'utf8')).window.document;
    assert.ok(page.querySelector(`form[data-kind="${route}"]`));
    const choices = [...page.querySelectorAll('input[name="visibility"]')];
    assert.deepEqual(choices.map(input => input.value), ['open', 'private', 'hidden']);
    assert.ok(choices.every(input => input.required), 'Visibility requires an explicit choice');
    assert.equal(choices.find(input => input.checked)?.value, 'private');
  }
});


test('account policy and support describe Bookish deletion and private shared data', () => {
  const privacy = new JSDOM(fs.readFileSync(new URL('privacy/index.html', root), 'utf8')).window.document.body.textContent;
  const support = new JSDOM(fs.readFileSync(new URL('support/index.html', root), 'utf8')).window.document.body.textContent;
  const terms = new JSDOM(fs.readFileSync(new URL('terms/index.html', root), 'utf8')).window.document.body.textContent;
  for (const text of [privacy, support, terms]) {
    assert.doesNotMatch(text, /does not currently create user accounts|no user accounts|\u2014/);
    assert.match(text, /Account settings/);
  }
  for (const term of ['one-time code', 'home city', 'ballot', 'reports', 'blocks', 'DELETE', 'Fictora', 'city areas', 'Resend']) assert.ok(privacy.includes(term), term);
  assert.match(privacy, /does not delete a Fictora account/);
  assert.match(privacy, /Anonymous does not mean unlinked/);
  assert.match(support, /No social sign-in or password is required/);
  assert.match(terms, /harassment, threats, hateful abuse/);
});

test('website decision page prepares a POST without acting on load or exposing tokens in its URL',()=>{
 const page=fs.readFileSync(new URL('join/confirm/index.html',root),'utf8');
 const script=fs.readFileSync(new URL('join-respond.js',root),'utf8');
 const token='12345678-1234-4234-8234-123456789abc';
 for(const action of ['approve','decline']){
  const dom=new JSDOM(page,{url:`https://meetbookish.com/join/confirm/#token=${token}&action=${action}`,runScripts:'outside-only'}),w=dom.window;
  w.fetch=()=>assert.fail('No decision is sent on page load');
  w.HTMLFormElement.prototype.submit=()=>assert.fail('No automatic form submission');
  w.HTMLFormElement.prototype.requestSubmit=()=>assert.fail('No automatic form submission');
  w.eval(script);
  const form=w.document.querySelector('#join-decision');
  assert.equal(form.hidden,false);assert.equal(form.method,'post');
  assert.equal(form.action,'https://tkrsrnlasinmlftkcufi.supabase.co/functions/v1/bookish-join-respond');
  assert.equal(form.elements.token.value,token);assert.equal(form.elements.action.value,action);assert.equal(form.elements.confirm.value,'yes');
  assert.equal(form.querySelector('button').disabled,false);
  assert.equal(w.location.hash,'');assert.equal(w.document.querySelector('meta[name=referrer]').content,'strict-origin');
  assert.equal(w.document.querySelector('h1').textContent,action==='approve'?'Welcome this reader?':'Decline this request?');
  w.close();
 }
 const invalid=new JSDOM(page,{url:'https://meetbookish.com/join/confirm/#token=bad&action=approve',runScripts:'outside-only'});
 invalid.window.eval(script);assert.equal(invalid.window.document.querySelector('#join-decision').hidden,true);invalid.window.close();
});

test('all built HTML and CSS are free of comment markers', () => {
  const files = fs.readdirSync(root, { recursive: true }).filter(file => /\.(html|css)$/.test(file));
  assert.ok(files.length > 0, 'Build the site before checking its output');
  for (const file of files) {
    const source = fs.readFileSync(new URL(file, root), 'utf8');
    assert.ok(!source.includes('<!--'), `${file}: HTML comment marker`);
    assert.ok(!source.includes('/*'), `${file}: block comment marker`);
  }
  assert.ok(!fs.readFileSync(new URL('discovery.js', root), 'utf8').includes('__SOURCE_URL_UPGRADES__'), 'The build must consume the injection marker');
});

test('root worker notes are never tracked', async () => {
  const { execFileSync } = await import('node:child_process');
  const tracked = execFileSync('git', ['ls-files', '-z', '--', 'REPORT.md', 'PLAN.md', 'BRIEF.md'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
  });
  assert.equal(tracked, '', 'Keep worker notes outside the repository');
});

test('Android app links: the site vouches for the Play-signed Bookish app', () => {
  const links = JSON.parse(fs.readFileSync(new URL('.well-known/assetlinks.json', root), 'utf8'));
  const manifest = fs.readFileSync(new URL('../app/android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const gradle = fs.readFileSync(new URL('../app/android/app/build.gradle', import.meta.url), 'utf8');
  const pkg = gradle.match(/applicationId\s+"([^"]+)"/)[1];
  const entry = links.find(l => l.target?.package_name === pkg);
  assert.ok(entry, `assetlinks.json must name ${pkg}`);
  assert.deepEqual(entry.relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(entry.target.namespace, 'android_app');
  const fingerprints = entry.target.sha256_cert_fingerprints;
  assert.ok(Array.isArray(fingerprints) && fingerprints.length > 0, 'at least one signing fingerprint');
  assert.ok(fingerprints.every(f => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(f)));
  assert.match(manifest, /android:autoVerify="true"/);
  assert.match(manifest, /android:host="meetbookish\.com"/);
  // upload-pages-artifact v4 drops dot folders with no way to keep them; v5+ keeps them only with include-hidden-files.
  const deploy = fs.readFileSync(new URL('../.github/workflows/deploy.yml', import.meta.url), 'utf8');
  const action = deploy.match(/actions\/upload-pages-artifact@v(\d+)/);
  assert.ok(action, 'deploy uses upload-pages-artifact');
  const major = Number(action[1]);
  assert.ok(major <= 3 || (major >= 5 && /include-hidden-files:\s*true/.test(deploy)), 'deploy must keep .well-known in the Pages artifact');
});

test('host guide and homepage share the invitation, navigation, and ticket', () => {
  const guide = new JSDOM(fs.readFileSync(new URL('hosts/index.html', root), 'utf8')).window.document;
  assert.ok(document.querySelector('.plan a[href="' + base + '/hosts/"]'));
  assert.ok(guide.querySelector('.host-intro'));
  for (const page of [guide, document]) {
    assert.equal(page.querySelectorAll('.ticket input[type="checkbox"]').length, 1);
    assert.equal(page.querySelectorAll('h1').length, 1);
    assert.ok(page.querySelector('nav .brand'));
    assert.ok(!page.body.innerHTML.includes('__TICKET__'));
  }
  assert.match(document.querySelector('.chat').textContent, /iMessage/);
  assert.match(document.querySelector('.chat').textContent, /Android/);
});

test('both club guides offer five stars and disclose the sample rating', () => {
  const host = new JSDOM(fs.readFileSync(new URL('hosts/index.html', root), 'utf8')).window.document;
  for (const page of [document, host]) {
    assert.deepEqual([...page.querySelectorAll('.score-stars input[type=radio]')].map(x => x.value), ['1','2','3','4','5']);
    assert.match(page.querySelector('.taste-copy').textContent, /taste profile/);
    assert.match(page.querySelector('.sample-label').textContent, /won’t be saved/);
    assert.ok(page.querySelector('.match').hidden);
    assert.ok(page.querySelector('script[src$="/js/club-stars.js"]'));
  }
});
