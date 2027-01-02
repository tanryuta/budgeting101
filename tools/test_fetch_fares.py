"""Offline tests for the fetch script: python3 -m unittest discover -s tools -p 'test_*.py'

The transforms are tested on small hand-made rows. The network behaviour (which failures are
retried, how long it waits, Retry-After) is tested against a tiny HTTP server on this machine,
so nothing leaves it. Decision 6 in docs/decisions.md.
"""
import http.server, json, os, sys, tempfile, threading, unittest, urllib.error, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_fares import build_fares, build_airports, get, backoff, retry_after, write_json_atomic

ROWS = [
    {'year': '2026', 'quarter': '1', 'airport_1': 'SEA', 'airport_2': 'LAX', 'city1': 'Seattle, WA', 'city2': 'Los Angeles, CA (Metropolitan Area)', 'nsmiles': '954', 'passengers': '100', 'fare': '150.00', 'fare_low': '120.00'},
    {'year': '2026', 'quarter': '1', 'airport_1': 'LAX', 'airport_2': 'SEA', 'nsmiles': '954', 'passengers': '300', 'fare': '110.00', 'fare_low': '100.00'},
    {'year': '2025', 'quarter': '4', 'airport_1': 'SEA', 'airport_2': 'LAX', 'nsmiles': '954', 'passengers': '200', 'fare': '130.00'},
    {'year': '2025', 'quarter': '4', 'airport_1': 'SEA', 'airport_2': 'BOS', 'nsmiles': '2496', 'passengers': '50'},
]
CSV = ('id,ident,type,name,latitude_deg,longitude_deg,elevation_ft,continent,iso_country,iso_region,municipality,scheduled_service,gps_code,iata_code\n'
       '1,CYVR,large_airport,Vancouver International Airport,49.193901,-123.183998,14,NA,CA,CA-BC,Vancouver,yes,CYVR,YVR\n'
       '2,X1,small_airport,Tiny Strip,1,1,0,NA,CA,CA-BC,Nowhere,yes,,TNY\n'
       '3,X2,heliport,Helipad,1,1,0,NA,CA,CA-BC,Nowhere,no,,HLP\n')

class Transforms(unittest.TestCase):
    def test_pairs_merge_both_directions_weighted_by_passengers(self):
        f = build_fares(ROWS, [(2026, 1), (2025, 4)])
        q = f['routes']['LAX-SEA']['q']['2026Q1']
        self.assertEqual(q, [120.0, 400.0, 100.0])  # (150*100 + 110*300) / 400
        self.assertEqual(f['routes']['LAX-SEA']['q']['2025Q4'], [130.0, 200.0, None])
        self.assertNotIn('BOS-SEA', f['routes'])  # no fare: skipped
        self.assertEqual(f['quarters'], ['2025Q4', '2026Q1'])
        self.assertFalse(f['sample'])

    def test_airports_keep_scheduled_large_and_medium(self):
        a = build_airports(CSV, keep={'TNY'})['airports']
        self.assertEqual(a['YVR'][:3], ['Vancouver International Airport', 'Vancouver', 'CA'])
        self.assertIn('TNY', a)       # kept because the fare data names it
        self.assertNotIn('HLP', a)    # no scheduled service


class Script(http.server.BaseHTTPRequestHandler):
    """Answers each request with the next (status, headers, body) in the server's script."""
    def do_GET(self):
        self.server.hits += 1
        status, headers, body = self.server.script.pop(0) if self.server.script else (200, {}, b'ok')
        self.send_response(status)
        for k, v in headers.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *a):
        pass

class Network(unittest.TestCase):
    def setUp(self):
        self.srv = http.server.HTTPServer(('127.0.0.1', 0), Script)
        self.srv.hits, self.srv.script = 0, []
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = 'http://127.0.0.1:%d/data' % self.srv.server_address[1]
        self.waits = []
        # No proxy, so the request really goes to the local server.
        self.open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open
    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
    def fetch(self, **kw):
        return get(self.url, sleep=self.waits.append, rand=lambda: 0.5, opener=self.open, timeout=5, **kw)

    def test_temporary_errors_are_retried_and_retry_after_is_obeyed(self):
        self.srv.script = [(503, {'Retry-After': '7'}, b''), (429, {}, b''), (200, {}, b'[1,2]')]
        self.assertEqual(self.fetch(), b'[1,2]')
        self.assertEqual(self.srv.hits, 3)
        self.assertEqual(self.waits, [7.0, 2.0])  # the server's 7 s; then backoff: 0.5 * 2 * 2^1

    def test_a_permanent_error_stops_at_once(self):
        self.srv.script = [(400, {}, b'bad query'), (200, {}, b'never reached')]
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.fetch()
        self.assertEqual(e.exception.code, 400)
        self.assertEqual(self.srv.hits, 1)
        self.assertEqual(self.waits, [])

    def test_gives_up_after_the_last_try_with_the_real_error(self):
        self.srv.script = [(502, {}, b'')] * 3
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.fetch(tries=3)
        self.assertEqual(e.exception.code, 502)
        self.assertEqual(self.srv.hits, 3)
        self.assertEqual(len(self.waits), 2)

    def test_connection_refused_is_retried(self):
        port = self.srv.server_address[1]
        self.tearDown()  # nothing listens on the port now
        with self.assertRaises(urllib.error.URLError):
            get('http://127.0.0.1:%d/' % port, tries=3, sleep=self.waits.append, rand=lambda: 1.0, opener=self.open, timeout=2)
        self.assertEqual(self.waits, [2.0, 4.0])
        self.setUp()

class Waits(unittest.TestCase):
    def test_backoff_doubles_up_to_the_cap(self):
        self.assertEqual([backoff(i, rand=lambda: 1.0) for i in range(8)], [2, 4, 8, 16, 32, 60, 60, 60])
        self.assertEqual(backoff(3, rand=lambda: 0.0), 0)

    def test_retry_after_reads_seconds_and_dates(self):
        self.assertEqual(retry_after('30'), 30.0)
        self.assertEqual(retry_after('Wed, 21 Oct 2015 07:28:00 GMT', now=1445412450), 30.0)
        self.assertIsNone(retry_after('soon'))
        self.assertIsNone(retry_after(None))

class AtomicWrite(unittest.TestCase):
    def test_a_failed_write_leaves_the_old_file_and_no_temporary_file(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'fares.json')
            write_json_atomic(path, {'routes': {'A-B': 1}})
            with self.assertRaises(TypeError):
                write_json_atomic(path, {'routes': {'A-B': object()}})  # fails halfway through
            with open(path) as f:
                self.assertEqual(json.load(f), {'routes': {'A-B': 1}})
            self.assertEqual(os.listdir(d), ['fares.json'])

if __name__ == '__main__':
    unittest.main()
