#!/usr/bin/env python3
"""Put the fare and airport data into index.html (the app is one file).

Uses data/fares.json and data/airports.json when tools/fetch_fares.py has made
them, otherwise the sample files. Run from anywhere: python3 tools/build_data.py
"""
import json, os, re
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
def pick(name):
    real, sample = os.path.join(root, 'data', name + '.json'), os.path.join(root, 'data', name + '.sample.json')
    return real if os.path.exists(real) else sample
path = os.path.join(root, 'index.html')
html = open(path, encoding='utf-8').read()
for tag, name in (('fareData', 'fares'), ('airportData', 'airports')):
    src = pick(name)
    blob = json.dumps(json.load(open(src, encoding='utf-8')), ensure_ascii=False, separators=(',', ':'), sort_keys=True).replace('</', '<\\/')
    new = '<script type="application/json" id="%s">%s</script>' % (tag, blob)
    pat = re.compile(r'<script type="application/json" id="%s">.*?</script>' % tag, re.S)
    if not pat.search(html):
        raise SystemExit('index.html has no %s block' % tag)
    html = pat.sub(lambda m: new, html, count=1)
    print(tag, '<-', os.path.relpath(src, root))
open(path, 'w', encoding='utf-8').write(html)
