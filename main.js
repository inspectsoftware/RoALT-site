const root = document.documentElement;
const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

// Theme toggle
document.getElementById('theme-toggle').addEventListener('click', () => {
  const t = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = t;
  save('theme', t);
});

// Accent swatches
const swatches = document.querySelectorAll('[data-set-accent]');
const markAccent = () => swatches.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.setAccent === root.dataset.accent)));
swatches.forEach((b) => b.addEventListener('click', () => {
  root.dataset.accent = b.dataset.setAccent;
  save('accent', b.dataset.setAccent);
  markAccent();
}));
markAccent();

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const getJSON = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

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
const tabId = crypto.randomUUID();
function pingVisitors() {
  if (!VISITORS_URL) return;
  return getJSON(`${VISITORS_URL}/?id=${tabId}`).then((d) => {
    setCount('visitors', d.online);
    document.getElementById('stat-site').hidden = false;
  }).catch(() => {});
}

loadReleases();
loadDiscord();
pingVisitors();
// Refresh only while the tab is visible. GitHub allows 60 unauthenticated requests an hour per IP.
const every = (ms, fn) => setInterval(() => { if (document.visibilityState === 'visible') fn(); }, ms);
every(60_000, loadDiscord);
every(900_000, loadReleases);
every(60_000, pingVisitors);
