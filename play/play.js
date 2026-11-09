// /play?place=<id>[&job=<uuid>]: a game or server shared from RoALT. Hands it to roalt://, which
// opens RoALT on Play with it filled in (the app checks it again). Fetches nothing.
const q = new URLSearchParams(location.search);
const place = q.get('place') || '';
const job = q.get('job');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (/^[1-9]\d{0,18}$/.test(place) && (job === null || UUID.test(job))) {
  const j = job && job.toLowerCase();
  const app = `roalt://play?place=${place}` + (j ? `&job=${j}` : '');
  document.getElementById('open').href = app;
  document.getElementById('roblox').href = j
    ? `https://www.roblox.com/games/start?placeId=${place}&gameInstanceId=${j}`
    : `https://www.roblox.com/games/${place}`;
  document.getElementById('what').textContent = j ? `Place ${place}, server ${j.slice(0, 8)}…` : `Place ${place}`;
  document.getElementById('ok').hidden = false;
  location.href = app;
} else {
  document.getElementById('bad').hidden = false;
}
