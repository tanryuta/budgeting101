"""Offline tests for the fetch script's transforms: python3 -m unittest discover tools"""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_fares import build_fares, build_airports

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

class T(unittest.TestCase):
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

if __name__ == '__main__':
    unittest.main()
