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
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
function renderNotes(md) {
  let html = '', inList = false, code = null, text = null;
  const flush = () => {
    if (text) html += text.item ? `<li>${inline(text.words)}</li>` : `<p>${inline(text.words)}</p>`;
    text = null;
  };
  const closeList = () => { flush(); if (inList) html += '</ul>'; inList = false; };
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    // Fenced blocks (the release's SHA-256 sums) stay as code, wrapped so they never widen the page.
    if (/^(```|~~~)/.test(line)) {
      if (code === null) { closeList(); code = []; }
      else { html += `<pre><code>${esc(code.join('\n'))}</code></pre>`; code = null; }
      continue;
    }
    if (code !== null) { code.push(raw); continue; }
    const li = line.match(/^[-*] (.*)/);
    if (li) {
      flush();
      if (!inList) { html += '<ul>'; inList = true; }
      text = { item: true, words: li[1] };
    } else if (!line || line === '---') flush();
    else if (/^#{1,6} /.test(line)) { closeList(); html += `<h3>${inline(line.replace(/^#+ /, ''))}</h3>`; }
    else if (text) text.words += ` ${line}`;
    else { closeList(); text = { item: false, words: line }; }
  }
  closeList();
  return html;
}

// Every release ends with the same install and checksum lines: the changelog leaves them out.
const changesOnly = (body) => (body || '').split(/^(?:No Authenticode signature|Unsigned build|Code signed\.)/m)[0].trim();

function showLog(releases) {
  $('#log-nav').innerHTML = releases.map((r) => `<li><a href="#${esc(r.tag_name)}">${esc(r.tag_name.replace(/^v/, ''))}</a></li>`).join('');
  $('#log-list').innerHTML = releases.map((r) => {
    const date = new Date(r.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
    const notes = changesOnly(r.body);
    return `<article class="log-entry" id="${esc(r.tag_name)}">
      <header><h2>${esc(r.tag_name.replace(/^v/, ''))}</h2><time datetime="${esc(r.published_at)}">${date}</time></header>
      <div class="notes">${notes ? renderNotes(notes) : '<p>No notes were written for this release.</p>'}</div>
    </article>`;
  }).join('');
  $('#log-status').hidden = true;
  $('#log').hidden = false;
  document.getElementById(location.hash.slice(1))?.scrollIntoView();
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
    $$('[data-stat="dl"]').forEach((el) => { el.hidden = false; });
    const rel = live[0];
    if (!rel) return;
    if ($('#log')?.hidden) showLog(live);
    const exe = rel.assets.find((a) => /setup.*\.exe$/i.test(a.name) && !/-dev-/i.test(a.name));
    if (exe) {
      const mb = (exe.size / 1048576).toFixed(1);
      $$('[data-download]').forEach((a) => { a.href = exe.browser_download_url; });
      $$('[data-version]').forEach((s) => { s.textContent = `${rel.tag_name} · ${mb} MB`; });
    }
    const ships = (end) => rel.assets.some((a) => a.name.endsWith(end));
    $$('[data-beta]').forEach((el) => { el.hidden = !(ships('.AppImage') && ships('.dmg')); });
    if (!newsShown && rel.body && $('#news')) {
      const date = new Date(rel.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      $('#news-version').textContent = rel.tag_name.replace(/^v/, '');
      $('#news-date').textContent = `RoALT ${rel.tag_name}, released ${date}.`;
      $('#news-body').innerHTML = renderNotes(rel.body);
      $('#news').hidden = false;
      newsShown = true;
      watch($('#news'));
    }
  }).catch(() => {
    if ($('#log')?.hidden) $('#log-status').textContent = "The notes couldn't be loaded. Try again later, or read them on GitHub below.";
  });
}

// Discord: live online count from the invite.
function loadDiscord() {
  return getJSON('https://discord.com/api/v9/invites/qcj68tHKCX?with_counts=true').then((d) => {
    setCount('online', d.approximate_presence_count);
    $$('[data-stat="dc"]').forEach((el) => { el.hidden = false; });
  }).catch(() => {});
}

// Visitors on this page right now, from the Cloudflare Worker in worker/.
// A random id per tab, never stored, so a reload counts as a new visitor for up to 150 s.
const VISITORS_URL = 'https://roalt-visitors.iusethisemailforkrunker.workers.dev'; // deployed from worker/ with npx wrangler deploy; empty hides the count
const tabId = crypto.randomUUID?.() || ''; // missing on Safari < 15.4 and plain http; the Worker then counts nothing
function pingVisitors() {
  if (!VISITORS_URL || !$('[data-stat="site"]')) return;
  return getJSON(`${VISITORS_URL}/?id=${tabId}`).then((d) => {
    setCount('visitors', d.online);
    $$('[data-stat="site"]').forEach((el) => { el.hidden = false; });
  }).catch(() => {});
}

// ---------- Entrances: heading, then text, then picture, once per section ----------

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    $$('.rise', e.target).forEach((el, i) => {
      el.style.transitionDelay = `${Math.min(i, 8) * 75}ms`;
      el.classList.add('in');
      el.addEventListener('transitionend', () => { el.style.transitionDelay = ''; }, { once: true });
    });
  }
}, { rootMargin: '0px 0px -12% 0px' });
function watch(sec) {
  if (reduced || !sec) return;
  $$(':scope > .head > *, :scope > h2, :scope > .giant, :scope > .film, .how-text > h2, .steps > li, .run, .tiles > li, .news-row > *, .lists > div, .qs > details, .close-row > *', sec)
    .forEach((el) => el.classList.add('rise'));
  seen.observe(sec);
}
$$('main > .sec, main > .close').forEach((s) => { if (!s.hidden) watch(s); });

// ---------- The deck: RoALT windows that change under the cursor, picked by the island ----------

const deck = $('#deck');
const label = $('#cursor-label');
// A frame shows the part of its window that proves it: "x y zoom", the focus point in % and how far in.
// Set through CSSOM: the CSP has no 'unsafe-inline', so no style attributes.
function crop(img, spec) {
  const [x, y, z] = spec.split(' ').map(Number);
  img.style.objectPosition = `${x}% ${y}%`;
  img.style.transformOrigin = `${x}% ${y}%`;
  img.style.setProperty('--crop-t', `scale(${z})`);
}

let labelSize = null;
function showLabel(x, y, name, tag) {
  if ($('b', label).textContent !== name) {
    $('b', label).textContent = name;
    $('.txt span', label).textContent = tag;
    labelSize = null;
  }
  labelSize ??= [label.offsetWidth, label.offsetHeight];
  const [w, h] = labelSize;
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
    if (Math.abs(dx) > 40) { e.preventDefault(); swiped = true; setTimeout(() => { swiped = false; }); pick(cur + (dx < 0 ? 1 : -1)); }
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
  browse: ['Browse', 'Popular'], mods: ['More tools', 'Modpacks'], remote: ['Settings', 'Remote'],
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
      frame.contentWindow.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !demo.hidden) closeDemo(); });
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
  $$('main, header.bar').forEach((el) => { el.inert = true; });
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
  $$('main, header.bar').forEach((el) => { el.inert = false; });
  (from?.getClientRects().length && !from.closest('[aria-hidden="true"]') ? from : $('#deck .card[data-depth="0"]'))?.focus({ preventScroll: true });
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

// ---------- Videos: YouTube loads only when asked for, so its megabyte stays off the first load ----------

$$('[data-yt]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  const f = Object.assign(document.createElement('iframe'), {
    src: `https://www.youtube-nocookie.com/embed/${a.dataset.yt}?autoplay=1`,
    title: a.dataset.title,
    allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
    referrerPolicy: 'strict-origin-when-cross-origin',
    allowFullscreen: true,
  });
  const box = Object.assign(document.createElement('div'), { className: 'film' });
  box.append(f);
  a.replaceWith(box);
  f.focus();
}));

// ---------- The wall around the deck: each tile opens its place in the live demo ----------

$$('.stage .win').forEach((w) => w.addEventListener('click', (e) => {
  e.preventDefault();
  openDemo(w.dataset.place, w);
}));

// ---------- Features: 42 frames, a readout beside them on wide screens, a loupe that shows a frame in its window ----------

const frames = $$('.frame');
if (frames.length) {
  const total = frames.length;
  const shotURL = (place) => `assets/ui/${place}.webp`;
  const data = frames.map((f, i) => ({
    el: f,
    n: i + 1,
    place: f.dataset.place,
    spec: f.dataset.crop,
    title: $('h4', f).textContent,
    desc: $('p', f).innerHTML,
    group: $('h3', f.closest('.run')).firstChild.textContent.trim(),
    shot: $('.shot', f),
  }));
  data.forEach((d) => {
    crop($('img', d.el), d.spec);
    d.shot.setAttribute('aria-label', `Frame ${d.n}, ${d.title}: open it large`);
  });

  const readout = $('#readout');
  const wideSheet = matchMedia('(min-width: 1100px)');
  let current = 0;
  function setCurrent(i) {
    current = (i + total) % total;
    const d = data[current];
    frames.forEach((f, k) => f.classList.toggle('is-current', k === current && !readout.hidden));
    if (readout.hidden) return;
    const img = $('#readout-img');
    img.src = shotURL(d.place);
    crop(img, d.spec);
    $('#readout-meta').textContent = `Frame ${d.n} of ${total} · ${d.group}`;
    $('#readout-title').textContent = d.title;
    $('#readout-desc').innerHTML = d.desc;
  }
  const placeReadout = () => {
    readout.hidden = !wideSheet.matches;
    setCurrent(current);
  };
  wideSheet.addEventListener('change', placeReadout);
  placeReadout();

  const loupe = $('#loupe');
  const loupeImg = $('#loupe-img');
  const mark = $('#loupe-mark');
  let shown = 0;
  function paint(i) {
    shown = (i + total) % total;
    const d = data[shown];
    const [x, y, z] = d.spec.split(' ').map(Number);
    const c = $('.crop', d.el);
    const aspect = c.clientWidth / c.clientHeight || 1.6;
    const w = Math.min(1, aspect / 1.6) / z, h = Math.min(1, 1.6 / aspect) / z;
    loupeImg.src = shotURL(d.place);
    loupeImg.alt = `RoALT's ${d.place} window, with the part that shows ${d.title.toLowerCase()} marked`;
    Object.assign(mark.style, {
      left: `${x * (1 - w)}%`,
      top: `${y * (1 - h)}%`,
      width: `${w * 100}%`,
      height: `${h * 100}%`,
    });
    $('#loupe-count').textContent = `Frame ${d.n} of ${total} · ${d.group}`;
    $('#loupe-title').textContent = d.title;
    $('#loupe-desc').innerHTML = d.desc;
    if (!readout.hidden) setCurrent(shown);
  }
  function openLoupe(i) {
    paint(i);
    if (!loupe.open) loupe.showModal();
    $('#loupe-close').focus();
  }

  data.forEach((d, i) => {
    d.shot.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setCurrent(i); });
    d.shot.addEventListener('focus', () => setCurrent(i));
    d.shot.addEventListener('click', (e) => { e.preventDefault(); openLoupe(i); });
  });
  $('#readout-open').addEventListener('click', () => openLoupe(current));
  $('#readout-live').addEventListener('click', (e) => {
    e.preventDefault();
    openDemo(data[current].place, e.currentTarget);
  });

  loupe.addEventListener('close', () => { if (demo.hidden) data[shown].shot.focus({ preventScroll: true }); });
  $('#loupe-close').addEventListener('click', () => loupe.close());
  $('#loupe-prev').addEventListener('click', () => paint(shown - 1));
  $('#loupe-next').addEventListener('click', () => paint(shown + 1));
  loupe.addEventListener('keydown', (e) => {
    if (e.target.closest('a')) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); paint(shown - 1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); paint(shown + 1); }
  });
  loupe.addEventListener('click', (e) => { if (e.target === loupe) loupe.close(); });
  $('#loupe-live').addEventListener('click', (e) => {
    e.preventDefault();
    const d = data[shown];
    loupe.close();
    openDemo(d.place, d.shot);
  });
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
if ($('#log')) loadReleases();
if ($('[data-stat="dl"]')) {
  loadReleases();
  loadDiscord();
  every(60_000, loadDiscord);
  every(900_000, loadReleases);
}
