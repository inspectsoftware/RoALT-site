// Set theme before paint so there is no flash. A file, not inline, so the CSP needs no 'unsafe-inline'.
// Storage can throw (site data blocked), so it is read on its own and the defaults still apply.
var saved = {};
try { saved = { theme: localStorage.getItem('theme'), accent: localStorage.getItem('accent') }; } catch (e) {}
document.documentElement.dataset.theme = saved.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
document.documentElement.dataset.accent = saved.accent || 'lime';
