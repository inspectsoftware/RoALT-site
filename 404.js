// 404 page: theme toggle and the address that was missing. Fetches nothing.
const root = document.documentElement;
document.getElementById('theme-toggle').addEventListener('click', () => {
  const t = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch (e) {}
});
let path = location.pathname;
try { path = decodeURIComponent(path); } catch (e) {} // a malformed %xx stays as typed
document.getElementById('nf-path').textContent = location.host + path;
