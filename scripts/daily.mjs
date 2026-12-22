// Writes data/daily.json: one line per UTC day, never deleted.
// history.json keeps 45 days of hourly points and the other files keep only their latest value, so this is the long record.
import fs from 'node:fs';

const OUT = 'data/daily.json';
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const r2 = v => Math.round(v * 100) / 100;
const mean = a => r2(a.reduce((x, y) => x + y, 0) / a.length);
const ok = v => Number.isFinite(v) && v >= 0 && v <= 100;

let out = { days: [] };
if (fs.existsSync(OUT)) {
  out = read(OUT);
  // An unreadable archive must stop the run: starting over would erase it.
  if (!out || !Array.isArray(out.days)) { console.log(`::error::${OUT} is unreadable, left untouched`); process.exit(1); }
}
const by = new Map(out.days.map(d => [d.d, d])), before = by.size;
const row = d => { if (!/^\d{4}-\d\d-\d\d$/.test(d)) throw new Error('bad date ' + d); if (!by.has(d)) by.set(d, { d }); return by.get(d); };

// Bots on the five open networks. A day already stored with more samples wins, because the oldest day in history.json is cut short.
const groups = {};
for (const p of read('data/history.json')?.points || []) (groups[p.t.slice(0, 10)] ??= []).push(p);
for (const [d, ps] of Object.entries(groups)) {
  const eq = ps.map(p => p.eq).filter(ok);
  if (!eq.length || (by.get(d)?.bots?.n || 0) > eq.length) continue;
  const net = {};
  for (const k of ['wiki', 'sky', 'gh', 'nostr', 'lemmy']) { const v = ps.map(p => p.net?.[k]).filter(x => x?.ok && !x.spike).map(x => x.pc).filter(ok); if (v.length) net[k] = mean(v); }
  row(d).bots = { n: eq.length, mean: mean(eq), min: Math.min(...eq), max: Math.max(...eq), net };
}
// Files that already carry a value per day.
for (const [k, f] of [['news', 'aiweb'], ['medium', 'aimedium']]) for (const x of read(`data/${f}.json`)?.days || []) if (ok(x.est)) row(x.date)[k] = { n: x.n, est: x.est, lo: x.lo, hi: x.hi };
for (const x of read('data/ghagents.json')?.days || []) if (ok(x.pc)) row(x.d).code = { n: x.total, pc: x.pc };
for (const x of read('data/xnotes.json')?.days || []) if (ok(x.pc)) row(x.d).xnotes = { n: x.n, pc: x.pc };
// Snapshots: the last reading of the day stays.
const R = read('data/radar.json'), F = read('data/aifeed.json');
if (R?.generated) { const w = R.blocks?.traffic_world_1d?.data?.bot, p = R.blocks?.pages_world_1d?.data?.bot; if (ok(w)) row(R.generated.slice(0, 10)).cloudflare = { all: w, ...(ok(p) ? { pages: p } : {}) }; }
if (F?.generated && F.models?.total) row(F.generated.slice(0, 10)).models = { n: F.models.total, built: r2(100 * F.models.built / F.models.total) };

const days = [...by.values()].sort((a, b) => a.d < b.d ? -1 : 1);
if (days.length < before) { console.log('::error::the archive would shrink, left untouched'); process.exit(1); }
fs.writeFileSync(OUT, JSON.stringify({
  about: 'One line per UTC day, kept for good. bots: bot share on five open networks, mean of hourly samples, lower bound. news, medium: AI-written share, corrected estimate with range. code: GitHub pull requests opened by AI agents, lower bound. xnotes: X Community Notes that say a post is AI-made. cloudflare: bot share of all requests and of web pages, Cloudflare Radar, CC BY-NC 4.0. models: new Hugging Face models built from another model, 7 days.',
  days,
}, null, 0).replace(/\{"d":/g, '\n{"d":') + '\n');
console.log(`${days.length} days, ${days[0]?.d} to ${days.at(-1)?.d}`);
