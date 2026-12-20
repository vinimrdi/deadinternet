// Daily "AI feeding AI" snapshot for deadinternettheory.live
// Scans every model and dataset created on Hugging Face in the last 7 days (public API, no token)
// and counts: models built on another model (fine-tune, quantization, merge, adapter, distill) by family,
// datasets that declare synthetic / model-generated data, and datasets that name a commercial model.
// Writes data/aifeed.json (aggregates only). Keeps a 90-day history of daily runs.
import fs from 'node:fs';

const OUT = 'data/aifeed.json';
const DAYS = 7, MAX_PAGES = 80, HARD_STOP = Date.now() + 12 * 60e3;
const since = Date.now() - DAYS * 864e5;

// Model families (open weights) for "built on" counts. Matched against the base model id.
const FAMILY = [
  ['Qwen (Alibaba)', /qwen|qwq/i],
  ['Llama (Meta)', /llama|meta-llama/i],
  ['Gemma (Google)', /gemma|google\//i],
  ['DeepSeek', /deepseek/i],
  ['Mistral', /mistral|mixtral|ministral|magistral|devstral|codestral|voxtral/i],
  ['gpt-oss (OpenAI)', /gpt-oss|^openai\//i],
  ['Phi (Microsoft)', /phi-|^microsoft\//i],
  ['Kimi (Moonshot)', /kimi|moonshot/i],
  ['GLM (Zhipu)', /glm|zai-org|thudm/i],
  ['Nemotron (NVIDIA)', /nemotron|^nvidia\//i],
  ['Grok (xAI)', /grok|xai-org/i],
  ['SmolLM (HF)', /smollm/i],
];
// Brands named in dataset ids/tags (distilled answers, reasoning traces, evals made with the model).
const BRAND = [
  ['OpenAI (GPT, ChatGPT)', /chat-?gpt|openai|gpt-?[345]|gpt4|\bo[134]-|gpt-oss/i],
  ['Anthropic (Claude)', /claude|anthropic|opus-?4|sonnet-?4/i],
  ['Google (Gemini, Gemma)', /gemini|gemma/i],
  ['xAI (Grok)', /grok/i],
  ['Meta (Llama, Muse)', /llama|muse-?spark/i],
  ['DeepSeek', /deepseek|r1-distill/i],
  ['Alibaba (Qwen)', /qwen|qwq/i],
  ['Mistral', /mistral|mixtral/i],
  ['Moonshot (Kimi)', /kimi/i],
  ['Zhipu (GLM)', /\bglm/i],
];
const SYNTH = /synthetic|generated-by|model-generated|distill|self-instruct|magpie|gpt-?4|gpt-?5|claude|gemini|llama-generated|ai-generated|sft-data|reasoning-traces/i;

async function scan(kind) {
  let url = `https://huggingface.co/api/${kind}?sort=createdAt&direction=-1&limit=1000`;
  const rows = [];
  for (let page = 0; page < MAX_PAGES && url && Date.now() < HARD_STOP; page++) {
    let r;
    for (let a = 0; a < 4; a++) {
      try { r = await fetch(url, { headers: { 'User-Agent': 'deadinternettheory.live data robot' } }); if (r.ok) break; } catch (e) { r = null; }
      await new Promise(s => setTimeout(s, 5000 * (a + 1)));
    }
    if (!r || !r.ok) throw new Error(`${kind} page ${page} failed: ${r && r.status}`);
    const d = await r.json();
    let done = false;
    for (const x of d) { const t = Date.parse(x.createdAt); if (t < since) { done = true; break; } rows.push(x); }
    if (done || !d.length) return { rows, complete: true };
    const m = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get('link') || '');
    url = m ? m[1] : null;
  }
  return { rows, complete: false };
}

const models = await scan('models');
const mStats = { total: models.rows.length, built: 0, how: {}, family: {}, complete: models.complete };
for (const x of models.rows) {
  const tags = x.tags || [];
  const base = tags.filter(t => t.startsWith('base_model:'));
  if (!base.length) continue;
  mStats.built++;
  const rel = base.map(t => t.split(':')).find(p => p.length >= 3);
  const how = rel ? rel[1] : 'derived';
  mStats.how[how] = (mStats.how[how] || 0) + 1;
  const id = base.map(t => t.split(':').pop()).join(' ');
  const f = FAMILY.find(([, re]) => re.test(id));
  const k = f ? f[0] : 'other';
  mStats.family[k] = (mStats.family[k] || 0) + 1;
}

const ds = await scan('datasets');
const dStats = { total: ds.rows.length, synthetic: 0, brand: {}, complete: ds.complete };
for (const x of ds.rows) {
  const s = `${x.id} ${(x.tags || []).join(' ')}`;
  if (SYNTH.test(s)) dStats.synthetic++;
  for (const [k, re] of BRAND) if (re.test(s)) dStats.brand[k] = (dStats.brand[k] || 0) + 1;
}

if (mStats.total < 1000 || dStats.total < 500) { console.log(`::error::sample too small (models ${mStats.total}, datasets ${dStats.total}), keeping previous file`); process.exit(1); }

const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { history: [] };
const today = new Date().toISOString().slice(0, 10);
const point = { d: today, models: mStats.total, built: mStats.built, datasets: dStats.total, synthetic: dStats.synthetic };
const history = [...(prev.history || []).filter(h => h.d !== today), point].slice(-90);
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ source: 'Hugging Face Hub public API', window_days: DAYS, generated: new Date().toISOString(), models: mStats, datasets: dStats, history }, null, 1));
console.log(`models ${mStats.total} (built on another ${mStats.built}), datasets ${dStats.total} (synthetic ${dStats.synthetic})`);
console.log(JSON.stringify(mStats.family), JSON.stringify(dStats.brand));
