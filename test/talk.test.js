'use strict';
// Conversations with imperfect English, using the built-in rules alone.
const test = require('node:test'), assert = require('node:assert');
const dl = require('../src/dialog'), ap = require('../src/airports'), ac = require('../src/aircraft'), al = require('../src/airlines'), ps = require('../src/parser'), wx = require('../src/weather');
const talk = (...ts) => { let r = { state: null }; for (const t of ts) r = dl.respond(r.state, t, null, { home: 'EPKK' }); return r; };
const R = 'fly from Krakow to Bergen';
for (const [t, c] of [['wizzair callsign please', 'WZZ'], ['Wizz Air', 'WZZ'], ['i want wizz', 'WZZ'], ['ryanar', 'RYR'], ['make it a lufthansa flight', 'DLH'], ['W6 1234', 'WZZ1234'], ['wizz 4 5 6', 'WZZ456'], ['LOT 77 K', 'LOT77K'], ['something british', 'BAW'], ['whatever', 'LOT'], ['ok', 'LOT']])
  test(`callsign: ${t}`, () => { const r = talk(R, t); assert.ok(!r.choices); assert.ok(r.flight.callsign.startsWith(c), r.flight.callsign); assert.equal(r.flight.to.icao, 'ENBR'); });
test('a wrong answer about the callsign keeps the flight, even if the model wants to suggest', () => {
  let r = talk(R); r = dl.respond(r.state, 'wizzair callsign please', { intent: 'suggest', from: '', to: '', country: '', airline: '', weather: 'none' }); assert.equal(r.flight.callsign.slice(0, 3), 'WZZ');
  r = talk(R); r = dl.respond(r.state, 'blah blah', { intent: 'suggest', from: '', to: '', country: '', airline: '', weather: 'snow' }); assert.ok(!r.choices); assert.equal(r.state.flight.to.icao, 'ENBR'); assert.equal(r.state.awaiting, 'callsign');
});
test('no callsign', () => { for (const t of ['skip', 'no thanks', 'i dont want callsign']) { const r = talk(R, t); assert.equal(r.flight.callsign, null, t); assert.equal(r.state.awaiting, null); } });
test('airline given with the route or changed later', () => { assert.match(talk('fly from Krakow to Bergen with wizzair').flight.callsign, /^WZZ/); assert.match(talk(R, 'pick one', 'change callsign to ryanair').flight.callsign, /^RYR/); });
test('airline names are not found in ordinary words', () => { for (const t of ['thanks a lot', 'fly to the United Arab Emirates', 'a delta wing', 'swiss alps', 'turkish coast', 'tap here']) assert.equal(al.findAirline(t), null, t); });
for (const [t, a, b] of [['i want go bergen from krakow', 'EPKK', 'ENBR'], ['krakow bergen', 'EPKK', 'ENBR'], ['me go warszawa oslo pls', 'EPWA', 'ENGM'], ['form krakow to bergen', 'EPKK', 'ENBR'], ['from barselona to amsterdan', 'LEBL', 'EHAM'], ['start berlin finish viena 737', 'EDDB', 'LOWW'], ['me fly madrid to lisbon airbus', 'LEMD', 'LPPT'], ['quiero volar de Madrid a Roma', 'LEMD', 'LIRF'], ['Flug von Hamburg nach Mallorca', 'EDDH', 'LEPA'], ['chcę lecieć z Warszawy do Paryża', 'EPWA', 'LFPG']])
  test(`route: ${t}`, () => { const f = talk(t).flight; assert.ok(f); assert.equal(f.from.icao, a); assert.equal(f.to.icao, b); });
test('misspelled wishes', () => { const p = ps.parse('plis sugest fligt 2 hour montains from krakow'); assert.equal(p.minutes, 120); assert.ok(p.mountains && p.suggest); assert.equal(p.from.icao, 'EPKK'); assert.equal(ps.parse('flight krakow norwey').country, 'NO'); });
test('weather in other words', () => { for (const [t, k] of [['somewhere with high winds', 'wind'], ['big wind', 'wind'], ['light wind', null], ['chcę śnieg', 'snow'], ['lugar con nieve', 'snow'], ['bad visibility', 'fog']]) assert.equal(wx.wanted(t).kind, k, t); });
test('picking a suggestion', () => { const s = () => talk('suggest a flight').state, shown = s().search.shown; for (const [t, n] of [['the second one please', 1], ['i take number 3', 2], ['2', 1], ['I like the last one', 2]]) assert.equal(dl.respond(s(), t).flight?.to.icao, shown[n], t); const b = dl.respond(s(), 'banana'); assert.ok(!b.choices && !b.flight); assert.deepEqual(b.state.search.shown, shown); });
test('shorter and longer', () => { assert.ok(talk('suggest a flight', 'more short please').choices[0].minutes < 100); assert.ok(talk('suggest a flight', 'too short').choices[0].minutes > 150); });
test('departure answers', () => { assert.equal(talk('fly to Bergen', 'i am in warsaw').flight.from.icao, 'EPWA'); assert.equal(talk('fly to Bergen', 'from my home').flight.from.icao, 'EPKK'); });
test('big jets only get long flights between major airports', () => {
  for (const from of ['Dubai', 'London', 'Porto', 'Warsaw']) for (const [name, type] of [['a380', 'A388'], ['747', 'B744'], ['777', 'B77W'], ['787', 'B789'], ['a330', 'A333']]) { const r = talk(`suggest a flight from ${from} in a ${name}`); for (const f of r.choices || []) { assert.equal(f.aircraft.type, type); assert.ok(f.distance >= ac.byType.get(type).min, `${from} ${f.to.icao} ${f.distance}`); assert.ok(ac.usable(ac.byType.get(type), ap.byIcao.get(f.to.icao))); } }
  assert.ok(!ac.usable(ac.byType.get('A388'), ap.byIcao.get('LPMA'))); assert.ok(ac.usable(ac.byType.get('A320'), ap.byIcao.get('LPMA')));
});
test('an unusual flight the user asked for is kept, with a warning', () => { const f = talk('fly from Porto to Funchal in an A380').flight; assert.equal(f.aircraft.type, 'A388'); assert.match(f.notes.join(' '), /doesn't normally use LPPR or LPMA/); assert.match(f.notes.join(' '), /use the A320/); assert.equal(talk('fly from Porto to Funchal in an A380', 'use the A320').flight.aircraft.type, 'A320'); assert.equal(talk('fly from Porto to Funchal').flight.notes.length, 0); });
test('long and short wishes choose a fitting aircraft', () => { assert.equal(talk('suggest a 9 hour flight from London').choices[0].aircraft.type, 'A359'); assert.equal(talk('suggest a 40 minute flight from London').choices[0].aircraft.type, 'AT76'); });
test('second round of real wording', () => {
  assert.equal(ac.parse('airbus a380 flight').type, 'A388'); assert.equal(ac.parse('airbus').type, 'A320'); assert.equal(talk(R, 'my callsign is SP-ABC').flight.callsign, 'SPABC'); assert.equal(talk(R, 'speed bird one two').flight.callsign, 'BAW12'); assert.match(talk(R, 'any airline').flight.callsign, /^LOT/);
  assert.equal(talk('krk-bgo').flight.to.icao, 'ENBR'); assert.ok(talk(R, 'too far, something near').choices.every(f => f.from.icao === 'EPKK' && f.minutes < 100)); assert.ok(talk('fly in japan').choices.every(f => f.to.country === 'Japan' && f.aircraft.type === 'A359')); assert.match(talk('2 hours to an island').reply, /can't search for "island"/);
  const r = dl.respond(talk('fly to Bergen').state, 'from my home', { intent: 'route', from: 'home', to: '', country: '', airline: '', weather: 'none' }, { home: 'EPKK' }); assert.equal(r.flight.from.icao, 'EPKK');
});
