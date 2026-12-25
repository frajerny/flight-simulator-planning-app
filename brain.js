// Understands flight requests. No page code in here, so the exe can swap the
// parse() step for a small language model and keep everything else.

const norm = s => String(s).toLowerCase().replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/đ/g, 'd')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9.,:?!+ -]/g, ' ').replace(/\s+/g, ' ').trim();

const APT = AIRPORTS.map(a => ({
  icao: a[0], iata: a[1], name: a[2], city: a[3], cc: a[4], lat: a[5], lon: a[6], elev: a[7], big: a[8],
  rwys: a[10], len: Math.max(...a[10].map(r => r[2])),
  keys: [a[3], a[2], ...a[9].split('|')].map(k => norm(k.replace(/[-–/]/g, ' '))).filter(k => k.length > 2)
}));
const BY = Object.fromEntries(APT.map(a => [a.icao, a]));
const BYIATA = {};
for (const a of APT) if (a.iata && (!BYIATA[a.iata] || a.big)) BYIATA[a.iata] = a;

// SimBrief type code, name, cruise knots, runway needed (ft), range (nm), top level, spoken names
const TYPES = [
  ['A20N', 'A320neo', 450, 6000, 3300, 390, ['a320neo', 'a320 neo', 'a20n', '320neo']],
  ['A21N', 'A321neo', 450, 7000, 3600, 390, ['a321neo', 'a321 neo', 'a21n', '321neo']],
  ['A318', 'A318', 447, 5000, 3000, 390, ['a318']],
  ['A319', 'A319', 447, 5500, 3500, 390, ['a319']],
  ['A320', 'A320', 447, 6000, 2700, 390, ['a320', 'airbus 320', '320']],
  ['A321', 'A321', 450, 7000, 3000, 390, ['a321', 'airbus 321', '321']],
  ['A339', 'A330-900', 470, 8000, 7000, 410, ['a330neo', 'a330 neo', 'a330-900', 'a339']],
  ['A332', 'A330-200', 470, 8000, 7000, 410, ['a330-200', 'a332']],
  ['A333', 'A330-300', 470, 8000, 6000, 410, ['a330', 'a330-300', 'a333']],
  ['A346', 'A340-600', 475, 9500, 7500, 410, ['a340', 'a340-600', 'a346']],
  ['A35K', 'A350-1000', 488, 8500, 8500, 410, ['a350-1000', 'a35k']],
  ['A359', 'A350-900', 488, 8500, 8000, 410, ['a350', 'a350-900', 'a359']],
  ['A388', 'A380-800', 490, 9500, 8000, 410, ['a380', 'a380-800', 'a388', 'superjumbo', 'biggest airbus']],
  ['BCS1', 'A220-100', 447, 5000, 3300, 410, ['a220-100', 'bcs1']],
  ['BCS3', 'A220-300', 447, 6000, 3300, 410, ['a220', 'a220-300', 'bcs3']],
  ['B38M', '737 MAX 8', 453, 7000, 3500, 410, ['737 max 8', '737 max', '737max', 'max 8', 'b38m']],
  ['B39M', '737 MAX 9', 453, 7500, 3300, 410, ['737 max 9', 'max 9', 'b39m']],
  ['B736', '737-600', 450, 5500, 3000, 410, ['737-600', 'b736']],
  ['B737', '737-700', 450, 5500, 3200, 410, ['737-700', 'b737-700']],
  ['B738', '737-800', 453, 6500, 2900, 410, ['737-800', '737', 'b737', 'a737', 'a737-800', 'b737-800', 'b738', '738', 'boeing 737']],
  ['B739', '737-900', 453, 7500, 2800, 410, ['737-900', 'b739']],
  ['B748', '747-8', 490, 9500, 7700, 410, ['747-8', '747-8i', 'b748']],
  ['B744', '747-400', 490, 9500, 7200, 410, ['747', '747-400', 'b747', 'b744', 'jumbo']],
  ['B752', '757-200', 460, 6500, 3900, 410, ['757', 'b757', '757-200', 'b752']],
  ['B763', '767-300ER', 460, 8000, 5900, 410, ['767', 'b767', '767-300', 'b763']],
  ['B772', '777-200ER', 484, 8500, 7000, 410, ['777-200', '777-200er', 'b772']],
  ['B77L', '777-200LR', 484, 8500, 8500, 410, ['777-200lr', 'b77l']],
  ['B77W', '777-300ER', 484, 9500, 7300, 410, ['777', 'b777', '777-300', '777-300er', 'b77w']],
  ['B788', '787-8', 488, 8000, 7300, 410, ['787-8', 'b788']],
  ['B78X', '787-10', 488, 8300, 6300, 410, ['787-10', 'b78x']],
  ['B789', '787-9', 488, 8000, 7500, 410, ['787', 'b787', '787-9', 'b789', 'dreamliner']],
  ['E170', 'E170', 445, 5000, 2000, 390, ['e170', 'embraer 170']],
  ['E175', 'E175', 445, 5500, 2000, 390, ['e175', 'embraer 175', 'e75l']],
  ['E190', 'E190', 447, 6000, 2300, 390, ['e190', 'embraer 190', 'embraer']],
  ['E195', 'E195', 447, 6500, 2200, 390, ['e195', 'embraer 195']],
  ['CRJ7', 'CRJ-700', 440, 5500, 1400, 390, ['crj', 'crj700', 'crj-700', 'crj 700', 'crj7']],
  ['CRJ9', 'CRJ-900', 440, 6000, 1500, 390, ['crj900', 'crj-900', 'crj 900', 'crj9']],
  ['DH8D', 'Dash 8 Q400', 350, 4700, 1100, 250, ['dash 8', 'q400', 'dash8', 'dh8d']],
  ['AT76', 'ATR 72-600', 270, 4500, 800, 230, ['atr', 'atr72', 'atr 72', 'atr-72', 'at76', 'atr 72-600']],
  ['AT46', 'ATR 42-600', 280, 3800, 750, 230, ['atr42', 'atr 42', 'atr-42', 'at46']],
  ['MD11', 'MD-11', 480, 9500, 6500, 410, ['md11', 'md-11', 'md 11']],
  ['MD82', 'MD-82', 440, 7000, 2000, 350, ['md80', 'md-80', 'md82', 'md-82']],
  ['C25C', 'Citation CJ4', 430, 4000, 1800, 430, ['cj4', 'citation cj4', 'c25c']],
  ['C700', 'Citation Longitude', 470, 5000, 3300, 430, ['longitude', 'citation longitude', 'c700']],
  ['TBM9', 'TBM 900', 310, 3000, 1500, 300, ['tbm', 'tbm9', 'tbm 900', 'tbm 930']],
  ['PC12', 'PC-12', 265, 3000, 1500, 280, ['pc12', 'pc-12', 'pc 12']],
  ['C208', 'Cessna 208B', 170, 2500, 850, 120, ['caravan', 'c208', 'cessna 208']],
  ['DA62', 'DA62', 170, 2500, 1100, 120, ['da62', 'da 62']],
  ['SR22', 'Cirrus SR22', 170, 2500, 900, 120, ['sr22', 'cirrus']],
  ['C172', 'Cessna 172', 115, 2000, 580, 80, ['c172', 'cessna 172', 'cessna', '172', 'skyhawk']]
].map(t => ({ id: t[0], name: t[1], kt: t[2], rwy: t[3], range: t[4], top: t[5], say: t[6] }));
const TYPE = Object.fromEntries(TYPES.map(t => [t.id, t]));

// What each arrival is like. m = mountains, i = island, c = coast
const PLACES = {
  LOWI: ['m', 'Deep in the Inn valley, with the Nordkette ridge just north of the field'],
  LOWS: ['m', 'On the northern edge of the Alps, right beside the Untersberg'],
  LFLB: ['m', 'At the end of Lake Bourget, between the Jura and the Alps'],
  LFLS: ['m', 'French Alps close by, with the Vercors and Chartreuse ahead'],
  LIMF: ['m', 'The western Alps rise just beyond the airport'],
  LSGG: ['m', 'Lake Geneva below, with the Jura on one side and the Alps on the other'],
  LFMN: ['mc', 'Sea approach with the Maritime Alps behind the city'],
  LJLJ: ['m', 'Below the Kamnik Alps in northern Slovenia'],
  LOWK: ['m', 'A wide valley with the Karawanks to the south'],
  LZTT: ['m', 'Directly below the High Tatras'],
  LEGR: ['m', 'Sierra Nevada stands to the southeast'],
  ENTC: ['mic', 'An island airport among fjords and steep peaks'],
  ENAL: ['mic', 'On Vigra island, looking at the Sunnmøre Alps'],
  ENML: ['mc', 'Fjord-side runway facing the Romsdal peaks'],
  ENEV: ['mc', 'Fjords and mountains on the way to Lofoten'],
  LYTV: ['mc', 'A tight approach over the Bay of Kotor, with mountains around it'],
  LDDU: ['mc', 'Adriatic coast with the Dinaric Alps right behind'],
  LYPG: ['m', 'A plain ringed by the mountains of Montenegro'],
  LATI: ['m', 'Mount Dajti and its range rise to the east'],
  LQSA: ['m', 'A valley closed in by the Dinaric Alps'],
  LBSF: ['m', 'Vitosha mountain stands over the city'],
  EDNY: ['m', 'Lake Constance ahead, with the Alps to the south'],
  LIRN: ['mc', 'City approach with Vesuvius next to it'],
  LICC: ['mic', 'Etna fills the view to the north'],
  LPMA: ['mic', 'A mountainous Atlantic island and a famous curved approach'],
  GCTS: ['mic', 'Teide, Spain’s highest peak, above the approach'],
  GCXO: ['mi', 'High on Tenerife, between hills and Teide'],
  LTAI: ['mc', 'The Taurus Mountains rise behind the coast'],
  UDYZ: ['m', 'Mount Ararat on the southern horizon'],
  UAAA: ['m', 'The Tian Shan wall south of the city'],
  VNKT: ['m', 'A high valley with the Himalayas to the north'],
  SPZO: ['m', 'An Andean valley at almost 11,000 ft'],
  SEQM: ['m', 'High Andes with volcanoes nearby'],
  SCEL: ['m', 'The Andes rise straight to the east'],
  KSLC: ['m', 'Between the Great Salt Lake and the Wasatch Range'],
  KDEN: ['m', 'High plains with the Rockies to the west'],
  KRNO: ['m', 'Below the Sierra Nevada, close to Lake Tahoe'],
  KJAC: ['m', 'Inside Grand Teton National Park'],
  KEGE: ['m', 'A narrow Rocky Mountain valley'],
  KBZN: ['m', 'A Montana valley surrounded by ranges'],
  CYVR: ['mc', 'Pacific coast with the North Shore Mountains behind'],
  PANC: ['mc', 'Cook Inlet on one side, the Chugach Mountains on the other'],
  PAJN: ['mc', 'A channel between steep Alaskan mountains'],
  NZQN: ['m', 'Beside Lake Wakatipu, below The Remarkables'],
  FACT: ['mc', 'Table Mountain to the west of the airport'],
  LFBP: ['m', 'A clear view of the Pyrenees to the south'],
  LFBT: ['m', 'At the foot of the Pyrenees'],
  BIAR: ['mc', 'At the end of Iceland’s longest fjord'],
  LFKJ: ['mic', 'Corsican gulf with mountains inland'],
  LFKB: ['mic', 'Corsican coast below a mountain ridge'],
  LGSR: ['ic', 'Santorini’s caldera beside the approach'], LGMK: ['ic', 'A small Cycladic island'],
  LGKR: ['ic', 'A runway across a lagoon on Corfu'], LIEO: ['ic', 'Sardinia’s Costa Smeralda'],
  LEIB: ['ic', 'Ibiza, beside the salt flats'], LEPA: ['ic', 'Mallorca, across the Balearic Sea'],
  LMML: ['ic', 'Malta, in the middle of the Mediterranean'], LGIR: ['ic', 'Crete’s north coast'],
  LGRP: ['ic', 'The west coast of Rhodes'], EGJJ: ['ic', 'Jersey, in the Channel Islands'],
  LPPD: ['ic', 'The Azores, far out in the Atlantic'], GCLP: ['ic', 'The east coast of Gran Canaria'],
  GCRR: ['ic', 'Lanzarote’s volcanic coast'], LCLK: ['ic', 'Beside the salt lake on Cyprus'],
  FIMP: ['ic', 'Mauritius, over the lagoon'], TNCM: ['ic', 'The low approach over Maho Beach'],
  PHNL: ['ic', 'Honolulu, with the reef runway'], PHOG: ['ic', 'Maui, between two volcanoes'],
  EKVG: ['ic', 'The Faroe Islands, beside a lake and steep hills']
};

const CITY = { london: 'EGLL', paris: 'LFPG', 'new york': 'KJFK', nyc: 'KJFK', milan: 'LIMC', milano: 'LIMC', mediolan: 'LIMC', rome: 'LIRF', roma: 'LIRF', rzym: 'LIRF',
  warsaw: 'EPWA', warszawa: 'EPWA', warszawy: 'EPWA', krakow: 'EPKK', cracow: 'EPKK', krakowa: 'EPKK', wroclaw: 'EPWR', wroclawia: 'EPWR', gdansk: 'EPGD', gdanska: 'EPGD', katowice: 'EPKT', poznan: 'EPPO',
  berlin: 'EDDB', munich: 'EDDM', munchen: 'EDDM', monachium: 'EDDM', frankfurt: 'EDDF', cologne: 'EDDK', vienna: 'LOWW', wien: 'LOWW', wieden: 'LOWW', prague: 'LKPR', praga: 'LKPR',
  geneva: 'LSGG', zurich: 'LSZH', brussels: 'EBBR', amsterdam: 'EHAM', copenhagen: 'EKCH', kopenhaga: 'EKCH', oslo: 'ENGM', stockholm: 'ESSA', helsinki: 'EFHK', madrid: 'LEMD', barcelona: 'LEBL', lisbon: 'LPPT', lizbona: 'LPPT',
  athens: 'LGAV', istanbul: 'LTFM', moscow: 'UUEE', kyiv: 'UKBB', kiev: 'UKBB', bucharest: 'LROP', budapest: 'LHBP', belgrade: 'LYBE', sofia: 'LBSF', dublin: 'EIDW', manchester: 'EGCC', edinburgh: 'EGPH', birmingham: 'EGBB', bristol: 'EGGD',
  venice: 'LIPZ', naples: 'LIRN', turin: 'LIMF', nice: 'LFMN', tirana: 'LATI', reykjavik: 'BIKF', tenerife: 'GCTS', malta: 'LMML', corfu: 'LGKR', crete: 'LGIR', santorini: 'LGSR', mallorca: 'LEPA', majorca: 'LEPA', madeira: 'LPMA', ljubljana: 'LJLJ',
  chicago: 'KORD', 'los angeles': 'KLAX', la: 'KLAX', washington: 'KIAD', 'san francisco': 'KSFO', dallas: 'KDFW', houston: 'KIAH', miami: 'KMIA', boston: 'KBOS', seattle: 'KSEA', denver: 'KDEN', atlanta: 'KATL', 'las vegas': 'KLAS', toronto: 'CYYZ', montreal: 'CYUL', vancouver: 'CYVR',
  sztokholm: 'ESSA', sztokholmu: 'ESSA', londyn: 'EGLL', londynu: 'EGLL', paryz: 'LFPG', paryza: 'LFPG', berlina: 'EDDB', wiednia: 'LOWW', pragi: 'LKPR', rzymu: 'LIRF', kopenhagi: 'EKCH', lizbony: 'LPPT', aten: 'LGAV', ateny: 'LGAV', bruksela: 'EBBR', brukseli: 'EBBR', madrytu: 'LEMD', madryt: 'LEMD', barcelony: 'LEBL', amsterdamu: 'EHAM', genewy: 'LSGG', genewa: 'LSGG', zurychu: 'LSZH', zurych: 'LSZH', wenecja: 'LIPZ', wenecji: 'LIPZ', neapol: 'LIRN', neapolu: 'LIRN', mediolanu: 'LIMC', nicei: 'LFMN', nicea: 'LFMN', 'nowy jork': 'KJFK', 'nowego jorku': 'KJFK', poznania: 'EPPO', katowic: 'EPKT', rzeszowa: 'EPRZ',
  tokyo: 'RJTT', osaka: 'RJBB', seoul: 'RKSI', beijing: 'ZBAA', shanghai: 'ZSPD', 'hong kong': 'VHHH', singapore: 'WSSS', bangkok: 'VTBS', dubai: 'OMDB', doha: 'OTHH', delhi: 'VIDP', mumbai: 'VABB', sydney: 'YSSY', melbourne: 'YMML', auckland: 'NZAA', 'cape town': 'FACT', johannesburg: 'FAOR', cairo: 'HECA', 'sao paulo': 'SBGR', 'rio de janeiro': 'SBGL', 'buenos aires': 'SAEZ', 'mexico city': 'MMMX', santiago: 'SCEL' };

const LANDS = {};
for (const [cc, n] of Object.entries(COUNTRIES)) LANDS[norm(n)] = cc;
Object.assign(LANDS, { uk: 'GB', england: 'GB', britain: 'GB', usa: 'US', us: 'US', america: 'US', czechia: 'CZ', turkey: 'TR', norwegia: 'NO', polska: 'PL', niemcy: 'DE', wlochy: 'IT', netherlands: 'NL', holland: 'NL', china: 'CN' });

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let p = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
    p = c;
  }
  return p[b.length];
}

// A place name becomes {apt}, {country} or null
function place(raw) {
  let q = norm(raw).replace(/[.,:?!-]/g, ' ').replace(/\b(the|airport|city of|city|please|an?)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return null;
  if (CITY[q] && BY[CITY[q]]) return { apt: BY[CITY[q]] };
  if (/^[a-z]{4}$/.test(q) && BY[q.toUpperCase()]) return { apt: BY[q.toUpperCase()] };
  if (LANDS[q]) return { country: LANDS[q] };
  if (/^[a-z]{3}$/.test(q) && BYIATA[q.toUpperCase()]) return { apt: BYIATA[q.toUpperCase()] };
  const rank = (a, s) => s + a.big * 3 + a.len / 1e4;
  let best = null, bs = 0;
  for (const a of APT) for (let i = 0; i < a.keys.length; i++) {
    const k = a.keys[i];
    const s = k === q ? 20 : k.startsWith(q + ' ') ? 14 : (' ' + k + ' ').includes(' ' + q + ' ') ? 10 : 0;
    if (s && rank(a, s) > bs) { bs = rank(a, s); best = a; }
  }
  if (best) return { apt: best };
  if (q.length < 5) return null;
  // Spelling slips: one letter off, or two in a long name
  const max = q.length > 7 ? 2 : 1;
  for (const [n, i] of Object.entries(CITY)) if (n.length > 4 && lev(q, n) <= max && BY[i]) return { apt: BY[i], guess: 1 };
  for (const a of APT) {
    const d = lev(q, norm(a.city));
    if (d <= max && rank(a, 10 - d * 4) > bs) { bs = rank(a, 10 - d * 4); best = a; }
  }
  return best ? { apt: best, guess: 1 } : null;
}

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
function duration(t) {
  t = t.replace(/\b(one|two|three|four|five|\d) and a half (hours?|hrs?|h)\b/, '$1 $2 and a half');
  let m = t.match(/(?<!and a )\bhalf (?:an |a )?hour\b/);
  if (m) return { min: 30, text: m[0] };
  m = t.match(/\b(\d{1,2}):([0-5]\d)\s*(?:h|hours?|hrs?)?\b/);
  if (m) return { min: +m[1] * 60 + +m[2], text: m[0] };
  m = t.match(/\b(\d+(?:[.,]\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?: and a half)?[ -]*(?:hours?|hrs?|h|godzin\w*)(?:\b|(?=\d))(?:[ -]*(?:and )?(\d{1,2})(?:[ -]*(?:minutes?|mins?|m))?\b| (and a half))?/);
  if (m) return { min: Math.round((WORDS[m[1]] || parseFloat(m[1].replace(',', '.'))) * 60) + (+m[2] || 0) + (m[0].includes('and a half') ? 30 : 0), text: m[0] };
  m = t.match(/\b(\d{2,3})[ -]*(?:minutes?|mins?)\b/);
  return m ? { min: +m[1], text: m[0] } : null;
}

const SPOKEN = TYPES.flatMap(t => t.say.map(s => [s, t.id])).sort((a, b) => b[0].length - a[0].length);
function aircraft(t) {
  for (const [s, id] of SPOKEN) {
    const m = t.match(new RegExp('(^|[^a-z0-9])(' + s.replace(/[- ]/g, '[- ]?') + ')(?![a-z0-9]|-\\d)'));
    if (m) return { id, text: m[2] };
  }
  return null;
}

const FEATURE = /\b(mountains?|mountainous|alps|alpine|peaks?|seas?|seaside|coast|coastal|islands?|beach|beaches|ocean|somewhere|anywhere)\b/;

// The stand-in for the language model: a sentence in, a structured request out
function parse(text) {
  let t = norm(text);
  const r = {};
  const cs = t.match(/\b(?:callsign|call sign)(?: is| to| as| will be|:)? ([a-z]{3} ?\d[a-z0-9]{0,3}|[a-z]{2,3}[a-z0-9]{1,5})\b/);
  if (cs && !/^(is|to|as|please|for|will)$/.test(cs[1])) { r.callsign = cs[1].replace(' ', '').toUpperCase(); t = t.replace(cs[0], ' '); }
  t = t.replace(/\b(one|two|three|four|five|\d) and a half (hours?|hrs?|h)\b/, '$1 $2 and a half');
  const d = duration(t); if (d) { r.min = d.min; t = t.replace(d.text, ' '); }
  const a = aircraft(t); if (a) { r.type = a.id; t = t.replace(a.text, ' | '); }
  if (r.min && /\b(max|maximum|at most|no more than|not more than|under|less than|up to|tops|maks\w*)\b/.test(t)) r.cap = 1;
  if (/\b(mountain\w*|alps|alpine|peaks?|gory|gor|gorami)\b/.test(t)) r.tag = 'm';
  else if (/\bislands?\b|\bwyspa\b/.test(t)) r.tag = 'i';
  else if (/\b(coast\w*|sea|seaside|beach\w*|ocean)\b/.test(t)) r.tag = 'c';
  t = t.replace(/\b(want|like|love|need|going|have|wanna|plan|planning|ready) to (fly|go|do|make|take|travel|depart|start|plan|be|have)\b/g, ' ')
    .replace(/\b(fly|flying|flight|go|going|travel)\b/g, ' ').replace(/\bz (\S+(?: \S+)?) do /, 'from $1 to ').replace(/\s+/g, ' ').trim();
  const pair = t.match(/^([a-z]{4})[ ->]+([a-z]{4})(?= |$|[|,.])/);
  if (pair && BY[pair[1].toUpperCase()] && BY[pair[2].toUpperCase()]) { r.from = pair[1].toUpperCase(); r.to = pair[2].toUpperCase(); return r; }
  t = t.replace(/\b(?:out of|leaving from|departing from|departing|leaving|starting in|starting from)\b/g, 'from').replace(/\b(?:into|arriving (?:at|in|to)|landing (?:at|in)|ending in)\b/g, 'to');
  const stop = '(?= (?:from|to|in|on|with|using|by|as|at|where|and|that|for|flying|please|via|around|about|near|then|lasting|tomorrow|today|tonight|now)\\b|[|,.?!]|$)';
  const grab = w => {
    for (const m of t.matchAll(new RegExp('\\b' + w + ' ([a-z][a-z .-]*?)' + stop, 'g'))) {
      if (FEATURE.test(m[1])) continue;
      const p = place(m[1]);
      if (p) return p;
      if (m[1].trim().length > 2 && !/\b(mountain|alp|sea|coast|island|beach|somewhere|anywhere|land|arrive|close|near|be|do|the)/.test(m[1])) (r.unknown = r.unknown || []).push({ w, name: m[1].trim() });
    }
  };
  const f = grab('from'), to = grab('to');
  if (f && f.apt) r.from = f.apt.icao; else if (f) r.fromCountry = f.country;
  if (to && to.apt) r.to = to.apt.icao; else if (to) r.country = to.country;
  if (!f && !to) {
    const m = t.match(/^([a-z][a-z .]*?)\s*(?:-|to|do)\s*([a-z][a-z .]*?)(?= in\b| with\b|[|,.?!]|$)/);
    if (m) { const x = place(m[1]), y = place(m[2]); if (x && x.apt && y && y.apt) { r.from = x.apt.icao; r.to = y.apt.icao; delete r.unknown; } }
  } else if (!f && to) {
    const m = t.match(/^([a-z][a-z .]*?) to /), x = m && place(m[1]);
    if (x && x.apt) r.from = x.apt.icao;
  }
  if (!to && !r.to) { for (const m of t.matchAll(new RegExp('\\bin ([a-z][a-z ]*?)' + stop, 'g'))) { const p = place(m[1]); if (p && p.country) r.country = p.country; } }
  return r;
}

const rad = Math.PI / 180;
function nm(a, b) {
  const s = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lon - a.lon) * rad / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(s)));
}
function bearing(a, b) {
  const l = (b.lon - a.lon) * rad;
  return (Math.atan2(Math.sin(l) * Math.cos(b.lat * rad), Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(l)) / rad + 360) % 360;
}
// Airborne minutes: about 6% longer than the straight line, plus climb and descent
const minutes = (dist, t) => Math.round(dist * 1.06 / t.kt * 60 + (t.top > 300 ? 18 : t.top > 200 ? 12 : 6));
function level(dist, t, crs) {
  const want = Math.min(t.top, Math.max(60, Math.round(dist * (t.top > 300 ? .75 : .6) / 10) * 10));
  const odd = crs < 180;
  let fl = Math.floor(want / 10) * 10;
  if ((fl / 10 % 2 === 1) !== odd) fl -= 10;
  return Math.max(fl, odd ? 50 : 40);
}
function estimate(o, d, t) {
  const dist = nm(o, d), crs = bearing(o, d);
  return { dist: Math.round(dist), min: minutes(dist, t), crs: Math.round(crs), fl: level(dist, t, crs) };
}

// Real airline flights between two airports: [{al, name, nums}], busiest airline first
const REAL = {};
function realFrom(i) {
  if (!REAL[i]) REAL[i] = Object.fromEntries((ROUTES[i] || '').split(';').filter(Boolean).map(x => [x.slice(0, 4), x.slice(5)]));
  return REAL[i];
}
function real(o, d) {
  const s = realFrom(o.icao)[d.icao];
  return s ? s.split(' ').map(x => ({ al: x.slice(0, 3), name: CARRIER[x.slice(0, 3)], nums: x.slice(3).split(',') })) : [];
}
const flownBy = (o, d) => real(o, d).slice(0, 3).map(x => x.name).join(', ').replace(/, ([^,]*)$/, ' and $1');
// Where a real flight goes, from its callsign
function flightOf(cs) {
  const al = cs.slice(0, 3), num = cs.slice(3);
  if (!CARRIER[al]) return null;
  for (const o in ROUTES) if (ROUTES[o].includes(' ' + al)) for (const d in realFrom(o)) {
    if (BY[o] && BY[d] && real(BY[o], BY[d]).some(x => x.al === al && x.nums.includes(num))) return { from: o, to: d, callsign: cs, name: CARRIER[al] };
  }
  return null;
}

function suggest(req, home, t, skip = []) {
  const o = BY[req.from] || home;
  const want = req.min;
  const list = [];
  for (const d of APT) {
    if (d === o || skip.includes(d.icao) || d.len < t.rwy) continue;
    const p = PLACES[d.icao];
    if (req.tag && !(p && p[0].includes(req.tag))) continue;
    if (req.country && d.cc !== req.country) continue;
    const flown = !!realFrom(o.icao)[d.icao];
    if (!req.tag && !req.country && !d.big && !flown) continue;
    const e = estimate(o, d, t);
    if (e.dist < 60 || e.dist > t.range || (req.cap && e.min > want)) continue;
    // Without a stated length, prefer a flight of about an hour and a half
    const off = Math.abs(e.min - (want || 90));
    list.push({ apt: d, why: p ? p[1] : '', flown, off, ...e, score: off - (p ? 6 : 0) - d.big * 4 });
  }
  // Routes that airlines really fly come first
  list.sort((a, b) => b.flown - a.flown || a.score - b.score);
  const close = want && !req.cap ? list.filter(x => x.off <= Math.max(20, want * .2)) : list;
  return { list: (close.length ? close : list.filter(x => x.off <= Math.max(75, want * .55))).slice(0, 3), exact: !want || close.length > 0 };
}

const AIRLINE = { PL: 'LOT', NO: 'NOZ', DE: 'DLH', AT: 'AUA', GB: 'BAW', FR: 'AFR', ES: 'IBE', IT: 'ITY', NL: 'KLM', CH: 'SWR', SE: 'SAS', DK: 'SAS', FI: 'FIN', PT: 'TAP', IE: 'EIN', TR: 'THY', GR: 'AEE', US: 'DAL', CA: 'ACA', AE: 'UAE', QA: 'QTR', AU: 'QFA', NZ: 'ANZ', JP: 'JAL', SG: 'SIA', BE: 'BEL', HU: 'WZZ', IS: 'ICE', RS: 'ASL', HR: 'CTN', RO: 'ROT' };
function callsigns(o, d, usual) {
  const n = (o.lat * 1000 + d.lon * 777 | 0) & 0xffff, L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  const c = [];
  if (usual) c.push(usual);
  const fl = real(o, d);
  if (fl.length) {
    for (const x of fl) c.push(x.al + x.nums[0]);
    for (const y of fl[0].nums.slice(1)) c.push(fl[0].al + y);
    return [...new Set(c)].slice(0, usual ? 4 : 3);
  }
  if (AIRLINE[o.cc]) c.push(AIRLINE[o.cc] + (100 + n % 800));
  if (AIRLINE[d.cc] && AIRLINE[d.cc] !== AIRLINE[o.cc]) c.push(AIRLINE[d.cc] + (10 + n % 80) + L[n % 23]);
  c.push('RYR' + (1 + n % 9) + L[n % 23] + L[n % 19]);
  return [...new Set(c)].slice(0, 3);
}

function dispatchUrl(p) {
  const q = new URLSearchParams({ type: p.type, orig: p.from, dest: p.to, callsign: p.callsign });
  const m = p.callsign.match(/^([A-Z]{3})(\d[A-Z0-9]{0,3})$/);
  if (m) { q.set('airline', m[1]); q.set('fltnum', m[2]); }
  return 'https://dispatch.simbrief.com/options/custom?' + q;
}
