"""Builds data/airports.json from OurAirports (public domain) airports.csv and runways.csv."""
import csv, json, math, sys, os
from collections import defaultdict
src, out = sys.argv[1], sys.argv[2]
rows = list(csv.DictReader(open(os.path.join(src, 'airports.csv'), encoding='utf8')))
rw = defaultdict(int)
for r in csv.DictReader(open(os.path.join(src, 'runways.csv'), encoding='utf8')):
    if r['closed'] != '1' and r['length_ft']:
        rw[r['airport_ref']] = max(rw[r['airport_ref']], int(float(r['length_ft'])))
# Terrain hint: airfields and helipads within 40 km that stand 3,000 ft or more above the airport.
grid = defaultdict(list)
for r in rows:
    if r['elevation_ft'] and r['type'] != 'balloonport':
        la, lo, el = float(r['latitude_deg']), float(r['longitude_deg']), float(r['elevation_ft'])
        grid[(math.floor(la), math.floor(lo))].append((la, lo, el))
MOUNTAINS = set('LICC LFKJ LFMN LOWI LOWS LSZA LSGS LSGG LFLB LFLP LFLS LIPB LIMW ENBR ENSG ENTC ENAL ENSO ENEV LFKB LFKC LFKF LEBB LPMA LQSA LYTV LYPG LATI BIAR LIPX LIRN LEGR GCTS GCXO GCLA LTFE LTAI LTBS CYVR CYLW CYXX KASE KEGE KJAC KSLC KRNO KDEN KTEX PAJN VNKT VQPR SEQM SKBO SPZO SCEL SAZS SAWH NZQN NZCH VHHH OAKB OIII LLOV RJNK LZTT EPKK'.split())
MOUNTAINS.discard('EPKK')
res = []
for r in rows:
    if r['type'] not in ('large_airport', 'medium_airport') or len(r['icao_code']) != 4: continue
    la, lo = float(r['latitude_deg']), float(r['longitude_deg'])
    el = float(r['elevation_ft'] or 0)
    hi = 0
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for a, o, e in grid[(math.floor(la) + dx, math.floor(lo) + dy)]:
                if e < 16000 and math.hypot((a - la) * 111, (o - lo) * 111 * math.cos(math.radians(la))) <= 40: hi += e - el >= 3000
    res.append([r['icao_code'], r['iata_code'], r['name'], r['municipality'], r['iso_country'], round(la, 4), round(lo, 4),
                int(el), int(r['type'] == 'large_airport'), int(r['scheduled_service'] == 'yes'), rw[r['id']],
                int(hi >= 2 or r['icao_code'] in MOUNTAINS), r['keywords']])
json.dump(res, open(out, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(res), 'airports;', sum(x[11] for x in res), 'near mountains')
