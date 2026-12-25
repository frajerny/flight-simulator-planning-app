'use strict';
// type = ICAO designator, as SimBrief expects. tas kt, range nm, runway ft and level are planning estimates.
const list = [
  ['A20N', 'Airbus A320neo', 447, 3300, 5500, 360, /\ba ?-?320 ?-?(neo|n)\b|\ba20n\b/],
  ['A21N', 'Airbus A321neo', 447, 3700, 6500, 350, /\ba ?-?321 ?-?(neo|n|lr)\b|\ba21n\b/],
  ['A319', 'Airbus A319', 447, 3300, 5200, 370, /\ba ?-?319\b/],
  ['A321', 'Airbus A321', 447, 3000, 6500, 340, /\ba ?-?321\b/],
  ['A320', 'Airbus A320', 447, 3000, 5500, 360, /\ba ?-?320\b|\bairbus\b(?! ?a? ?-?3\d\d)/],
  ['A339', 'Airbus A330-900neo', 470, 6800, 7500, 380, /\ba ?-?330 ?-?(900|neo)\w*\b|\ba339\b/],
  ['A333', 'Airbus A330-300', 470, 6000, 7500, 370, /\ba ?-?330( ?-?300)?\b|\ba333\b/],
  ['A35K', 'Airbus A350-1000', 488, 8700, 8500, 380, /\ba ?-?350 ?-?1000\b|\ba35k\b/],
  ['A359', 'Airbus A350-900', 488, 8100, 8000, 390, /\ba ?-?350( ?-?900)?\b|\ba359\b/],
  ['A388', 'Airbus A380-800', 490, 8000, 9000, 380, /\ba ?-?380( ?-?800)?\b|\ba388\b/],
  ['B38M', 'Boeing 737 MAX 8', 453, 3400, 6500, 370, /\b737 ?-?(max|8 ?max)( ?8)?\b|\bb38m\b|\bmax ?8\b/],
  ['B736', 'Boeing 737-600', 453, 3000, 5200, 380, /\b737 ?-?600\b|\bb736\b/],
  ['B737', 'Boeing 737-700', 453, 3200, 5400, 380, /\b737 ?-?700\b|\bb737-?700\b/],
  ['B739', 'Boeing 737-900', 453, 2800, 7000, 350, /\b737 ?-?900\w*\b|\bb739\b/],
  ['B738', 'Boeing 737-800', 453, 2900, 6500, 360, /\bb?737( ?-?800)?\b|\bb738\b|\bboeing\b(?! ?7[4-8]7)/],
  ['B748', 'Boeing 747-8', 490, 7700, 9000, 370, /\b747 ?-?8\w?\b|\bb748\b/],
  ['B744', 'Boeing 747-400', 490, 7200, 9000, 360, /\bb?747( ?-?400)?\b|\bb744\b|\bjumbo\b/],
  ['B77L', 'Boeing 777-200LR/F', 484, 9000, 8500, 370, /\b777 ?-?(200 ?lr|f|freighter)\b|\bb77l\b/],
  ['B772', 'Boeing 777-200ER', 484, 7500, 8000, 370, /\b777 ?-?200( ?er)?\b|\bb772\b/],
  ['B77W', 'Boeing 777-300ER', 484, 7300, 8500, 350, /\bb?777( ?-?300)?( ?-?er)?\b|\bb77w\b/],
  ['B78X', 'Boeing 787-10', 488, 6300, 8500, 380, /\b787 ?-?10\b|\bb78x\b/],
  ['B788', 'Boeing 787-8', 488, 7300, 7500, 400, /\b787 ?-?8\b|\bb788\b/],
  ['B789', 'Boeing 787-9', 488, 7500, 8000, 390, /\bb?787( ?-?9)?\b|\bb789\b|\bdreamliner\b/],
  ['E170', 'Embraer E170', 447, 2100, 5000, 370, /\be ?-?(jet )?170\b/],
  ['E195', 'Embraer E195', 447, 2200, 6000, 370, /\be ?-?195\b/],
  ['E190', 'Embraer E190', 447, 2400, 5500, 370, /\be ?-?190\b|\bembraer\b/],
  ['CRJ7', 'Bombardier CRJ700', 447, 1400, 5300, 370, /\bcrj ?-?(700|7)?\b/],
  ['AT76', 'ATR 72-600', 275, 800, 4300, 190, /\batr( ?-?72)?( ?-?600)?\b|\bat76\b/],
  ['DH8D', 'Dash 8 Q400', 360, 1100, 4700, 250, /\bq ?-?400\b|\bdash ?-?8\b|\bdh8d\b/],
  ['C25C', 'Citation CJ4', 440, 1900, 3500, 410, /\bcj ?-?4\b|\bcitation\b|\bc25c\b/],
  ['TBM9', 'Daher TBM 930', 320, 1500, 2500, 280, /\btbm( ?-?9\d\d)?\b|\btbm9\b/],
  ['C172', 'Cessna 172', 120, 550, 2000, 80, /\bc(essna)? ?-?172\b|\bcessna\b|\bskyhawk\b/],
].map(([type, name, tas, range, runway, level, re]) => ({ type, name, tas, range, runway, level, re }));
// How each kind is really used: shortest flight worth suggesting (nm), usual flight time (min), smallest usual runway (ft), and whether it needs a major airport.
const USE = { A388: [2500, 540, 9000, 'super'], B748: [2000, 510, 9000, 'wide'], B744: [2000, 510, 9000, 'wide'], A35K: [1800, 480, 8000, 'wide'], B77L: [1800, 480, 8000, 'wide'], B77W: [1500, 450, 8000, 'wide'], B772: [1500, 450, 8000, 'wide'], A359: [1500, 450, 8000, 'wide'], B789: [1500, 450, 8000, 'wide'], B788: [1300, 420, 8000, 'wide'], B78X: [1300, 420, 8000, 'wide'], A339: [1200, 390, 8000, 'wide'], A333: [1000, 360, 8000, 'wide'],
  E170: [100, 90, 0], E190: [100, 100, 0], E195: [100, 100, 0], CRJ7: [80, 75, 0], AT76: [50, 70, 0], DH8D: [50, 70, 0], C25C: [80, 90, 0], TBM9: [40, 75, 0], C172: [20, 75, 0] };
for (const a of list) [a.min, a.usual, a.need, a.size] = USE[a.type] || [150, 120, 0, null];
// Airports that take the A380 in normal service or are equipped for it.
const SUPER = new Set('EGLL EGCC EGBB LFPG EDDF EDDM EHAM LSZH LSGG LOWW LKPR LIMC LIRF LEMD LEBL LFMN EGPF EKCH UUDD LTFM OMDB OMAA OTHH OEJN OERK VABB VIDP VOBL VTBS WSSS WMKK WADD VHHH ZGGG ZBAA ZSPD RKSI RJAA RJBB RCTP YSSY YMML YBBN YPPH NZAA NZCH KJFK KLAX KSFO KIAH KIAD KORD KBOS KMIA KATL KDFW KDEN CYYZ SBGR FAOR FIMP HECA'.split(' '));
const NARROW_ONLY = new Set(['LPMA', 'LOWI', 'EGLC', 'LXGB', 'LGSK', 'LIRQ']); // terrain, wind or space keep big jets away
/** Would this aircraft normally use this airport? */
const usable = (craft, a) => a.runway >= Math.max(craft.runway, craft.need) && (craft.size === 'super' ? SUPER.has(a.icao) : craft.size === 'wide' ? a.large && a.scheduled && !NARROW_ONLY.has(a.icao) : true);
const byType = new Map(list.map(a => [a.type, a]));
const parse = text => { const t = String(text || '').toLowerCase(); return list.find(a => a.re.test(t)) || null; };
const overhead = ac => ac.tas > 400 ? 28 : ac.tas > 200 ? 22 : 12;
const blockMinutes = (ac, nm) => Math.round(nm * 1.05 / ac.tas * 60 + overhead(ac));
const cruise = (ac, nm) => { const c = nm < 120 ? 150 : nm < 220 ? 240 : nm < 350 ? 320 : ac.level; return Math.min(c, ac.level); };
/** A normal aircraft for a route, from its length and both runways. */
const suitable = (nm, a, b) => (nm < 120 ? ['AT76', 'DH8D', 'A320'] : nm <= 2700 ? ['A320', 'E190', 'DH8D', 'AT76', 'TBM9', 'C172'] : ['A359', 'A21N', 'A20N']).map(t => byType.get(t)).find(c => nm <= c.range && (!a || (usable(c, a) && usable(c, b)))) || byType.get(nm <= 2700 ? 'A320' : 'A359');
module.exports = { list, byType, parse, blockMinutes, cruise, suitable, usable };
