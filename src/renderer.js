const $ = (id) => document.getElementById(id);

// Rough event lengths, used for the LIVE badge and hiding finished events.
const DURATION_H = { Football: 2.25, Cricket: 9, 'Olympic Sports': 8, Golf: 8, Cycling: 6, Motorsport: 3, 'Fight Sports': 4 };
const durationMs = (sport) => (DURATION_H[sport] || 3) * 3600e3;

// Hide the wrapper page's banner overlay and let the real player fill the view.
const PLAYER_CSS = `
  html, body { margin:0 !important; padding:0 !important; width:100%; height:100%; background:#000 !important; overflow:hidden !important; }
  #html1, #button1, img[src*="SCCfwxq"], a[target="_blank"] img { display:none !important; }
  body > iframe { position:fixed !important; inset:0 !important; width:100vw !important; height:100vh !important; border:0 !important; z-index:2147483647 !important; }
`;

const state = {
  tab: 'schedule',
  data: null,
  sport: 'Semua',
  query: '',
  hidePast: true,
  current: null, // { title, sport, streams, eventId }
  streamUrl: null,
};

// All times are shown in WIB, whatever the computer's own timezone is.
const TZ = 'Asia/Jakarta';
const timeFmt = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat('id-ID', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });

function status(ev, now = Date.now()) {
  if (now >= ev.start - 5 * 60e3 && now <= ev.start + durationMs(ev.sport)) return 'live';
  if (now > ev.start + durationMs(ev.sport)) return 'past';
  if (ev.start - now <= 60 * 60e3) return 'soon';
  return 'upcoming';
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

function renderChips() {
  const box = $('sports');
  box.replaceChildren();
  if (state.tab !== 'schedule' || !state.data?.schedule) return;
  const counts = {};
  for (const e of state.data.schedule.events) counts[e.sport] = (counts[e.sport] || 0) + 1;
  const sports = ['Semua', ...Object.keys(counts).sort((a, b) => counts[b] - counts[a])];
  for (const s of sports) {
    box.append(el('button', {
      class: 'chip' + (s === state.sport ? ' active' : ''),
      onclick: () => { state.sport = s; render(); },
    }, s, s !== 'Semua' ? el('small', {}, String(counts[s])) : null));
  }
}

function renderSchedule() {
  const list = $('list');
  list.replaceChildren();
  const events = state.data?.schedule?.events || [];
  const q = state.query.toLowerCase();
  const now = Date.now();

  const shown = events.filter((e) =>
    (state.sport === 'Semua' || e.sport === state.sport) &&
    (!q || `${e.title} ${e.sport}`.toLowerCase().includes(q)) &&
    (!state.hidePast || status(e, now) !== 'past'));

  if (!shown.length) {
    list.append(el('div', { class: 'empty' }, events.length ? 'Tidak ada pertandingan yang cocok.' : 'Jadwal belum tersedia.'));
    return;
  }

  let lastDay = '';
  for (const e of shown) {
    const day = dayFmt.format(new Date(e.start));
    if (day !== lastDay) { list.append(el('div', { class: 'day' }, `${day} · WIB`)); lastDay = day; }
    const st = status(e, now);
    const badge = st === 'live' ? el('span', { class: 'badge live' }, 'LIVE')
      : st === 'soon' ? el('span', { class: 'badge soon' }, 'SEGERA') : null;
    const langs = [...new Set(e.streams.map((s) => s.lang).filter(Boolean))].join(', ');
    list.append(el('button', {
      class: `event ${st}` + (state.current?.eventId === e.id ? ' active' : ''),
      onclick: () => play({ title: e.title, sport: e.sport, streams: e.streams, eventId: e.id }),
    },
      el('div', { class: 'time' }, timeFmt.format(new Date(e.start))),
      el('div', {},
        el('div', { class: 'title' }, e.title, badge),
        el('div', { class: 'meta' }, `${e.sport} · ${e.streams.length} link${langs ? ' · ' + langs : ''}`))));
  }
}

function renderChannels() {
  const list = $('list');
  list.replaceChildren();
  const q = state.query.toLowerCase();
  const channels = (state.data?.channels247 || []).filter((c) => !q || c.name.toLowerCase().includes(q));
  if (!channels.length) { list.append(el('div', { class: 'empty' }, 'Tidak ada channel.')); return; }
  list.append(el('div', { class: 'day' }, 'Siaran 24 jam'));
  for (const c of channels) {
    list.append(el('button', {
      class: 'event' + (state.streamUrl === c.url ? ' active' : ''),
      onclick: () => play({ title: c.name, sport: 'Channel 24/7', streams: [{ url: c.url, name: c.name, lang: '' }], eventId: c.url }),
    }, el('div', { class: 'time' }, '24/7'), el('div', {}, el('div', { class: 'title' }, c.name))));
  }
}

function renderStatus() {
  const d = state.data;
  const node = $('updated');
  node.className = d?.error ? 'err' : '';
  if (d?.error) node.textContent = d.error;
  else if (d?.schedule) node.textContent = `Update situs: ${d.schedule.updated || '-'} · diambil ${timeFmt.format(new Date(d.fetchedAt))} WIB`;
}

function renderStreams() {
  const box = $('streams');
  box.replaceChildren();
  if (!state.current || state.current.streams.length < 2) return;
  state.current.streams.forEach((s, i) => {
    box.append(el('button', {
      class: 'stream' + (s.url === state.streamUrl ? ' active' : ''),
      onclick: () => loadStream(s.url),
    }, `Link ${i + 1}: ${s.name}`, el('small', {}, s.lang || '—')));
  });
}

function render() {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.tab));
  $('hidePast').parentElement.style.display = state.tab === 'schedule' ? '' : 'none';
  renderChips();
  state.tab === 'schedule' ? renderSchedule() : renderChannels();
  renderStatus();
  renderStreams();
}

// The web build supplies its own player (a sandboxed iframe) via window.api.createPlayer.
function getPlayer() {
  let player = document.querySelector('#playerWrap .player-frame');
  if (player) return player;
  player = window.api.createPlayer ? window.api.createPlayer() : createWebview();
  player.classList.add('player-frame');
  $('placeholder').style.display = 'none';
  $('playerWrap').append(player);
  return player;
}

function createWebview() {
  const wv = document.createElement('webview');
  wv.setAttribute('partition', 'persist:player');
  wv.setAttribute('httpreferrer', 'https://sportsonline.st/');
  wv.setAttribute('webpreferences', 'contextIsolation=yes, nodeIntegration=no');
  // No "allowpopups" attribute: pop-ups are refused inside the webview.
  wv.addEventListener('dom-ready', () => {
    wv.insertCSS(PLAYER_CSS);
    wv.executeJavaScript(`
      document.querySelectorAll('#html1, #button1').forEach(n => n.remove());
      window.open = () => null;
      true;
    `).catch(() => {});
  });
  return wv;
}

async function loadStream(url) {
  state.streamUrl = url;
  renderStreams();
  await window.api.adblockReady();
  if (state.streamUrl === url) getPlayer().src = url;
  if (state.tab === 'channels') renderChannels();
}

function play(item) {
  state.current = item;
  $('nowSport').textContent = item.sport;
  $('nowTitle').textContent = item.title;
  $('reload').disabled = false;
  $('fullscreen').disabled = false;
  $('external').disabled = false;
  loadStream(item.streams[0].url);
  render();
}

async function refresh(force) {
  $('refresh').classList.add('spin');
  try { state.data = await window.api.getSchedule(force); } finally { $('refresh').classList.remove('spin'); }
  render();
}

// Wiring
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => { state.tab = t.dataset.tab; render(); }));
$('search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
$('hidePast').addEventListener('change', (e) => { state.hidePast = e.target.checked; render(); });
$('refresh').addEventListener('click', () => refresh(true));
$('reload').addEventListener('click', () => {
  const player = document.querySelector('#playerWrap .player-frame');
  if (player?.reload) player.reload();
  else if (player) player.src = state.streamUrl;
});
$('external').addEventListener('click', () => state.streamUrl && window.api.openExternal(state.streamUrl));
$('fullscreen').addEventListener('click', () => $('playerWrap').requestFullscreen?.());
document.addEventListener('keydown', (e) => { if (e.key === 'f' && e.target.tagName !== 'INPUT' && state.current) $('playerWrap').requestFullscreen?.(); });

window.api.onSchedule((data) => { state.data = data; render(); });
window.api.onBlocked((n) => { $('blocked').textContent = `🛡 ${n}`; });
window.api.getBlockedCount().then((n) => { $('blocked').textContent = `🛡 ${n}`; });

setInterval(render, 60e3); // keep LIVE badges current
refresh(false);
