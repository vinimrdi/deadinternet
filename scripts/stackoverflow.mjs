// Monthly count of new questions on Stack Overflow, from the official Stack Exchange API (no key needed).
// It shows people moving their questions from a public forum to private AI chats.
// Writes data/stackoverflow.json. Months already stored are kept; only missing or recent months are fetched.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';

const OUT = 'data/stackoverflow.json';
const API = 'https://api.stackexchange.com/2.3/questions?site=stackoverflow&filter=total';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const db = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {months: []};
const have = new Map(db.months.map(m => [m.m, m]));

async function total(from, to) {
  for (let a = 0; a < 3; a++) {
    const r = await fetch(`${API}&fromdate=${from}&todate=${to}`);
    const j = await r.json().catch(() => ({}));
    if (r.ok && typeof j.total === 'number') {
      if (j.backoff) await sleep(j.backoff * 1000);
      return j.total;
    }
    console.error('retry', r.status, JSON.stringify(j).slice(0, 160));
    await sleep(15000);
  }
  throw new Error('api failed');
}

const now = new Date();
const months = [];
for (let y = 2015; y <= now.getUTCFullYear(); y++) for (let m = 0; m < 12; m++) {
  const start = Date.UTC(y, m, 1), end = Date.UTC(y, m + 1, 1);
  if (end > now.getTime()) break;
  months.push({key: `${y}-${String(m + 1).padStart(2, '0')}`, start, end});
}
// refetch the last two full months (late edits and deletions settle), fetch anything missing
const recent = new Set(months.slice(-2).map(x => x.key));
let fetched = 0;
for (const x of months) {
  if (have.has(x.key) && !recent.has(x.key)) continue;
  const n = await total(x.start / 1000, x.end / 1000);
  have.set(x.key, {m: x.key, n});
  fetched++;
  await sleep(300);
}
const out = [...have.values()].sort((a, b) => a.m < b.m ? -1 : 1);
if (out.length < 24) { console.error('too few months'); process.exit(1); }
const peak = out.reduce((p, x) => x.n > p.n ? x : p, out[0]);
const last = out.at(-1);
if (!(last.n >= 0 && last.n < peak.n * 2)) { console.error('implausible', last); process.exit(1); }
const d30 = Math.floor((now.getTime() - 30 * 864e5) / 1000);
const last30 = await total(d30, Math.floor(now.getTime() / 1000));
writeFileSync(OUT, JSON.stringify({
  about: 'New questions asked on Stack Overflow per calendar month (UTC), as counted by the official Stack Exchange API. Deleted questions are not counted.',
  source: 'Stack Exchange API 2.3, site=stackoverflow, filter=total',
  generated: now.toISOString(), last30, peak, latest: last, months: out
}));
console.log('fetched', fetched, 'latest', last, 'peak', peak, 'last30', last30);
