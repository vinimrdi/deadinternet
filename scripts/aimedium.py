"""AI-written share of new Medium posts, sampled daily.

Pipeline (runs in GitHub Actions, no keys):
  1. Medium tag RSS feeds (medium.com/feed/tag/<tag>) list the newest posts
     for ~40 popular tags, but only as short snippets.
  2. For each post we open the author's (or publication's) RSS feed, which
     carries the full text (content:encoded), and match the post by its id.
     Kept: English, >= 150 words, published in the last 7 days, one post per
     author (so a single content farm can't dominate the sample).
  3. Open detector tabularisai/ai-text-detection (ModernBERT, MIT license)
     scores each post. Flag = score >= THRESH.
  4. Rogan-Gladen correction. FPR measured 21/12/2026 on 500 human Medium
     posts written before ChatGPT (fabiochiu/medium-articles, 2015-2021):
     1.4% at 0.95; we use 1.6% (the news calibration) to stay conservative.
     TPR 71% on text from 2024 LLMs (DACTYL). Newer models evade more, so
     the estimate is a floor ("at least").
Only aggregates are written. No post or author is ever named as AI-written.
"""
import hashlib, html, json, os, random, re, sys, time, unicodedata, datetime as dt
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from math import sqrt
from urllib.parse import urlparse
import urllib.request
import urllib.error

OUT = 'data/aimedium.json'
MODEL = 'tabularisai/ai-text-detection'
THRESH = 0.95
FPR, TPR = 0.016, 0.71
MIN_WORDS = 150
POOL_MIN = int(os.environ.get('POOL_MIN', '150'))
UA = 'Mozilla/5.0 (compatible; deadinternettheory.live research bot; +https://deadinternettheory.live)'
GROUPS = {
    'tech': ['technology', 'artificial-intelligence', 'programming', 'software-development', 'data-science',
             'machine-learning', 'web-development', 'javascript', 'python', 'cryptocurrency', 'chatgpt', 'startup'],
    'money': ['business', 'marketing', 'money', 'entrepreneurship', 'personal-finance', 'investing',
              'side-hustle', 'leadership', 'productivity', 'careers'],
    'life': ['self-improvement', 'life', 'health', 'mental-health', 'relationships', 'psychology', 'love',
             'parenting', 'life-lessons', 'spirituality'],
    'culture': ['writing', 'politics', 'history', 'culture', 'books', 'poetry', 'travel', 'music', 'film', 'science'],
}
NS = {'dc': 'http://purl.org/dc/elements/1.1/', 'content': 'http://purl.org/rss/1.0/modules/content/'}
EN = set('the and to of a in is that it for you with on this was are as be but not have they your at or by'.split())


PAUSE = float(os.environ.get('PAUSE', '1.5'))   # Medium answers 429 to bursts: go one request at a time


def get(url, timeout=20):
    for k in range(3):
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml'})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read()
            time.sleep(PAUSE)
            return body
        except urllib.error.HTTPError as e:
            if e.code != 429 or k == 2:
                raise
            wait = int(e.headers.get('Retry-After') or 0) or 15 * (k + 1)
            print('429, waiting', wait, 's')
            time.sleep(min(wait, 120))


def items(xml_bytes):
    root = ET.fromstring(xml_bytes)
    for it in root.iter('item'):
        guid = (it.findtext('guid') or '').strip()
        m = re.search(r'/p/([0-9a-f]{8,16})', guid) or re.search(r'-([0-9a-f]{10,16})(?:\?|$)', it.findtext('link') or '')
        yield {
            'id': m.group(1) if m else None,
            'link': (it.findtext('link') or '').strip(),
            'author': (it.findtext('dc:creator', namespaces=NS) or '').strip(),
            'date': it.findtext('pubDate'),
            'body': it.findtext('content:encoded', namespaces=NS) or '',
        }


def feed_for(link):
    u = urlparse(link)
    seg = [s for s in u.path.split('/') if s]
    if u.netloc in ('medium.com', 'www.medium.com'):
        if not seg:
            return None
        return f'https://medium.com/feed/{seg[0]}'          # @user or publication slug
    if u.netloc.endswith('.medium.com'):                    # user.medium.com
        return f'https://{u.netloc}/feed'
    return f'https://{u.netloc}/feed'                         # publication on a custom domain


def text_of(body):
    t = re.sub(r'<(figure|figcaption|pre|code)[^>]*>.*?</\1>', ' ', body, flags=re.S | re.I)
    t = re.sub(r'<img[^>]*>', ' ', t)
    t = re.sub(r'<p[^>]*>(\s*)<a[^>]*>[^<]*</a>(\s*)</p>', ' ', t)   # bare link lines
    t = re.sub(r'<br\s*/?>|</p>|</h\d>|</li>', '\n', t, flags=re.I)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', t))
    t = re.sub(r'The post .{0,200}? appeared first on .{0,100}$', '', t.strip())
    t = re.sub(r'(Originally published at|Thanks for reading).*$', '', t, flags=re.S)
    return t


def english(t):
    w = re.findall(r'[a-z]+', t.lower())
    return len(w) > 100 and sum(x in EN for x in w) / len(w) > 0.12


def norm(t):
    t = unicodedata.normalize('NFKC', t)
    t = re.sub(r'[\u200b-\u200f\u2060\ufeff]', '', t)
    return re.sub(r'\s+', ' ', t).strip()


def score(texts):
    import torch
    from transformers import AutoTokenizer, AutoModelForSequenceClassification
    tok = AutoTokenizer.from_pretrained(MODEL)
    mod = AutoModelForSequenceClassification.from_pretrained(MODEL).eval()
    out = []
    for i in range(0, len(texts), 8):
        b = tok([norm(x) for x in texts[i:i + 8]], truncation=True, max_length=512, padding=True, return_tensors='pt')
        with torch.no_grad():
            out += torch.softmax(mod(**b).logits, -1)[:, 1].tolist()
    return out


def wilson(k, n, z=1.96):
    if n == 0:
        return 0, 0
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0, c - h), min(1, c + h)


def rg(p):
    return min(1, max(0, (p - FPR) / (TPR - FPR)))


def agg(s):
    n = len(s)
    k = sum(x >= THRESH for x in s)
    lo, hi = wilson(k, n)
    return {'n': n, 'flagged': k, 'raw': round(k / n * 100, 1) if n else 0, 'est': round(rg(k / n) * 100, 1) if n else 0,
            'lo': round(rg(lo) * 100, 1), 'hi': round(rg(hi) * 100, 1)}


def main():
    """Medium throttles GitHub's servers hard (HTTP 429), so one run gets a few dozen
    posts. Each run adds its scores to a 7-day pool (hashed post ids, no URLs or text);
    the published share is computed on the pool once it holds >= POOL_MIN posts."""
    t0 = time.time()
    now = dt.datetime.now(dt.timezone.utc)
    budget = float(os.environ.get('BUDGET_MIN', '25')) * 60
    try:
        data = json.load(open(OUT))
    except Exception:
        data = {'days': [], 'pool': []}
    cut = (now - dt.timedelta(days=7)).strftime('%Y-%m-%d')
    pool = [p for p in data.get('pool', []) if p['d'] >= cut]
    known = {p['h'] for p in pool}
    alltags = [(g, t) for g, ts in GROUPS.items() for t in ts]
    k0 = (now.timetuple().tm_yday * 4 + now.hour // 6) * 7 % len(alltags)
    tags = (alltags[k0:] + alltags[:k0])[:10]          # rotate 10 tags per run

    def tagfeed(gt):
        try:
            return [(gt[0], x) for x in items(get(f'https://medium.com/feed/tag/{gt[1]}'))]
        except Exception as e:
            print('tag', gt[1], type(e).__name__, e)
            return []

    found = [x for gt in tags for x in tagfeed(gt)]
    print('tags', [t for _, t in tags], 'items', len(found), round(time.time() - t0), 's')
    cand, seen_auth = [], set()
    random.seed(int(now.strftime('%Y%m%d%H')))
    random.shuffle(found)
    for g, it in found:
        if not it['id']:
            continue
        h = hashlib.sha1(it['id'].encode()).hexdigest()[:12]
        if h in known or it['author'].lower() in seen_auth:
            continue
        try:
            if (now - parsedate_to_datetime(it['date'])).days > 7:
                continue
        except Exception:
            pass
        known.add(h)
        seen_auth.add(it['author'].lower())
        cand.append((g, h, it))
    print('candidates', len(cand))
    feeds_cache, posts = {}, []
    for g, h, it in cand:
        if time.time() - t0 > budget:
            break
        f = feed_for(it['link'])
        if not f:
            continue
        try:
            if f not in feeds_cache:
                feeds_cache[f] = list(items(get(f)))
            for x in feeds_cache[f]:
                if x['id'] == it['id'] and x['body']:
                    t = text_of(x['body'])
                    if len(t.split()) >= MIN_WORDS and english(t):
                        posts.append((g, h, t))
                    break
        except Exception:
            continue
    print('new posts', len(posts), round(time.time() - t0), 's')
    if posts:
        s = score([t for _, _, t in posts])
        pool += [{'d': now.strftime('%Y-%m-%d'), 'h': h, 'g': g, 's': round(x, 4), 'w': len(t.split())}
                 for (g, h, t), x in zip(posts, s)]
    if len(pool) >= POOL_MIN:
        sc = [p['s'] for p in pool]
        entry = {'date': now.strftime('%Y-%m-%d'), 'run': now.strftime('%Y-%m-%dT%H:%MZ'), 'window_days': 7, **agg(sc),
                 'median_words': sorted(p['w'] for p in pool)[len(pool) // 2],
                 'groups': {g: agg([p['s'] for p in pool if p['g'] == g]) for g in GROUPS}}
        days = [x for x in data.get('days', []) if x['date'] != entry['date']] + [entry]
        data['days'] = sorted(days, key=lambda x: x['date'])[-400:]
        data['latest'] = entry
        print(entry)
    else:
        print('pool', len(pool), 'of', POOL_MIN, 'needed before publishing')
    data.update({
        'source': 'Medium RSS (tag feeds for discovery, author/publication feeds for full text); detector tabularisai/ai-text-detection',
        'method': {'threshold': THRESH, 'fpr': FPR, 'tpr': TPR, 'min_words': MIN_WORDS, 'one_post_per_author_per_run': True,
                   'pool_days': 7, 'pool_min': POOL_MIN, 'tags': {g: ts for g, ts in GROUPS.items()},
                   'calibration': 'FPR 1.4% measured on 500 human Medium posts 2015-2021 (fabiochiu/medium-articles), 1.6% used; TPR on 2024-LLM text (DACTYL). Rogan-Gladen corrected; floor, newer models evade more.'},
        'updated': now.strftime('%Y-%m-%dT%H:%MZ'), 'pool': pool})
    json.dump(data, open(OUT, 'w'), indent=1)
    print('done', round(time.time() - t0), 's, pool', len(pool))


if __name__ == '__main__':
    main()
