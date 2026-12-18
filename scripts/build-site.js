// Builds the static GitHub Pages site into _site/: shared UI from src/ plus a
// freshly fetched schedule in data.json. Exits non-zero if the schedule can't be
// fetched, so the previous deployment stays live.

const fs = require('fs');
const path = require('path');
const schedule = require('../src/schedule');

const root = path.join(__dirname, '..');
const out = path.join(root, '_site');

async function main() {
  const parsed = schedule.parse(await schedule.fetchText(schedule.SOURCE));
  if (!parsed.events.length) throw new Error('Schedule parsed to zero events');

  let channels247 = [];
  if (parsed.channels247Url) {
    try { channels247 = schedule.parse247(await schedule.fetchText(parsed.channels247Url)); }
    catch (err) { console.warn('24/7 list unavailable:', err.message); }
  }

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out);

  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8')
    .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https:" />`)
    .replace('<script src="renderer.js"></script>', '<script src="api.js"></script>\n  <script src="renderer.js"></script>');
  fs.writeFileSync(path.join(out, 'index.html'), html);

  for (const f of ['src/renderer.js', 'src/styles.css', 'web/api.js']) {
    fs.copyFileSync(path.join(root, f), path.join(out, path.basename(f)));
  }
  fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify({ schedule: parsed, channels247, fetchedAt: Date.now(), error: null }));
  fs.writeFileSync(path.join(out, '.nojekyll'), '');

  console.log(`Built _site: ${parsed.events.length} events, ${channels247.length} 24/7 channels, site update ${parsed.updated}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
