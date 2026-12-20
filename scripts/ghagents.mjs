// Daily count of public GitHub pull requests opened by AI coding agents.
// Signal: the branch name each agent creates by default (claude/, codex/, cursor/, copilot/, devin/, jules/).
// It is a lower bound: a person can rename the branch, and agents run from a laptop often don't use these prefixes.
// Source: GitHub search API (public repositories), counted per UTC day. Uses the gh CLI, so it runs the same
// locally and in GitHub Actions (GH_TOKEN). Writes data/ghagents.json.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';

const OUT = 'data/ghagents.json';
const AGENTS = {claude: 'claude/', codex: 'codex/', cursor: 'cursor/', copilot: 'copilot/', devin: 'devin/', jules: 'jules/'};
const BOTS = {dependabot: 'app/dependabot', renovate: 'app/renovate'};
const MAX_DATES = +(process.env.MAX_DATES || 20);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function count(q) {
  for (let a = 0; a < 4; a++) {
    try {
      const out = execFileSync('gh', ['api', '-X', 'GET', 'search/issues', '-f', `q=${q}`, '-f', 'per_page=1',
        '--jq', '[.total_count,.incomplete_results]'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
      await sleep(2500);
      return JSON.parse(out);
    } catch (e) {
      console.error('retry', q, String(e.stderr || e.message).slice(0, 160));
      await sleep(65000);
    }
  }
  throw new Error('search failed: ' + q);
}

const iso = d => d.toISOString().slice(0, 10);
const db = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {days: []};
const have = new Set(db.days.map(d => d.d));
const today = new Date(); today.setUTCHours(0, 0, 0, 0);
const want = [];
for (let i = 1; i <= 14; i++) want.push(iso(new Date(today - i * 864e5)));          // last two weeks, daily
for (let y = 2024; y <= today.getUTCFullYear(); y++) for (let m = 1; m <= 12; m++) {  // the 15th of each month, for the long trend
  const d = `${y}-${String(m).padStart(2, '0')}-15`;
  if (new Date(d) < today) want.push(d);
}
const todo = [...new Set(want)].filter(d => !have.has(d)).slice(0, MAX_DATES);
console.log('dates to fetch:', todo.length);

let fails = 0;
for (const d of todo) {
  try {
    const [total, inc] = await count(`is:pr created:${d}`);
    if (total < 50000) { console.error('implausible total', d, total); fails++; continue; }
    const agents = {}, bots = {};
    for (const [k, p] of Object.entries(AGENTS)) agents[k] = (await count(`is:pr head:${p} created:${d}`))[0];
    for (const [k, a] of Object.entries(BOTS)) bots[k] = (await count(`is:pr author:${a} created:${d}`))[0];
    const ai = Object.values(agents).reduce((s, v) => s + v, 0);
    if (ai > total) { console.error('agents > total', d); fails++; continue; }
    db.days.push({d, total, ai, pc: +(100 * ai / total).toFixed(2), agents, bots, incomplete: inc || undefined});
    console.log(d, total, ai, (100 * ai / total).toFixed(1) + '%');
    writeFileSync(OUT, JSON.stringify(db)); // keep progress if the job is cut short
  } catch (e) { console.error(d, e.message); fails++; }
}
if (todo.length && fails === todo.length) { console.error('every date failed'); process.exit(1); }

db.days.sort((a, b) => a.d < b.d ? -1 : 1);
const daily = db.days.filter(x => new Date(x.d) >= new Date(today - 14 * 864e5));
const last = daily.at(-1) || db.days.at(-1);
const yearAgo = db.days.filter(x => x.d.slice(0, 7) === `${+last.d.slice(0, 4) - 1}${last.d.slice(4, 7)}`).at(-1) || null;
db.about = 'Pull requests opened on public GitHub per UTC day, and how many came from AI coding agents, detected by the default branch prefix each agent uses (claude/, codex/, cursor/, copilot/, devin/, jules/). Lower bound. Bots like Dependabot and Renovate are counted apart and are not AI.';
db.source = 'GitHub search API, public repositories';
db.generated = new Date().toISOString();
db.latest = last;
db.yearAgo = yearAgo;
writeFileSync(OUT, JSON.stringify(db));
console.log('latest', last.d, last.pc + '%', 'year ago', yearAgo && yearAgo.pc + '%');
// Daily count of public GitHub pull requests opened by AI coding agents.
// Signal: the branch name each agent creates by default (claude/, codex/, cursor/, copilot/, devin/, jules/).
// It is a lower bound: a person can rename the branch, and agents run from a laptop often don't use these prefixes.
// Source: GitHub search API (public repositories), counted per UTC day. Uses the gh CLI, so it runs the same
// locally and in GitHub Actions (GH_TOKEN). Writes data/ghagents.json.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, existsSync} from 'node:fs';

const OUT = 'data/ghagents.json';
const AGENTS = {claude: 'claude/', codex: 'codex/', cursor: 'cursor/', copilot: 'copilot/', devin: 'devin/', jules: 'jules/'};
const BOTS = {dependabot: 'app/dependabot', renovate: 'app/renovate'};
const MAX_DATES = +(process.env.MAX_DATES || 20);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function count(q) {
  for (let a = 0; a < 4; a++) {
    try {
      const out = execFileSync('gh', ['api', '-X', 'GET', 'search/issues', '-f', `q=${q}`, '-f', 'per_page=1',
        '--jq', '[.total_count,.incomplete_results]'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
      await sleep(2500);
      return JSON.parse(out);
    } catch (e) {
      console.error('retry', q, String(e.stderr || e.message).slice(0, 160));
      await sleep(65000);
    }
  }
  throw new Error('search failed: ' + q);
}

const iso = d => d.toISOString().slice(0, 10);
const db = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {days: []};
const have = new Set(db.days.map(d => d.d));
const today = new Date(); today.setUTCHours(0, 0, 0, 0);
const want = [];
for (let i = 1; i <= 14; i++) want.push(iso(new Date(today - i * 864e5)));          // last two weeks, daily
for (let y = 2024; y <= today.getUTCFullYear(); y++) for (let m = 1; m <= 12; m++) {  // the 15th of each month, for the long trend
  const d = `${y}-${String(m).padStart(2, '0')}-15`;
  if (new Date(d) < today) want.push(d);
}
const todo = [...new Set(want)].filter(d => !have.has(d)).slice(0, MAX_DATES);
console.log('dates to fetch:', todo.length);

let fails = 0;
for (const d of todo) {
  try {
    const [total, inc] = await count(`is:pr created:${d}`);
    if (total < 50000) { console.error('implausible total', d, total); fails++; continue; }
    const agents = {}, bots = {};
    for (const [k, p] of Object.entries(AGENTS)) agents[k] = (await count(`is:pr head:${p} created:${d}`))[0];
    for (const [k, a] of Object.entries(BOTS)) bots[k] = (await count(`is:pr author:${a} created:${d}`))[0];
    const ai = Object.values(agents).reduce((s, v) => s + v, 0);
    if (ai > total) { console.error('agents > total', d); fails++; continue; }
    db.days.push({d, total, ai, pc: +(100 * ai / total).toFixed(2), agents, bots, incomplete: inc || undefined});
    console.log(d, total, ai, (100 * ai / total).toFixed(1) + '%');
    writeFileSync(OUT, JSON.stringify(db)); // keep progress if the job is cut short
  } catch (e) { console.error(d, e.message); fails++; }
}
if (todo.length && fails === todo.length) { console.error('every date failed'); process.exit(1); }

db.days.sort((a, b) => a.d < b.d ? -1 : 1);
const daily = db.days.filter(x => new Date(x.d) >= new Date(today - 14 * 864e5));
const last = daily.at(-1) || db.days.at(-1);
const yearAgo = db.days.filter(x => x.d.slice(0, 7) === `${+last.d.slice(0, 4) - 1}${last.d.slice(4, 7)}`).at(-1) || null;
db.about = 'Pull requests opened on public GitHub per UTC day, and how many came from AI coding agents, detected by the default branch prefix each agent uses (claude/, codex/, cursor/, copilot/, devin/, jules/). Lower bound. Bots like Dependabot and Renovate are counted apart and are not AI.';
db.source = 'GitHub search API, public repositories';
db.generated = new Date().toISOString();
db.latest = last;
db.yearAgo = yearAgo;
writeFileSync(OUT, JSON.stringify(db));
console.log('latest', last.d, last.pc + '%', 'year ago', yearAgo && yearAgo.pc + '%');
