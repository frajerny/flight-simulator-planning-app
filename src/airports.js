'use strict';
const { near, distance: edits } = require('./fuzzy');
const rows = require('../data/airports.json');
const norm = s => String(s || '').replace(/[łŁ]/g, 'l').replace(/[øØ]/g, 'o').replace(/[æÆ]/g, 'ae').replace(/ß/g, 'ss').replace(/[đĐ]/g, 'd').replace(/ı/g, 'i')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const regions = new Intl.DisplayNames(['en'], { type: 'region' });
const country = cc => { try { return regions.of(cc); } catch { return cc; } };
const airports = rows.map(r => ({ icao: r[0], iata: r[1], name: r[2], city: r[3].replace(/\s*\(.*\)/, ''), cc: r[4], country: country(r[4]), lat: r[5], lon: r[6], elev: r[7], large: !!r[8], scheduled: !!r[9], runway: r[10], mountains: !!r[11], keywords: r[12] }));
const byIcao = new Map(airports.map(a => [a.icao, a]));
const byIata = new Map();
for (const a of airports) if (a.iata && (!byIata.has(a.iata) || a.scheduled)) byIata.set(a.iata, a);

const PRIMARY = { london: 'EGLL', paris: 'LFPG', 'new york': 'KJFK', nyc: 'KJFK', milan: 'LIMC', rome: 'LIRF', tokyo: 'RJTT', warsaw: 'EPWA', berlin: 'EDDB', istanbul: 'LTFM', chicago: 'KORD', washington: 'KIAD', moscow: 'UUEE', stockholm: 'ESSA', oslo: 'ENGM', brussels: 'EBBR', seoul: 'RKSI', bangkok: 'VTBS', shanghai: 'ZSPD', beijing: 'ZBAA', osaka: 'RJBB', dubai: 'OMDB', houston: 'KIAH', dallas: 'KDFW', 'los angeles': 'KLAX', la: 'KLAX', 'san francisco': 'KSFO', 'sao paulo': 'SBGR', 'rio de janeiro': 'SBGL', rio: 'SBGL', 'buenos aires': 'SAEZ', toronto: 'CYYZ', montreal: 'CYUL', glasgow: 'EGPF', belfast: 'EGAA', manchester: 'EGCC', birmingham: 'EGBB', tenerife: 'GCTS', venice: 'LIPZ', naples: 'LIRN', florence: 'LIRQ', frankfurt: 'EDDF', munich: 'EDDM', cologne: 'EDDK', dusseldorf: 'EDDL', hamburg: 'EDDH', nuremberg: 'EDDN', vienna: 'LOWW', prague: 'LKPR', athens: 'LGAV', lisbon: 'LPPT', seville: 'LEZL', copenhagen: 'EKCH', gothenburg: 'ESGG', geneva: 'LSGG', zurich: 'LSZH', basel: 'LFSB', bucharest: 'LROP', kiev: 'UKBB', kyiv: 'UKBB', cracow: 'EPKK', krakow: 'EPKK', wroclaw: 'EPWR', gdansk: 'EPGD', katowice: 'EPKT', lodz: 'EPLL', reykjavik: 'BIKF', corfu: 'LGKR', crete: 'LGIR', majorca: 'LEPA', mallorca: 'LEPA', palma: 'LEPA', ibiza: 'LEIB', malta: 'LMML', madeira: 'LPMA', nice: 'LFMN', sydney: 'YSSY', melbourne: 'YMML', singapore: 'WSSS', delhi: 'VIDP', cairo: 'HECA', miami: 'KMIA', boston: 'KBOS', atlanta: 'KATL', vegas: 'KLAS', 'las vegas': 'KLAS', orlando: 'KMCO', detroit: 'KDTW', turin: 'LIMF', genoa: 'LIMJ', 'san jose': 'KSJC', birmingham_al: 'KBHM', portland: 'KPDX', kathmandu: 'VNKT', johannesburg: 'FAOR', tehran: 'OIIE', taipei: 'RCTP', bergen: 'ENBR', valencia: 'LEVC', santiago: 'SCEL', 'san diego': 'KSAN', hyderabad: 'VOHS', perth: 'YPPH', newcastle: 'EGNT', cork: 'EICK', dublin: 'EIDW', alexandria: 'HEAX', victoria: 'CYYJ', halifax: 'CYHZ', 'hong kong': 'VHHH', luxembourg: 'ELLX', barcelona: 'LEBL', madrid: 'LEMD', gatwick: 'EGKK', heathrow: 'EGLL', stansted: 'EGSS', luton: 'EGGW', orly: 'LFPO', bergamo: 'LIME', linate: 'LIML', ciampino: 'LIRA', modlin: 'EPMO', chopin: 'EPWA', schiphol: 'EHAM', 'munchen': 'EDDM', 'monachium': 'EDDM', 'wien': 'LOWW', 'wieden': 'LOWW', 'moskwa': 'UUEE', 'moskau': 'UUEE', 'moskva': 'UUEE', 'rzym': 'LIRF', 'rom': 'LIRF', 'lizbona': 'LPPT', 'lissabon': 'LPPT', 'praha': 'LKPR', 'praga': 'LKPR', 'prag': 'LKPR', 'geneve': 'LSGG', 'genf': 'LSGG', 'genewa': 'LSGG', 'ginebra': 'LSGG', 'paryz': 'LFPG', 'parigi': 'LFPG', 'londyn': 'EGLL', 'londres': 'EGLL', 'londra': 'EGLL', 'ateny': 'LGAV', 'athina': 'LGAV', 'athen': 'LGAV', 'mediolan': 'LIMC', 'mailand': 'LIMC', 'bruxelles': 'EBBR', 'bruksela': 'EBBR', 'brussel': 'EBBR', 'kopenhaga': 'EKCH', 'kopenhagen': 'EKCH', 'kobenhavn': 'EKCH', 'bukareszt': 'LROP', 'bukarest': 'LROP', 'bucuresti': 'LROP', 'barcelone': 'LEBL', 'barcelonie': 'LEBL', 'lwow': 'UKLL', 'lviv': 'UKLL', 'krakau': 'EPKK', 'krakov': 'EPKK', 'cracovia': 'EPKK', 'krakowa': 'EPKK', 'danzig': 'EPGD', 'warszawy': 'EPWA', 'varsovia': 'EPWA', 'warschau': 'EPWA', 'tokio': 'RJTT', 'pekin': 'ZBAA', 'peking': 'ZBAA', 'nowy jork': 'KJFK', 'nueva york': 'KJFK', 'sztokholm': 'ESSA', 'bazylea': 'LFSB', 'dubaj': 'OMDB', 'kair': 'HECA', 'kairo': 'HECA', 'stambul': 'LTFM', 'istambul': 'LTFM', 'hawaii': 'PHNL', 'maldives': 'VRMM', 'budapeszt': 'LHBP', 'berlinie': 'EDDB', 'beograd': 'LYBE', 'belgrad': 'LYBE', roma: 'LIRF', milano: 'LIMC', napoli: 'LIRN', torino: 'LIMF', firenze: 'LIRQ', florencia: 'LIRQ', venezia: 'LIPZ', venecia: 'LIPZ', wenecja: 'LIPZ', sevilla: 'LEZL', lisboa: 'LPPT', koln: 'EDDK', bruselas: 'EBBR', viena: 'LOWW', vienne: 'LOWW', atenas: 'LGAV', moscu: 'UUEE', estocolmo: 'ESSA', copenhague: 'EKCH', marsella: 'LFML', warszawa: 'EPWA', varsovie: 'EPWA', varsavia: 'EPWA', haneda: 'RJTT', narita: 'RJAA' };

// Words that are also places or airport codes, never matched loosely.
const index = new Map();
const rank = a => (a.scheduled ? 4 : 0) + (a.large ? 3 : 0) + Math.min(a.runway, 13000) / 13000;
function add(key, a, weight) {
  if (key.length < 3 || /^(airport|international|regional|the|saint|san|santa|los|las|new|port|north|south|east|west|air|base|military|general|fort|el|al|de)$/.test(key)) return;
  const score = rank(a) + weight, cur = index.get(key);
  if (!cur || score > cur.score) index.set(key, { a, score });
}
for (const a of airports) {
  add(norm(a.city), a, 3);
  for (const part of a.city.split(/[/,]/)) add(norm(part), a, 2.5);
  const w = norm(a.name).split(' ');
  for (let n = 1; n <= Math.min(4, w.length); n++) add(w.slice(0, n).join(' '), a, n === 1 ? 1 : 2);
  for (const part of a.name.split(/[-–/(),]/)) add(norm(part).replace(/ (international |regional )?airport$/, ''), a, 1.5);
  for (const k of a.keywords.split(',')) add(norm(k), a, 0);
}
/** Exact lookup of a place name, city or code. */
function find(text) {
  const raw = String(text || '').trim(), k = norm(raw).replace(/ (international )?airport$/, '');
  if (!k) return null;
  if (/^[a-z0-9]{4}$/.test(k) && byIcao.has(k.toUpperCase())) return byIcao.get(k.toUpperCase());
  if (Object.hasOwn(PRIMARY, k)) return byIcao.get(PRIMARY[k]) || null;
  if (/^[A-Z]{3}$/.test(raw) && byIata.has(raw)) return byIata.get(raw);
  if (index.has(k)) return index.get(k).a;
  if (/^[a-z]{3}$/.test(k)) return byIata.get(k.toUpperCase()) || null;
  return null;
}
/** Longest run of words at the start of the text that names an airport. */
function findPrefix(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).map(w => w.replace(/^[("“']+|[)"”',.!?;:]+$/g, ''));
  if (/^the$/i.test(words[0] || '')) words.shift();
  for (let n = Math.min(6, words.length); n > 0; n--) {
    // Codes in lower case only count on their own: "got" and "kill" are words before they are airports.
    if (n === 1 && words.length > 1 && /^[a-z]{3,4}$/.test(words[0]) && !Object.hasOwn(PRIMARY, words[0]) && !index.has(words[0])) return null;
    const a = find(words.slice(0, n).join(' ')); if (a) return a;
  }
  return null;
}
// Spelling mistakes are only matched against well-known places. These everyday words look too much like one.
const NOT_PLACES = new Set('media events event china green parts part asian quite quiet dating chief breast attack changing change leads rings cisco recipe parks swiss province ports logos bringing median parish constantly burden mason pairs brazilian hours other others flight flights plane planes airport somewhere where there place places please suggest mountain mountains weather aircraft airbus boeing minutes short shorter long longer again thing things something anything nothing maybe tomorrow today tonight airline callsign around about after before second third first start finish begin arrive depart leave leaving landing takeoff close nearby thanks please where wants would could should travel pilot'.split(' '));
const known = new Map(Object.entries(PRIMARY).filter(([k]) => k.length >= 5).map(([k, i]) => [k, byIcao.get(i)]).filter(([, a]) => a));
for (const a of airports) if (a.large && a.scheduled) for (const c of a.city.split(/[/,]/).map(norm)) if (c.length >= 5 && !known.has(c)) known.set(c, find(c) || a);
/** A well-known place, allowing a spelling mistake: "barselona", "Amsterdan". */
function findNear(text) {
  const k = norm(text).replace(/ (international )?airport$/, ''); if (k.length < 5 || NOT_PLACES.has(k)) return null;
  let best = null; for (const [c, a] of known) if (near(k, c)) { const score = edits(k, c, 2) - rank(a) / 100; if (!best || score < best.score) best = { a, score }; }
  return best && best.a;
}
/** Every place in a message, in order, for messages without "from" and "to". */
function scan(text) {
  const words = String(text).split(/[\s,;]+/).map(w => w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '')).filter(Boolean), out = [];
  for (let i = 0; i < words.length;) {
    let hit = null, n = Math.min(3, words.length - i);
    for (; n > 0 && !hit; n--) {
      const w = words.slice(i, i + n).join(' '), k = norm(w); if (NOT_PLACES.has(k)) continue;
      if (/^[A-Z]{4}$/.test(w) && byIcao.has(w)) hit = byIcao.get(w); else if (/^[A-Z]{3}$/.test(w) && byIata.get(w)?.scheduled && !/^(ILS|VOR|NDB|ATC|IFR|VFR|USA|RNP|GPS|FMC|SID|LOT|TAP|SAS|KLM|THE|AND|FOR|YOU|CAN|FLY|NOT|NOW|ANY|HOW|WHY|BIG|HOT|SEA|SUN|OUT)$/.test(w)) hit = byIata.get(w);
      else if (k.length >= 4 && (Object.hasOwn(PRIMARY, k) || known.has(k)) && !/^(nice|split|male|reading|mobile|bath)$/.test(w)) hit = find(k) || known.get(k); else if (k.length >= 5 && !countries.has(k)) hit = findNear(k);
      if (hit) break;
    }
    if (hit) { if (!out.includes(hit)) out.push(hit); i += n; } else i++;
  }
  return out;
}
const countries = new Map();
for (const a of airports) countries.set(norm(a.country), a.cc);
for (const [k, v] of Object.entries({ uk: 'GB', britain: 'GB', england: 'GB', scotland: 'GB', usa: 'US', america: 'US', turkey: 'TR', 'czech republic': 'CZ', holland: 'NL' })) countries.set(k, v);
function findCountry(text) {
  const t = ` ${norm(text)} `; let best = null;
  for (const [k, cc] of countries) if (t.includes(` ${k} `) && (!best || k.length > best.k.length)) best = { k, cc };
  if (!best) for (const w of t.trim().split(' ')) if (w.length >= 5 && !NOT_PLACES.has(w)) for (const [k, cc] of countries) if (near(w, k) && k.length >= 5 && !index.has(w)) return cc;
  return best && best.cc;
}
const rad = d => d * Math.PI / 180;
function distance(a, b) {
  const s = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(s)));
}
module.exports = { airports, byIcao, findNear, scan, find, findPrefix, findCountry, distance, norm, country };
