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
import csv, email.utils, io, json, os, random, socket, sys, tempfile, time, urllib.error, urllib.parse, urllib.request

DOT = 'https://data.transportation.gov/resource/tfrh-tu9e.json'
AIRPORTS = 'https://davidmegginson.github.io/ourairports-data/airports.csv'
QUARTERS = 8
HERE = os.path.dirname(os.path.abspath(__file__))

# Retrying a request only helps when the failure is temporary. Decision 6 in docs/decisions.md.
#   429 Too Many Requests, 500/502/503/504 server or gateway trouble, timeouts and dropped
#   connections: wait and try again.
#   Any other 4xx (bad query, not found, forbidden): the same request will fail the same way,
#   so stop at once and say so, instead of waiting through every retry.
RETRY_STATUS = {429, 500, 502, 503, 504}
BACKOFF_BASE, BACKOFF_CAP = 2.0, 60.0  # seconds

def retry_after(value, now=None):
    """Seconds to wait from a Retry-After header: a number of seconds or an HTTP date. None if absent or unreadable."""
    if not value:
        return None
    value = value.strip()
    if value.isdigit():
        return float(value)
    try:
        when = email.utils.parsedate_to_datetime(value).timestamp()
    except (TypeError, ValueError, IndexError, OverflowError):
        return None
    return max(0.0, when - (time.time() if now is None else now))

def backoff(attempt, rand=random.random):
    """Exponential backoff with full jitter: a random wait between 0 and min(cap, base * 2^attempt).
    Doubling gives a struggling server room to recover; the randomness stops many clients that
    failed together from all retrying at the same instant."""
    return rand() * min(BACKOFF_CAP, BACKOFF_BASE * (2 ** attempt))

def get(url, tries=5, timeout=120, sleep=time.sleep, rand=random.random, opener=urllib.request.urlopen):
    """GET url and return the body, retrying temporary failures. The last error is raised as is."""
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'budgeting101-fare-fetch'})
            with opener(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in RETRY_STATUS or attempt == tries - 1:
                raise
            # The server's own Retry-After wins over our guess, within reason.
            wait = retry_after(e.headers.get('Retry-After') if e.headers else None)
            wait = backoff(attempt, rand) if wait is None else min(wait, BACKOFF_CAP * 2)
            print('HTTP %d, retrying in %.1fs' % (e.code, wait), file=sys.stderr)
        except (urllib.error.URLError, socket.timeout, TimeoutError, ConnectionError) as e:
            if attempt == tries - 1:
                raise
            wait = backoff(attempt, rand)
            print('%s, retrying in %.1fs' % (getattr(e, 'reason', e), wait), file=sys.stderr)
        sleep(wait)

def write_json_atomic(path, obj):
    """Write JSON so the file is either the old one or the complete new one, never half of each.
    The data goes to a temporary file in the same folder, is flushed to disk, and then renamed over
    the target; a rename within one file system is atomic (os.replace, on POSIX and Windows). If
    anything fails first, the old file is untouched and the temporary file is removed."""
    folder = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(prefix='.' + os.path.basename(path) + '.', suffix='.tmp', dir=folder)
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(obj, f, separators=(',', ':'), sort_keys=True)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise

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
    airports = build_airports(get(AIRPORTS).decode('utf-8'), keep=set(fares['cities']))
    # Don't replace working data with an empty download (for example if the dataset moved).
    if not fares['routes'] or not airports['airports']:
        sys.exit('Download returned %d routes and %d airports; data/ left unchanged.' % (len(fares['routes']), len(airports['airports'])))
    # Both files are written only after both downloads succeeded, each one atomically.
    write_json_atomic(os.path.join(out, 'fares.json'), fares)
    write_json_atomic(os.path.join(out, 'airports.json'), airports)
    print(len(fares['routes']), 'routes,', len(airports['airports']), 'airports')

if __name__ == '__main__':
    main()
