const root = document.documentElement;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const getJSON = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
root.classList.add('js');

// Count a number up from what it shows now; jump straight there under reduced motion.
function setCount(name, to) {
  $$(`[data-count="${name}"]`).forEach((el) => {
    const from = Number(el.dataset.value || 0);
    el.dataset.value = to;
    if (reduced || from === to) { el.textContent = to.toLocaleString(); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 900);
      el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3)).toLocaleString();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// Release notes are markdown. Escape first, then turn a small subset into HTML.
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');
function renderNotes(md) {
  let html = '', inList = false, code = null;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    // Fenced blocks (the release's SHA-256 sums) stay as code, wrapped so they never widen the page.
    if (/^(```|~~~)/.test(line)) {
      if (code === null) { if (inList) { html += '</ul>'; inList = false; } code = []; }
      else { html += `<pre><code>${esc(code.join('\n'))}</code></pre>`; code = null; }
      continue;
    }
    if (code !== null) { code.push(raw); continue; }
    const li = line.match(/^[-*] (.*)/);
    if (inList && !li) { html += '</ul>'; inList = false; }
    if (li) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${inline(li[1])}</li>`; }
    else if (/^#{1,6} /.test(line)) html += `<h3>${inline(line.replace(/^#+ /, ''))}</h3>`;
    else if (line) html += `<p>${inline(line)}</p>`;
  }
  return html + (inList ? '</ul>' : '');
}

// The release list is ~150 KB and GitHub allows 60 requests an hour per IP,
// so reuse it across tabs and reloads for `ttl` ms. Only the fields used are kept.
function cachedJSON(key, url, ttl) {
  try {
    const c = JSON.parse(localStorage.getItem(key));
    if (c && Date.now() - c.at < ttl) return Promise.resolve(c.data);
  } catch (e) {}
  return getJSON(url).then((rels) => {
    const data = rels.map((r) => ({
      draft: r.draft, prerelease: r.prerelease, tag_name: r.tag_name, published_at: r.published_at, html_url: r.html_url, body: r.body,
      assets: r.assets.map((a) => ({ name: a.name, size: a.size, download_count: a.download_count, browser_download_url: a.browser_download_url })),
    }));
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
    return data;
  });
}

// GitHub: latest setup .exe for one-click Download, total downloads, and What's new.
// Download buttons keep the releases-page href if this fails.
let newsShown = false;
function loadReleases() {
  return cachedJSON('releases', 'https://api.github.com/repos/inspectsoftware/RoALT/releases?per_page=100', 600_000).then((rels) => {
    const live = rels.filter((r) => !r.draft && !r.prerelease);
    setCount('downloads', rels.reduce((n, r) => n + r.assets.reduce((m, a) => m + a.download_count, 0), 0));
    $('#stat-dl').hidden = false;
    const rel = live[0];
    if (!rel) return;
    const exe = rel.assets.find((a) => /setup.*\.exe$/i.test(a.name) && !/-dev-/i.test(a.name));
    if (exe) {
      const mb = (exe.size / 1048576).toFixed(1);
      $$('[data-download]').forEach((a) => { a.href = exe.browser_download_url; });
      $$('[data-version]').forEach((s) => { s.textContent = `${rel.tag_name} · ${mb} MB`; });
    }
    if (!newsShown && rel.body && $('#news')) {
      const date = new Date(rel.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      $('#news-version').textContent = rel.tag_name.replace(/^v/, '');
      $('#news-date').textContent = `RoALT ${rel.tag_name}, released ${date}.`;
      $('#news-body').innerHTML = renderNotes(rel.body);
      $('#news-link').href = rel.html_url;
      $('#news').hidden = false;
      newsShown = true;
      watch($('#news'));
    }
  }).catch(() => {});
}

// Discord: live online count from the invite.
function loadDiscord() {
  return getJSON('https://discord.com/api/v9/invites/qcj68tHKCX?with_counts=true').then((d) => {
    setCount('online', d.approximate_presence_count);
    $('#stat-dc').hidden = false;
  }).catch(() => {});
}

// Visitors on this page right now, from the Cloudflare Worker in worker/.
// A random id per tab, never stored, so a reload counts as a new visitor for up to 150 s.
const VISITORS_URL = 'https://roalt-visitors.iusethisemailforkrunker.workers.dev'; // deployed from worker/ with npx wrangler deploy; empty hides the count
const tabId = crypto.randomUUID?.() || ''; // missing on Safari < 15.4 and plain http; the Worker then counts nothing
function pingVisitors() {
  if (!VISITORS_URL || !$('#stat-site')) return;
  return getJSON(`${VISITORS_URL}/?id=${tabId}`).then((d) => {
    setCount('visitors', d.online);
    $('#stat-site').hidden = false;
  }).catch(() => {});
}

// ---------- Entrances: heading, then text, then picture, once per section ----------

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    $$('.rise', e.target).forEach((el, i) => { el.style.transitionDelay = `${Math.min(i, 8) * 75}ms`; el.classList.add('in'); });
  }
}, { rootMargin: '0px 0px -12% 0px' });
function watch(sec) {
  if (reduced || !sec) return;
  $$(':scope > .head > *, :scope > h2, :scope > .giant, :scope > .film, .how-text > h2, .steps > li, .how-pic, .news-row > *, .lists > div, .qs > details, .close-row > *', sec)
    .forEach((el) => el.classList.add('rise'));
  seen.observe(sec);
}
$$('main > .sec, main > .close').forEach((s) => { if (!s.hidden && s.id !== 'features') watch(s); });

// ---------- The deck: RoALT windows that change under the cursor, picked by the island ----------

const deck = $('#deck');
const label = $('#cursor-label');
// A feature shows the part of its window that proves it: "x y zoom", the focus point in % and how far in.
// Set through CSSOM: the CSP has no 'unsafe-inline', so no style attributes.
function crop(img, spec) {
  const [x, y, z] = spec.split(' ').map(Number);
  img.style.transformOrigin = `${x}% ${y}%`;
  img.style.transform = `scale(${z})`;
}

// The label that follows the cursor: a name and a few words, and for a feature the part of the window that shows it.
let labelPic = null;
function showLabel(x, y, name, tag, pic) {
  $('b', label).textContent = name;
  $('.txt span', label).textContent = tag;
  if (pic !== labelPic) {
    const copy = pic && Object.assign(document.createElement('span'), { className: 'crop' });
    if (copy) {
      const img = Object.assign(document.createElement('img'), { src: $('img', pic).src, alt: '' });
      copy.append(img);
      crop(img, pic.closest('.feat').dataset.crop);
    }
    $('.pic', label).replaceChildren(...(copy ? [copy] : []));
    label.classList.toggle('has-pic', !!pic);
    labelPic = pic;
  }
  const w = label.offsetWidth, h = label.offsetHeight;
  const top = y + 18 + h > innerHeight - 8 ? y - h - 14 : y + 18;
  label.style.transform = `translate(${Math.min(x + 18, innerWidth - w - 12)}px, ${top}px)`;
  label.classList.add('on');
}
const hideLabel = () => label.classList.remove('on');

if (deck) {
  const cards = $$('.card', deck);
  const island = $('#island');
  const tiles = $$('.tile', island);
  const ghost = $('.ghost', island);
  let cur = 0;

  const glide = (el) => {
    ghost.style.width = `${el.offsetWidth}px`;
    ghost.style.transform = `translateX(${el.offsetLeft}px)`;
    ghost.classList.add('on');
  };
  function pick(i) {
    cur = (i + cards.length) % cards.length;
    cards.forEach((c, k) => {
      const d = (k - cur + cards.length) % cards.length;
      c.dataset.depth = d < 3 ? d : 'x';
      c.tabIndex = d ? -1 : 0;
      c.setAttribute('aria-hidden', String(!!d));
      c.setAttribute('aria-label', `Open ${c.dataset.name} in the live app`);
    });
    tiles.forEach((t, k) => { t.setAttribute('aria-pressed', String(k === cur)); t.tabIndex = k === cur ? 0 : -1; });
  }
  pick(0);

  // Until someone reaches for it, the deck turns over on its own every few seconds while it is on screen.
  let onScreen = true;
  let auto = reduced ? null : setInterval(() => { if (onScreen && document.visibilityState === 'visible') pick(cur + 1); }, 3600);
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; }).observe(deck);
  const stopAuto = () => { clearInterval(auto); auto = null; };
  ['pointerenter', 'focusin'].forEach((ev) => { deck.addEventListener(ev, stopAuto); island.addEventListener(ev, stopAuto); });

  tiles.forEach((t, k) => {
    t.addEventListener('click', () => pick(k));
    t.addEventListener('pointerenter', () => glide(t));
    t.addEventListener('focus', () => glide(t));
  });
  island.addEventListener('pointerleave', () => ghost.classList.remove('on'));
  // The island is one stop for the keyboard's Tab, like the app's: the arrows move along it.
  island.addEventListener('keydown', (e) => {
    const k = tiles.indexOf(document.activeElement);
    if (k < 0) return;
    const to = { ArrowRight: k + 1, ArrowLeft: k - 1, Home: 0, End: tiles.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const n = (to + tiles.length) % tiles.length;
    tiles[n].focus();
    pick(n);
  });

  // Moving the mouse across the deck brings the next window up, as in a pile you thumb through.
  let travel = 0, last = null;
  deck.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (last) travel += Math.hypot(e.clientX - last[0], e.clientY - last[1]);
    last = [e.clientX, e.clientY];
    if (travel > 110 && !reduced) { travel = 0; pick(cur + 1); }
    const c = cards[cur];
    showLabel(e.clientX, e.clientY, c.dataset.name, c.dataset.tag);
  });
  deck.addEventListener('pointerleave', () => { last = null; hideLabel(); });

  // Touch: swipe to thumb through, tap to open.
  let down = null;
  deck.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') down = e.clientX; });
  deck.addEventListener('pointerup', (e) => {
    if (down === null) return;
    const dx = e.clientX - down;
    down = null;
    if (Math.abs(dx) > 40) { e.preventDefault(); swiped = true; pick(cur + (dx < 0 ? 1 : -1)); }
  });
  let swiped = false;
  cards.forEach((c) => c.addEventListener('click', (e) => {
    if (swiped) { swiped = false; return; }
    e.preventDefault();
    openDemo(c.dataset.place, c);
  }));
  $$('[data-open]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const c = a.dataset.open === 'deck' ? cards[cur] : cards[0];
    openDemo(c.dataset.place, c);
  }));
}

// ---------- The live demo: RoALT's own interface (try/), zoomed out of what was clicked ----------

const demo = $('#demo');
const win = $('#demo-win');
const shot = $('#demo-shot');
const status = $('#demo-status');
const W = 1280, H = 800;
let frame = null, ready = null, from = null, openPlace = null;

// How to reach each place inside the app: the island tiles and tabs to press, by their accessible names.
// shortcut: pinned to the demo build in try/; after `npm run build:demo` check these names still match.
const ROUTES = {
  home: ['Home', 'Overview'], news: ['Home', 'News'], play: ['Play'], accounts: ['Accounts'], performance: ['Settings', 'Performance'],
  servers: ['More tools', 'Servers', ['Game link or place ID', '1818'], 'Load'], monitor: ['More tools', 'Monitor'], discord: ['More tools', 'Discord'],
  settings: ['Settings', 'Appearance'], security: ['Settings', 'Security'], themes: ['Settings', 'Appearance', 'Midnight'],
  browse: ['Browse', 'Popular'], mods: ['More tools', 'Modpacks'], clips: ['More tools', 'Clips'], outfits: ['More tools', 'Outfits'], trades: ['More tools', 'Trades'],
};
const SHOTS = Object.fromEntries(Object.keys(ROUTES).map((p) => [p, p]));

// Presses the app's button or tab with this name, waiting up to 3 s for it to be drawn.
async function pressIn(doc, name) {
  for (let t = 0; t < 20; t++) {
    const b = [...doc.querySelectorAll('button,[role=tab]')]
      .find((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().startsWith(name));
    if (b) { b.click(); return true; }
    await sleep(150);
  }
  return false;
}
// Types into the app's field the way a person would, so React sees the change.
function typeIn(doc, placeholder, text) {
  const f = [...doc.querySelectorAll('input')].find((e) => (e.placeholder || '').startsWith(placeholder));
  if (!f || f.value) return;
  const w = doc.defaultView;
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(f, text);
  f.dispatchEvent(new w.Event('input', { bubbles: true }));
}

// The app keeps a 1280×800 window, scaled to fit. On a phone it runs at its 960px minimum width
// instead, as a tall window, so it is as large as the screen allows.
function fit() {
  const box = $('#demo-stage').getBoundingClientRect();
  const room = [box.width - parseFloat(getComputedStyle($('#demo-stage')).paddingLeft) * 2, box.height - 12];
  const narrow = room[0] < 700;
  const s = narrow ? room[0] / 960 : Math.min(room[0] / W, room[1] / H);
  const size = narrow ? [960, Math.max(600, room[1] / s)] : [W, H];
  win.style.width = `${Math.round(size[0] * s)}px`;
  win.style.height = `${Math.round(size[1] * s)}px`;
  if (frame) Object.assign(frame.style, { width: `${size[0]}px`, height: `${Math.round(size[1])}px`, transform: `scale(${s})` });
}

function boot() {
  // The app plays its splash once per tab; the visitor came to see the app, not the splash.
  try { sessionStorage.setItem('roalt.splash', '1'); } catch (e) {}
  frame = document.createElement('iframe');
  frame.title = 'RoALT, running on sample data';
  frame.src = 'try/?scenario=busy';
  win.append(frame);
  fit();
  ready = new Promise((resolve) => {
    frame.addEventListener('load', async () => {
      // Wait for the app to draw its island, then for its first news load: with unread news,
      // Home switches itself to the News tab, which would undo a click made before it.
      for (let t = 0; t < 60; t++) {
        const doc = frame.contentDocument;
        if (doc && doc.querySelector('button[aria-label^="Home"]')) break;
        await sleep(150);
      }
      await sleep(1000);
      resolve(frame.contentDocument);
    });
  });
}

async function goTo(place) {
  status.textContent = 'Starting RoALT…';
  const doc = await ready;
  if (openPlace !== place) return;
  for (const step of ROUTES[place]) {
    if (Array.isArray(step)) typeIn(doc, ...step); else await pressIn(doc, step);
    await sleep(420);
  }
  win.classList.add('ready');
  status.textContent = 'RoALT, on sample accounts and games.';
}

function zoom(el, out) {
  const r = el?.getBoundingClientRect();
  if (!r || reduced || !r.width || r.bottom < 0 || r.top > innerHeight) {
    return win.animate([{ opacity: out ? 1 : 0 }, { opacity: out ? 0 : 1 }], { duration: 220, easing: 'ease-out' }).finished;
  }
  const a = r, b = win.getBoundingClientRect();
  const t = `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`;
  const frames = [{ transform: t, borderRadius: '24px' }, { transform: 'none', borderRadius: '12px' }];
  if (out) frames.reverse();
  return win.animate(frames, { duration: out ? 380 : 560, easing: 'cubic-bezier(.2, .8, .2, 1)' }).finished;
}

let gen = 0; // a close still animating must not hide a demo opened again meanwhile
function show(place, src) {
  place = ROUTES[place] ? place : 'home';
  gen++;
  openPlace = place;
  from = src || from;
  shot.src = `assets/ui/${SHOTS[place]}.webp`;
  win.classList.remove('ready');
  demo.hidden = false;
  document.body.classList.add('demo-open');
  hideLabel();
  if (!frame) boot(); else fit();
  [demo, win].forEach((el) => el.getAnimations().forEach((a) => a.cancel()));
  demo.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
  zoom(from, false);
  $('#demo-close').focus({ preventScroll: true });
  goTo(place);
}

async function hide() {
  if (demo.hidden) return;
  const mine = ++gen;
  openPlace = null;
  // A page in the background may not run animations: give up waiting after half a second.
  await Promise.race([
    Promise.all([zoom(from, true), demo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' }).finished]),
    sleep(500),
  ]).catch(() => {});
  if (mine !== gen) return;
  demo.getAnimations().forEach((a) => a.cancel());
  demo.hidden = true;
  document.body.classList.remove('demo-open');
  (from && from.getClientRects().length ? from : $('#deck .card'))?.focus({ preventScroll: true });
}

// The demo has its own address (#try/servers), so it can be linked and Back closes it.
function openDemo(place, src) {
  history.pushState({ demo: true }, '', `#try/${place}`);
  show(place, src);
}
function closeDemo() {
  if (history.state?.demo) history.back();
  else { history.replaceState(null, '', location.pathname + location.search); hide(); }
}
const route = () => {
  const m = location.hash.match(/^#try(?:\/(\w+))?/);
  if (m) show(m[1] || 'home', from); else hide();
};
if (demo) {
  addEventListener('popstate', route);
  addEventListener('resize', () => { if (!demo.hidden) fit(); });
  $('#demo-close').addEventListener('click', closeDemo);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !demo.hidden) closeDemo(); });
  if (location.hash.startsWith('#try')) route();
}

// ---------- Features: one list, shown as a tree (wide screens) or a grid ----------

const catalog = $('#features');
if (catalog) {
  const stage = $('#tree-stage');
  const wires = $('#wires');
  const feats = $$('.feat', catalog);
  const nodes = $$('.node', catalog);
  const chips = $$('.filters .chip', catalog);
  const viewBtns = $$('.views .icon-btn', catalog);
  const wide = matchMedia('(min-width: 1001px)');
  let userView = null;

  feats.forEach((f) => {
    const img = $('img', f);
    img.parentElement.insertBefore(Object.assign(document.createElement('span'), { className: 'crop' }), img).append(img);
    crop(img, f.dataset.crop);
    const a = Object.assign(document.createElement('a'), { className: 'see', href: 'try/?scenario=busy', textContent: 'See it in the app' });
    a.setAttribute('aria-label', `See ${$('h3', f).textContent} in the app`);
    a.addEventListener('click', (e) => { e.preventDefault(); openDemo(f.dataset.place, $('.crop', f)); });
    f.append(a);
    f.addEventListener('pointermove', (e) => {
      if (catalog.dataset.view === 'tree' && e.pointerType === 'mouse') showLabel(e.clientX, e.clientY, $('h3', f).textContent, $('p', f).textContent, $('.crop', f));
    });
    f.addEventListener('pointerleave', hideLabel);
  });

  // The tree: the root, its six branches, and each branch's features in a row (or two) to its right.
  const PILL = 34, ROW = 44, BLOCK = 22;
  const at = (el, x, y) => { el.style.transform = `translate(${x}px, ${y}px)`; el.dataset.x = x; el.dataset.y = y; };
  function layout() {
    if (catalog.dataset.view !== 'tree') return;
    const W = stage.clientWidth, x0 = Math.max(...nodes.slice(1).map((n) => n.offsetWidth)) + 260;
    let y = 0;
    nodes.slice(1).forEach((n) => {
      const mine = feats.filter((f) => f.dataset.group === n.dataset.group);
      let x = x0, top = y;
      mine.forEach((f) => {
        if (x + f.offsetWidth > W && x > x0) { x = x0; y += ROW; }
        at(f, x, y);
        x += f.offsetWidth + 10;
      });
      at(n, 150, (top + y) / 2);
      y += ROW + BLOCK;
    });
    const h = y - BLOCK - ROW + PILL;
    at(nodes[0], 0, h / 2 - PILL / 2);
    stage.style.setProperty('--tree-h', `${h}px`);
    drawWires();
  }
  const mid = (el) => [Number(el.dataset.x), Number(el.dataset.y) + PILL / 2];
  const curve = ([x1, y1], [x2, y2], cls = '') => `<path class="${cls}" d="M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}"/>`;
  function drawWires() {
    if (catalog.dataset.view !== 'tree') return;
    const g = catalog.dataset.group;
    const out = (el) => { const [x, y] = mid(el); return [x + el.offsetWidth, y]; };
    let d = nodes.slice(1).map((n) => curve(out(nodes[0]), mid(n))).join('');
    feats.forEach((f) => {
      const n = nodes.find((x) => x.dataset.group === f.dataset.group);
      d += curve(out(n), mid(f), g === 'all' || g === f.dataset.group ? '' : 'off');
    });
    wires.innerHTML = d;
  }
  function setGroup(g) {
    catalog.dataset.group = g;
    nodes.concat(chips).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.group === g)));
    feats.forEach((f) => f.classList.toggle('off', g !== 'all' && f.dataset.group !== g));
    drawWires();
  }
  function setView(v) {
    catalog.dataset.view = v;
    viewBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
    feats.forEach((f) => { if (v === 'grid') f.style.transform = ''; });
    layout();
  }
  nodes.concat(chips).forEach((b) => b.addEventListener('click', () => setGroup(b.dataset.group)));
  nodes.forEach((b) => b.addEventListener('pointerenter', () => { if (catalog.dataset.view === 'tree') setGroup(b.dataset.group); }));
  viewBtns.forEach((b) => b.addEventListener('click', () => { userView = b.dataset.view; setView(userView); }));
  const auto = () => setView(userView && wide.matches ? userView : wide.matches ? 'tree' : 'grid');
  wide.addEventListener('change', auto);
  addEventListener('resize', () => { layout(); });
  auto();
  watch(catalog);
}

// ---------- How it works: the window follows the step you are reading ----------

const steps = $$('#steps li');
if (steps.length) {
  const pics = $$('#how-pic img');
  const set = (k) => {
    steps.forEach((s, i) => s.classList.toggle('on', i === k));
    pics.forEach((p, i) => p.classList.toggle('on', i === k));
  };
  set(0);
  steps.forEach((s, i) => s.addEventListener('pointerenter', () => set(i)));
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) set(steps.indexOf(e.target)); }), { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach((s) => io.observe(s));
}

// ---------- Contact: copy the address, and draft a mailto from the composer. Nothing is sent from the page. ----------

const EMAIL = 'business@roalt.dev';
const copyBtn = $('#copy');
if (copyBtn) {
  let timer;
  copyBtn.addEventListener('click', () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(EMAIL).then(() => {
      copyBtn.querySelector('span').textContent = 'Copied';
      clearTimeout(timer);
      timer = setTimeout(() => { copyBtn.querySelector('span').textContent = 'Copy address'; }, 1800);
    }, () => {});
  });
}
const composer = $('#composer');
if (composer) {
  const chips = $$('[data-topic]', composer);
  let topic = 'Business';
  const draft = () => {
    const name = $('#c-name', composer).value.trim();
    const reply = $('#c-reply', composer).value.trim();
    const msg = $('#c-msg', composer).value;
    const subject = `[${topic}]${name ? ` from ${name}` : ''}`;
    const body = msg + (reply ? `\n\nReply to: ${reply}` : '');
    $('#c-subject', composer).textContent = subject;
    $('#c-send', composer).href = `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  chips.forEach((c) => c.addEventListener('click', () => {
    topic = c.dataset.topic;
    chips.forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    draft();
  }));
  composer.addEventListener('input', draft);
  draft();
}

pingVisitors();
// Refresh only while the tab is visible. GitHub allows 60 unauthenticated requests an hour per IP.
const every = (ms, fn) => setInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
every(60_000, pingVisitors);
if ($('#stat-dl')) {
  loadReleases();
  loadDiscord();
  every(60_000, loadDiscord);
  every(900_000, loadReleases);
}
