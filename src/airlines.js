'use strict';
// ICAO code | country | names. A name after "~" is also an everyday word, so it only counts when a callsign was asked for or "airline(s)"/"callsign" is next to it.
const { norm } = require('./airports'), { near } = require('./fuzzy');
const ROWS = `WZZ|HU|wizz air,wizzair,wizz,wiz air,wizair
RYR|IE|ryanair,ryan air
EZY|GB|easyjet,easy jet
LOT|PL|lot polish airlines,polish airlines,pll lot,~lot
ENT|PL|enter air
BAW|GB|british airways,speedbird,~british
EXS|GB|jet2,jet 2
TOM|GB|tui airways,tui
VIR|GB|virgin atlantic,~virgin
LOG|GB|loganair
DLH|DE|lufthansa
EWG|DE|eurowings,euro wings
CFG|DE|~condor
AFR|FR|air france,airfrance
TVF|FR|transavia france
TRA|NL|transavia
KLM|NL|klm,royal dutch
IBE|ES|~iberia
VLG|ES|vueling
AEA|ES|air europa
VOE|ES|volotea
ITY|IT|ita airways,alitalia,~ita
NOZ|NO|norwegian air,~norwegian
SAS|SE|sas,scandinavian airlines,~scandinavian
WIF|NO|wideroe
FIN|FI|finnair
SWR|CH|swiss air,swissair,swiss international,~swiss
EDW|CH|edelweiss
AUA|AT|austrian airlines,~austrian
BEL|BE|brussels airlines
LGL|LU|luxair
TAP|PT|tap portugal,tap air portugal,air portugal,~tap
RZO|PT|azores airlines,sata
EIN|IE|aer lingus,shamrock
AEE|GR|aegean
THY|TR|turkish airlines,turkish air,~turkish
PGT|TR|pegasus
SXS|TR|sunexpress,sun express
CSA|CZ|czech airlines
TVS|CZ|smartwings
CTN|HR|croatia airlines
ASL|RS|air serbia
ROT|RO|tarom
LZB|BG|bulgaria air
BTI|LV|air baltic,airbaltic
ICE|IS|icelandair
AFL|RU|aeroflot
AUI|UA|ukraine international
ELY|IL|el al
MSR|EG|egyptair,egypt air
RAM|MA|royal air maroc
ETH|ET|ethiopian airlines,~ethiopian
KQA|KE|kenya airways
SAA|ZA|south african airways
UAE|AE|emirates airline,emirates
ETD|AE|etihad
FDB|AE|flydubai,fly dubai
QTR|QA|qatar airways,qatari,~qatar
SVA|SA|saudia
AIC|IN|air india
IGO|IN|indigo
SIA|SG|singapore airlines,~singapore
CPA|HK|cathay pacific,cathay
MAS|MY|malaysia airlines
AXM|MY|air asia,airasia
THA|TH|thai airways,~thai
GIA|ID|garuda
HVN|VN|vietnam airlines
JAL|JP|japan airlines,jal
ANA|JP|all nippon airways,all nippon,~ana
KAL|KR|korean air,~korean
AAR|KR|asiana
CCA|CN|air china
CES|CN|china eastern
CSN|CN|china southern
EVA|TW|eva air
QFA|AU|qantas
JST|AU|jetstar
VOZ|AU|virgin australia
ANZ|NZ|air new zealand
DAL|US|delta air lines,delta airlines,~delta
AAL|US|american airlines,~american
UAL|US|united airlines,~united
SWA|US|southwest airlines,~southwest
JBU|US|jetblue,jet blue
ASA|US|alaska airlines
NKS|US|spirit airlines,~spirit
FFT|US|frontier airlines,~frontier
ACA|CA|air canada
WJA|CA|westjet
AMX|MX|aeromexico
AVA|CO|avianca
LAN|CL|latam
AZU|BR|azul
GLO|BR|gol
ARG|AR|aerolineas argentinas
FDX|US|fedex,fed ex
UPS|US|ups
BCS|DE|dhl
CLX|LU|cargolux`.split('\n').map(l => { const [code, cc, names] = l.split('|'); return { code, cc, names: names.split(',').map(n => ({ loose: n[0] !== '~', key: n.replace('~', '') })), name: names.split(',')[0].replace('~', '').replace(/\b[a-z]/g, c => c.toUpperCase()) }; });
const PROPER = { LOT: 'LOT', KLM: 'KLM', EZY: 'easyJet', SAS: 'SAS', TOM: 'TUI', TAP: 'TAP Air Portugal', ITY: 'ITA Airways', EVA: 'EVA Air', BTI: 'airBaltic', LAN: 'LATAM', FDX: 'FedEx', UPS: 'UPS', BCS: 'DHL', JBU: 'JetBlue', WJA: 'WestJet', SXS: 'SunExpress', FDB: 'flydubai', MSR: 'EgyptAir', AXM: 'AirAsia', TVF: 'Transavia France', IGO: 'IndiGo', RZO: 'Azores Airlines', AFL: 'Aeroflot', WIF: 'Widerøe' };
for (const r of ROWS) if (PROPER[r.code]) r.name = PROPER[r.code];
const IATA = { W6: 'WZZ', FR: 'RYR', U2: 'EZY', LO: 'LOT', BA: 'BAW', LH: 'DLH', AF: 'AFR', KL: 'KLM', IB: 'IBE', VY: 'VLG', DY: 'NOZ', SK: 'SAS', AY: 'FIN', LX: 'SWR', OS: 'AUA', TP: 'TAP', EI: 'EIN', TK: 'THY', EK: 'UAE', QR: 'QTR', EY: 'ETD', SQ: 'SIA', CX: 'CPA', QF: 'QFA', DL: 'DAL', AA: 'AAL', UA: 'UAL', B6: 'JBU', AC: 'ACA', LS: 'EXS', SN: 'BEL', BT: 'BTI' };
const PEOPLE = { polish: 'PL', german: 'DE', french: 'FR', spanish: 'ES', italian: 'IT', dutch: 'NL', portuguese: 'PT', irish: 'IE', greek: 'GR', finnish: 'FI', hungarian: 'HU', czech: 'CZ', japanese: 'JP', chinese: 'CN', indian: 'IN', canadian: 'CA', australian: 'AU', romanian: 'RO', swedish: 'SE', danish: 'SE', belgian: 'BE', english: 'GB' };
const FLAG = new Map(); for (const r of ROWS) if (!FLAG.has(r.cc)) FLAG.set(r.cc, r); FLAG.set('PL', ROWS.find(r => r.code === 'LOT')); FLAG.set('GB', ROWS.find(r => r.code === 'BAW')); FLAG.set('NL', ROWS.find(r => r.code === 'KLM')); FLAG.set('ES', ROWS.find(r => r.code === 'IBE')); FLAG.set('FR', ROWS.find(r => r.code === 'AFR'));
const byCode = new Map(ROWS.map(r => [r.code, r]));
const NAMES = ROWS.flatMap(r => r.names.map(n => ({ ...n, r }))).sort((a, b) => b.key.length - a.key.length);
/** The airline a message names. asked: the app has just asked for a callsign, so short and ambiguous names count too. */
function findAirline(text, asked) {
  const t = ` ${norm(text)} `;
  if (/ (a|the) lot( of)? /.test(t) && !/callsign/.test(t)) return null;
  const sure = asked || / (airlines?|airways|callsign|call sign) /.test(t);
  for (const n of NAMES) if ((n.loose || sure) && t.includes(` ${n.key} `) && !(n.key === 'emirates' && / arab emirates /.test(t))) return n.r;
  if (!sure) return null;
  for (const w of t.trim().split(' ')) { if (byCode.has(w.toUpperCase())) return byCode.get(w.toUpperCase()); if (Object.hasOwn(PEOPLE, w)) return FLAG.get(PEOPLE[w]) || null; }
  const words = t.trim().split(' ');
  for (let n = 2; n > 0; n--) for (let i = 0; i + n <= words.length; i++) { const w = words.slice(i, i + n).join(' '), hit = w.length >= 5 && NAMES.find(x => x.key.length >= 5 && near(w, x.key)); if (hit) return hit.r; }
  return null;
}
/** Digits that go with the airline: "wizz 4 5 6", "W6 1234", "speedbird 12A". */
function number(text) { const m = String(text).replace(/(\d) (?=\d|[a-z]$)/gi, '$1').match(/(?:^|[\s-])(\d{1,4}[a-z]{0,2})\b(?! ?(?:h|hours?|min\w*|nm)\b)/i); return m ? m[1].toUpperCase() : null; }
/** "W6 1234" -> WZZ1234 */
function flightNumber(text) { const m = String(text).toUpperCase().replace(/(\d) (?=\d)/g, '$1').match(/\b([A-Z][A-Z0-9]|[0-9][A-Z]) ?(\d{2,4})\b/); return m && Object.hasOwn(IATA, m[1]) ? IATA[m[1]] + m[2] : null; }
module.exports = { findAirline, number, flightNumber, byCode, FLAG };
