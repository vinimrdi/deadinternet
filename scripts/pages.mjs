// Builds the static pages of deadinternettheory.live from data/*.json and index.html:
//   /how-much-of-the-internet-is-ai/  /bot-traffic/  /data/  /pt/  /badge/*.svg  sitemap.xml
// Numbers go straight into the HTML, so crawlers that do not run JavaScript can read them.
// A page whose data is missing or invalid keeps its last good version.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const SITE = 'https://deadinternettheory.live';
const KEY = '1bafd44c82a98c2359a6a3521fda3e23';
const REPO = 'https://github.com/vinimrdi/deadinternet';
const PATHS = ['/', '/pt/', '/how-much-of-the-internet-is-ai/', '/bot-traffic/', '/data/'];

if (process.argv.includes('--indexnow')) {
  console.log(JSON.stringify({ host: 'deadinternettheory.live', key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: PATHS.map(p => SITE + p) }));
  process.exit(0);
}

const read = f => JSON.parse(fs.readFileSync(`data/${f}.json`, 'utf8'));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pc = v => { const n = Number(v); if (v == null || !Number.isFinite(n) || n < 0 || n > 100) throw new Error('bad share: ' + v); return n.toFixed(1).replace(/\.0$/, ''); };
const int = v => { const n = Number(v); if (v == null || !Number.isFinite(n) || n < 0) throw new Error('bad count: ' + v); return Math.round(n).toLocaleString('en-US'); };
const day = d => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00Z'); if (isNaN(t)) throw new Error('bad date: ' + d); return t.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); };
const month = m => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const a = (u, t) => `<a href="${u}"${u.startsWith('http') ? ' rel="noopener"' : ''}>${t}</a>`;
const newest = (...ds) => ds.map(d => String(d).slice(0, 10)).sort().pop();

/* ---------- shared shell ---------- */
const CSS = `:root{--bg:#060709;--ink:#e9e4d8;--text:#d8d2c5;--mute:#96938b;--line:#24252a;--ember:#ff5a1f;--serif:"Newsreader",Georgia,serif;--mono:"JetBrains Mono",ui-monospace,monospace}
*{box-sizing:border-box;margin:0}html{background:var(--bg);-webkit-text-size-adjust:100%}
body{background:var(--bg);color:var(--text);font:400 18px/1.62 var(--serif);-webkit-font-smoothing:antialiased}
.in{max-width:788px;margin:0 auto;padding:0 24px 90px}
a{color:#ff8a5c;text-decoration-color:rgba(255,138,92,.35);text-underline-offset:2px}a:hover{color:#ffb08f}:focus-visible{outline:2px solid var(--ember);outline-offset:3px}
header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:22px 0;font:12px/1.4 var(--mono)}
header a{color:var(--ink);text-decoration:none;padding:12px 0}header a:last-child{color:#ff8a5c;white-space:nowrap}
h1{font:300 clamp(36px,6vw,58px)/1.04 var(--serif);letter-spacing:-.025em;color:var(--ink);margin:clamp(28px,6vw,64px) 0 14px -.03em;text-wrap:balance}
h2{font:400 clamp(23px,2.6vw,28px)/1.2 var(--serif);letter-spacing:-.015em;color:var(--ink);margin:58px 0 14px;padding-top:24px;border-top:1px solid var(--line)}
h3{font:400 20px/1.3 var(--serif);color:var(--ink);margin:30px 0 8px}
p,li{max-width:64ch;text-wrap:pretty}p{margin:0 0 14px}ul{padding-left:1.1em}li{margin:0 0 8px}b{color:var(--ink);font-weight:400}
.up{font:12px/1.5 var(--mono);color:var(--mute);margin-bottom:26px}
.ans{border-left:2px solid var(--ember);background:rgba(255,90,31,.06);padding:18px 22px 6px;margin:0 0 8px}.ans p{color:var(--ink);font-size:20px;line-height:1.5}
.tw{overflow-x:auto;margin:18px 0}table{border-collapse:collapse;width:100%;font:13px/1.5 var(--mono)}caption{text-align:left;color:var(--mute);padding-bottom:10px;font-size:12px}
th{font-weight:400;color:var(--mute);text-align:left}th,td{padding:10px 16px 10px 0;border-top:1px solid var(--line);vertical-align:top}td.n{color:var(--ink);white-space:nowrap;font-variant-numeric:tabular-nums}
.bars{margin:18px 0;padding:0;list-style:none;font:13px/1.4 var(--mono)}.bars li{display:grid;grid-template-columns:minmax(96px,190px) 1fr 56px;gap:12px;align-items:center;max-width:none;margin:0;padding:6px 0}
.bars i{display:block;height:8px;background:#1c1d20}.bars i b{display:block;height:8px;background:var(--ember);border-radius:0 4px 4px 0}.bars span:last-child{text-align:right;color:var(--ink);font-variant-numeric:tabular-nums}
figure{margin:18px 0}figure svg{display:block;width:100%;height:auto}figcaption,.src{font:12px/1.55 var(--mono);color:var(--mute);margin-top:10px;max-width:none}
pre{font:12px/1.6 var(--mono);color:var(--ink);background:#101114;border:1px solid var(--line);padding:14px;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0 24px;user-select:all}
code{font:14px var(--mono);color:var(--ink)}
footer{border-top:1px solid var(--line);margin-top:64px;padding-top:20px;font:12px/1.6 var(--mono);color:var(--mute)}footer nav{display:flex;flex-wrap:wrap;gap:4px 22px;margin-bottom:12px}footer nav a{padding:8px 0}
@media(max-width:600px){body{font-size:17px}.ans p{font-size:18px}.in{padding:0 18px 70px}.bars li{grid-template-columns:104px 1fr 48px}
figure text{font-size:25px}thead{display:none}tbody tr{display:grid;grid-template-columns:1fr auto;gap:2px 16px;padding:12px 0;border-top:1px solid var(--line)}td{border:0;padding:0}td:first-child{color:var(--ink)}td.n{text-align:right}td:nth-child(3){color:var(--mute)}td:nth-child(4){text-align:right}}`;
const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,300;6..72,400&family=JetBrains+Mono:wght@400&display=swap" rel="stylesheet">`;

function page({ url, title, desc, h1, updated, body, graph }) {
  const full = SITE + url;
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': full + '#page', url: full, name: h1, description: desc, inLanguage: 'en', dateModified: updated, isPartOf: { '@id': SITE + '/#site' }, publisher: { '@type': 'Organization', name: 'Dead Internet Theory · Live', url: SITE + '/' } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Dead Internet Theory · Live', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: h1, item: full }] },
    ...(graph || [])] };
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${full}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<meta name="theme-color" content="#060709">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="article"><meta property="og:site_name" content="Dead Internet Theory · Live"><meta property="og:url" content="${full}">
<meta property="og:title" content="${esc(h1)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${SITE}/og.jpg?v=2">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
${FONTS}
<style>${CSS}</style>
</head>
<body><div class="in">
<header><a href="/">Dead Internet Theory · Live</a><a href="/">Watch it live</a></header>
<main>
<h1>${esc(h1)}</h1>
<p class="up">Updated ${day(updated)}</p>
${body}
</main>
<footer><nav><a href="/">Live observatory</a><a href="/how-much-of-the-internet-is-ai/">How much is AI</a><a href="/bot-traffic/">Bot traffic</a><a href="/data/">Data and badges</a><a href="/pt/" hreflang="pt-BR">Português</a><a href="${REPO}" rel="noopener">Code</a></nav>
<p>An independent, open-source observatory of the dead internet theory.</p></footer>
</div></body>
</html>
`;
}
const bars = rows => `<ul class="bars">${rows.map(([n, v, l]) => `<li><span>${esc(n)}</span><i><b style="width:${Math.min(100, v).toFixed(1)}%"></b></i><span>${l || pc(v) + '%'}</span></li>`).join('')}</ul>`;
const table = (cap, head, rows) => `<div class="tw"><table><caption>${cap}</caption><thead><tr>${head.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${i === 1 ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

// One-series column chart. Every column has a native tooltip; the axis shows the first and last period and the peak.
function columns(rows, label, fmt) {
  const W = 740, H = 190, top = 26, mx = Math.max(...rows.map(r => r[1])), bw = W / rows.length, w = Math.max(1, Math.min(24, bw - 2));
  const pk = rows.findIndex(r => r[1] === mx), y = v => top + (H - top) * (1 - v / mx);
  const cx = i => i * bw + bw / 2, tx = i => Math.max(40, Math.min(W - 40, cx(i)));
  const col = rows.map(([m, v], i) => `<rect x="${(cx(i) - w / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${w.toFixed(1)}" height="${(H - y(v)).toFixed(1)}" rx="${Math.min(3, w / 3).toFixed(1)}" fill="#ff5a1f"><title>${esc(m)}: ${fmt(v)}</title></rect>`).join('');
  const last = rows.length - 1;
  const lab = i => `<text x="${tx(i).toFixed(1)}" y="${(y(rows[i][1]) - 8).toFixed(1)}" text-anchor="middle" fill="#e9e4d8" font-size="13" font-family="monospace">${fmt(rows[i][1])}</text>`;
  return `<svg viewBox="0 0 ${W} ${H + 36}" role="img" aria-label="${esc(label)}"><line x1="0" x2="${W}" y1="${H}" y2="${H}" stroke="#4a4943"/>${col}${lab(last)}${last - pk > rows.length * .12 ? lab(pk) : ''}<text x="0" y="${H + 26}" fill="#96938b" font-size="13" font-family="monospace">${esc(rows[0][0])}</text><text x="${W}" y="${H + 26}" text-anchor="end" fill="#96938b" font-size="13" font-family="monospace">${esc(rows[last][0])}</text></svg>`;
}

/* ---------- sources, checked 2026-12-21 ---------- */
const PEW = 'https://www.pewresearch.org/data-labs/2026/08/20/how-much-of-the-internet-is-written-with-ai/';
const GRA = 'https://graphite.io/five-percent/ai-now-writes-as-many-online-articles-as-humans-do';
const ORI = 'https://originality.ai/blog/dead-internet-tracker-september';
const AHR = 'https://ahrefs.com/blog/what-percentage-of-new-content-is-ai-generated';
const PAN = 'https://the-decoder.com/linkedin-is-the-undisputed-king-of-long-form-ai-slop-according-to-a-study-spanning-five-platforms/';
const KAP = 'https://www.techspot.com/news/110735-over-21-youtube-now-ai-slop-report.html';
const DEE = 'https://newsroom-deezer.com/2026/07/ai-music-exceeds-50-percent-daily-uploads-deezer/';
const IMP = 'https://www.imperva.com/blog/bad-bot-report-2026-bots-agentic-age/';
const CFH = 'https://technode.global/2026/12/17/bots-sent-60-of-html-requests-on-cloudflare-in-2026/';
const FAS = 'https://www.fastly.com/blog/nearly-half-the-web-isnt-human-inside-fastlys-threat-insight-report';

/* ---------- pages ---------- */
function aiPage() {
  const N = read('aiweb'), M = read('aimedium'), G = read('ghagents'), X = read('xnotes');
  const n = N.latest, m = M.latest, g = G.latest;
  const rng = l => `${pc(l.est)}% (${pc(l.lo)} to ${pc(l.hi)}%)`;
  return page({
    url: '/how-much-of-the-internet-is-ai/', h1: 'How much of the internet is AI-generated?',
    title: 'How much of the internet is AI-generated? The 2026 data, compared',
    desc: 'From 10% of web pages to about half of new articles: Pew, Graphite, Originality.ai, Ahrefs and Pangram compared, with daily samples of news, Medium and GitHub.',
    updated: newest(n.date, m.date, G.generated, X.generated),
    body: `<div class="ans"><p>About 10% of English-language web pages show strong signs of AI writing, and more than a third of the pages published since ChatGPT do. Among new articles alone, the share is close to half. The answer changes with what you count.</p></div>
<h2>The main studies, side by side</h2>
${table('Published measurements of AI-written or AI-made content', ['What was counted', 'AI share', 'Sample', 'Source'], [
  ['English web pages of any age', '10%', '10,000 pages, July 2026', a(PEW, 'Pew Research')],
  ['English pages published after ChatGPT', 'Over 33%', 'Same study', a(PEW, 'Pew Research')],
  ['New English articles, mostly AI-written', '49.9%', '55,400 articles from 2020 to 2026, first quarter of 2026', a(GRA, 'Graphite')],
  ['Long English articles, at least 15% AI', '46.1%', '2,000 articles, September 2026', a(ORI, 'Originality.ai')],
  ['New web pages with any AI text', '74.2%', '900,000 pages, April 2025', a(AHR, 'Ahrefs')],
  ['New web pages written only by AI', '2.5%', 'Same study', a(AHR, 'Ahrefs')],
  ['First 500 YouTube Shorts shown to a new account', '21%', '500 videos, October 2025', a(KAP, 'Kapwing via TechSpot')],
  ['New tracks uploaded to Deezer each day', 'Over 50%', 'All daily uploads, July 2026', a(DEE, 'Deezer')],
])}
<h2>AI-written posts by platform</h2>
<p>Pangram scanned over one million posts between April and June 2026. These are the shares of posts longer than 250 words that were fully written by AI.</p>
${bars([['LinkedIn', 41], ['Medium', 31], ['X', 29], ['Reddit', 13], ['Substack', 10]])}
<p class="src">Source: ${a(PAN, 'Pangram, via The Decoder')}. Posts were scanned by people using Pangram's browser extension, so this is not a random sample of each platform.</p>
<h2>What we measured this week</h2>
<p>These samples are ours. Robots collect them every day and publish the raw results.</p>
${table('Our own samples, latest run', ['What we sample', 'AI share', 'Size and date', 'Data'], [
  ['New English news articles', rng(n), `${int(n.n)} articles, ${day(n.date)}`, a('/data/aiweb.json', 'aiweb.json')],
  ['New Medium posts', rng(m), `${int(m.n)} posts over ${int(m.window_days)} days, ${day(m.date)}`, a('/data/aimedium.json', 'aimedium.json')],
  ['New pull requests on public GitHub opened by AI agents', `At least ${pc(g.pc)}%`, `${int(g.total)} pull requests, ${day(g.d)}`, a('/data/ghagents.json', 'ghagents.json')],
  ['X Community Notes that say a post is AI-made', `${pc(X.last30.pc)}%`, `${int(X.last30.n)} notes, last 30 days`, a('/data/xnotes.json', 'xnotes.json')],
])}
<p>Ranges in brackets show the uncertainty of a small sample. The news and Medium figures are corrected for the detector's known errors. Newer AI models are harder to catch, so the real share may be higher.</p>
<h2>Why the numbers disagree</h2>
<h3>Old pages or new pages</h3><p>Pew's 10% includes pages written long before ChatGPT. Graphite looks only at articles, grouped by publication date, so its share for new articles is much higher.</p>
<h3>Some AI or all AI</h3><p>Ahrefs found AI text on 74% of new pages, but only 2.5% were written entirely by AI. Most pages mix the two. A headline that quotes only the first number tells half the story.</p>
<h3>Which posts were sampled</h3><p>Pangram puts Medium at 31% for long posts. Our sample gives ${pc(m.est)}%. We use a different detector, count posts from 150 words, and draw from Medium's public feeds. Treat both as estimates of different things.</p>
<h2>Does this prove the dead internet theory?</h2>
<p>It supports one part of it: a large share of new content is made by AI. It does not show that people have left, or that anyone planned it. Graphite also finds that the AI share of new articles has stayed near half since early 2025.</p>
<p>${a('/', 'See the live network and the theory, checked claim by claim')}. For visits instead of content, read ${a('/bot-traffic/', 'what percentage of internet traffic is bots')}.</p>`,
  });
}

function botPage() {
  const R = read('radar'), b = R.blocks, w = b.traffic_world_1d.data, us = b.traffic_us_1d.data, br = b.traffic_br_1d.data;
  const P = b.pages_world_1d, PW = b.pages_weekly;
  if (Date.now() - Date.parse(R.generated) > 5 * 864e5) throw new Error('radar data is stale');
  const cr = Object.entries(b.ai_bots_7d.data).filter(([k]) => k !== 'other').sort((x, y) => y[1] - x[1]).slice(0, 8);
  return page({
    url: '/bot-traffic/', h1: 'What percentage of internet traffic is bots?',
    title: 'What percentage of internet traffic is bots? 2026 data, updated daily',
    desc: 'About half of web traffic is automated. Imperva says 53%, Fastly 49%, Cloudflare 60% of page requests. Why they differ, plus Cloudflare\'s last 24 hours.',
    updated: newest(R.generated),
    body: `<div class="ans"><p>About half. Imperva counted 53% of web traffic as automated in 2025, up from 51% in 2024. For web pages alone, Cloudflare saw bots send about 60% of requests in 2026${P ? `, and ${pc(P.data.bot)}% in the last 24 hours` : ''}.</p></div>
<h2>The main reports, side by side</h2>
${table('Share of traffic that comes from bots', ['Who measured', 'Bots', 'What was counted', 'Period'], [
  [a(IMP, 'Imperva'), '53%', 'All web traffic it analyzed', '2025'],
  [a(IMP, 'Imperva'), '51%', 'All web traffic it analyzed', '2024'],
  [a(CFH, 'Cloudflare'), '60%', 'Requests for web pages (HTML) on its network', '2026'],
  [a(FAS, 'Fastly'), '49%', 'All requests on its network', 'January 2026'],
  ...(P ? [[a('https://radar.cloudflare.com/traffic#bot-vs-human', 'Cloudflare Radar'), pc(P.data.bot) + '%', 'Requests for web pages (HTML) on its network, worldwide', 'Last 24 hours']] : []),
  [a('https://radar.cloudflare.com/bots', 'Cloudflare Radar'), pc(w.bot) + '%', 'All HTTP requests on its network, worldwide', 'Last 24 hours'],
])}
${P && PW && PW.data.length > 9 ? `<h2>Bots passed humans on web pages</h2>
<p>In June 2026 Cloudflare's CEO, Matthew Prince, said bots had overtaken people in requests for web pages, at about 57%. We read the same slice from Cloudflare's API every hour. It counts requests for pages. It does not count people, accounts or comments.</p>
<figure>${columns(PW.data.map(([d, v]) => [day(d), v]), 'Bot share of web page requests on Cloudflare, by week', v => pc(v) + '%')}
<figcaption>Bot share of HTML requests, by week, since Cloudflare opened this slice. Source: ${a('https://radar.cloudflare.com/traffic#bot-vs-human', 'Cloudflare Radar')}, CC BY-NC 4.0. ${a('/data/radar.json', 'All values')}.</figcaption></figure>
${b.pages_us_1d && b.pages_br_1d ? bars([['United States', b.pages_us_1d.data.bot], ['World', P.data.bot], ['Brazil', b.pages_br_1d.data.bot]]) + '<p class="src">Requests for web pages, last 24 hours.</p>' : ''}` : ''}
<h2>All requests, last 24 hours, by country</h2>
${bars([['United States', us.bot], ['World', w.bot], ['Brazil', br.bot]])}
<p class="src">Share of all HTTP requests from bots, images, scripts and APIs included. Source: ${a('https://radar.cloudflare.com/', 'Cloudflare Radar')}, CC BY-NC 4.0.</p>
<h2>Why the numbers disagree</h2>
<h3>Pages or every request</h3><p>One visit to a page can trigger many requests for images, scripts and fonts. Many crawlers ask only for the page itself. That is a likely reason why bots weigh more in page requests than in all requests.</p>
<h3>Different networks</h3><p>Imperva, Cloudflare and Fastly each see the sites they protect or deliver. None of them sees the whole internet.</p>
<h3>Different definitions</h3><p>"Bot" covers search engines, uptime checks, scrapers, AI crawlers and attacks. Imperva separates bad bots from the rest. Others report a single total.</p>
<h2>Who is crawling for AI</h2>
<p>Share of requests among the crawlers Cloudflare tracks as AI bots, over the last seven days. Googlebot and Bingbot are on the list because they also feed search indexes.</p>
${bars(cr)}
<p class="src">Source: ${a('https://radar.cloudflare.com/ai-insights', 'Cloudflare Radar')}, CC BY-NC 4.0. ${a('/data/radar.json', 'Latest snapshot')}.</p>
<h2>Does this mean most of the internet is fake?</h2>
<p>No. Traffic counts requests, not people, accounts or posts. A single crawler can send millions of requests without publishing a word. For what bots and AI actually publish, read ${a('/how-much-of-the-internet-is-ai/', 'how much of the internet is AI-generated')}.</p>
<p>${a('/', 'See the dead internet theory tested live')}.</p>`,
  });
}

function live24() {
  const pts = read('history').points.filter(p => Number.isFinite(p.eq)), end = Date.parse(pts.at(-1).t);
  const last = pts.filter(p => end - Date.parse(p.t) < 864e5);
  if (last.length < 6) throw new Error('too few hourly samples');
  return { v: last.reduce((s, p) => s + p.eq, 0) / last.length, n: last.length, t: pts.at(-1).t };
}

function dataPage() {
  const N = read('aiweb'), M = read('aimedium'), G = read('ghagents'), X = read('xnotes'), S = read('stackoverflow'), F = read('aifeed'), R = read('radar'), L = live24();
  const files = [
    ['Bot share, five open networks', `At least ${pc(L.v)}%`, `${L.n} samples in the 24 hours to ${day(L.t)}`, 'history'],
    ['AI-written news articles', `${pc(N.latest.est)}%`, `Daily sample, ${day(N.latest.date)}`, 'aiweb'],
    ['AI-written Medium posts', `${pc(M.latest.est)}%`, `7-day pool, ${day(M.latest.date)}`, 'aimedium'],
    ['GitHub pull requests by AI agents', `${pc(G.latest.pc)}%`, `Lower bound, ${day(G.latest.d)}`, 'ghagents'],
    ['X Community Notes that flag AI', `${pc(X.last30.pc)}%`, 'Last 30 days', 'xnotes'],
    ['AI models built from another model', `${pc(100 * F.models.built / F.models.total)}%`, 'New on Hugging Face, last 7 days', 'aifeed'],
    ['New Stack Overflow questions', int(S.latest.n), `${month(S.latest.m)}, from a peak of ${int(S.peak.n)} in ${month(S.peak.m)}`, 'stackoverflow'],
    ...(R.blocks.pages_world_1d ? [['Web page requests from bots', `${pc(R.blocks.pages_world_1d.data.bot)}%`, 'HTML only, last 24 hours. Cloudflare Radar, CC BY-NC 4.0', 'radar']] : []),
    ['All web requests from bots', `${pc(R.blocks.traffic_world_1d.data.bot)}%`, 'Last 24 hours. Cloudflare Radar, CC BY-NC 4.0', 'radar'],
  ];
  // GitHub history is one day a month plus the last two weeks: keep one day per month, and the latest.
  const byM = {}; for (const d of G.days) { const k = d.d.slice(0, 7); if (!byM[k] || d.d.endsWith('-15')) byM[k] = d; } byM[G.latest.d.slice(0, 7)] = G.latest;
  const gh = Object.keys(byM).sort().map(k => [month(k), byM[k].pc]);
  const so = S.months.filter(m => m.m >= '2015-01').map(m => [month(m.m), m.n]);
  const badge = (f, alt) => `<p><img src="/badge/${f}.svg" alt="${esc(alt)}" height="24"></p><pre>${esc(`<a href="${SITE}/data/"><img src="${SITE}/badge/${f}.svg" alt="${alt}" height="24"></a>`)}</pre>`;
  const upd = newest(L.t, N.latest.date, G.generated, X.generated, R.generated);
  const own = files.filter(f => f[3] !== 'radar').map(f => ({ '@type': 'DataDownload', name: f[0], encodingFormat: 'application/json', contentUrl: `${SITE}/data/${f[3]}.json` }));
  return page({
    url: '/data/', h1: 'Dead internet tracker: open data',
    title: 'Dead internet tracker: open data on AI content and bots, updated daily',
    desc: 'Track the dead internet theory with open data: AI-written news and Medium posts, AI agents on GitHub, bot traffic and more. Free JSON files and live badges.',
    updated: upd,
    graph: [{ '@type': 'Dataset', '@id': SITE + '/data/#dataset', name: 'Dead internet tracker: AI content and bot activity', description: 'Daily and hourly measurements of AI-written news and Medium posts, AI coding agents on GitHub, X Community Notes that flag AI, Stack Overflow questions, AI models built from AI models, and the bot share of five open networks.', url: SITE + '/data/', isAccessibleForFree: true, dateModified: upd, temporalCoverage: '2015-01/..', creator: { '@type': 'Organization', name: 'Dead Internet Theory · Live', url: SITE + '/' }, distribution: own }],
    body: `<div class="ans"><p>This page tracks how much of the internet is made by AI and bots. Robots refresh the numbers, and every file is open to download.</p></div>
<h2>Latest numbers</h2>
${table('Newest value in each file', ['What it tracks', 'Now', 'Period', 'File'], files.map(f => [f[0], f[1], f[2], a(`/data/${f[3]}.json`, f[3] + '.json')]))}
<h2>AI agents are writing more public code</h2>
<figure>${columns(gh, 'Share of new GitHub pull requests opened by AI coding agents, by month', v => pc(v) + '%')}
<figcaption>Share of new public GitHub pull requests opened by AI agents. One sampled day per month, and the latest day. ${a('/data/ghagents.json', 'All values')}.</figcaption></figure>
<h2>People ask fewer questions in public</h2>
<figure>${columns(so, 'New Stack Overflow questions per month', int)}
<figcaption>New questions on Stack Overflow per month. Source: Stack Exchange API. ${a('/data/stackoverflow.json', 'All values')}.</figcaption></figure>
<h2>Add a live badge to your site</h2>
<p>Each badge updates by itself. Copy the code and paste it into a page, a README or an article.</p>
${badge('ai-news', 'Share of new English news articles written by AI')}
${badge('ai-code', 'Share of new GitHub pull requests opened by AI agents')}
${badge('bot-share', 'Bot share of activity on five open networks')}
<h2>How each number is made</h2>
<ul><li><b>Bot share.</b> Every hour a robot listens to Wikipedia, Bluesky, GitHub, Nostr and Lemmy for five minutes. It counts declared bots, very fast accounts and copied text. Each network has the same weight. This measures automation, not AI writing.</li>
<li><b>News.</b> About 300 new English articles a day from the GDELT stream, at most two per site, checked with an open AI-text detector. The published share is corrected for its error rate.</li>
<li><b>Medium.</b> New posts from public tag feeds over seven days, with the same detector and correction.</li>
<li><b>GitHub.</b> Pull requests whose branch name carries the default prefix of an AI agent. Agents that change the prefix are missed.</li>
<li><b>X Community Notes.</b> Published notes whose text says the post was made with AI. This counts what readers caught, not all AI on X.</li>
<li><b>Hugging Face.</b> New public models that declare another model as their base.</li></ul>
<p>The code behind every file is ${a(REPO, 'on GitHub')}.</p>
<h2>How to cite</h2>
<pre>Dead Internet Theory · Live. Dead internet tracker: open data. ${day(upd)}. ${SITE}/data/</pre>
<p>Cloudflare Radar figures belong to Cloudflare and keep their CC BY-NC 4.0 license. Compare the results with published studies in ${a('/how-much-of-the-internet-is-ai/', 'how much of the internet is AI-generated')}.</p>`,
  });
}

function badge(label, value) {
  const cw = 6.7, l = Math.round(label.length * cw + 34), v = Math.round(value.length * cw + 20), W = l + v;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="24" viewBox="0 0 ${W} 24" role="img" aria-label="${esc(label)}: ${esc(value)}"><title>${esc(label)}: ${esc(value)} · deadinternettheory.live</title><rect width="${W}" height="24" rx="4" fill="#ff5a1f"/><path d="M4 0H${l}V24H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4z" fill="#121316"/><circle cx="13" cy="12" r="3.5" fill="#ff5a1f"/><g font-family="ui-monospace,Menlo,Consolas,monospace" font-size="11"><text x="24" y="16" fill="#e9e4d8" textLength="${Math.round(label.length * cw)}">${esc(label)}</text><text x="${l + 10}" y="16" fill="#060709" font-weight="700" textLength="${Math.round(value.length * cw)}">${esc(value)}</text></g></svg>\n`;
}

/* /pt/ is the same observatory, generated from index.html with Portuguese text already in the HTML. */
function ptPage() {
  let h = fs.readFileSync('index.html', 'utf8');
  const s = h.indexOf('const T={'), e = h.indexOf('let lang=', s);
  if (s < 0 || e < 0) throw new Error('translation table not found');
  const T = vm.runInNewContext(h.slice(s, e).replace('const T=', 'var T=') + ';T', {});
  const swap = (x, y) => { if (!h.includes(x)) throw new Error('not found in index.html: ' + x.slice(0, 80)); h = h.split(x).join(y); };
  const re = (r, y) => { if (!r.test(h)) throw new Error('no match in index.html: ' + r); h = h.replace(r, y); };
  const title = 'Teoria da internet morta, ao vivo: quanto da internet é IA?';
  const desc = 'A teoria da internet morta é verdade? Dados ao vivo sobre quanto da internet é feito por IA e bots: posts de IA por plataforma, tráfego de robôs e fontes abertas.';
  swap("let lang=(location.hash.slice(1)||localStorage.getItem('dit-lang')||'en');if(!T[lang])lang='en';", "let lang=location.hash.slice(1);if(!T[lang])lang='pt';");
  const pt = T.pt;
  h = h.replace(/(<[^>]*data-i18n="(\w+)"[^>]*>)([^<]*)(?=<)/g, (m, tag, k) => typeof pt[k] === 'string' ? tag + pt[k] : m);
  h = h.replace(/(<(\w+)[^>]*data-i18n-html="(\w+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (m, tag, n, k, old, end) => typeof pt[k] === 'string' ? tag + pt[k] + end : m);
  re(/(<div class="in" id="min">)[\s\S]*?<\/article><\/div>/, (m, o) => `${o}<article>${pt.ctxHTML}</article><article>${pt.methodHTML.replace('id="mt"', 'id="mt-m"')}</article></div>`);
  const strip = x => x.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
  const faq = [...pt.ctxHTML.matchAll(/<summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p>/g)].map(m => ({ '@type': 'Question', name: strip(m[1]), acceptedAnswer: { '@type': 'Answer', text: strip(m[2]) } }));
  if (faq.length < 5) throw new Error('Portuguese FAQ not found');
  const url = SITE + '/pt/';
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': url + '#page', url, name: title, description: desc, inLanguage: 'pt-BR', isPartOf: { '@id': SITE + '/#site' }, about: { '@type': 'Thing', name: 'Teoria da internet morta', sameAs: 'https://www.wikidata.org/wiki/Q108370415' } },
    { '@type': 'FAQPage', '@id': url + '#faq', inLanguage: 'pt-BR', mainEntity: faq }] };
  re(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, () => `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
  swap('<html lang="en">', '<html lang="pt-BR">');
  re(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  re(/(<meta name="description" content=")[^"]*/, `$1${desc}`);
  swap(`<link rel="canonical" href="${SITE}/">`, `<link rel="canonical" href="${url}">`);
  re(/(<meta property="og:url" content=")[^"]*/, `$1${url}`);
  for (const k of ['property="og:title"', 'name="twitter:title"']) re(new RegExp(`(<meta ${k} content=")[^"]*`), '$1Quão morta está a internet agora?');
  for (const k of ['property="og:description"', 'name="twitter:description"']) re(new RegExp(`(<meta ${k} content=")[^"]*`), `$1${desc}`);
  swap('<meta property="og:locale" content="en_US"><meta property="og:locale:alternate" content="pt_BR">', '<meta property="og:locale" content="pt_BR"><meta property="og:locale:alternate" content="en_US">');
  // Last, so it also reaches the Portuguese text inserted above.
  h = h.replace(/(["'`(])data\/([a-z]+\.json)/g, '$1/data/$2');
  return h;
}

/* ---------- build ---------- */
let failed = 0;
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== s) { fs.writeFileSync(f, s); console.log('wrote', f); } };
const build = (f, fn) => { try { write(f, fn()); } catch (e) { failed++; console.log(`::error::${f} kept as it was: ${e.message}`); } };
build('how-much-of-the-internet-is-ai/index.html', aiPage);
build('bot-traffic/index.html', botPage);
build('data/index.html', dataPage);
build('pt/index.html', ptPage);
build('badge/ai-news.svg', () => badge('news written by AI', pc(read('aiweb').latest.est) + '%'));
build('badge/ai-code.svg', () => badge('GitHub PRs by AI agents', '≥' + pc(read('ghagents').latest.pc) + '%'));
build('badge/bot-share.svg', () => badge('bot share, 24 h', '≥' + pc(live24().v) + '%'));
build('badge/machine-share.svg', () => badge('bot share, 24 h', '≥' + pc(live24().v) + '%')); // first published name, kept so embedded badges do not break

// lastmod moves only when the file's content does.
const META = 'data/pages.json', old = fs.existsSync(META) ? read('pages') : {}, now = new Date().toISOString().slice(0, 10), meta = {};
for (const p of PATHS) {
  const f = '.' + p + 'index.html';
  if (!fs.existsSync(f)) continue;
  const h = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
  meta[p] = old[p] && old[p].hash === h ? old[p] : { hash: h, lastmod: now };
}
write(META, JSON.stringify(meta, null, 1) + '\n');
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.entries(meta).map(([p, m]) => `  <url><loc>${SITE}${p}</loc><lastmod>${m.lastmod}</lastmod></url>`).join('\n')}\n</urlset>\n`);
if (failed && !process.argv.includes('--soft')) process.exitCode = failed >= 7 ? 1 : 0;
