// Browser stand-in for the Electron preload API. The schedule is prebuilt into
// data.json by the GitHub Actions workflow (sportsonline.st sends no CORS headers).

const POLL_MS = 10 * 60 * 1000;

async function fetchData() {
  try {
    const res = await fetch('data.json?v=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    return { schedule: null, channels247: [], fetchedAt: Date.now(), error: `Gagal memuat jadwal: ${err.message}` };
  }
}

window.api = {
  getSchedule: () => fetchData(),
  adblockReady: async () => true,
  getBlockedCount: async () => 'pakai uBlock Origin',
  onSchedule: (cb) => setInterval(async () => cb(await fetchData()), POLL_MS),
  onBlocked: () => {},
  openExternal: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
  // The players refuse to run in a sandboxed iframe ("Sandbox not allowed"), so the web
  // build can't block their pop-ups itself; a browser adblocker (uBlock Origin) is needed.
  // The desktop app has full network-level blocking.
  createPlayer: () => {
    const frame = document.createElement('iframe');
    frame.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
    frame.setAttribute('referrerpolicy', 'origin');
    return frame;
  },
};
