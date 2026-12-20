"""AI-written share of new English news/web articles, sampled daily.

Pipeline (runs in GitHub Actions, no keys):
  1. GDELT 2.0 publishes every 15 min a CSV of English news URLs it just saw.
     We take the last N files, pool the URLs and draw a random sample.
  2. Each page is fetched and the article text extracted (trafilatura).
     Kept only if >= 150 words; at most 2 articles per domain.
  3. Open detector tabularisai/ai-text-detection (ModernBERT, MIT license)
     scores each article. Flag = score >= THRESH.
  4. Rogan-Gladen correction with error rates measured on labelled text:
     FPR on human news written before ChatGPT (CC-News 2017 + DACTYL human
     news), TPR on news written by 2024 LLMs (DACTYL test set). Newer models
     are harder to catch, so the estimate is a floor ("at least").
Only aggregates are written. No URL or site is ever named as AI-written.
"""
import csv, io, json, os, random, re, sys, time, unicodedata, zipfile, datetime as dt
from concurrent.futures import ThreadPoolExecutor
from math import sqrt
from urllib.parse import urlparse
import urllib.request

OUT = 'data/aiweb.json'
MODEL = 'tabularisai/ai-text-detection'
THRESH = 0.95
FPR, TPR = 0.016, 0.71          # measured 20/12/2026, see docstring
FILES = int(os.environ.get('GDELT_FILES', '24'))      # 24 x 15 min = 6 h
SAMPLE = int(os.environ.get('SAMPLE', '700'))         # URLs to try
TARGET = int(os.environ.get('TARGET', '300'))         # articles to score
MIN_WORDS = 150
UA = 'Mozilla/5.0 (compatible; deadinternettheory.live research bot; +https://deadinternettheory.live)'


def get(url, timeout=15):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def gdelt_urls():
    last = get('http://data.gdeltproject.org/gdeltv2/lastupdate.txt').decode()
    m = re.search(r'(\d{14})\.export\.CSV\.zip', last)
    end = dt.datetime.strptime(m.group(1), '%Y%m%d%H%M%S')
    urls = set()
    for i in range(FILES):
        ts = (end - dt.timedelta(minutes=15 * i)).strftime('%Y%m%d%H%M%S')
        try:
            z = zipfile.ZipFile(io.BytesIO(get(f'http://data.gdeltproject.org/gdeltv2/{ts}.export.CSV.zip', 60)))
            for row in csv.reader(io.TextIOWrapper(z.open(z.namelist()[0]), 'utf-8', errors='ignore'), delimiter='\t'):
                if row and row[-1].startswith('http'):
                    urls.add(row[-1].strip())
        except Exception as e:
            print('gdelt file', ts, e)
    return end, sorted(urls)


def fetch(url):
    import trafilatura
    try:
        html = get(url, 12)
        if len(html) > 3_000_000:
            return None
        txt = trafilatura.extract(html.decode('utf-8', 'ignore'), include_comments=False, include_tables=False,
                                  target_language='en')
        if not txt or len(txt.split()) < MIN_WORDS:
            return None
        return txt
    except Exception:
        return None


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


def main():
    t0 = time.time()
    end, urls = gdelt_urls()
    print('gdelt urls', len(urls))
    if len(urls) < 200:
        sys.exit('too few GDELT URLs')
    random.seed(int(end.strftime('%Y%m%d%H')))
    random.shuffle(urls)
    per_dom, cand = {}, []
    for u in urls:
        d = urlparse(u).netloc.lower().removeprefix('www.')
        if per_dom.get(d, 0) >= 2:
            continue
        per_dom[d] = per_dom.get(d, 0) + 1
        cand.append((d, u))
        if len(cand) >= SAMPLE:
            break
    with ThreadPoolExecutor(24) as ex:
        texts = list(ex.map(lambda du: fetch(du[1]), cand))
    got = [(d, t) for (d, _), t in zip(cand, texts) if t]
    # drop exact duplicates (syndicated wire copy counts once)
    seen, arts = set(), []
    for d, t in got:
        k = t[:400]
        if k not in seen:
            seen.add(k)
            arts.append((d, t))
    arts = arts[:TARGET]
    print('articles', len(arts), 'of', len(cand), 'tried', round(time.time() - t0), 's')
    if len(arts) < 100:
        sys.exit('too few articles extracted')
    s = score([t for _, t in arts])
    n = len(s)
    k = sum(x >= THRESH for x in s)
    p = k / n
    lo, hi = wilson(k, n)
    entry = {
        'date': end.strftime('%Y-%m-%d'), 'window_end': end.strftime('%Y-%m-%dT%H:%MZ'),
        'hours': FILES / 4, 'n': n, 'domains': len({d for d, _ in arts}), 'flagged': k,
        'raw': round(p * 100, 1), 'est': round(rg(p) * 100, 1),
        'lo': round(rg(lo) * 100, 1), 'hi': round(rg(hi) * 100, 1),
        'median_words': sorted(len(t.split()) for _, t in arts)[n // 2],
    }
    print(entry)
    try:
        data = json.load(open(OUT))
    except Exception:
        data = {'days': []}
    days = [x for x in data.get('days', []) if x['date'] != entry['date']] + [entry]
    days = sorted(days, key=lambda x: x['date'])[-400:]
    data = {
        'source': 'GDELT 2.0 event stream URLs (English news); detector tabularisai/ai-text-detection',
        'method': {'threshold': THRESH, 'fpr': FPR, 'tpr': TPR, 'min_words': MIN_WORDS, 'max_per_domain': 2,
                   'calibration': 'FPR on pre-ChatGPT human news (CC-News 2017, DACTYL); TPR on 2024-LLM news (DACTYL). Rogan-Gladen corrected; floor, newer models evade more.'},
        'updated': dt.datetime.utcnow().strftime('%Y-%m-%dT%H:%MZ'),
        'latest': entry, 'days': days,
    }
    json.dump(data, open(OUT, 'w'), indent=1)
    print('done', round(time.time() - t0), 's')


if __name__ == '__main__':
    main()
