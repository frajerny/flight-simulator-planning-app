"""Builds routes.js: which airlines fly between which airports, with their real callsigns.
Source: Virtual Radar Server standing data (public domain, CC0), refreshed daily at
https://www.virtualradarserver.co.uk/Files/vrs-standing-data.zip
usage: python build_routes.py <vrs-standing-data.sqb>"""
import json, os, re, sqlite3, sys
HERE = os.path.dirname(os.path.abspath(__file__))
known = {a[0] for a in json.loads(open(os.path.join(HERE, 'data.js'), encoding='utf-8').readline().split('=', 1)[1].rstrip().rstrip(';'))}
d = sqlite3.connect('file:%s?mode=ro' % sys.argv[1].replace('\\', '/'), uri=True)
made = d.execute('select CreatedUtc from DatabaseVersion').fetchone()[0][:10]
apt = {i: c.upper() for i, c in d.execute('select AirportId, Icao from Airport')}
line = {i: (c.upper(), n) for i, c, n in d.execute('select AirlineId, Icao, Name from Airline where IsActive=1')}
stops = {}
for r, a in d.execute('select RouteId, AirportId from RouteStop order by RouteId, SequenceNo'):
    stops.setdefault(r, []).append(a)
out, names, n = {}, {}, 0
for rid, cs, al, f, t in d.execute('select RouteId, Callsign, AirlineId, FromAirportId, ToAirportId from Route'):
    cs = cs.upper()
    if al not in line or not re.fullmatch(r'[A-Z]{3}\d[A-Z0-9]{0,3}', cs) or cs[:3] != line[al][0]: continue
    path = [apt.get(x, '') for x in [f] + stops.get(rid, []) + [t]]
    for a, b in zip(path, path[1:]):
        if a == b or a not in known or b not in known: continue
        out.setdefault(a, {}).setdefault(b, {}).setdefault(cs[:3], set()).add(cs[3:])
        names[cs[:3]] = line[al][1]; n += 1
order = lambda s: (len(s), s)
# {from: "TO AAA1,2,3 BBB4;TO ..."} with the airline flying the most numbers first
R = {a: ';'.join(b + ' ' + ' '.join(l + ','.join(sorted(v, key=order)) for l, v in sorted(ls.items(), key=lambda x: (-len(x[1]), x[0])))
                 for b, ls in sorted(bs.items())) for a, bs in sorted(out.items())}
p = os.path.join(HERE, 'routes.js')
with open(p, 'w', encoding='utf-8') as o:
    for k, v in (('ROUTES_DATE', made), ('CARRIER', names), ('ROUTES', R)):
        o.write('const %s=%s;\n' % (k, json.dumps(v, ensure_ascii=False, separators=(',', ':'))))
print(made, n, 'legs', sum(map(len, out.values())), 'pairs', len(names), 'airlines', os.path.getsize(p), 'bytes')
