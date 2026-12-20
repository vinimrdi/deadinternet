// Hourly pulse for deadinternettheory.live
// Listens to five open networks for WINDOW minutes, classifies every event with the same rules the
// page uses, and appends one point to data/history.json. The collector never decides that a point
// is good: gate() does, with fixed thresholds, and the page only trusts what the gate passed.
import fs from 'node:fs';

const OUT = 'data/history.json';
const WINDOW = +(process.env.WINDOW_MIN || 5) * 60000; // measured window
const WARM = 10 * 60000;                                // replay used only to learn cadence and repeats
const HARD_STOP = 8 * 60000;                            // budget exit for the whole run
const KEEP = 24 * 45;                                   // 45 days of hourly points
const UA = 'deadinternettheory.live observatory (https://deadinternettheory.live)';
const NETS = ['wiki', 'sky', 'gh', 'nostr', 'lemmy'];
// Minimum events in the window for a network to count (about a quarter of its normal volume).
const MIN_N = { wiki: 300, sky: 800, gh: 60, nostr: 120, lemmy: 20 };
const DOWN_AFTER = 6;   // consecutive failed hours before a network is marked down
const ESCALATE_AFTER = 24; // consecutive hours with no valid network before the job fails loudly

const t0 = Date.now() + 15000; // give connections 15 s to open before the window starts
const t1 = t0 + WINDOW;
const inWin = t => t >= t0 && t < t1;
const norm = s => s.toLowerCase().replace(/https?:\/\/\S+|@\S+|#\S+|\d+/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const raw = { wiki: [], sky: [], nostr: [] };
const live = { gh: [], lemmy: [] };
const errors = {};
const closers = [];

/* ---- Wikimedia EventStreams (SSE over fetch) ---- */
async function wiki() {
  const ctl = new AbortController(); closers.push(() => ctl.abort());
  const since = new Date(t0 - 120000).toISOString();
  try {
    const r = await fetch('https://stream.wikimedia.org/v2/stream/recentchange?since=' + since, { headers: { 'User-Agent': UA, Accept: 'text/event-stream' }, signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        let e; try { e = JSON.parse(line.slice(5)); } catch { continue; }
        if (e.type !== 'edit' && e.type !== 'new') continue;
        raw.wiki.push({ t: (e.timestamp || 0) * 1000, u: e.user || '?', bot: !!e.bot });
      }
      if (Date.now() > t1 + 5000) break;
    }
  } catch (e) { if (Date.now() < t1) errors.wiki = String(e.message || e); }
}

/* ---- Bluesky Jetstream ---- */
const JS = ['jetstream2.us-east.bsky.network', 'jetstream1.us-east.bsky.network', 'jetstream1.us-west.bsky.network', 'jetstream2.us-west.bsky.network'];
function sky(k = 0) {
  return new Promise(res => {
    if (k >= JS.length) { errors.sky = 'all jetstream hosts failed'; return res(); }
    const last = raw.sky.length ? raw.sky[raw.sky.length - 1].t : t0 - WARM;
    let ws; try { ws = new WebSocket(`wss://${JS[k]}/subscribe?wantedCollections=app.bsky.feed.post&cursor=${Math.floor(last * 1000)}`); } catch (e) { return sky(k + 1).then(res); }
    closers.push(() => { try { ws.close(); } catch {} });
    ws.onmessage = m => {
      let e; try { e = JSON.parse(m.data); } catch { return; }
      if (e.kind !== 'commit' || !e.commit || e.commit.operation !== 'create') return;
      const rec = e.commit.record || {}, t = e.time_us / 1000;
      if (raw.sky.length && t <= raw.sky[raw.sky.length - 1].t) return; // dedupe after reconnect
      const self = !!rec.reply && String(rec.reply?.parent?.uri || '').includes(e.did);
      raw.sky.push({ t, u: e.did, self, txt: norm(rec.text || '') });
    };
    ws.onclose = () => { if (Date.now() < t1) sky(k + 1).then(res); else res(); };
    ws.onerror = () => {};
  });
}

/* ---- Nostr relays ---- */
function nostr(url) {
  return new Promise(res => {
    let ws; try { ws = new WebSocket(url); } catch { return res(); }
    closers.push(() => { try { ws.close(); } catch {} });
    ws.onopen = () => ws.send(JSON.stringify(['REQ', 'dit', { kinds: [1], since: Math.floor((t0 - WARM) / 1000), limit: 5000 }]));
    ws.onmessage = m => {
      let d; try { d = JSON.parse(m.data); } catch { return; }
      if (d[0] !== 'EVENT' || !d[2]) return; const e = d[2];
      raw.nostr.push({ id: e.id, t: e.created_at * 1000, u: e.pubkey, reply: (e.tags || []).some(x => x[0] === 'e'), txt: norm(e.content || '') });
    };
    ws.onclose = res; ws.onerror = () => {};
  });
}

/* ---- GitHub public events (arrival-based, like the page) ---- */
async function gh() {
  const seen = new Set(); let first = true, etag = null, fails = 0;
  const h = { Accept: 'application/vnd.github+json', 'User-Agent': UA };
  if (process.env.GITHUB_TOKEN) h.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN;
  while (Date.now() < t1) {
    try {
      const r = await fetch('https://api.github.com/events?per_page=100', { headers: etag ? { ...h, 'If-None-Match': etag } : h });
      if (r.ok) {
        etag = r.headers.get('ETag');
        for (const e of await r.json()) {
          if (seen.has(e.id)) continue; seen.add(e.id);
          if (!first && inWin(Date.now())) live.gh.push(/\[bot\]$/.test(e.actor?.login || '') ? 1 : 0);
        }
        first = false;
      } else if (r.status !== 304) fails++;
    } catch { fails++; }
    await sleep(Math.max(0, Math.min(20000, t1 - Date.now())));
  }
  if (first) errors.gh = 'no successful poll'; else if (fails > 6) errors.gh = fails + ' failed polls';
}

/* ---- Lemmy (lemmy.world, account flag) ---- */
async function lemmy() {
  const seen = new Set(); let first = true; const base = 'https://lemmy.world/api/v3/';
  while (Date.now() < t1) {
    try {
      const [pr, cr] = await Promise.all(['post/list', 'comment/list'].map(p => fetch(base + p + '?sort=New&limit=50&type_=All', { headers: { 'User-Agent': UA } })));
      const items = [];
      if (pr.ok) for (const x of (await pr.json()).posts || []) items.push([x.post.ap_id, x.creator.bot_account]);
      if (cr.ok) for (const x of (await cr.json()).comments || []) items.push([x.comment.ap_id, x.creator.bot_account]);
      if (pr.ok || cr.ok) {
        for (const [id, bot] of items) { if (seen.has(id)) continue; seen.add(id); if (!first && inWin(Date.now())) live.lemmy.push(bot ? 1 : 0); }
        first = false;
      }
    } catch {}
    await sleep(Math.max(0, Math.min(30000, t1 - Date.now())));
  }
  if (first) errors.lemmy = 'no successful poll';
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---- classification, same rules as the page ---- */
function classifyWiki(evs) {
  evs.sort((a, b) => a.t - b.t); const rate = new Map(); let n = 0, m = 0;
  for (const e of evs) {
    let r = rate.get(e.u); if (!r) rate.set(e.u, r = []); r.push(e.t); while (r[0] < e.t - 60000) r.shift();
    if (!inWin(e.t)) continue;
    n++; if (e.bot || r.length >= 10) m++;
  }
  return { n, m };
}
function classifySocial(evs, isReply) {
  evs.sort((a, b) => a.t - b.t); const rate = new Map(), texts = new Map(); let n = 0, m = 0;
  for (const e of evs) {
    let r = rate.get(e.u); if (!r) rate.set(e.u, r = []); if (!isReply(e)) r.push(e.t); while (r.length && r[0] < e.t - 600000) r.shift();
    let dup = false;
    if (e.txt.length >= 30) { const x = texts.get(e.txt); if (x && x.u !== e.u && e.t - x.t < 600000) dup = true; if (!x || e.t - x.t >= 600000) texts.set(e.txt, { u: e.u, t: e.t }); }
    if (!inWin(e.t)) continue;
    n++; if (r.length >= 8 || dup) m++;
  }
  return { n, m };
}

/* ---- gate: the only place that decides whether a number is publishable ---- */
function gate(net, s, prevPts) {
  if (errors[net] && !s.n) return { ok: false, why: errors[net] };
  if (s.n < MIN_N[net]) return { ok: false, why: `sample ${s.n} < ${MIN_N[net]}` };
  const pc = 100 * s.m / s.n;
  if (!(pc >= 0 && pc <= 100)) return { ok: false, why: 'out of range' };
  const hist = prevPts.slice(-24).map(p => p.net?.[net]).filter(x => x && x.ok).map(x => x.pc);
  const avg = hist.length >= 6 ? hist.reduce((a, b) => a + b, 0) / hist.length : null;
  const spike = avg != null && avg > 0.5 && (pc > avg * 3 || pc < avg / 3);
  return { ok: true, pc: +pc.toFixed(2), spike };
}

/* ---- run ---- */
const killer = setTimeout(() => { log('budget exit: hard stop reached'); finish(true); }, HARD_STOP);
log(`window ${new Date(t0).toISOString()} → ${new Date(t1).toISOString()}`);
const jobs = [wiki(), sky(), ...['wss://relay.primal.net', 'wss://relay.damus.io', 'wss://nos.lol'].map(nostr), gh(), lemmy()];
setTimeout(() => { closers.forEach(c => c()); }, t1 - Date.now() + 8000);
await Promise.race([Promise.allSettled(jobs), sleep(t1 - Date.now() + 20000)]);
finish(false);

function finish(budget) {
  clearTimeout(killer); closers.forEach(c => c());
  const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { points: [], health: {} };
  const pts = prev.points || [];
  // nostr: the same note arrives from several relays
  const nos = [...new Map(raw.nostr.map(e => [e.id, e])).values()];
  const stats = {
    wiki: classifyWiki(raw.wiki),
    sky: classifySocial(raw.sky, e => e.self),
    gh: { n: live.gh.length, m: live.gh.reduce((a, b) => a + b, 0) },
    nostr: classifySocial(nos, e => e.reply),
    lemmy: { n: live.lemmy.length, m: live.lemmy.reduce((a, b) => a + b, 0) },
  };
  const net = {}, health = { ...(prev.health || {}) };
  for (const k of NETS) {
    const g = gate(k, stats[k], pts);
    net[k] = { n: stats[k].n, m: stats[k].m, ok: g.ok, ...(g.ok ? { pc: g.pc } : { why: g.why }), ...(g.spike ? { spike: true } : {}) };
    const h = health[k] || { fails: 0 };
    h.fails = g.ok ? 0 : h.fails + 1; h.down = h.fails >= DOWN_AFTER; health[k] = h;
    log(k.padEnd(6), JSON.stringify(net[k]));
  }
  // Headline rule: equal weight per network, only gated non-spike networks, "at least" because every rule is a lower bound.
  const use = NETS.filter(k => net[k].ok && !net[k].spike);
  const eq = use.length >= 3 ? +(use.reduce((a, k) => a + net[k].pc, 0) / use.length).toFixed(2) : null;
  const point = { t: new Date(t0).toISOString(), win: WINDOW / 60000, eq, used: use, net, ...(budget ? { budget: true } : {}) };
  health._none = eq == null ? (health._none || 0) + 1 : 0;
  const out = {
    about: 'Hourly 5-minute sample of five open networks. eq = equal-weight mean of the machine share per network that passed the gate. Every rule is a lower bound.',
    rules: { wiki: 'bot flag or 10+ edits/min by one account', sky: '8+ posts/10 min by one account or text copied across accounts', gh: 'login ends in [bot]', nostr: 'same as Bluesky', lemmy: 'bot_account flag' },
    min_sample: MIN_N, generated: new Date().toISOString(), health,
    points: [...pts, point].slice(-KEEP),
  };
  fs.mkdirSync('data', { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out));
  log(`eq=${eq} from ${use.join(',') || 'none'}; ${out.points.length} points`);
  if (health._none >= ESCALATE_AFTER) { console.log(`::error::no valid network for ${health._none} hours`); process.exit(1); }
  process.exit(0);
}
