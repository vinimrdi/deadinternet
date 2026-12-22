// What the AI companies themselves publish, for deadinternettheory.live.
// Reads each company's official channel (RSS, or sitemap plus page), keeps only posts about the subject of the
// site, and stores title, date, link and one sentence copied word for word. Nothing is rewritten or translated.
// A source that fails keeps the posts it already had. Writes data/ailabs.json.
import fs from 'node:fs';

const OUT = 'data/ailabs.json';
const UA = 'deadinternettheory.live reader (https://deadinternettheory.live)';
const SINCE = Date.now() - 365 * 864e5;   // how far back a post can enter
const KEEP = 400;                         // posts kept in the file
const PAGES = +process.env.MAX_PAGES || 60; // article pages opened per source and run
const HARD_STOP = Date.now() + 12 * 60000;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// hosts: where a post may link to. Anything else is dropped.
export const SOURCES = [
  { co: 'OpenAI', rss: 'https://openai.com/news/rss.xml', hosts: ['openai.com'] },
  { co: 'Anthropic', map: 'https://www.anthropic.com/sitemap.xml', path: /^\/(news|research|features)\/[^/]+$/, hosts: ['www.anthropic.com'] },
  { co: 'Google DeepMind', rss: 'https://deepmind.google/blog/rss.xml', hosts: ['deepmind.google', 'blog.google'] },
  { co: 'Google', rss: 'https://blog.google/innovation-and-ai/technology/ai/rss/', hosts: ['blog.google'] },
  { co: 'Meta', rss: 'https://about.fb.com/news/feed/', hosts: ['about.fb.com'] },
  { co: 'Meta AI', list: 'https://ai.meta.com/blog/', path: /^\/blog\/[^/]+\/$/, hosts: ['ai.meta.com'] },
  { co: 'Microsoft', rss: 'https://blogs.microsoft.com/feed/', hosts: ['blogs.microsoft.com'] },
  { co: 'xAI', map: 'https://spacexsi.com/sitemap.xml', path: /^\/news\/[^/]+$/, hosts: ['spacexsi.com'] },
  { co: 'Mistral', rss: 'https://mistral.ai/news/rss', hosts: ['mistral.ai'] },
  { co: 'NVIDIA', rss: 'https://blogs.nvidia.com/feed/', hosts: ['blogs.nvidia.com'] },
  { co: 'Hugging Face', rss: 'https://huggingface.co/blog/feed.xml', hosts: ['huggingface.co'] },
  { co: 'ElevenLabs', rss: 'https://elevenlabs.io/blog/rss.xml', hosts: ['elevenlabs.io'] },
  { co: 'Suno', rss: 'https://suno.com/blog/rss.xml', hosts: ['suno.com'] },
  { co: 'Stability AI', map: 'https://stability.ai/sitemap.xml', path: /^\/news-updates\/[^/]+$/, hosts: ['stability.ai'] },
  { co: 'DeepSeek', map: 'https://api-docs.deepseek.com/sitemap.xml', path: /^\/news\/news\d{6}\/?$/, hosts: ['api-docs.deepseek.com'] },
  // Perplexity answers 403 to robots, and Qwen's blog has no text without JavaScript, so neither is read.
];

/* ---------- what counts ----------
   A post enters only when its title or summary matches. The first matching topic wins. */
const TOPICS = [
  ['label', /watermark|synthid|c2pa|content credentials|provenance|(detect|identif|label|verif)\w*[^.]{0,40}\b(ai|synthetic|machine)[- ](generated|made|written|content|images?|videos?|media)/i],
  ['abuse', /deepfake|influence operation|disinformation|misinformation|impersonat|\bscams?\b|\bspam\b|fake (accounts?|profiles?|reviews?|personas?)|(malicious|deceptive|covert)[^.]{0,40}\b(use|uses|operation|campaign|recruitment|accounts?|networks?|activity)\b|bot (networks?|farms?)|(counter|detect|disrupt|combat|prevent)\w* (the )?(misuse|malicious uses?)\b/i],
  ['content', /\b(ai|machine|synthetically)[- ](generated|written|made)\b(?! code)|synthetic (media|content|images|videos)|ai slop|dead internet/i],
  ['crawl', /crawler|crawling|web scrap|robots\.txt|opt[- ]?out|agentic web|open web|(agents?)[^.]{0,30}\b(brows|surf|visit)\w*[^.]{0,20}\b(web|internet|sites?)/i],
  ['train', /synthetic data|model collapse|distillation attack|\bdistilling\b|trained on (its|their) own/i],
  ['usage', /\b\d[\d.,]*\s*(million|billion|m|b)\b[^.]{0,40}\b(weekly|monthly|daily|active)\b[^.]{0,20}\b(users|people|developers|messages|images|videos)\b|\b(million|billion) (users|images|videos)\b/i],
];
// Sentences worth quoting: on the post's own topic, with a figure and a word that belongs to the subject.
// When there is none, the company's own summary of the post is used instead.
const FIGURE = /\b\d[\d.,]*\s*(%|percent|per cent|million|billion|trillion)|\b\d{1,3}(,\d{3})+\b/i;
const SUBJECT = /\b(ai|bots?|accounts?|users|people|images?|videos?|posts?|content|messages|conversations|crawl\w*|websites?|web pages|watermark\w*|deepfakes?|scams?|traffic|synthetic|chatgpt|claude|gemini|copilot|grok|agents?)\b/i;

// Scams and fakes count only when AI or bots are part of the story, and watermarks only when they mark text or media.
const AI = /\bAI\b|\bbots?\b|chatgpt|openai|claude|gemini|grok|copilot|deepfake|fake (accounts?|profiles?|personas?)/i;
const OFF = /\bproteins?\b|theorem|millennium prize/i;
// "How Acme uses X" and the like are customer stories, not news about the web.
const CUSTOMER = /^how (?!ai\b|claude|chatgpt|people)[\w .&’'-]+? (uses?|is using|are using|combines|builds?|built|scales?|turns?)\b|\bunlocks\b|\bcustomer stor/i;
export function topicOf(title, sum) {
  if (OFF.test(title + ' ' + sum) || CUSTOMER.test(title)) return null;
  const t = (TOPICS.find(([, r]) => r.test(title)) || TOPICS.find(([, r]) => r.test(sum)) || [])[0];
  return t && (t !== 'abuse' || AI.test(title + ' ' + sum)) ? t : null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };
const dec = s => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
const strip = h => dec(h.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, '').replace(/<sup\b[\s\S]*?<\/sup>/gi, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();

export function quote(html, topic, sum) {
  const own = TOPICS.find(t => t[0] === topic)[1];
  const paras = [...html.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => strip(m[2]));
  let best = null, top = 0;
  paras.slice(0, 25).forEach((p, i) => { // the point of a post is near its top
    for (const s of p.split(/(?<=[.!?][”"’)]?)\s+(?=[“"A-Z0-9])/)) {
      if (s.length < 50 || s.length > 260 || !/^[“"A-Z0-9]/.test(s) || !/[.!?][”"’)]?$/.test(s) || !own.test(s) || !FIGURE.test(s) || !SUBJECT.test(s)) continue;
      if (/^(this|these|that|those|it|they|he|she|but|however|and|so)\b/i.test(s) || /©|cookie|subscribe|sign up|\((left|right)\)|^(figure|table|detection vs)/i.test(s)) continue; // needs its neighbours to make sense
      const score = 1 + (/%|percent|million|billion/.test(s) ? 1 : 0) - i / 1000;
      if (score > top) { top = score; best = s; }
    }
  });
  return best || (sum && sum.length >= 40 && sum.length <= 260 && !/(…|\.\.\.|\[…\])$/.test(sum) ? sum : null);
}

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xml,application/rss+xml;q=0.9,*/*;q=0.8' }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
const okUrl = (u, s) => { try { const x = new URL(u); return x.protocol === 'https:' && s.hosts.includes(x.hostname) ? x.origin + x.pathname : null; } catch { return null; } };
const iso = d => { const t = Date.parse(d); return t > SINCE && t < Date.now() + 864e5 ? new Date(t).toISOString().slice(0, 10) : null; };
const tag = (x, n) => { const m = x.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, 'i')); return m ? m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '') : ''; };
const meta = (h, n) => { const m = (h.match(/<meta\b[^>]*>/gi) || []).find(t => new RegExp(`(name|property)=["']${n}["']`, 'i').test(t)); return m ? strip((m.match(/content="([^"]*)"/i) || m.match(/content='([^']*)'/i) || ['', ''])[1]) : ''; };

async function fromRss(s, have) {
  const x = await get(s.rss);
  const raw = x.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
  if (!raw.length) throw new Error('feed has no posts');
  const out = [];
  for (const it of raw) {
    const url = okUrl(strip(tag(it, 'link')) || (it.match(/<link\b[^>]*href="([^"]+)"/i) || [])[1] || '', s);
    const d = iso(strip(tag(it, 'pubDate') || tag(it, 'published') || tag(it, 'updated')));
    const title = strip(dec(tag(it, 'title'))), sum = strip(dec(tag(it, 'description') || tag(it, 'summary'))).slice(0, 600);
    if (!url || !d || !title || have.has(url)) continue;
    const topic = topicOf(title, sum);
    if (!topic) continue;
    let html = dec(tag(it, 'content:encoded'));
    if (!html && Date.now() < HARD_STOP) html = await get(url).catch(() => '');
    out.push({ co: s.co, d, title, url, topic, q: quote(html, topic, sum) });
  }
  return { read: raw.length, items: out };
}

async function fromMap(s, have, seen) {
  const x = await get(s.map || s.list);
  // A blog index has no dates; the article page does.
  const all = s.list ? [...new Set([...x.matchAll(/href="([^"]+)"/g)].map(m => okUrl(m[1], s)))].filter(u => u && s.path.test(new URL(u).pathname)).map(url => ({ url }))
    : [...x.matchAll(/<url>([\s\S]*?)<\/url>/gi)].map(m => ({ url: okUrl(strip(tag(m[1], 'loc')), s), mod: strip(tag(m[1], 'lastmod')) }))
    .filter(e => e.url && s.path.test(new URL(e.url).pathname) && (!e.mod || Date.parse(e.mod) > SINCE)).sort((a, b) => b.mod.localeCompare(a.mod));
  if (!all.length) throw new Error('index has no posts');
  const out = [];
  const todo = all.map(e => e.url).filter(u => !have.has(u) && !seen.has(u)).slice(0, PAGES);
  for (let k = 0; k < todo.length && Date.now() < HARD_STOP; k += 5) await Promise.all(todo.slice(k, k + 5).map(async url => {
    const h = await get(url).catch(() => null);
    if (!h) return; // tried again next time
    const slug = url.match(/\/news(2\d)(\d\d)(\d\d)\/?$/); // DeepSeek dates its posts in the address
    const when = slug ? `20${slug[1]}-${slug[2]}-${slug[3]}` : (h.match(/publishedOn\\?":\\?"([^"\\]+)/) || [])[1] || meta(h, 'article:published_time') || (h.match(/"datePublished":\s*"([^"]+)/) || [])[1] || (strip(h.replace(/>/g, '> ')).match(/\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, 20\d\d\b/) || [])[0] || '';
    const d = iso(when);
    const title = strip((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || ['', ''])[1]).replace(/\s+[\\|]\s+(Anthropic|xAI|SpaceXAI|SpaceX Super Intelligence|Meta AI|Stability AI|DeepSeek API Docs).*$/, '');
    if (!title || !Date.parse(when)) return log(s.co, 'no title or date, will retry', url); // a block page can answer 200
    seen.add(url);
    const sum = meta(h, 'description'), topic = d && title && topicOf(title, sum);
    if (topic) out.push({ co: s.co, d, title, url, topic, q: quote(h, topic, sum) });
  }));
  return { read: all.length, items: out };
}

async function main() {
  const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { items: [], seen: [], sources: {} };
  const have = new Set(old.items.map(i => i.url)), seen = new Set(old.seen), now = new Date().toISOString();
  const items = [...old.items], sources = {};
  let ok = 0;
  await Promise.all(SOURCES.map(async s => {
    try {
      const r = s.rss ? await fromRss(s, have) : await fromMap(s, have, seen);
      for (const i of r.items) if (!items.some(o => o.url === i.url || (o.title === i.title && o.d === i.d))) items.push(i);
      sources[s.co] = { url: s.rss || s.map || s.list, ok: true, last_ok: now, posts_read: r.read };
      ok++;
      log(s.co, 'read', r.read, 'kept', r.items.length);
    } catch (e) {
      sources[s.co] = { url: s.rss || s.map || s.list, ...old.sources[s.co], ok: false, error: e.message.slice(0, 120) };
      log(s.co, 'failed:', e.message);
    }
  }));
  if (!ok) throw new Error('no source answered; file left as it was');
  items.sort((a, b) => b.d.localeCompare(a.d) || a.co.localeCompare(b.co));
  const order = Object.fromEntries(SOURCES.map(s => [s.co, sources[s.co]]));
  fs.writeFileSync(OUT, JSON.stringify({ generated: now, note: 'Said by the companies themselves. Titles and quotes are word for word.', sources: order, items: items.slice(0, KEEP), seen: [...seen].sort() }, null, 1) + '\n');
  log('total', items.length);
}
if (process.argv[1]?.endsWith('ailabs.mjs')) await main();
