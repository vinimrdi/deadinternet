// Three extra signals about the dead internet theory. Writes data/signals.json.
//  podcasts: new shows in the last 24 hours, as sorted by the Podcast Index public report.
//  steam: games released in the last 7 days whose official store page carries the AI content disclosure.
//  hn: Hacker News comments removed, and comments that suspect AI, from the public ClickHouse copy.
// Each source runs alone: when one fails or looks wrong, its last good reading stays, with its own date.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';

const OUT = 'data/signals.json';
const UA = 'deadinternettheory.live data robot (https://deadinternettheory.live)';
const STEAM_MAX = Number(process.env.STEAM_MAX || 400); // store pages read per run
const DEADLINE = Date.now() + 14 * 60000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const r2 = v => Math.round(v * 100) / 100;
const today = new Date().toISOString().slice(0, 10);
const ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

let db = {};
if (existsSync(OUT)) db = JSON.parse(readFileSync(OUT, 'utf8')); // an unreadable file stops the run: it holds the daily history

async function get(url, opt = {}) {
  for (let a = 0; ; a++) {
    const r = await fetch(url, {...opt, headers: {'User-Agent': UA, ...opt.headers}, signal: AbortSignal.timeout(90000)});
    if (r.ok) return r.text();
    if (a >= 2 || ![429, 500, 502, 503, 504].includes(r.status)) throw new Error(`${r.status} ${url.slice(0, 90)}`);
    await sleep(20000 * (a + 1));
  }
}
// One base for every Steam figure: pages read, out of the releases listed now. Anything else is not a reading.
const steamOk = r => !!r && r.n >= 200 && r.n <= r.of && r.pc >= 0 && r.pc <= 100 && (r.yes == null || r.yes <= r.n);
// Readings stored before this check existed: a broken one gives way to the last good day.
if (db.steam) {
  const days = (db.steam.days || []).filter(steamOk);
  const latest = steamOk(db.steam.latest) ? db.steam.latest : days.at(-1);
  if (latest !== db.steam.latest) console.log(`::warning::steam: dropped an impossible reading, ${JSON.stringify(db.steam.latest)}`);
  db.steam = latest ? {...db.steam, latest, days, read: latest === db.steam.latest ? db.steam.read : latest.d + 'T12:00:00Z'} : {pool: db.steam.pool};
}
const keepDay = (days = [], row) => [...days.filter(d => d.d !== row.d), row].sort((a, b) => a.d < b.d ? -1 : 1);

async function podcasts(old) {
  const h = await get('https://public.podcastindex.org/24hourFeedReport.html');
  const kpi = {};
  for (const m of h.matchAll(/class="value[^"]*">\s*([\d,]+)\s*<\/div>\s*<div class="label">\s*([^<(]+)/g)) kpi[m[2].trim()] = Number(m[1].replace(/,/g, ''));
  const total = kpi['Total New Feeds'], ok = kpi['Est. Legitimate'], ai = kpi['Possibly AI-Generated'], spam = kpi['Suspected Spam / Gambling'], seo = kpi['SEO / Affiliate'];
  const end = h.match(/Report generated (\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC/);
  if (!end || ![total, ok, ai, spam, seo].every(Number.isFinite)) throw new Error('the report changed shape');
  if (total < 100 || Math.max(ok, ai, spam, seo) > total) throw new Error('implausible counts');
  if (Date.now() - Date.parse(`${end[1]}T${end[2]}Z`) > 3 * 864e5) throw new Error('stale report');
  // Categories overlap, so "flagged" is everything the report does not call legitimate.
  const row = {d: end[1], n: total, flagged: r2(100 * (total - ok) / total), ai: r2(100 * ai / total), spam: r2(100 * spam / total), seo: r2(100 * seo / total)};
  return {read: `${end[1]}T${end[2]}Z`, latest: row, days: keepDay(old?.days, row)};
}

async function steam(old) {
  const since = ago(7), pool = Object.fromEntries(Object.entries(old?.pool || {}).filter(([, v]) => v[0] >= since));
  const found = new Map();
  for (let start = 0; start < 4000; start += 100) {
    const j = JSON.parse(await get(`https://store.steampowered.com/search/results/?query&start=${start}&count=100&sort_by=Released_DESC&category1=998&infinite=1&cc=us&l=english`));
    const rows = [...j.results_html.matchAll(/data-ds-appid="(\d+)"[\s\S]*?search_released[^>]*>\s*([^<]*?)\s*</g)];
    if (!rows.length) break;
    let past = 0;
    for (const [, id, when] of rows) {
      const t = Date.parse(when + ' UTC');
      if (!Number.isFinite(t)) continue;
      const d = new Date(t).toISOString().slice(0, 10);
      if (d < since) past++; else if (d <= today) found.set(id, d);
    }
    if (past > rows.length / 2) break;
    await sleep(1200);
  }
  if (found.size < 200) throw new Error(`only ${found.size} releases listed`);
  // Unread games in random order, so a run that stops early still leaves a fair sample of the week.
  const todo = [...found.keys()].filter(id => !pool[id]).sort(() => Math.random() - .5).slice(0, STEAM_MAX);
  let bad = 0;
  for (const id of todo) {
    if (Date.now() > DEADLINE) break;
    try {
      const h = await get(`https://store.steampowered.com/app/${id}/?l=english&cc=us`, {headers: {Cookie: 'birthtime=0; lastagecheckage=1-0-1990; wants_mature_content=1'}});
      if (!h.includes('apphub_AppName')) bad++;
      else pool[id] = [found.get(id), /<h2>\s*AI Generated Content Disclosure/i.test(h) ? 1 : 0];
    } catch (e) { bad++; if (bad > 40) throw e; }
    await sleep(900);
  }
  // Sample = listed in this week's search AND read. A page read days ago whose game left the listing does not count.
  const all = [...found.keys()].filter(id => pool[id]), n = all.length, yes = all.filter(id => pool[id][1]).length;
  console.log(`steam: ${found.size} releases in 7 days, ${n} read, ${bad} unreadable`);
  if (n < 200) throw new Error('sample too small');
  const row = {d: today, yes, n, of: found.size, pc: r2(100 * yes / n)};
  if (!steamOk(row)) throw new Error('inconsistent counts ' + JSON.stringify(row));
  return {read: new Date().toISOString(), latest: row, days: keepDay(old?.days, row), pool};
}

const WORDS = String.raw`\\bslop\\b|ai[- ]generated|written by (an )?(ai|llm)|sounds like (ai|an llm)|did you use ai|llm[- ]generated`;
async function hn() {
  const sql = `SELECT formatDateTime(toStartOfMonth(time), '%Y-%m') m, count() n, countIf(dead = 1) x, countIf(match(lower(text), '${WORDS}')) s, max(time) t FROM hackernews.hackernews WHERE type = 'comment' AND time >= '2022-01-01' GROUP BY m ORDER BY m FORMAT TSV`;
  const rows = (await get('https://sql-clickhouse.clickhouse.com/?user=demo', {method: 'POST', body: sql})).trim().split('\n').map(l => l.split('\t'));
  const months = rows.map(([m, n, x, s]) => ({m, n: +n, removed: r2(100 * x / n), suspect: r2(100 * s / n)}));
  const read = rows.at(-1)[4].replace(' ', 'T') + 'Z';
  if (months.length < 48 || months.slice(0, -1).some(m => !(m.n > 100000)) || Date.now() - Date.parse(read) > 3 * 864e5) throw new Error('implausible or stale copy');
  const cur = new Date().toISOString().slice(0, 7);
  return {read, latest: months.filter(m => m.m < cur).at(-1), months};
}

let good = 0;
for (const [k, f] of Object.entries({podcasts, hn, steam})) {
  try { db[k] = await f(db[k]); good++; console.log(k, JSON.stringify(db[k].latest)); }
  catch (e) { console.log(`::warning::${k} kept its last reading: ${e.message}`); }
}
if (!good) process.exit(1);
writeFileSync(OUT, JSON.stringify({
  about: 'podcasts: new shows in 24 hours sorted by the Podcast Index with keyword rules, categories overlap. steam: games released in the last 7 days whose store page says they use AI content, as declared by the developer; yes games that declare it, n pages read, of releases listed in the same 7 days. hn: Hacker News comments per month, removed by moderators or flags, and comments with words that suspect AI. None of them is an AI-text detector.',
  sources: {podcasts: 'https://public.podcastindex.org/24hourFeedReport.html', steam: 'https://store.steampowered.com', hn: 'https://news.ycombinator.com, public ClickHouse copy'},
  generated: new Date().toISOString(), podcasts: db.podcasts, hn: db.hn, steam: db.steam?.latest ? db.steam : undefined
}));
