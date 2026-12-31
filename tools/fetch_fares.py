#!/usr/bin/env python3
"""Download real, open fare and airport data for the trip price check.

No account or API key is needed. Run it on your own computer, then rebuild:
    python3 tools/fetch_fares.py        # writes data/fares.json and data/airports.json
    python3 tools/build_data.py         # puts them into index.html

Sources:
  * U.S. DOT Domestic Airfare Consumer Report, Table 1a "All U.S. Airport Pair
    Markets", data.transportation.gov dataset tfrh-tu9e (Socrata open data API).
    Average each-way fare paid per passenger, by airport pair and quarter,
    including taxes, fees and first class; excluding award tickets and bag or
    seat fees. U.S. domestic routes only. U.S. government work, public domain.
  * OurAirports airports.csv (public domain) for names and coordinates, used
    to measure distance for routes the DOT table does not cover.
Only the Python standard library is used.
"""
import csv, io, json, os, sys, time, urllib.parse, urllib.request

DOT = 'https://data.transportation.gov/resource/tfrh-tu9e.json'
AIRPORTS = 'https://davidmegginson.github.io/ourairports-data/airports.csv'
QUARTERS = 8
HERE = os.path.dirname(os.path.abspath(__file__))

def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'budgeting101-fare-fetch'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:
            if i == tries - 1:
                raise
            print('retrying after', e, file=sys.stderr)
            time.sleep(5 * (i + 1))

def soql(params):
    return json.loads(get(DOT + '?' + urllib.parse.urlencode(params)))

def build_fares(rows, quarters):
    """rows: DOT Table 1a records (dicts of strings). Returns the app's fares object."""
    routes, cities = {}, {}
    for r in rows:
        a, b = r.get('airport_1'), r.get('airport_2')
        if not a or not b or not r.get('fare'):
            continue
        key = '-'.join(sorted([a, b]))
        lab = '%sQ%s' % (r['year'], r['quarter'])
        o = routes.setdefault(key, {'d': int(float(r.get('nsmiles') or 0)), 'q': {}})
        fare, pax = float(r['fare']), float(r.get('passengers') or 0)
        low = float(r['fare_low']) if r.get('fare_low') else None
        prev = o['q'].get(lab)
        if prev:  # the same pair listed twice: combine, weighted by passengers
            tp = prev[1] + pax
            if tp:
                prev[0] = round((prev[0] * prev[1] + fare * pax) / tp, 2)
                if low is not None and prev[2] is not None:
                    prev[2] = round(min(prev[2], low), 2)
            prev[1] = round(tp, 1)
        else:
            o['q'][lab] = [round(fare, 2), round(pax, 1), round(low, 2) if low is not None else None]
        for code, city in ((a, r.get('city1')), (b, r.get('city2'))):
            if city:
                cities[code] = city
    return {'sample': False, 'source': 'U.S. DOT Domestic Airfare Consumer Report, Table 1a (data.transportation.gov tfrh-tu9e)',
            'fetched': time.strftime('%Y-%m-%d'), 'quarters': ['%dQ%d' % q for q in sorted(quarters)],
            'fare_basis': 'average each-way fare paid, USD, incl. taxes and fees', 'cities': cities, 'routes': routes}

def build_airports(text, keep=()):
    """text: OurAirports airports.csv. Keeps airports with scheduled service and an IATA code."""
    ap = {}
    for r in csv.DictReader(io.StringIO(text)):
        code = (r.get('iata_code') or '').strip()
        if len(code) != 3 or r.get('scheduled_service') != 'yes':
            continue
        if r.get('type') not in ('large_airport', 'medium_airport') and code not in keep:
            continue
        ap[code] = [r['name'], r.get('municipality', ''), r.get('iso_country', ''), round(float(r['latitude_deg']), 3), round(float(r['longitude_deg']), 3)]
    return {'source': 'OurAirports airports.csv (public domain)', 'fetched': time.strftime('%Y-%m-%d'), 'fields': ['name', 'city', 'country', 'lat', 'lon'], 'airports': ap}

def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'data')
    os.makedirs(out, exist_ok=True)
    qs = soql({'$select': 'year,quarter,count(*)', '$group': 'year,quarter', '$order': 'year DESC,quarter DESC', '$limit': QUARTERS})
    qs = [(int(q['year']), int(q['quarter'])) for q in qs]
    rows = []
    for y, q in qs:
        off = 0
        while True:
            part = soql({'$where': "year='%d' AND quarter='%d'" % (y, q), '$limit': 5000, '$offset': off, '$order': ':id'})
            rows += part
            off += len(part)
            if len(part) < 5000:
                break
        print('%dQ%d: %d rows' % (y, q, off))
    fares = build_fares(rows, qs)
    json.dump(fares, open(os.path.join(out, 'fares.json'), 'w'), separators=(',', ':'), sort_keys=True)
    airports = build_airports(get(AIRPORTS).decode('utf-8'), keep=set(fares['cities']))
    json.dump(airports, open(os.path.join(out, 'airports.json'), 'w'), separators=(',', ':'), sort_keys=True)
    print(len(fares['routes']), 'routes,', len(airports['airports']), 'airports')

if __name__ == '__main__':
    main()
