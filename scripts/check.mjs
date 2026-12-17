import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = resolve('.');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'try', 'master-plans', '.taste-skill']);
const errors = [];
const fail = (msg) => errors.push(msg);

const htmlFiles = [];
const jsFiles = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    const ext = extname(name).toLowerCase();
    if (ext === '.html' && !p.endsWith('og-source.html')) htmlFiles.push(p);
    if (ext === '.js' || ext === '.mjs') jsFiles.push(p);
  }
};
walk(ROOT);

for (const js of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', js], { encoding: 'utf8' });
  if (r.status !== 0) fail(`JS syntax error in ${relative(ROOT, js)}: ${r.stderr.trim()}`);
}

const checkJsonFile = (rel) => {
  const p = join(ROOT, rel);
  if (!existsSync(p)) { fail(`Missing ${rel}`); return null; }
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch (e) { fail(`Invalid JSON in ${rel}: ${e.message}`); return null; }
};
checkJsonFile('app.json');
const manifest = checkJsonFile('site.webmanifest');
if (manifest?.icons) {
  for (const ic of manifest.icons) {
    const fp = join(ROOT, ic.src.replace(/^\//, ''));
    if (!existsSync(fp)) fail(`site.webmanifest missing icon: ${ic.src}`);
  }
}

const secPath = join(ROOT, '.well-known', 'security.txt');
if (!existsSync(secPath)) fail('Missing .well-known/security.txt');
else {
  const sec = readFileSync(secPath, 'utf8');
  if (!/^Contact:\s+(mailto:|https:\/\/)/m.test(sec)) fail('security.txt missing valid Contact field');
  const exp = sec.match(/^Expires:\s+(\S+)/m);
  if (!exp) fail('security.txt missing Expires field');
  else {
    const t = Date.parse(exp[1]);
    if (Number.isNaN(t)) fail(`security.txt invalid Expires date: ${exp[1]}`);
    else if (t < Date.now()) fail(`security.txt expired on ${exp[1]}`);
  }
}

if (!existsSync(join(ROOT, 'robots.txt'))) fail('Missing robots.txt');
const smPath = join(ROOT, 'sitemap.xml');
if (!existsSync(smPath)) fail('Missing sitemap.xml');
else {
  const sm = readFileSync(smPath, 'utf8');
  const locs = [...sm.matchAll(/<loc>https:\/\/roalt\.dev(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
  if (!locs.length) fail('sitemap.xml contains no roalt.dev <loc> entries');
  for (const loc of locs) {
    const target = loc.endsWith('/') ? join(ROOT, loc.slice(1), 'index.html') : join(ROOT, loc.slice(1));
    if (!existsSync(target)) fail(`sitemap.xml points to missing file: ${loc}`);
  }
}

const cssVersions = new Set();
const jsVersions = new Set();
const ogVersions = new Set();
const checkTagBalance = (rel, html, tag) => {
  const opens = (html.match(new RegExp(`<${tag}(?:\\s|>)`, 'gi')) || []).length;
  const closes = (html.match(new RegExp(`</${tag}>`, 'gi')) || []).length;
  if (opens !== closes) fail(`${rel}: unbalanced <${tag}> tags (${opens} open, ${closes} close)`);
};

for (const file of htmlFiles) {
  const rel = relative(ROOT, file).replace(/\\/g, '/');
  const html = readFileSync(file, 'utf8');

  if (/roalt-visitors\.|iusethisemailforkrunker/i.test(html)) fail(`${rel}: references dead visitor worker`);
  for (const tag of ['main', 'header', 'footer', 'dialog', 'nav', 'article']) checkTagBalance(rel, html, tag);

  const mains = (html.match(/<main(?:\s|>)/gi) || []).length;
  if (mains !== 1) fail(`${rel}: expected 1 <main>, found ${mains}`);
  const h1s = (html.match(/<h1(?:\s|>)/gi) || []).length;
  if (rel !== 'play/index.html' && h1s !== 1) fail(`${rel}: expected 1 <h1>, found ${h1s}`);

  for (const m of html.matchAll(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    try { JSON.parse(m[1]); }
    catch (e) { fail(`${rel}: invalid JSON-LD: ${e.message}`); }
  }

  for (const m of html.matchAll(/(?:href|src)="([^"]+)"/gi)) {
    const raw = m[1];
    if (/^(https?:|mailto:|roalt:|data:|#)/i.test(raw)) continue;
    const [pathPart, query] = raw.split('?');
    const cleanPath = pathPart.split('#')[0];
    if (cleanPath.startsWith('/u/')) continue;
    if (cleanPath.endsWith('style.css') && query) cssVersions.add(query);
    if (cleanPath.endsWith('main.js') && query) jsVersions.add(query);
    const resolved = cleanPath.startsWith('/')
      ? join(ROOT, cleanPath.slice(1))
      : resolve(dirname(file), cleanPath);
    const target = existsSync(resolved) && statSync(resolved).isDirectory() ? join(resolved, 'index.html') : resolved;
    if (!existsSync(target)) fail(`${rel}: broken local link/asset "${raw}"`);
  }

  for (const m of html.matchAll(/og\.png\?(v=\d+)/g)) ogVersions.add(m[1]);

  if (!['404.html', 'maintenance.html', 'go/sponsor/index.html'].includes(rel)) {
    for (const meta of ['og:title', 'og:description', 'og:image', 'twitter:card']) {
      if (!html.includes(`"${meta}"`)) fail(`${rel}: missing meta ${meta}`);
    }
  }
}

if (cssVersions.size > 1) fail(`Mismatched style.css cache-busters: ${[...cssVersions].join(', ')}`);
if (jsVersions.size > 1) fail(`Mismatched main.js cache-busters: ${[...jsVersions].join(', ')}`);
if (ogVersions.size > 1) fail(`Mismatched og.png cache-busters: ${[...ogVersions].join(', ')}`);

const mainJs = readFileSync(join(ROOT, 'main.js'), 'utf8');
if (/roalt-visitors\.|iusethisemailforkrunker/i.test(mainJs)) fail('main.js references dead visitor worker');

if (errors.length) {
  console.error(`CHECK FAILED (${errors.length} issue${errors.length === 1 ? '' : 's'}):`);
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}
console.log(`CHECK OK: ${htmlFiles.length} HTML files, ${jsFiles.length} JS files, SEO & manifest verified.`);
