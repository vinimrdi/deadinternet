// Daily Reels robot: builds today's two vertical videos (Daily check + Dead Internet Files),
// with captions and covers, from the site's own data files. Rules: reels/PADRAO.md.
// Usage: node scripts/reels.mjs [outDir]   (needs playwright + chromium, ffmpeg, fonts in reels/fonts)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const OUT = path.resolve(process.argv[2] || 'reels-out');
const FPS = 30;
const DAY0 = Date.UTC(2026, 11, 21);
const now = new Date();
const N = +process.env.REEL_DAY || Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - DAY0) / 864e5) + 1;
const DATE = now.toISOString().slice(0, 10);
const URL_TXT = 'LIVE NUMBERS → DEADINTERNETTHEORY.LIVE';
const TAGS = '#deadinternettheory #deadinternet #ai #aislop';

const read = f => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f))); } catch { return null; } };
const fmt = n => n.toLocaleString('en-US');

/* ---------- live numbers from our own robots (skipped when missing or stale) ---------- */
const LIVE = {};
// Videos go out days after they are made, so every measurement carries its real date, never "today".
const day = iso => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const DAY = iso => day(iso).toUpperCase();
const fresh = (iso, h) => iso && (now - Date.parse(iso)) < h * 3600e3;
{
  const x = read('xnotes.json');
  if (x && fresh(x.generated, 72) && x.last30) {
    const y24 = x.months.filter(m => m.m.startsWith('2024'));
    const base = y24.reduce((a, m) => a + m.ai, 0) / y24.reduce((a, m) => a + m.n, 0) * 100;
    const r = x.last30.pc / base;
    const end = x.days?.at(-1)?.d || x.generated; // last day the notes data covers
    if (r > 1.2) LIVE.x = { k: 'num', pre0: `X · 30 DAYS TO ${DAY(end)}`, v: +r.toFixed(1), dec: 1, unit: '×', text: 'more Community Notes flag AI fakes than in 2024.', src: 'OUR DAILY CHECK · PUBLIC NOTES DATA', cap: `X: Community Notes flagging AI fakes are at ${r.toFixed(1)}x the 2024 rate (our check of X's public notes data, 30 days to ${day(end)}).` };
  }
  const w = read('aiweb.json');
  if (w && w.latest && fresh(w.updated, 48)) {
    const L = w.latest;
    LIVE.news = { k: 'num', pre0: `NEWS · ${DAY(L.date)}`, pre: '~', v: Math.round(L.est), text: 'of fresh English news articles were written by AI.', src: `${L.n} ARTICLES · ${L.domains} SITES · OPEN DETECTOR`, cap: `News: about ${Math.round(L.est)}% of ${L.n} fresh English articles we checked on ${day(L.date)} were written by AI (open detector, corrected for false alarms).` };
  }
  const f = read('aifeed.json');
  if (f && f.models && fresh(f.generated, 72)) {
    const pc = Math.round(f.models.built / f.models.total * 100);
    LIVE.hf = { k: 'num', pre0: `AI FEEDING AI · 7 DAYS TO ${DAY(f.generated)}`, v: pc, text: 'of new AI models were built from another AI model.', src: `HUGGING FACE · ${fmt(f.models.total)} NEW MODELS`, cap: `AI feeding AI: ${pc}% of the ${fmt(f.models.total)} new AI models on Hugging Face in the 7 days to ${day(f.generated)} were built from another AI model.` };
  }
  const gh = read('ghagents.json');
  if (gh && gh.latest && fresh(gh.generated, 72)) {
    const pc = gh.latest.pc;
    LIVE.gh = { k: 'num', pre0: `GITHUB · ${DAY(gh.latest.d)}`, v: +pc.toFixed(1), dec: 1, text: 'of new pull requests were opened by AI coding agents.', src: `${fmt(gh.latest.total)} PULL REQUESTS · A FLOOR`, cap: `GitHub: ${pc.toFixed(1)}% of the ${fmt(gh.latest.total)} new pull requests opened on ${day(gh.latest.d)} came from AI coding agents. About a year earlier: ${gh.yearAgo ? gh.yearAgo.pc.toFixed(1) : '?'}%.` };
  }
  const st = read('signals.json')?.steam;
  const L = [st?.latest, ...(st?.days || []).slice().reverse()].find(r => r && r.n >= 200 && r.n <= r.of);
  if (L && fresh(L.d + 'T12:00:00Z', 96)) {
    LIVE.steam = { k: 'num', pre0: `STEAM · 7 DAYS TO ${DAY(L.d)}`, v: +L.pc.toFixed(1), dec: 1, text: 'of new games say on their store page that they use AI.', src: `${fmt(L.n)} STORE PAGES · OUR DAILY CHECK`, cap: `Steam: ${L.pc.toFixed(1)}% of the games released in the 7 days to ${day(L.d)} say on their store page that they use AI content (we read ${fmt(L.n)} of ${fmt(L.of)} pages).` };
  }
  const so = read('stackoverflow.json');
  if (so) LIVE.so = so;
}

/* ---------- studies (fixed, sourced) ---------- */
const PLAT = [
  { k: 'num', pre0: 'YOUTUBE · NEW ACCOUNT', v: 21, text: 'of the first 500 Shorts it was shown were AI-made.', src: 'KAPWING · OCT 2025 · NEW-ACCOUNT FEED TEST', cap: 'YouTube: 21% of the first 500 Shorts shown to a brand-new account were AI-made (Kapwing).' },
  { k: 'num', pre0: 'TIKTOK · NEW ACCOUNT', v: 59, text: 'of the first 500 videos it was shown were AI-made.', src: 'KAPWING · MAY 2026 · NEW-ACCOUNT FEED TEST', cap: 'TikTok: 59% of the first 500 videos shown to a brand-new account were AI-made (Kapwing, May 2026).' },
  { k: 'num', pre0: 'INSTAGRAM · HOT TOPICS', v: 19, text: 'of posts on topics like war and politics carry an AI label.', src: '3,000 POSTS · PREPRINT · AUG 2026', cap: 'Instagram: about 19% of posts on 15 hot topics, like war and politics, carry an AI label (preprint, Aug 2026). That is not the whole app.' },
  { k: 'num', pre0: 'LINKEDIN', v: 42, text: 'of LinkedIn posts seen in feeds were written by AI.', src: 'GPTZERO · OCT 2026 · 5.5M POSTS', cap: 'LinkedIn: 42% of posts seen in feeds were written by AI (GPTZero, Oct 2026).' },
  { k: 'num', pre0: 'X', v: 13, text: 'of X posts seen in feeds were written by AI.', src: 'GPTZERO · OCT 2026 · 2.2M POSTS', cap: 'X: 13% of posts seen in feeds were written by AI (GPTZero, Oct 2026).' },
  { k: 'num', pre0: 'FACEBOOK · 2023', v: 40, unit: 'M', text: 'views on one AI image. Top 20 on all of Facebook that quarter.', src: 'STANFORD / GEORGETOWN STUDY · 2024', cap: 'Facebook: one AI-made image got 40 million views, top 20 on the whole platform that quarter (Stanford/Georgetown study).' },
];
const TEXTS = [
  { k: 'text', text: 'Instagram’s boss says it’s easier to _“fingerprint real media than fake.”_', size: 58, cap: 'Instagram\'s boss says it is easier to "fingerprint real media than fake media".' },
  { k: 'text', text: 'And the next AI models train on all of it. *AI is learning from AI.*', size: 58, cap: 'And the next AI models train on all of it.' },
];
const CHIPS = "[['INSTAGRAM','19','%','LABELED','AUG 26'],['YOUTUBE','21','%','SHORTS','OCT 25'],['TIKTOK','59','%','VIDEOS','MAY 26'],['X','13','%','POSTS','OCT 26'],['LINKEDIN','42','%','POSTS','OCT 26'],['SPOTIFY','40','%','SONGS','NOV 25']]";

function timeline(cards, dur) { // spreads cards; first starts at -1 so frame 0 is a full cover
  const slots = dur === 25 ? [[-1, 4.5], [4.5, 8.5], [8.5, 12.5], [12.5, 16.5], [16.5, 21], [21, 25]] : [[-1, 9], [9, 16], [16, 23], [23, 31], [31, 38], [38, 45]];
  return cards.map((c, i) => ({ ...c, a: slots[i][0], b: slots[i][1], ...(i === cards.length - 1 ? { fo: .01 } : {}) }));
}

/* ---------- Daily check: rotates platforms and live numbers by day ---------- */
function daily() {
  const live = ['x', 'news', 'hf', 'gh', 'steam'].filter(k => LIVE[k]).map(k => LIVE[k]);
  const p1 = PLAT[(N - 1) % PLAT.length], p2 = PLAT[(N + 1) % PLAT.length];
  const l1 = live.length ? live[(N - 1) % live.length] : PLAT[(N) % PLAT.length];
  const l2 = live.length > 1 ? live[N % live.length] : PLAT[(N + 2) % PLAT.length];
  const tx = TEXTS[(N - 1) % TEXTS.length];
  const end = { k: 'text', text: `Day ${N}. Same check _tomorrow._`, src: URL_TXT, size: 80 };
  const cards = timeline([p1, l1, l2, p2, tx, end], 25);
  const caption = [`How dead is your feed today? Day ${N} of checking it every single day.`, '',
    ...[p1, l1, l2, p2].map(c => c.cap), tx.cap, '', 'Live numbers: deadinternettheory.live (link in bio)', '',
    'Which app feels the most fake to you?', '', TAGS + ' #tiktok'].join('\n');
  return { name: 'daily', dur: 25, marks: [4.5, 8.5, 12.5, 16.5, 21], cfg: { dur: 25, tag: `DAILY CHECK · DAY ${N}`, title: 'Is the internet _dead_ right now?', titleSize: 80, chips: CHIPS, pOff: N % 9, cards }, caption };
}

/* ---------- Dead Internet Files: one proof per episode, 13 in rotation ---------- */
const CLOSE = { k: 'text', text: 'Is your feed still _alive?_', src: URL_TXT, size: 84 };
const LEARN = { k: 'text', text: 'And the next AI models are trained on posts like these. *AI is learning from AI.*', size: 60 };
const SAME = { k: 'text', text: 'Instagram, YouTube, TikTok, X: _same story, different feed._', size: 60 };
function files() {
  const ep = [
    { title: '*42%* of LinkedIn posts weren’t written by a person.', cards: [
      { k: 'bars', text: 'Posts written by AI', rows: [['LinkedIn', 42], ['Medium', 33], ['X', 13], ['Reddit', 4]], src: 'GPTZERO · OCT 2026 · POSTS SEEN BY ITS USERS' },
      { k: 'text', text: 'GPTZero checked _5.5 million_ LinkedIn posts. _4 in 10_ were written by AI.', size: 58 },
      { k: 'text', text: 'That’s the feed where people look for jobs, hire, and build a reputation.', size: 60 }, LEARN, SAME, CLOSE],
      cap: 'GPTZero, which sells an AI detector, checked millions of posts its users saw in 2026. Written by AI: LinkedIn 42%, Medium 33%, X 13%, Reddit 4%.\n\nThe next AI models are trained on posts like these. AI is learning from AI.', tags: '#linkedin' },
    { title: '*278* YouTube channels post nothing but AI.', cards: [
      { k: 'num', pre0: 'WHAT THEY EARN', v: 117, unit: 'M', text: 'dollars a year, by one estimate, for channels that only post AI videos.', src: 'KAPWING · NOV 2025' },
      { k: 'text', text: 'Kapwing also opened a _brand-new_ YouTube account and watched what it was fed.', size: 58 },
      { k: 'num', pre0: 'NEW ACCOUNT', v: 21, text: 'of the first 500 Shorts were AI-made.', src: 'KAPWING · NEW-ACCOUNT FEED TEST' }, LEARN, SAME, CLOSE],
      cap: 'Kapwing found 278 YouTube channels that post nothing but AI-made videos. Together they earn an estimated $117 million a year.\n\nThen they opened a brand-new account: one in five of the first 500 Shorts it was shown was AI-made.', tags: '#youtube' },
    { title: LIVE.steam ? `*${Math.round(LIVE.steam.v)}%* of new Steam games say they use AI.` : '*More than half* of new Steam games say they use AI.', cards: [
      LIVE.steam ? { ...LIVE.steam } : { k: 'num', pre0: 'STEAM · NOV 2026', v: 53, text: 'of new games say on their store page that they use AI.', src: 'STEAMDB, VIA GAMESCHART' },
      { k: 'bars', text: 'New games that declare AI', rows: [['Nov 2026', 53], ['Nov 2025', 24], ['Jan 2024', 2]], src: 'STEAMDB, VIA GAMESCHART · FULL MONTHS' },
      { k: 'text', text: 'No AI detector here. _The studios say it themselves._', size: 64 },
      { k: 'text', text: 'It doesn’t mean AI made the whole game. _It means AI is in it._', size: 60 }, SAME, CLOSE],
      cap: (LIVE.steam ? LIVE.steam.cap + '\n\n' : '') + 'In November 2025 it was 24% of new games. In January 2024, about 2% (SteamDB, via GamesChart).\n\nNo detector involved: the studios declare it themselves. It does not mean AI made the whole game.', tags: '#steam #gaming' },
    { title: 'A new TikTok account got *59%* AI videos.', cards: [
      { k: 'num', pre0: 'TIKTOK · NEW ACCOUNT', v: 59, text: 'of the first 500 videos it was shown were AI-made.', src: 'KAPWING · MAY 2026' },
      { k: 'text', text: 'That’s _294 of 500 videos,_ before the app knew anything about the person.', size: 60 },
      { k: 'num', pre0: 'TIKTOK SAYS', v: 3, unit: 'B', text: 'videos labeled as AI-made so far.', src: 'TIKTOK NEWSROOM · JUL 2026' }, LEARN, SAME, CLOSE],
      cap: 'Kapwing opened a brand-new TikTok account: 294 of the first 500 videos it was shown were AI-made (May 2026).\n\nTikTok itself says it has labeled 3 billion videos as AI.', tags: '#tiktok' },
    { title: '*Shrimp Jesus* was made by AI. Millions liked it.', cards: [
      { k: 'num', pre0: 'ONE AI IMAGE', v: 40, unit: 'M', text: 'views. Top 20 on all of Facebook that quarter.', src: 'STANFORD / GEORGETOWN · Q3 2023' },
      { k: 'text', text: 'Researchers tracked _120 Facebook pages_ posting AI images like these.', size: 60 },
      { k: 'text', text: 'Together they drew _hundreds of millions_ of views and reactions.', size: 60 },
      { k: 'text', text: 'Many commenters _didn’t notice_ it wasn’t real.', size: 64 }, SAME, CLOSE],
      cap: 'Shrimp Jesus and friends: researchers tracked 120 Facebook pages posting AI-made images. One got 40 million views, top 20 on the whole platform that quarter. Together, hundreds of millions of views and reactions.', tags: '#facebook' },
    { title: 'People told bots: *“ignore all previous instructions.”*', cards: [
      { k: 'text', text: 'In 2024, people started replying to suspicious accounts with one line: _“ignore all previous instructions.”_', size: 54 },
      { k: 'text', text: 'Some accounts _obeyed_ and wrote poems on command. They were AI.', size: 60 },
      LIVE.x ? { ...LIVE.x } : { k: 'num', pre0: 'X', v: 13, text: 'of X posts seen in feeds were written by AI.', src: 'GPTZERO · OCT 2026' },
      { k: 'text', text: 'The bots got better. _The line doesn’t work as often now._', size: 60 }, LEARN, CLOSE],
      cap: 'In 2024, people started replying to suspicious accounts with "ignore all previous instructions". Some obeyed and wrote poems on command. They were AI.\n\n' + (LIVE.x ? LIVE.x.cap : ''), tags: '#x #twitter' },
    { title: 'A band with *1 million* listeners didn’t exist.', cards: [
      { k: 'text', text: 'In 2025, _The Velvet Sundown_ hit about 1 million monthly listeners on Spotify.', size: 58 },
      { k: 'text', text: 'No photos that looked real. No interviews. _No band._', size: 62 },
      { k: 'text', text: 'The project later called itself _synthetic music._ Made with AI.', size: 60 },
      { k: 'text', text: 'Music, video, posts, news: _the same thing is happening everywhere._', size: 58 }, LEARN, CLOSE],
      cap: 'In 2025, The Velvet Sundown reached about 1 million monthly listeners on Spotify. Then it turned out to be an AI-made project.', tags: '#spotify #music' },
    { title: 'Some news sites run with *almost no humans.*', cards: [
      LIVE.news ? { ...LIVE.news } : { k: 'text', text: 'We check fresh news articles with an open AI detector _every day._', size: 60 },
      { k: 'text', text: 'Those are real newsrooms. On the open web, studies find _about half_ of new articles are AI-written.', size: 54 },
      { k: 'text', text: 'Search engines index them. _Chatbots quote them._', size: 64 }, LEARN, SAME, CLOSE],
      cap: (LIVE.news ? LIVE.news.cap + '\n\n' : '') + 'On the open web, studies find about half of new articles are AI-written. Search engines index them. Chatbots quote them.', tags: '#news' },
    { title: 'Instagram’s boss: *you can’t trust your eyes* anymore.', cards: [
      { k: 'text', text: 'Adam Mosseri, head of Instagram, says it’s now easier to “fingerprint _real_ media than fake.”', size: 56 },
      { k: 'text', text: 'Translation: fake is becoming _the default._', size: 66 },
      { k: 'num', pre0: 'INSTAGRAM · HOT TOPICS', v: 19, text: 'of posts on topics like war and politics carry an AI label.', src: '3,000 POSTS · PREPRINT · AUG 2026' },
      { k: 'text', text: 'And that’s only what got _labeled._', size: 66 }, LEARN, CLOSE],
      cap: 'Instagram\'s head, Adam Mosseri, says it\'s now more practical to "fingerprint real media than fake media". A 2026 preprint checked 3,000 posts on 15 hot topics: about 19% carried an AI label. That is those topics, not the whole app.', tags: '#instagram' },
    { title: 'AI agents now open *1 in 6* new GitHub pull requests.', cards: [
      LIVE.gh ? { ...LIVE.gh } : { k: 'num', pre0: 'GITHUB', v: 15, text: 'of new pull requests were opened by AI coding agents.', src: 'OUR DAILY CHECK' },
      { k: 'text', text: 'A year ago it was _about 4%._ Before mid-2025, _almost zero._', size: 60 },
      { k: 'text', text: 'The code that runs the apps you use is _increasingly written by AI._', size: 58 }, LEARN, SAME, CLOSE],
      cap: (LIVE.gh ? LIVE.gh.cap : 'AI coding agents now open a growing share of new GitHub pull requests.') + '\n\nThe code behind the apps you use is increasingly written by AI.', tags: '#github #coding' },
    { title: 'Stack Overflow lost *99%* of its new questions.', cards: [
      { k: 'num', pre0: 'NEW QUESTIONS · NOV 2026', v: 720, unit: '', text: 'in the whole month. At the 2016 peak: 201,381.', src: 'STACK EXCHANGE API · OUR COUNT' },
      { k: 'text', text: 'People stopped asking each other. _They ask a chatbot now._', size: 60 },
      { k: 'text', text: 'But chatbots learned from those human answers. _Who writes the next ones?_', size: 58 }, LEARN, SAME, CLOSE],
      cap: 'New questions on Stack Overflow: about 201,000 a month at the 2016 peak, 720 in November 2026. People ask chatbots instead. But chatbots learned from those human answers.', tags: '#programming' },
    { title: 'What happens when AI trains on AI? *It breaks.*', cards: [
      { k: 'text', text: 'A 2024 study in _Nature_ trained AI on its own output, again and again.', size: 60 },
      { k: 'text', text: 'Each round got _worse._ Rare details vanished first. Then it _collapsed._', size: 58 },
      LIVE.hf ? { ...LIVE.hf } : { k: 'text', text: 'And more and more new AI is built _from other AI._', size: 60 },
      { k: 'text', text: 'Every AI post online becomes _training data_ for the next model.', size: 58 }, SAME, CLOSE],
      cap: 'A 2024 study in Nature trained AI on its own output, round after round. It got worse each time, then collapsed ("model collapse").\n\n' + (LIVE.hf ? LIVE.hf.cap : ''), tags: '#artificialintelligence' },
    { title: 'The dead internet theory began as a *2021* forum post.', cards: [
      { k: 'text', text: 'In 2021, an anonymous post claimed most of the internet was _bots talking to bots._', size: 56 },
      { k: 'text', text: 'It sounded crazy. _The Atlantic_ wrote about it that year.', size: 60 },
      { k: 'num', pre0: 'LINKEDIN · 2026', v: 42, text: 'of posts seen in feeds were written by AI.', src: 'GPTZERO · OCT 2026' },
      LIVE.x ? { ...LIVE.x } : { k: 'num', pre0: 'YOUTUBE · NEW ACCOUNT', v: 21, text: 'of a brand-new Shorts feed was AI-made.', src: 'KAPWING · OCT 2025' }, SAME, CLOSE],
      cap: 'The dead internet theory started in 2021 as an anonymous forum post claiming the internet was mostly bots talking to bots. In 2026, we check the numbers every day.', tags: '' },
  ];
  const i = (N - 1) % ep.length, e = ep[i], num = String(N).padStart(2, '0');
  const caption = [e.title.replace(/[*_]/g, ''), '', e.cap, '', 'Is your feed still alive? Live numbers: deadinternettheory.live (link in bio)', '', `${TAGS} ${e.tags}`.trim()].join('\n');
  return { name: 'files', dur: 45, marks: [9, 16, 23, 31, 38], cfg: { dur: 45, tag: `DEAD INTERNET FILES · #${num}`, title: e.title, titleSize: 70, chips: CHIPS, pOff: (N + 4) % 9, cards: timeline(e.cards.map(({ cap, ...c }) => c), 45) }, caption };
}

/* ---------- sound: low drone, soft ticks, one thump per scene (own synthesis) ---------- */
function wav(file, dur, marks) {
  const sr = 44100, n = Math.floor(sr * dur), x = new Float32Array(n);
  let seed = 3; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, lfo = .5 + .5 * Math.sin(2 * Math.PI * t / 7);
    const d = Math.sin(2 * Math.PI * 55 * t) * .5 + Math.sin(2 * Math.PI * 82.41 * t + .3) * .25 * lfo + Math.sin(2 * Math.PI * 110.2 * t) * .12 + Math.sin(2 * Math.PI * 164.8 * t) * .05 * (1 - lfo);
    lp += ((rnd() * 2 - 1) - lp) * .004;
    x[i] = d * .22 + lp * 1.2 * (.4 + .6 * lfo);
  }
  for (let tt = 0; ;) { tt += .18 + rnd() * .52; const i = Math.floor(tt * sr), L = Math.floor(.03 * sr); if (i + L >= n) break; const f = [1800, 2400, 3100][Math.floor(rnd() * 3)], amp = .03 + rnd() * .04; for (let j = 0; j < L; j++) x[i + j] += Math.sin(2 * Math.PI * f * j / sr) * Math.exp(-j / (.004 * sr)) * amp; }
  for (const m of marks) { const i = Math.floor(m * sr); let L = Math.floor(.6 * sr); if (i + L >= n) L = n - i - 1; for (let j = 0; j < L; j++) { const a = j / sr; x[i + j] += Math.sin(2 * Math.PI * (48 + 40 * Math.exp(-a / .05)) * a) * Math.exp(-a / .18) * .5 + Math.sin(2 * Math.PI * 880 * a) * Math.exp(-a / .25) * .04; } }
  const fade = Math.floor(.3 * sr); for (let j = 0; j < fade; j++) { x[j] *= j / fade; x[n - 1 - j] *= j / fade; }
  let mx = 0; for (const v of x) mx = Math.max(mx, Math.abs(v));
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const v = x[i] / mx * .7; buf.writeInt16LE(Math.round(v * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(v * .98 * 32767), 46 + i * 4); }
  fs.writeFileSync(file, buf);
}

/* ---------- render ---------- */
const TYPES = { '.html': 'text/html', '.ttf': 'font/ttf', '.js': 'text/javascript' };
const server = http.createServer((q, s) => {
  const f = path.join(ROOT, 'reels', decodeURIComponent(q.url.split('?')[0]).replace(/\.\./g, ''));
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); s.end(d); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const made = [];
for (const job of [daily(), files()]) {
  const base = `${DATE}-${job.name === 'daily' ? `daily-check-day${N}` : `dead-internet-files-${String(N).padStart(2, '0')}`}`;
  const tmp = fs.mkdtempSync(path.join(OUT, '.f-'));
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/render.html`);
  await page.evaluate(async () => { await document.fonts.load('300 40px Newsreader'); await document.fonts.load('italic 300 40px Newsreader'); await document.fonts.load('500 20px "JetBrains Mono"'); });
  await page.evaluate(([s, e]) => window.setup(s, e), [job.cfg, { start: now.toISOString(), dur: job.dur, events: [] }]);
  if (process.env.STILLS) { // preview mode: STILLS="0,3.4,12" saves stills only
    for (const t of process.env.STILLS.split(',').map(Number)) {
      const d = await page.evaluate(t => { render(t); return document.getElementById('c').toDataURL('image/jpeg', .9); }, t);
      fs.writeFileSync(path.join(OUT, `${base}-t${t}.jpg`), Buffer.from(d.split(',')[1], 'base64'));
    }
    await page.close(); fs.rmSync(tmp, { recursive: true, force: true }); continue;
  }
  const total = Math.round(job.dur * FPS);
  for (let k = 0; k < total; k++) {
    const d = await page.evaluate(t => { render(t); return document.getElementById('c').toDataURL('image/jpeg', .9); }, k / FPS);
    fs.writeFileSync(path.join(tmp, `f${String(k).padStart(5, '0')}.jpg`), Buffer.from(d.split(',')[1], 'base64'));
  }
  if (errs.length) throw new Error(`${job.name}: ${errs.join(' | ')}`);
  await page.close();
  wav(path.join(tmp, 'a.wav'), job.dur, job.marks);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(tmp, 'f%05d.jpg'), '-i', path.join(tmp, 'a.wav'), '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', path.join(OUT, base + '.mp4')]);
  fs.copyFileSync(path.join(tmp, 'f00000.jpg'), path.join(OUT, base + '-cover.jpg'));
  fs.writeFileSync(path.join(OUT, base + '.txt'), job.caption + '\n');
  fs.rmSync(tmp, { recursive: true, force: true });
  made.push({ slot: job.name, file: base + '.mp4', cover: base + '-cover.jpg', caption: base + '.txt', when: job.name === 'daily' ? 'morning · ~11:00 Brasília' : 'evening · ~21:00 Brasília' });
  console.log('made', base);
}
await browser.close(); server.close();
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ date: DATE, day: N, made }, null, 1));
const notes = [`Day ${N} · ${DATE} · download page: https://deadinternettheory.live/reels/`, '',
  ...made.flatMap(m => [`<!--${m.slot}|${m.file}|${m.cover}|${m.when}-->`, '```', fs.readFileSync(path.join(OUT, m.caption), 'utf8').trim(), '```', `<!--/${m.slot}-->`, ''])].join('\n');
fs.writeFileSync(path.join(OUT, 'NOTES.md'), notes + '\n');
