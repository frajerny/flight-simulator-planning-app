"""Builds data.js from OurAirports (public domain) and Natural Earth (public domain).
usage: python build_data.py <folder with airports.csv, runways.csv, ne_50m_admin_0_countries.geojson>"""
import csv, json, sys, os
src = sys.argv[1]
rd = lambda n: csv.DictReader(open(os.path.join(src, n), encoding='utf-8'))
rw = {}
for r in rd('runways.csv'):
    try:
        if r['closed'] == '1': continue
        s = r['surface'].upper()
        if not any(k in s for k in ('ASP', 'CON', 'BIT', 'PEM', 'TAR', 'PAV')): continue
        p = [round(float(r[k]), 5) for k in ('le_latitude_deg', 'le_longitude_deg', 'he_latitude_deg', 'he_longitude_deg')] if r['le_latitude_deg'] and r['he_latitude_deg'] else []
        rw.setdefault(r['airport_ident'], []).append([r['le_ident'], r['he_ident'], int(r['length_ft'])] + p)
    except ValueError: pass
out = []
for a in rd('airports.csv'):
    big = a['type'] == 'large_airport'
    if not (big or (a['type'] == 'medium_airport' and a['scheduled_service'] == 'yes')): continue
    i = a['icao_code'] or a['ident']
    if len(i) != 4 or not i.isalpha() or a['ident'] not in rw: continue
    kw = a['keywords'].split(',')
    out.append([i, a['iata_code'], a['name'], a['municipality'], a['iso_country'], round(float(a['latitude_deg']), 4),
        round(float(a['longitude_deg']), 4), int(a['elevation_ft'] or 0), int(big), '|'.join(k.strip() for k in kw[:8])[:120], rw[a['ident']]])
land, names = [], {}
for f in json.load(open(os.path.join(src, 'ne_50m_admin_0_countries.geojson'), encoding='utf-8'))['features']:
    p, g = f['properties'], f['geometry']
    if p.get('ISO_A2_EH', '-99') != '-99': names.setdefault(p['ISO_A2_EH'], p['NAME_EN'])
    for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
        for ring in poly:
            c = []
            for x, y in ring:
                q = [round(x, 2), round(y, 2)]
                if not c or c[-1] != q: c.append(q)
            if len(c) > 3: land.append([v for q in c for v in q])
with open('data.js', 'w', encoding='utf-8') as o:
    for k, v in (('AIRPORTS', out), ('COUNTRIES', names), ('LAND', land)):
        o.write('const %s=%s;\n' % (k, json.dumps(v, ensure_ascii=False, separators=(',', ':'))))
print(len(out), len(land), len(names), os.path.getsize('data.js'))
idx = {a[0]: a for a in out}
for i in 'EPKK ENBR LOWI LOWS LSGS LFLB LFLS LIMF LSGG LFMN LJLJ LOWK LZTT LEGR ENTC ENAL ENML ENEV LYTV LDDU LYPG LATI LQSA LBSF EDNY LIRN LICC LPMA GCTS GCXO LTAI UDYZ UAAA VNKT SPZO SEQM SCEL KSLC KDEN KRNO KJAC KEGE KBZN CYVR PANC PAJN NZQN FACT LFBP LFBT BIAR LGSR LGMK LGKR LIEO LEIB LEPA LMML LGIR LGRP EGJJ LFKJ LFKB LPPD GCLP GCRR LCLK FIMP TNCM PHNL PHOG EKVG'.split():
    if i not in idx: print('MISSING', i)
    else: print(i, idx[i][3], max(r[2] for r in idx[i][10]), end='; ')
