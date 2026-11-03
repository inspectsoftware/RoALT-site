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

// One-click download: point every Download button at the latest setup .exe.
// Falls back to the releases page (the href in the HTML) if GitHub can't be reached.
fetch('https://api.github.com/repos/inspectsoftware/RoALT/releases/latest')
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .then((rel) => {
    const exe = rel.assets.find((a) => /setup.*\.exe$/i.test(a.name) && !/-dev-/i.test(a.name));
    if (!exe) return;
    const mb = (exe.size / 1048576).toFixed(1);
    document.querySelectorAll('[data-download]').forEach((a) => { a.href = exe.browser_download_url; });
    document.querySelectorAll('[data-version]').forEach((s) => { s.textContent = `${rel.tag_name} · ${mb} MB · Windows x64`; });
  })
  .catch(() => {});
