"""Parse SFPD Traffic Violation Report PDFs (as pdftotext -layout) and HTML pages into monthly citywide rows.

    python3 tools/street-safety/parse-tvr.py   # rewrites data/extract/enforcement/tvr-monthly.json

Reads data/extract/enforcement/tvr-txt/*.txt (`pdftotext -layout` of each PDF SFPD posts at
https://www.sanfranciscopolice.org/stay-safe/crime-data/traffic-violation-reports; manifest.json there lists each PDF's
name and SHA-256) and tvr-html/dw-*.html (SFPD's department-wide monthly pages). Neither folder is in this repo: only the
numbers read from them are. To rerun this, download the PDFs from that page, check them against manifest.json, and run
`pdftotext -layout` on each into tvr-txt/. It stops, and leaves tvr-monthly.json alone, when any report is missing. tools/street-safety/intro-trends-embed.py
reads the result.

The tracked tvr-monthly.json is the 2026-10-22 run, made before the HTML pages read on 2026-11-12 were added, and is
the file the published chart used. A rerun today also adds those later HTML months as rows; intro-trends-embed.py
parses the HTML pages itself, so the chart's months come out the same either way.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import re, glob, os, json, html, sys
BASE = os.path.join(paths.ROOT, "data", "extract", "enforcement")
MON = {m:i+1 for i,m in enumerate(['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'])}
TYPES = ['red_light','stop_sign','ped_row','speeding','fty_turning','cell_phone','unlicensed','suspended','ped_off','bike_off','other','total','f5','f5pct','nontraffic']

def nums(s):
    out=[]
    for tok in re.findall(r'\(?-?[\d,]+\.?\d*%?\)?|(?<=\s)-(?=\s|$)', s):
        if tok=='-': out.append(0); continue
        neg = tok.startswith('(') or tok.startswith('-')
        t = tok.strip('()-')
        if t.endswith('%'): out.append(('pct', t)); continue
        t=t.replace(',','')
        if not t: continue
        v=float(t); out.append(-v if neg else v)
    return out

def parse_months(title):
    m = re.findall(r'([A-Za-z]{3})[a-z]*\.?\s*(\d{4})', title)
    return [(int(y), MON[mo.lower()]) for mo,y in m if mo.lower() in MON]

want = {os.path.splitext(p["name"])[0] + ".txt" for p in json.load(open(os.path.join(BASE, "manifest.json")))["sfpdPdfs"]}
have = {os.path.basename(f) for f in glob.glob(os.path.join(BASE, 'tvr-txt', '*.txt'))}
if want - have:
    sys.exit("parse-tvr: %d of %d SFPD reports are not in data/extract/enforcement/tvr-txt/, so tvr-monthly.json is left as it is (see this file's docstring)"
             % (len(want - have), len(want)))

rows = {}
problems = []
for f in sorted(glob.glob(os.path.join(BASE,'tvr-txt','*.txt'))):
    lines = open(f).read().splitlines()
    title = next((l for l in lines if ' vs ' in l), '')
    months = parse_months(title)
    tots = []
    for l in lines:
        s=l.strip()
        if re.match(r'^(Grand Total\s*-?\s*[A-Za-z]{3,5}\.?|Subtotal)\s+[\d(]', s):
            body = re.sub(r'^(Grand Total\s*-?\s*[A-Za-z]{3,5}\.?|Subtotal)','',s)
            n = nums(' '+body)
            tots.append(n)
    if len(months)!=2 or len(tots)<2:
        problems.append((os.path.basename(f), title.strip()[:100], len(tots))); continue
    for (ym, n) in zip(months, tots[:2]):
        vals=[x for x in n if not isinstance(x,tuple)]
        rec = dict(zip(['red_light','stop_sign','ped_row','speeding','fty_turning','cell_phone','unlicensed','suspended','ped_off','bike_off','other','total','f5'], vals[:13]))
        rec['nontraffic'] = vals[13] if len(vals)>13 else None
        rec['src']=os.path.basename(f); rec['ncols']=len(n)
        key='%d-%02d'%ym
        # check: sum of 11 types == total
        rec['sumcheck'] = sum(vals[:11]) - vals[11] if len(vals)>=12 else None
        rows.setdefault(key, []).append(rec)

# HTML pages
for f in sorted(glob.glob(os.path.join(BASE,'tvr-html','dw-*.html'))):
    t=open(f).read()
    title=re.search(r'<title>(.*?)</title>',t,re.S).group(1)
    months=parse_months(title)
    i=t.rfind('Grand Total'); seg=t[i:]
    seg=re.sub(r'</t[dh]>','|',seg); seg=re.sub(r'</tr>','\n',seg); seg=html.unescape(re.sub('<[^>]+>','',seg))
    tab={}
    for line in seg.splitlines():
        parts=[p.strip() for p in line.split('|')]
        if len(parts)>=3 and parts[0]: tab[parts[0]]=parts[1:3]
    names=['Red Light','Stop Sign','Ped Right of Way','Speeding','Failure to Yield w/Turning','Cell Phone','Unlicensed Driver','Suspended License','Ped Offenses','Bike Offenses','Other Traffic Violations','Total Traffic Violations','Focus on the Five Totals','Non-Traffic Violations']
    keys=['red_light','stop_sign','ped_row','speeding','fty_turning','cell_phone','unlicensed','suspended','ped_off','bike_off','other','total','f5','nontraffic']
    for j,ym in enumerate(months):
        rec={k: float(tab[n][j].replace(',','')) for k,n in zip(keys,names)}
        rec['src']=os.path.basename(f); rec['sumcheck']=sum(rec[k] for k in keys[:11])-rec['total']
        rows.setdefault('%d-%02d'%ym,[]).append(rec)

# Two files the generic parser cannot read, values read by hand from the pdftotext output
rows.setdefault('2014-03',[]).append(dict(total=12444.0, src='27457-03-2014 vs 03-2015 by Stations - Details.txt (hand)', sumcheck=None, nontraffic=None))
rows.setdefault('2016-07',[]).append(dict(total=7147.0, f5=3014.0, src='SFPD July 2016 Traffic Stats.txt (hand)', sumcheck=None, nontraffic=None))
json.dump(rows, open(os.path.join(BASE,'tvr-monthly.json'),'w'), indent=1, sort_keys=True)
print('problems:'); [print(' ',p) for p in problems]
for k in sorted(rows):
    rs=rows[k]
    tot=sorted(set(str(r.get('total')) for r in rs))
    print(k, len(rs), 'total', tot, 'nontraffic', sorted(set(str(r.get('nontraffic')) for r in rs)), 'sumchk', [r['sumcheck'] for r in rs])
