// 404 page: show the address that was missing. Fetches nothing.
let path = location.pathname;
try { path = decodeURIComponent(path); } catch (e) {} // a malformed %xx stays as typed
document.getElementById('nf-path').textContent = location.host + path;
