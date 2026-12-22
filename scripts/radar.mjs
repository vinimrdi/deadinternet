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
  // Requests for web pages only (HTML responses): the cut behind Cloudflare's "bots passed humans" claim of June 2026.
  pages_world_1d: 'http/summary/BOT_CLASS?dateRange=1d&contentType=HTML',
  pages_world_7d: 'http/summary/BOT_CLASS?dateRange=7d&contentType=HTML',
  pages_br_1d: 'http/summary/BOT_CLASS?dateRange=1d&contentType=HTML&location=BR',
  pages_us_1d: 'http/summary/BOT_CLASS?dateRange=1d&contentType=HTML&location=US',
  pages_weekly: 'http/timeseries_groups/BOT_CLASS?dateRange=52w&aggInterval=1w&contentType=HTML',
  ai_bots_7d: 'ai/bots/summary/USER_AGENT?dateRange=7d&limitPerGroup=10',
  ai_purpose_7d: 'ai/bots/summary/CRAWL_PURPOSE?dateRange=7d',
  crawl_refer_7d: 'bots/crawlers/summary/CRAWL_REFER_RATIO?dateRange=7d',
  ai_bots_all_7d: 'ai/bots/summary/USER_AGENT?dateRange=7d&limitPerGroup=40',
  genai_rank: 'ranking/internet_services/top?serviceCategory=Generative%20AI&limit=30',
};

// Gate: every block must be a non-empty map of finite numbers; shares must add up to ~100.
function num(x) {
  if (typeof x === 'number') return x;
  if (x && typeof x === 'object') x = x.value ?? x.ratio ?? Object.values(x)[0];
  const m = String(x ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}
function check(name, s) {
  let v = Object.fromEntries(Object.entries(s || {}).map(([k, x]) => [k, num(x)]));
  if (name === 'crawl_refer_7d') v = Object.fromEntries(Object.entries(v).filter(([, x]) => Number.isFinite(x) && x >= 0));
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

// Weekly bot share of page requests: [[week start, bot %], ...]. The last bucket is dropped while its week is still open.
function weekly(r) {
  const S = r.serie_0 || {}, T = S.timestamps || [];
  const w = T.map((t, i) => [String(t).slice(0, 10), num(S.bot?.[i]), num(S.human?.[i])]);
  if (w.length < 8 || w.some(([d, b, h]) => !/^\d{4}-\d\d-\d\d$/.test(d) || !(b >= 0) || !(h >= 0) || Math.abs(b + h - 100) > 5)) throw new Error('bad weekly series');
  return w.filter(([d]) => Date.parse(d) + 7 * 864e5 <= Date.now()).map(([d, b]) => [d, +b.toFixed(2)]);
}

const blocks = { ...prev.blocks }; let ok = 0, fail = 0;
for (const [name, path] of Object.entries(JOBS)) {
  try {
    const r = await get(path);
    let data;
    if (name === 'genai_rank') {
      // Ordinal ranking of Generative AI services by Cloudflare DNS popularity: {service: rank}
      const top = Array.isArray(r.top_0) ? r.top_0 : [];
      data = Object.fromEntries(top.filter(x => x && x.service && Number.isFinite(+x.rank)).map(x => [String(x.service).slice(0, 40), +x.rank]));
      if (Object.keys(data).length < 5) { const e = new Error('ranking too short'); e.raw = JSON.stringify({ keys: Object.keys(r.serie_0 || {}), first: Object.fromEntries(Object.entries(r.serie_0 || {}).map(([k, v]) => [k, [...v.slice(0, 3), ...v.slice(-3)]])) }).slice(0, 900); throw e; }
      blocks[name] = { data, range: r.meta?.top_0?.date || null, updated: r.meta?.lastUpdated || null, fetched: new Date().toISOString() };
      ok++; continue;
    }
    if (name === 'pages_weekly') {
      try { data = weekly(r); } catch (e) { e.raw = JSON.stringify({ keys: Object.keys(r.serie_0 || {}), first: Object.fromEntries(Object.entries(r.serie_0 || {}).map(([k, v]) => [k, [...v.slice(0, 3), ...v.slice(-3)]])) }).slice(0, 900); throw e; }
      blocks[name] = { data, range: r.meta?.dateRange?.[0] || null, updated: r.meta?.lastUpdated || null, fetched: new Date().toISOString() };
      ok++; continue;
    }
    try { data = check(name, r.summary_0); } catch (e) { e.raw = JSON.stringify({ keys: Object.keys(r || {}), summary_0: r?.summary_0 }).slice(0, 600); throw e; }
    blocks[name] = { data, range: r.meta?.dateRange?.[0] || null, updated: r.meta?.lastUpdated || null, confidence: r.meta?.confidenceInfo?.level ?? null, fetched: new Date().toISOString() };
    ok++;
  } catch (e) {
    fail++; console.log(`::warning::${name} failed: ${e.message}`);
    if (e.raw) console.log(`${name} raw: ${e.raw}`);
    if (blocks[name]) blocks[name].stale = true;
  }
}
if (!ok) { console.log('::error::all Radar requests failed, keeping previous file'); process.exit(1); }
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ source: 'Cloudflare Radar', license: 'CC BY-NC 4.0', url: 'https://radar.cloudflare.com', generated: new Date().toISOString(), ok, fail, blocks }, null, 1));
console.log(`wrote ${OUT}: ${ok} ok, ${fail} failed`);
