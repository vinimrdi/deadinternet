// Weekly scout for deadinternettheory.live.
// Looks for new signals about the dead internet theory, tests each one with fixed checks,
// and opens ONE GitHub Issue with what it found. It never edits the site: a person approves
// every change (maker != checker). The LLM step only writes the summary; numbers come from the probes.
import fs from 'node:fs';

const GH = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
const REPO = process.env.GITHUB_REPOSITORY || 'vinimrdi/deadinternet';
const DRY = !!process.env.DRY_RUN;
const UA = 'deadinternettheory.live scout (https://deadinternettheory.live)';
const HARD_STOP = Date.now() + 14 * 60000; // budget exit
const sleep = ms => new Promise(r => setTimeout(r, ms));
const day = d => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function getJSON(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { 'User-Agent': UA, ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return { json: await r.json(), headers: r.headers };
}
const ghHeaders = { Accept: 'application/vnd.github+json', ...(GH ? { Authorization: `Bearer ${GH}` } : {}) };
// Search runs without the token: the Actions token only sees this repository, so public search counts come back 0.
const pubHeaders = { Accept: 'application/vnd.github+json' };
async function ghSearch(kind, q) {
  for (let i = 0; i < 4; i++) {
    try { return (await getJSON(`https://api.github.com/search/${kind}?per_page=10&q=${encodeURIComponent(q)}`, { headers: pubHeaders })).json; }
    catch (e) { if (!/403|429/.test(e.message)) throw e; log('rate limit, waiting 65 s'); await sleep(65000); }
  }
  throw new Error('search rate limit');
}

// 1. New AI coding agents on GitHub: default branch prefixes not yet counted by ghagents.mjs.
const KNOWN = (fs.readFileSync('scripts/ghagents.mjs', 'utf8').match(/const AGENTS = \{([^}]*)\}/) || [, ''])[1]
  .match(/'([a-z0-9-]+\/)'/g)?.map(s => s.replace(/'/g, '')) || [];
const CANDIDATES = ['gemini/', 'amp/', 'windsurf/', 'factory/', 'droid/', 'sweep/', 'openhands/', 'aider/', 'kiro/', 'cline/',
  'roo/', 'augment/', 'tembo/', 'continue/', 'qodo/', 'coderabbit/', 'replit/', 'bolt/', 'lovable/', 'v0/', 'grok/', 'mistral/',
  'qwen/', 'kimi/', 'opencode/', 'goose/', 'agent/', 'ai/', 'bot/'];
async function agentPrefixes() {
  const d = day(2), out = [];
  for (const p of CANDIDATES.filter(p => !KNOWN.includes(p))) {
    if (Date.now() > HARD_STOP) break;
    const j = await ghSearch('issues', `is:pr created:${d} head:${p}`);
    out.push({ prefix: p, prs: j.total_count });
    await sleep(6500);
  }
  const base = await ghSearch('issues', `is:pr created:${d} head:claude/`);
  return { date: d, known: KNOWN, reference_claude: base.total_count, found: out.filter(x => x.prs >= 500).sort((a, b) => b.prs - a.prs), all: out };
}

// 2. AI feeding AI: share of new Hugging Face datasets that say they are synthetic (made by a model).
async function hfSynthetic() {
  const since = Date.now() - 7 * 864e5;
  let url = 'https://huggingface.co/api/datasets?sort=createdAt&direction=-1&limit=1000&full=true', n = 0, syn = 0, pages = 0;
  const re = /synthetic|generated[-_ ]by|distill|gpt-?4|gpt-?5|claude|gemini|llama-?generated|self-instruct|magpie/i;
  while (url && pages < 25 && Date.now() < HARD_STOP) {
    const { json, headers } = await getJSON(url);
    pages++;
    let stop = false;
    for (const x of json) {
      if (Date.parse(x.createdAt) < since) { stop = true; break; }
      n++;
      if (re.test(x.id) || (x.tags || []).some(t => re.test(t))) syn++;
    }
    if (stop) break;
    url = (headers.get('link') || '').match(/<([^>]+)>;\s*rel="next"/)?.[1];
  }
  return { days: 7, new_datasets: n, synthetic_named: syn, pc: n ? +(100 * syn / n).toFixed(2) : null, complete: !url || pages < 25,
    rule: 'lower bound: dataset id or tags mention synthetic, distill, generated-by, or a model name' };
}

// 3. Better open detectors for AI-written text (candidates for the aiweb robot; swap only after the fixed FPR test).
async function detectors() {
  const out = [];
  for (const q of ['ai-text-detection', 'ai-generated-text', 'machine-generated-text', 'llm-detector']) {
    const { json } = await getJSON(`https://huggingface.co/api/models?search=${q}&sort=likes&direction=-1&limit=20&full=false`);
    for (const m of json) if (Date.parse(m.createdAt) > Date.now() - 180 * 864e5 && (m.likes || 0) >= 2) out.push({ id: m.id, likes: m.likes, downloads: m.downloads, created: m.createdAt?.slice(0, 10) });
  }
  return [...new Map(out.map(m => [m.id, m])).values()].sort((a, b) => b.likes - a.likes).slice(0, 8);
}

// 4. New open-source tools and datasets about bots, AI content and the dead internet.
async function newRepos() {
  const d = day(30), out = [];
  for (const q of ['"dead internet"', 'bot detection', 'ai generated content detection', 'synthetic content web', 'ai crawler']) {
    if (Date.now() > HARD_STOP) break;
    const j = await ghSearch('repositories', `${q} created:>${d} stars:>=15`);
    for (const r of j.items || []) out.push({ repo: r.full_name, stars: r.stargazers_count, about: (r.description || '').slice(0, 140) });
    await sleep(6500);
  }
  return [...new Map(out.map(r => [r.repo, r])).values()].sort((a, b) => b.stars - a.stars).slice(0, 10);
}

// 5. Health of every live source the page uses, as a browser would call it (status + CORS).
const SOURCES = {
  wikimedia_pageviews: `https://wikimedia.org/api/rest_v1/metrics/pageviews/aggregate/all-projects/all-access/user/daily/${day(3).replace(/-/g, '')}/${day(2).replace(/-/g, '')}`,
  github_events: 'https://api.github.com/events?per_page=1',
  huggingface_models: 'https://huggingface.co/api/models?limit=1',
  lemmy: 'https://lemmy.world/api/v3/post/list?sort=New&limit=1',
};
async function health() {
  const out = {};
  for (const [k, u] of Object.entries(SOURCES)) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA, Origin: 'https://deadinternettheory.live' } });
      out[k] = { status: r.status, cors: r.headers.get('access-control-allow-origin') || 'none' };
    } catch (e) { out[k] = { status: 'error', error: e.message.slice(0, 80) }; }
  }
  return out;
}

// 6. Optional summary in plain Portuguese by GitHub Models (free inside Actions). Never a source of numbers.
async function summarize(found) {
  if (!GH) return null;
  for (const model of [process.env.SCOUT_MODEL || 'openai/gpt-4.1-mini', 'openai/gpt-4o-mini']) try {
    const r = await fetch('https://models.github.ai/inference/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${GH}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: 'system', content: 'Você é o editor de dados do site deadinternettheory.live, um observatório ao vivo da teoria da internet morta. Escreva em português do Brasil, frases curtas, sem travessão. Use SOMENTE os números do JSON. Não invente fontes. Para cada achado diga em uma linha se vale entrar no site e por quê, e o que precisa ser checado antes. Termine com no máximo 3 recomendações priorizadas.' },
          { role: 'user', content: JSON.stringify(found) },
        ],
      }),
    });
    const txt = await r.text();
    if (!r.ok) { log('models', model, r.status, txt.slice(0, 200)); continue; }
    try { const c = JSON.parse(txt).choices?.[0]?.message?.content; if (c) return c; } catch { log('models', model, 'not json:', txt.slice(0, 200)); }
  } catch (e) { log('models error', e.message); }
  return null;
}

const run = async (name, f) => { try { return await f(); } catch (e) { log(name, 'failed', e.message); return { error: e.message.slice(0, 120) }; } };
const found = {
  week: day(0),
  agents: await run('agents', agentPrefixes),
  hf_synthetic: await run('hf', hfSynthetic),
  detectors: await run('detectors', detectors),
  repos: await run('repos', newRepos),
  health: await run('health', health),
};
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync('data/scout.json', JSON.stringify(found, null, 1));
const summary = await summarize(found);

const f = v => typeof v === 'number' ? v.toLocaleString('pt-BR') : v;
const a = found.agents || {};
const lines = [
  `Relatório automático do Batedor (${found.week}). Nada foi alterado no site. Para aplicar uma sugestão, responda aqui ou peça ao Claude no projeto.`,
  '',
  summary ? `## Resumo\n\n${summary}\n` : null,
  '## Agentes de IA novos no GitHub',
  a.error ? `Falhou: ${a.error}` : `PRs abertos em ${a.date} com cada prefixo de branch (referência: claude/ = ${f(a.reference_claude)}). Já contados: ${a.known.join(' ')}.`,
  ...(a.found || []).map(x => `- **${x.prefix}** ${f(x.prs)} PRs${['agent/', 'ai/', 'bot/'].includes(x.prefix) ? ' (nome genérico: pode não ser IA, checar amostra)' : ''}`),
  a.found && !a.found.length ? '- Nenhum prefixo novo passou de 500 PRs/dia.' : null,
  '',
  '## IA treinando IA (Hugging Face)',
  found.hf_synthetic.error ? `Falhou: ${found.hf_synthetic.error}` : `${f(found.hf_synthetic.synthetic_named)} de ${f(found.hf_synthetic.new_datasets)} bases novas em 7 dias se declaram sintéticas ou geradas por modelo: **${f(found.hf_synthetic.pc)}%** (piso).`,
  '',
  '## Detectores abertos novos (candidatos)',
  ...(Array.isArray(found.detectors) ? found.detectors.map(m => `- ${m.id} · ${m.likes} likes · ${f(m.downloads)} downloads · ${m.created}`) : [`Falhou: ${found.detectors.error}`]),
  'Troca só se passar no teste fixo: falso alarme até 2% em notícias humanas de 2017.',
  '',
  '## Projetos novos sobre bots e conteúdo de IA',
  ...(Array.isArray(found.repos) ? found.repos.map(r => `- ${r.repo} (${r.stars}★) ${r.about}`) : [`Falhou: ${found.repos.error}`]),
  '',
  '## Saúde das fontes ao vivo',
  ...Object.entries(found.health || {}).map(([k, v]) => `- ${k}: ${v.status}${v.cors ? ` · CORS ${v.cors}` : ''}${v.error ? ` · ${v.error}` : ''}`),
].filter(x => x != null);
const body = lines.join('\n');
const title = `Batedor: semana de ${found.week}`;
if (DRY || !GH) { console.log(title + '\n\n' + body); process.exit(0); }
const r = await fetch(`https://api.github.com/repos/${REPO}/issues`, {
  method: 'POST', headers: { ...ghHeaders, 'Content-Type': 'application/json', 'User-Agent': UA },
  body: JSON.stringify({ title, body }),
});
log('issue', r.status);
if (!r.ok) { console.log(await r.text()); process.exit(1); }
