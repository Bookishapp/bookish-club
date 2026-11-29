import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Check the final artifact, including pages copied or packaged outside the main layout.
export function checkDist(out = 'dist', base = '') {
  const errors = [];
  let pages = 0;
  for (const entry of fs.readdirSync(out, { recursive: true })) {
    if (!entry.endsWith('.html')) continue;
    pages++;
    const html = fs.readFileSync(path.join(out, entry), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const scripts = [...html.matchAll(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi)].map(match => {
      return Object.fromEntries([...match[1].matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)].map(m => [m[1].toLowerCase(), m[2]]));
    }).filter(attrs => attrs.src?.endsWith('/js/posthog.js'));
    if (scripts.length !== 1) { errors.push(`${entry}: analytics script missing or duplicated`); continue; }
    const script = scripts[0];
    if (!/^phc_\w+$/.test(script['data-key'] ?? '')) errors.push(`${entry}: PostHog project key missing`);
    if (script['data-host'] !== 'https://us.i.posthog.com') errors.push(`${entry}: analytics host invalid`);
    const src = script.src;
    if (!src.startsWith(`${base}/`) || src.includes('..') || src.includes('://')) { errors.push(`${entry}: analytics asset path invalid`); continue; }
    const asset = path.join(out, src.slice(base.length + 1));
    if (!fs.existsSync(asset) || fs.statSync(asset).size === 0) errors.push(`${entry}: analytics asset missing`);
  }
  if (!pages) errors.push('No served HTML pages found');
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`Analytics artifact checks passed: ${pages} HTML pages.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { checkDist(process.argv[2] || 'dist', process.env.SITE_URL ? new URL(process.env.SITE_URL).pathname.replace(/\/$/, '') : ''); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
