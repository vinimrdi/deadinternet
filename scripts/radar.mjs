// Hourly Cloudflare Radar snapshot for deadinternettheory.live
// Reads CF_RADAR_TOKEN, writes data/radar.json. Keeps the last good value of any block that fails.
// Data: Cloudflare Radar, CC BY-NC 4.0.
import fs from 'node:fs';

const TOKEN = process.env.CF_RADAR_TOKEN;
const OUT = 'data/radar.json';
const API = 'https://api.cloudflare.com/client/v4/radar/';
if (!TOKEN) { console.log('::notice::CF_RADAR_TOKEN not set, skipping'); process.exit(0); }

const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { blocks: {} };

const JOBS = {
  traffic_world_1d: 'http/summary/BOT_CLASS?dateRange=1d',
  traffic_world_prev_1d: 'http/summary/BOT_CLASS?dateRange=1dcontrol',
  traffic_br_1d: 'http/summary/BOT_CLASS?dateRange=1d&location=BR',
  traffic_us_1d: 'http/summary/BOT_CLASS?dateRange=1d&location=US',
  ai_bots_7d: 'ai/bots/summary/USER_AGENT?dateRange=7d&limitPerGroup=10',
  ai_purpose_7d: 'ai/bots/summary/CRAWL_PURPOSE?dateRange=7d',
  crawl_refer_7d: 'bots/crawlers/summary/CRAWL_REFER_RATIO?dateRange=7d&limitPerGroup=10',
};

// Gate: every block must be a non-empty map of finite numbers; shares must add up to ~100.
function check(name, s) {
  const v = Object.fromEntries(Object.entries(s || {}).map(([k, x]) => [k, Number(x)]));
  const vals = Object.values(v);
  if (!vals.length || vals.some(x => !Number.isFinite(x) || x < 0)) throw new Error('empty or non-numeric');
  if (name !== 'crawl_refer_7d') {
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum < 95 || sum > 105) throw new Error('shares sum to ' + sum.toFixed(1));
  }
  return v;
}

async function get(path) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(API + path + '&format=JSON', { headers: { Authorization: 'Bearer ' + TOKEN }, signal: ctl.signal });
    const j = await r.json();
    if (!r.ok || !j.success) throw new Error('HTTP ' + r.status + ' ' + JSON.stringify(j.errors || '').slice(0, 200));
    return j.result;
  } finally { clearTimeout(t); }
}

const blocks = { ...prev.blocks }; let ok = 0, fail = 0;
for (const [name, path] of Object.entries(JOBS)) {
  try {
    const r = await get(path);
    blocks[name] = { data: check(name, r.summary_0), range: r.meta?.dateRange?.[0] || null, updated: r.meta?.lastUpdated || null, confidence: r.meta?.confidenceInfo?.level ?? null, fetched: new Date().toISOString() };
    ok++;
  } catch (e) {
    fail++; console.log(`::warning::${name} failed: ${e.message}`);
    if (blocks[name]) blocks[name].stale = true;
  }
}
if (!ok) { console.log('::error::all Radar requests failed, keeping previous file'); process.exit(1); }
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ source: 'Cloudflare Radar', license: 'CC BY-NC 4.0', url: 'https://radar.cloudflare.com', generated: new Date().toISOString(), ok, fail, blocks }, null, 1));
console.log(`wrote ${OUT}: ${ok} ok, ${fail} failed`);
