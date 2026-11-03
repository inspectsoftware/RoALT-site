// Set theme before paint so there is no flash. A file, not inline, so the CSP needs no 'unsafe-inline'.
try {
  var t = localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = t;
  document.documentElement.dataset.accent = localStorage.getItem('accent') || 'lime';
} catch (e) {}
