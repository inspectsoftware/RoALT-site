const root = document.documentElement;
const $ = (s) => document.querySelector(s);
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const getJSON = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

// The dial: press the knob for light or dark; turn it (drag, wheel, arrow keys) or tap a dot for the accent.
const ACCENTS = ['lime', 'blue', 'orange', 'pink'];
const ANGLES = [-150, -110, -70, -30]; // where each accent's dot sits round the knob
const swatches = document.querySelectorAll('[data-set-accent]');
const markAccent = () => swatches.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setAccent === root.dataset.accent)));
function setAccent(a) {
  root.dataset.accent = a;
  save('accent', a);
  markAccent();
}
const turn = (by) => setAccent(ACCENTS[(ACCENTS.indexOf(root.dataset.accent) + by + ACCENTS.length) % ACCENTS.length]);
swatches.forEach((b) => b.addEventListener('click', () => setAccent(b.dataset.setAccent)));
markAccent();

const knob = document.getElementById('theme-toggle');
let drag = null;
knob.addEventListener('click', () => {
  const dragged = drag && drag.moved;
  drag = null;
  if (dragged) return;
  const t = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = t;
  save('theme', t);
});
knob.addEventListener('keydown', (e) => {
  const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
  if (by) { e.preventDefault(); turn(by); }
});
// A trackpad sends dozens of small wheel events per swipe: add them up, one step per 50 px.
let wheel = 0;
knob.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  e.preventDefault();
  wheel += e.deltaMode ? e.deltaY * 40 : e.deltaY;
  if (Math.abs(wheel) >= 50) { turn(wheel > 0 ? 1 : -1); wheel = 0; }
}, { passive: false });
// A touch drag ends without a click; clear it after the click a mouse drag would send.
const endDrag = () => setTimeout(() => { drag = null; });
knob.addEventListener('pointerup', endDrag);
knob.addEventListener('pointercancel', endDrag);
knob.addEventListener('pointerdown', (e) => {
  const r = knob.getBoundingClientRect();
  drag = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, x: e.clientX, y: e.clientY, moved: false };
  knob.setPointerCapture(e.pointerId);
});
knob.addEventListener('pointermove', (e) => {
  if (!drag || !e.buttons) return;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
  drag.moved = true;
  const a = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx) * 180 / Math.PI;
  const off = (g) => Math.abs(((a - g + 540) % 360) - 180);
  const best = ANGLES.reduce((b, g, i) => (off(g) < off(ANGLES[b]) ? i : b), 0);
  if (ACCENTS[best] !== root.dataset.accent) setAccent(ACCENTS[best]);
});

// Count a number up from what it shows now; jump straight there under reduced motion.
function setCount(name, to) {
  document.querySelectorAll(`[data-count="${name}"]`).forEach((el) => {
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
  let html = '', inList = false;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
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
    document.getElementById('stat-dl').hidden = false;
    const rel = live[0];
    if (!rel) return;
    const exe = rel.assets.find((a) => /setup.*\.exe$/i.test(a.name) && !/-dev-/i.test(a.name));
    if (exe) {
      const mb = (exe.size / 1048576).toFixed(1);
      document.querySelectorAll('[data-download]').forEach((a) => { a.href = exe.browser_download_url; });
      document.querySelectorAll('[data-version]').forEach((s) => { s.textContent = `${rel.tag_name} · ${mb} MB · Windows x64`; });
    }
    if (!newsShown && rel.body) {
      const date = new Date(rel.published_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      document.getElementById('news-title').innerHTML = `RoALT ${esc(rel.tag_name)}<small>Released ${esc(date)}</small>`;
      document.getElementById('news-body').innerHTML = renderNotes(rel.body);
      document.getElementById('news-link').href = rel.html_url;
      document.getElementById('news').hidden = false;
      newsShown = true;
    }
  }).catch(() => {});
}

// Discord: live online and member counts from the invite.
function loadDiscord() {
  return getJSON('https://discord.com/api/v9/invites/qcj68tHKCX?with_counts=true').then((d) => {
    setCount('online', d.approximate_presence_count);
    setCount('members', d.approximate_member_count);
    document.getElementById('stat-dc').hidden = false;
  }).catch(() => {});
}

// Visitors on this page right now, from the Cloudflare Worker in worker/.
// A random id per tab, never stored, so a reload counts as a new visitor for up to 150 s.
const VISITORS_URL = 'https://roalt-visitors.iusethisemailforkrunker.workers.dev'; // deployed from worker/ with npx wrangler deploy; empty hides the count
const tabId = crypto.randomUUID?.() || ''; // missing on Safari < 15.4 and plain http; the Worker then counts nothing
function pingVisitors() {
  if (!VISITORS_URL) return;
  return getJSON(`${VISITORS_URL}/?id=${tabId}`).then((d) => {
    setCount('visitors', d.online);
    document.getElementById('stat-site').hidden = false;
  }).catch(() => {});
}

// Background field: Roblox's Top Trending games as client windows and tiles at three depths.
// Drawn windows first; the Worker's /trending list swaps in real thumbnails when it arrives.
// depth, left %, top %, width px, rotation, kind (w = window, t = tile)
const FIELD = [
  [0, 3, 1.2, 230, -5, 'w'], [1, 84, 11, 290, 4, 'w'], [2, 88, 8.5, 0, -3, 't'], [0, 58, 10.5, 200, 6, 'w'],
  [1, -5, 14, 310, -3, 'w'], [2, 1, 24, 0, 4, 't'], [0, 82, 20, 220, -6, 'w'], [1, 72, 31, 270, 3, 'w'],
  [0, 9, 36, 210, 5, 'w'], [2, 87, 42, 0, -4, 't'], [1, 0, 48, 280, -4, 'w'], [0, 63, 54, 230, 7, 'w'],
  [2, 5, 61, 0, 3, 't'], [1, 79, 64, 300, -3, 'w'], [0, 27, 71, 200, -6, 'w'], [1, -3, 79, 260, 4, 'w'],
  [2, 85, 83, 0, -2, 't'], [0, 60, 89, 220, 5, 'w'], [1, 9, 93, 250, -3, 'w'],
];
const SVGNS = 'http://www.w3.org/2000/svg';
const SCENE = '<rect class="sky" width="160" height="90"/><circle class="orb" cx="112" cy="20" r="7"/><rect class="gnd" y="56" width="160" height="34"/><path class="floor" d="M0 56H160M80 56L20 90M80 56L60 90M80 56L100 90M80 56L140 90M80 56L-40 90M80 56L200 90M0 64H160M0 76H160"/><g class="av" transform="translate(52 30)"><rect x="3" width="10" height="9" rx="1"/><rect y="10" width="16" height="12" rx="1"/><rect x="2" y="23" width="5" height="9"/><rect x="9" y="23" width="5" height="9"/></g>';
const AVATAR = '<rect x="4" y="1" width="10" height="9" rx="1.5"/><rect x="2" y="11" width="14" height="7" rx="1.5"/>';
const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.append(e); return e; };
const svg = (cls, box, inner, parent) => { const s = document.createElementNS(SVGNS, 'svg'); s.setAttribute('class', cls); s.setAttribute('viewBox', box); s.innerHTML = inner; parent.append(s); return s; };
const compact = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}K` : String(n));

function buildField(games) {
  const field = document.getElementById('field');
  if (!field) return;
  field.querySelectorAll('.layer').forEach((l) => l.remove());
  const layers = ['l0', 'l1', 'l2'].map((c) => el('div', `layer ${c}`));
  // Short pages (contact) get every other slot so the windows aren't crowded.
  const slots = document.body.scrollHeight > 3600 ? FIELD : FIELD.filter((_, i) => i % 2 === 0);
  slots.forEach(([d, l, t, w, r, k], i) => {
    const g = games[i % (games.length || 1)];
    const box = el('div', k === 'w' ? 'win' : 'tile', layers[d]);
    Object.assign(box.style, { left: `${l}%`, top: `${t}%`, transform: `rotate(${r}deg)`, animationDelay: `-${(i * 1.7).toFixed(1)}s` });
    if (k === 'w') {
      box.style.width = `${w}px`;
      const bar = el('div', 'win-bar', box);
      el('span', 'win-ico', bar);
      el('span', 'win-t', bar).textContent = g ? g.name : `Client ${String(i + 1).padStart(2, '0')}`;
      const ctl = el('span', 'win-ctl', bar);
      el('i', '', ctl); el('i', '', ctl); el('i', '', ctl);
      if (g) {
        const img = el('img', 'win-img', box);
        Object.assign(img, { loading: 'lazy', decoding: 'async', alt: '', width: 768, height: 432, src: g.img }); // src last, or lazy is ignored
      } else svg('scene', '0 0 160 90', SCENE, box);
      const foot = el('div', 'win-foot', box);
      const label = el('span', '', foot);
      el('b', '', label).textContent = g ? compact(g.playing) : [60, 30, 10][i % 3];
      label.append(g ? ' playing' : ' FPS');
      const pts = Array.from({ length: 10 }, (_, j) => `${j * 6},${(6 + 4.5 * Math.sin(j * 1.3 + i * 2.1)).toFixed(1)}`).join(' ');
      svg('', '0 0 54 12', `<polyline points="${pts}"/>`, foot);
    } else {
      const av = el('span', 'tile-av', box);
      if (g) Object.assign(el('img', '', av), { loading: 'lazy', alt: '', width: 34, height: 34, src: g.img });
      else svg('', '0 0 18 18', AVATAR, av);
      const txt = el('span', '', box);
      el('b', '', txt).textContent = g ? g.name : `alt_${String(i + 1).padStart(2, '0')}`;
      el('span', '', txt).textContent = g ? `${compact(g.playing)} playing` : 'In game';
    }
  });
  field.querySelector('.grain').before(...layers);
}

// Only thumbnails from Roblox's image CDN, as the CSP allows; anything else is dropped.
function loadTrending() {
  if (!VISITORS_URL) return;
  return getJSON(`${VISITORS_URL}/trending`).then((d) => {
    const games = (d.games || []).filter((g) => typeof g.name === 'string' && typeof g.img === 'string'
      && g.img.startsWith('https://tr.rbxcdn.com/') && Number.isFinite(g.playing));
    if (games.length >= 6) buildField(games);
  }).catch(() => {});
}

// Vault dial ticks in the Encrypted vault card.
const ticks = document.getElementById('vault-ticks');
if (ticks) {
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, r2 = i % 4 ? 104 : 98;
    const ln = document.createElementNS(SVGNS, 'line');
    ln.setAttribute('class', i < 14 ? 'tick on' : 'tick');
    [['x1', 118 + Math.cos(a) * 112], ['y1', 118 + Math.sin(a) * 112], ['x2', 118 + Math.cos(a) * r2], ['y2', 118 + Math.sin(a) * r2]]
      .forEach(([k, v]) => ln.setAttribute(k, v.toFixed(1)));
    ticks.append(ln);
  }
}

// The light: one direction for every shadow, swinging from top left to top right down the page.
// Also drives the field's parallax, the hero tilt and the How it works groove.
const how = document.getElementById('how');
let raf = 0, pointerY = -1;
function frame() {
  raf = 0;
  const y = scrollY, vh = innerHeight;
  const p = Math.min(1, y / Math.max(1, root.scrollHeight - vh));
  const ang = (40 + 100 * p) * Math.PI / 180;
  const lx = Math.cos(ang), ly = Math.sin(ang), s = root.style;
  s.setProperty('--sy', y.toFixed(0));
  s.setProperty('--lx', lx.toFixed(3));
  s.setProperty('--ly', ly.toFixed(3));
  s.setProperty('--la', `${(Math.atan2(-lx, ly) * 180 / Math.PI).toFixed(1)}deg`);
  s.setProperty('--tilt', Math.min(1, y / 560).toFixed(3));
  if (pointerY >= 0) s.setProperty('--py', (pointerY + y).toFixed(0));
  if (how) {
    const r = how.getBoundingClientRect();
    s.setProperty('--how', Math.max(0, Math.min(1, (vh * 0.8 - r.top) / (r.height + vh * 0.2))).toFixed(3));
  }
}
const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
if (reduced) { root.style.setProperty('--how', '1'); root.style.setProperty('--tilt', '1'); }
else {
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  // The cursor lights the glass from behind. Mouse only.
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    pointerY = e.clientY;
    root.style.setProperty('--px', e.clientX.toFixed(0));
    schedule();
  }, { passive: true });
  frame();
}

// Contact: copy the address, and draft a mailto from the composer. Nothing is sent from the page.
const EMAIL = 'business@roalt.dev';
const copyBtn = document.getElementById('copy');
if (copyBtn) {
  let timer;
  copyBtn.addEventListener('click', () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(EMAIL).then(() => {
      copyBtn.classList.add('is-pressed');
      copyBtn.querySelector('span').textContent = 'Copied';
      clearTimeout(timer);
      timer = setTimeout(() => { copyBtn.classList.remove('is-pressed'); copyBtn.querySelector('span').textContent = 'Copy address'; }, 1800);
    }, () => {});
  });
}
const composer = document.getElementById('composer');
if (composer) {
  const chips = composer.querySelectorAll('[data-topic]');
  let topic = 'Business';
  const draft = () => {
    const name = composer.querySelector('#c-name').value.trim();
    const reply = composer.querySelector('#c-reply').value.trim();
    const msg = composer.querySelector('#c-msg').value;
    const subject = `[${topic}]${name ? ` from ${name}` : ''}`;
    const body = msg + (reply ? `\n\nReply to: ${reply}` : '');
    composer.querySelector('#c-subject').textContent = subject;
    composer.querySelector('#c-send').href = `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };
  chips.forEach((c) => c.addEventListener('click', () => {
    topic = c.dataset.topic;
    chips.forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
    draft();
  }));
  composer.addEventListener('input', draft);
  draft();
}

buildField([]);
loadTrending();
pingVisitors();
// Refresh only while the tab is visible. GitHub allows 60 unauthenticated requests an hour per IP.
const every = (ms, fn) => setInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
every(60_000, pingVisitors);
if (document.getElementById('stat-dl')) {
  loadReleases();
  loadDiscord();
  every(60_000, loadDiscord);
  every(900_000, loadReleases);
}
