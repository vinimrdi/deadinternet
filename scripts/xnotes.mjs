// Daily: X Community Notes public dump -> share of new notes that flag AI-made content.
// Data: https://x.com/i/communitynotes/download-data (public, daily). Streams zips, never stores them.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs';

const OUT = 'data/xnotes.json';
const AI = new RegExp([
  String.raw`\bAI[- ]?(generated|created|made|altered|edited|manipulated|enhanced|image|images|video|videos|photo|voice|audio|art|fake|slop)\b`,
  String.raw`\b(generated|created|made|produced|altered|edited|fabricated)\s+(by|with|using|via)\s+(an?\s+)?(AI|artificial intelligence|generative)\b`,
  String.raw`\bdeep\s?-?fakes?\b`, String.raw`\bsynthetic (image|video|media|audio|voice)\b`,
  String.raw`\b(midjourney|dall[- ]?e|stable diffusion|sora|veo ?\d|imagen|flux\.?1?|nano banana|elevenlabs|heygen)\b`,
  String.raw`\b(gerad[oa]s?|feit[oa]s?|criad[oa]s?)\s+(por|com)\s+(IA|intelig[êe]ncia artificial)\b`,
  String.raw`\b(generad[oa]s?|cread[oa]s?|hech[oa]s?)\s+(por|con)\s+(IA|inteligencia artificial)\b`,
  String.raw`\bimagen? (generada )?(por|con) IA\b`, String.raw`\bKI[- ]?(generiert|erstellt|Bild|Video)\b`,
  String.raw`\bg[ée]n[ée]r[ée]e?s? (par|avec) (l'|une )?IA\b`, String.raw`\bSynthID\b`
].join('|'), 'gi');
const NEG = /\b(not|no|isn'?t|wasn'?t|aren'?t|rather than|nor|n[ãa]o|sin)\s+(\w+\s+){0,2}$/i;
// counts only if at least one AI mention is not negated ("not AI-generated" is a real-footage note)
const isAI = t => { for (const m of t.matchAll(AI)) if (!NEG.test(t.slice(Math.max(0, m.index - 30), m.index))) return true; return false; };

const sh = cmd => spawn('bash', ['-o', 'pipefail', '-c', cmd], { stdio: ['ignore', 'pipe', 'inherit'] });
const exists = u => new Promise(r => spawn('curl', ['-sfI', '--retry', '2', u], { stdio: 'ignore' }).on('close', c => r(c === 0)));

async function pickDate() {
  for (let back = 0; back < 4; back++) {
    const d = new Date(Date.now() - back * 864e5).toISOString().slice(0, 10).replaceAll('-', '/');
    if (await exists(`https://ton.twimg.com/birdwatch-public-data/${d}/notes/notes-00000.zip`)) return d;
  }
  throw new Error('no Community Notes dump in the last 4 days');
}

const day = {};   // 'YYYY-MM-DD' -> [notes, aiNotes]
let rows = 0, bad = 0;
async function readZip(url) {
  const p = sh(`curl -sfL --retry 3 '${url}' | funzip`);
  const rl = readline.createInterface({ input: p.stdout, crlfDelay: Infinity });
  let iC = -1, iS = -1, iK = -1;
  for await (const line of rl) {
    const f = line.split('\t');
    if (iC < 0) { iC = f.indexOf('createdAtMillis'); iS = f.indexOf('summary'); iK = f.indexOf('classification'); if (iC < 0 || iS < 0) throw new Error('header changed: ' + line.slice(0, 200)); continue; }
    const ms = +f[iC]; if (!ms || f.length < iS) { bad++; continue; }
    if (f[iK] && f[iK] !== 'MISINFORMED_OR_POTENTIALLY_MISLEADING') continue; // only notes that call a post misleading
    const k = new Date(ms).toISOString().slice(0, 10);
    const a = day[k] || (day[k] = [0, 0]); a[0]++; if (isAI(f[iS])) a[1]++;
    rows++;
  }
  const code = await new Promise(r => p.on('close', r));
  if (code !== 0) throw new Error(`stream failed (${code}) ${url}`);
}

const d = await pickDate();
for (let i = 0; i < 50; i++) {
  const u = `https://ton.twimg.com/birdwatch-public-data/${d}/notes/notes-${String(i).padStart(5, '0')}.zip`;
  if (!(await exists(u))) break;
  console.log('reading', u); await readZip(u);
}
// Gate: a real dump has well over a million notes; refuse to overwrite good data with a broken read.
if (rows < 500000 || bad > rows * 0.01) { console.error(`gate failed rows=${rows} bad=${bad}`); process.exit(1); }

const keys = Object.keys(day).sort();
const months = {};
for (const k of keys) { const m = k.slice(0, 7); const a = months[m] || (months[m] = [0, 0]); a[0] += day[k][0]; a[1] += day[k][1]; }
const pc = (a, b) => a ? +(100 * b / a).toFixed(2) : null;
const last = keys.at(-1), lastMs = Date.parse(last);
const win = n => keys.filter(k => Date.parse(k) > lastMs - n * 864e5).reduce((s, k) => [s[0] + day[k][0], s[1] + day[k][1]], [0, 0]);
const w30 = win(30), w365p = keys.filter(k => { const t = Date.parse(k); return t <= lastMs - 365 * 864e5 && t > lastMs - 395 * 864e5; }).reduce((s, k) => [s[0] + day[k][0], s[1] + day[k][1]], [0, 0]);
const out = {
  about: 'Share of X Community Notes (marked misleading) whose text flags the post as AI-made: AI-generated, deepfake, made with Midjourney, etc. Keyword rule, open source. Measures what the crowd caught, not all AI on X.',
  source: 'https://x.com/i/communitynotes/download-data', dump: d, generated: new Date().toISOString(), rows,
  last30: { n: w30[0], ai: w30[1], pc: pc(w30[0], w30[1]) },
  sameMonthLastYear: { n: w365p[0], ai: w365p[1], pc: pc(w365p[0], w365p[1]) },
  months: Object.entries(months).map(([m, a]) => ({ m, n: a[0], ai: a[1], pc: pc(a[0], a[1]) })),
  days: keys.slice(-90).map(k => ({ d: k, n: day[k][0], ai: day[k][1], pc: pc(day[k][0], day[k][1]) }))
};
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(JSON.stringify({ rows, last30: out.last30, lastYear: out.sameMonthLastYear, lastMonths: out.months.slice(-6) }));
