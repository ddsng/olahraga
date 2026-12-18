// Fetch + parse the sportsonline.st schedule (prog.txt) into structured events.

const SOURCE = 'https://sportsonline.st/prog.txt';
// Times in prog.txt are in Portuguese time (UTC in winter, UTC+1 in summer).
const SOURCE_TZ = 'Europe/Lisbon';

const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

const SPORT_RULES = [
  [/^(nfl|ncaaf|american football)\b/i, 'American Football'],
  [/^(nba|ncaab|wnba|euroleague|basketball|acb)\b/i, 'Basketball'],
  [/^(nhl|hockey|ice hockey|khl)\b/i, 'Ice Hockey'],
  [/^(mlb|baseball)\b/i, 'Baseball'],
  [/^(f1|formula|motogp|nascar|indycar|wec|rally|moto)/i, 'Motorsport'],
  [/^(ufc|boxing|lfa|mma|pfl|bellator|one championship|wwe|aew|legacy fighting|fight|kickboxing)/i, 'Fight Sports'],
  [/^cricket\b/i, 'Cricket'],
  [/^(tennis|atp|wta)\b/i, 'Tennis'],
  [/^(rugby|six nations|super rugby|top 14)/i, 'Rugby'],
  [/^(darts|pdc)\b/i, 'Darts'],
  [/^snooker\b/i, 'Snooker'],
  [/^(golf|pga|liv)\b/i, 'Golf'],
  [/^(cycling|tour de)/i, 'Cycling'],
  [/^(handball)\b/i, 'Handball'],
  [/^(volleyball)\b/i, 'Volleyball'],
  [/^(judo|wrestling|athletics|swimming|skiing|biathlon|olympic|gymnastics)/i, 'Olympic Sports'],
];

function detectSport(title) {
  for (const [re, sport] of SPORT_RULES) if (re.test(title)) return sport;
  if (/\s(x)\s/.test(title)) return 'Football';
  const m = title.match(/^([A-Za-z][A-Za-z .&'-]{1,24}):/);
  return m ? m[1].trim() : 'Other';
}

// Offset (minutes) of a timezone at a given UTC instant.
function tzOffsetMinutes(timeZone, date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).reduce((o, p) => (o[p.type] = p.value, o), {});
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return (asUtc - date.getTime()) / 60000;
}

// Wall-clock time in SOURCE_TZ -> epoch ms.
function zonedToEpoch(y, mo, d, h, mi) {
  const guess = Date.UTC(y, mo, d, h, mi);
  const off = tzOffsetMinutes(SOURCE_TZ, new Date(guess));
  return guess - off * 60000;
}

function channelLabel(url, langs) {
  const file = (url.split('/').pop() || '').replace(/\.php$/i, '');
  let m;
  if ((m = file.match(/^hd(\d+)$/i))) return { name: `HD${m[1]}`, lang: langs[`HD${m[1]}`] || '' };
  if ((m = file.match(/^br(\d+)$/i))) return { name: `BR${m[1]}`, lang: langs[`BR${m[1]}`] || 'Brazilian' };
  if ((m = file.match(/^sporttv(\d+)$/i))) return { name: `Sport TV ${m[1]}`, lang: 'Portuguese' };
  if ((m = file.match(/^eleven(\d+)$/i))) return { name: `Eleven ${m[1]}`, lang: 'Portuguese' };
  return { name: file.toUpperCase(), lang: langs[file.toUpperCase()] || '' };
}

function titleCase(s) {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function parse(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);

  const upd = text.match(/LAST UPDATE:\s*(\d{1,2})-(\d{1,2})-(\d{2,4})/i);
  let updated = null;
  if (upd) {
    const yr = upd[3].length === 2 ? 2000 + +upd[3] : +upd[3];
    updated = { y: yr, m: +upd[2] - 1, d: +upd[1], label: `${upd[1]}-${upd[2]}-${upd[3]}` };
  }
  const base = updated ? new Date(Date.UTC(updated.y, updated.m, updated.d)) : new Date();

  // Map a weekday name to the closest calendar date (−3..+3 days) around the update date.
  const dateForDay = (dayName) => {
    const target = DAYS.indexOf(dayName);
    const baseDow = base.getUTCDay();
    let diff = target - baseDow;
    if (diff > 3) diff -= 7;
    if (diff < -3) diff += 7;
    const dt = new Date(base.getTime() + diff * 86400000);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
  };

  const channels247Url = (text.match(/24\/7 CHANNELS\s+(https?:\/\/\S+)/i) || [])[1] || null;

  const events = new Map();
  let day = null; let dayDate = null; let langs = {}; let lastMinutes = -1; let rollover = 0;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (DAYS.includes(line.toUpperCase())) {
      day = line.toUpperCase(); dayDate = dateForDay(day); langs = {}; lastMinutes = -1;
      // A block dated before the update day only survives because its games run past midnight.
      rollover = Date.UTC(dayDate.y, dayDate.m, dayDate.d) < base.getTime() ? 1 : 0;
      continue;
    }
    if (!day) continue;

    const lang = line.match(/^((?:HD|BR)\d+)\s+(.+)$/i);
    if (lang && !line.includes('|')) { langs[lang[1].toUpperCase()] = titleCase(lang[2].trim()); continue; }

    const ev = line.match(/^(\d{1,2}):(\d{2})\s+(.+?)\s*\|\s*(https?:\/\/\S+)/);
    if (!ev) continue;
    const hh = +ev[1]; const mm = +ev[2];
    const mins = hh * 60 + mm;
    // Times going backwards inside a day block mean the event is after midnight.
    if (lastMinutes >= 0 && mins < lastMinutes - 60) rollover = 1;
    lastMinutes = mins;

    const start = zonedToEpoch(dayDate.y, dayDate.m, dayDate.d + rollover, hh, mm);
    const title = ev[3].trim();
    const url = ev[4].trim();
    const key = `${start}|${title.toLowerCase()}`;
    if (!events.has(key)) {
      events.set(key, { id: key, day, start, time: ev[1].padStart(2, '0') + ':' + ev[2], title, sport: detectSport(title), women: /\(W\)/.test(title), streams: [] });
    }
    const e = events.get(key);
    if (!e.streams.some((s) => s.url === url)) e.streams.push({ url, ...channelLabel(url, langs) });
  }

  return {
    updated: updated ? updated.label : null,
    channels247Url,
    events: [...events.values()].sort((a, b) => a.start - b.start),
  };
}

function parse247(text) {
  const list = [];
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const m = raw.trim().match(/^(.+?)\s+-\s+(https?:\/\/\S+)$/);
    if (m) list.push({ name: titleCase(m[1]), url: m[2] });
  }
  return list;
}

async function fetchText(url) {
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'v=' + Date.now(), {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

module.exports = { SOURCE, parse, parse247, fetchText };
