'use strict';
const ap = require('./airports'), ac = require('./aircraft'), ps = require('./parser'), wx = require('./weather');
const fmt = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
const pub = a => ({ icao: a.icao, iata: a.iata, name: a.name, city: a.city, country: a.country, lat: a.lat, lon: a.lon, elev: a.elev, runway: a.runway, mountains: a.mountains });
const place = a => `${a.name} (${a.icao})`;
const AIRLINE = { PL: 'LOT', DE: 'DLH', GB: 'BAW', FR: 'AFR', ES: 'IBE', IT: 'ITY', NL: 'KLM', NO: 'NOZ', SE: 'SAS', DK: 'SAS', CH: 'SWR', AT: 'AUA', PT: 'TAP', IE: 'EIN', FI: 'FIN', TR: 'THY', GR: 'AEE', US: 'DAL', CA: 'ACA', AE: 'UAE', JP: 'JAL', AU: 'QFA' };
const newState = () => ({ flight: null, awaiting: null, search: null });

function makeFlight(from, to, craft, assumed) {
  const nm = Math.round(ap.distance(from, to));
  const f = { id: null, from: pub(from), to: pub(to), aircraft: { type: craft.type, name: craft.name }, assumedAircraft: !!assumed, distance: nm, minutes: ac.blockMinutes(craft, nm), level: ac.cruise(craft, nm), callsign: null, notes: [] };
  if (nm > craft.range) f.notes.push(`At ${nm} nm this is beyond the ${craft.name}'s planning range of about ${craft.range} nm.`);
  for (const a of [from, to]) if (a.runway && a.runway < craft.runway) f.notes.push(`The longest runway at ${a.icao} is ${a.runway} ft, which may be short for the ${craft.name}.`);
  return f;
}
function suggest(s, live) {
  const from = ap.byIcao.get(s.from), craft = ac.byType.get(s.type), tol = Math.max(12, s.minutes * .12), only = s.only && new Set(s.only);
  const off = nm => Math.abs(ac.blockMinutes(craft, nm) - s.minutes);
  const pool = ap.airports.filter(a => a !== from && (only ? only.has(a.icao) : a.scheduled) && a.runway >= craft.runway && (!s.mountains || a.mountains) && (!s.country || a.cc === s.country))
    .map(a => ({ a, nm: ap.distance(from, a), hit: s.weather ? wx.match(live?.get(a.icao), s.weather) : 1 })).filter(x => x.hit && x.nm <= craft.range && (s.anyTime || off(x.nm) <= tol))
    .map(x => ({ ...x, far: s.anyTime && s.byDefault && off(x.nm) > 90 ? 1 : 0 })) // no time asked for: long flights come last
    .sort((x, y) => (x.far - y.far) || (y.hit - x.hit) || (only && !s.weather ? s.only.indexOf(x.a.icao) - s.only.indexOf(y.a.icao) : 0) || (y.a.large - x.a.large) || off(x.nm) - off(y.nm));
  // One per country first, so the three choices differ.
  const seen = new Map(), order = pool.map(x => { const n = seen.get(x.a.cc) || 0; seen.set(x.a.cc, n + 1); return { ...x, n }; }).sort((x, y) => (x.far - y.far) || (x.n - y.n));
  return order.map(x => x.a);
}
/** The online model's action in the parser's shape. Codes it names must exist in the airport list. */
function fromOnline(o, rule) {
  const at = v => { const k = String(v || '').trim(); return k ? ap.byIcao.get(k.toUpperCase()) || ap.find(k) : null; };
  const r = { ...rule, badFrom: null, badTo: null, from: at(o.from), to: o.action === 'suggest' ? null : at(o.to) };
  if (o.from && !r.from) r.badFrom = String(o.from); if (o.action !== 'suggest' && o.to && !r.to) r.badTo = String(o.to);
  r.aircraft = o.aircraft ? ac.byType.get(String(o.aircraft).toUpperCase()) || ac.parse(o.aircraft) || rule.aircraft : null;
  r.unknownAircraft = o.aircraft && !r.aircraft ? String(o.aircraft) : null;
  r.minutes = Number.isInteger(o.minutes) && o.minutes >= 20 && o.minutes <= 1200 ? o.minutes : null;
  r.weather = Object.hasOwn(wx.LABEL, o.weather) ? o.weather : null; r.refused = null;
  r.mountains = !!o.mountains; r.country = /^[A-Z]{2}$/.test(o.country) ? o.country : ap.findCountry(o.country || '');
  r.callsign = ps.bareCall(String(o.callsign || '')) ? ps.cleanCall(o.callsign) : rule.callsign;
  r.only = [...new Set(o.candidates.map(c => at(c)?.icao).filter(Boolean))].slice(0, 25);
  r.suggest = o.action === 'suggest'; r.reply = String(o.reply || '').trim().slice(0, 1200); r.answer = o.action === 'answer';
  return r;
}
function verify(llm, text) {
  // The model only points at words. Anything it names must really be in the message.
  if (!llm || typeof llm !== 'object') return null;
  const t = ` ${ap.norm(text)} `;
  const has = v => typeof v === 'string' && ap.norm(v) && t.includes(` ${ap.norm(v)} `);
  const at = v => has(v) ? ap.find(v) || ap.findPrefix(v) : null;
  const o = { from: at(llm.from), to: at(llm.to), country: has(llm.country) ? ap.findCountry(llm.country) : null, suggest: llm.intent === 'suggest', intent: llm.intent };
  o.badFrom = has(llm.from) && !o.from ? llm.from : null;
  o.badTo = has(llm.to) && !o.to && !ap.findCountry(llm.to) && !ps.MOUNTAIN.test(llm.to) ? llm.to : null;
  return o;
}
function merge(rule, llm) {
  if (!llm || rule.sure) return rule;
  const o = { ...rule };
  o.from = rule.from || llm.from; o.to = rule.to || llm.to;
  if (o.from && o.to && o.from === o.to) { o.from = rule.from; o.to = rule.to; }
  o.country = rule.country || llm.country;
  o.badFrom = o.from ? null : (llm.intent === 'route' ? rule.badFrom : null) || llm.badFrom; o.badTo = o.to ? null : (llm.intent === 'route' ? rule.badTo : null) || llm.badTo;
  o.suggest = !o.to && !o.badTo && (rule.suggest || llm.suggest);
  return o;
}
const askCall = f => `What callsign would you like? For example ${sampleCall(f)}. Say "pick one" and I'll choose.`;
function sampleCall(f) { const a = ap.byIcao.get(f.from.icao); return (AIRLINE[a.cc] || 'PFL') + (100 + (f.distance * 7 + f.minutes) % 900); }

function respond(state, text, llmRaw, opts = {}) {
  const s = state || newState(), t = String(text).trim().slice(0, 500);
  const say = (reply, extra = {}) => ({ state: s, reply, flight: null, choices: null, ...extra });
  const live = opts.wx || null, seenAt = a => wx.describe(live?.get(a.icao));
  const chosen = (f, lead) => {
    f.weather = seenAt(f.to) || null;
    s.flight = f; s.search = null; s.awaiting = f.callsign ? null : 'callsign';
    const a = f.assumedAircraft ? ` I assumed the ${f.aircraft.name}; name another aircraft to change it.` : '';
    const n = f.notes.length ? ` Note: ${f.notes.join(' ')}` : '';
    return say(`${lead} ${place(f.from)} to ${place(f.to)}: ${f.distance} nm, about ${fmt(f.minutes)} in the ${f.aircraft.name}.${a}${n} ${f.callsign ? `Callsign ${f.callsign}. Review it on the right, then keep it or generate it in SimBrief.` : askCall(f)}`, { flight: f });
  };
  const offer = (intro = '') => {
    const q = s.search, craft = ac.byType.get(q.type), from = ap.byIcao.get(q.from), lead = intro ? intro + ' ' : '';
    if (q.weather && !live) { s.awaiting = null; s.search = null; return say(`I couldn't get live weather just now, so I can't tell ${q.weather === 'snow' ? 'where there is snow' : 'which airports have that weather'}. Try again in a moment, or ask for a flight without weather.`); }
    let all = suggest(q, live);
    if (!all.length && q.only && q.weather) { q.only = null; all = suggest(q, live); }
    const about = `${q.mountains ? ' near mountains' : ''}${q.weather ? ` ${wx.LABEL[q.weather]}` : ''}`, noDepth = q.weather === 'snow' && opts.noDepth ? ' I could only check for falling snow, not snow on the ground.' : '';
    if (!all.length) { s.awaiting = null; return say(`${lead}I found no airport${about} that fits a flight${q.anyTime ? '' : ` of about ${fmt(q.minutes)}`} from ${place(from)} in the ${craft.name}.${noDepth} Try another flight time, aircraft or departure airport.`); }
    if (q.offset >= all.length) q.offset = 0;
    const pick = all.slice(q.offset, q.offset + 3);
    s.awaiting = 'choice'; q.shown = pick.map(a => a.icao);
    return say(`${lead}Here ${pick.length === 1 ? 'is one flight' : `are ${pick.length} flights`}${q.anyTime ? '' : ` of about ${fmt(q.minutes)}`} from ${place(from)} in the ${craft.name}${about ? `, arriving${about}` : ''}.${noDepth}${q.assumedFrom ? ' I chose the departure; say "from" and a city to change it.' : ''} Pick one, or ask for others.`,
      { choices: pick.map(a => ({ ...makeFlight(from, a, craft), weather: seenAt(a) || null })), more: all.length > 3 });
  };
  if (!t) return say('Type a route, such as "fly from Kraków to Bergen", or ask for a suggestion.');

  // 1. Answers to the question just asked
  if (s.awaiting === 'choice' && s.search) {
    if (/\b(others?|more|different|another|next|else)\b/i.test(t) && !ps.parse(t).from) { s.search.offset += 3; return offer(); }
    const n = t.match(/^\W*(?:number |option |the )?(1|2|3|first|second|third)(?: one)?\W*$/i);
    const place0 = t.split(' ').length <= 5 && !/\bfrom\b/i.test(t) ? s.search.shown.find(i => { const a = ap.find(t.replace(/^(the|to|let'?s do|i'?ll take|take|pick) /i, '')); return a && a.icao === i; }) : null;
    const icao = n ? s.search.shown[{ 1: 0, 2: 1, 3: 2, first: 0, second: 1, third: 2 }[n[1].toLowerCase()]] : place0;
    if (icao) return chosen(makeFlight(ap.byIcao.get(s.search.from), ap.byIcao.get(icao), ac.byType.get(s.search.type)), 'Good choice.');
  }
  if (s.awaiting === 'callsign' && s.flight) {
    const m = ps.bareCall(t);
    if ((m && !ac.parse(t)) || /^\W*(pick|choose|you (pick|choose|decide)|any|anything|surprise me|random)( one| for me| it)?\W*$/i.test(t)) {
      s.flight.callsign = m && !ac.parse(t) ? ps.cleanCall(m[1]) : sampleCall(s.flight); s.awaiting = null;
      return say(`Callsign ${s.flight.callsign} it is. Check the flight on the right, then keep it or generate it in SimBrief.`, { flight: s.flight });
    }
  }
  const o = opts.online, r = o ? fromOnline(o, ps.parse(t)) : merge(ps.parse(t), verify(llmRaw, t));
  if (r.answer && r.reply) return say(r.reply);
  if (r.unknownAircraft) return say(`I don't have performance figures for the ${r.unknownAircraft} yet. Try another aircraft.`);

  // 2. Places that were named but not recognised
  if (r.badFrom || r.badTo) return say(`I couldn't find an airport for "${r.badFrom || r.badTo}". Try the city, the airport's name or its ICAO code.`);

  // 3. A full route. It never inherits the previous flight's aircraft.
  if (r.from && r.to) {
    if (r.from === r.to) return say(`Departure and arrival are both ${place(r.from)}. Where would you like to fly to?`);
    const f = makeFlight(r.from, r.to, r.aircraft || ac.suitable(ap.distance(r.from, r.to)), !r.aircraft);
    f.callsign = r.callsign; return chosen(f, "Here's the route:");
  }
  if (s.awaiting === 'from' && s.pendingTo && !r.to) {
    const a = r.from || ap.findPrefix(t);
    if (a && a.icao !== s.pendingTo) { const to = ap.byIcao.get(s.pendingTo), c = r.aircraft || ac.byType.get(s.pendingType) || null; s.pendingTo = null; const f = makeFlight(a, to, c || ac.suitable(ap.distance(a, to)), !c); f.callsign = r.callsign; return chosen(f, "Here's the route:"); }
  }
  if (r.to) { s.awaiting = 'from'; s.pendingTo = r.to.icao; s.pendingType = r.aircraft && r.aircraft.type; return say(`To ${place(r.to)}. Where would you like to depart from?`); }

  // 4. Changes to the search on screen
  if (!o && s.search && s.awaiting === 'choice' && (r.from || r.aircraft || r.minutes || r.mountains || r.country || r.weather) && !/\b(suggest|propose|recommend)\b/i.test(t)) {
    if (r.from) { s.search.from = r.from.icao; s.search.assumedFrom = false; }
    if (r.aircraft) s.search.type = r.aircraft.type;
    if (r.minutes) { s.search.minutes = r.minutes; s.search.anyTime = false; }
    if (r.mountains) s.search.mountains = true;
    if (r.country) s.search.country = r.country;
    if (r.weather) { s.search.weather = r.weather; if (!r.minutes && s.search.byDefault) s.search.anyTime = true; }
    s.search.offset = 0; return offer();
  }
  // 5. Changes to the flight on screen
  if (s.flight && !r.suggest && !r.from && (r.aircraft || r.callsign)) {
    const f = r.aircraft ? makeFlight(ap.byIcao.get(s.flight.from.icao), ap.byIcao.get(s.flight.to.icao), r.aircraft) : { ...s.flight };
    f.callsign = r.callsign || s.flight.callsign; return chosen(f, 'Updated.');
  }
  // 6. A suggestion
  if (r.suggest || r.from) {
    const home = ap.byIcao.get(opts.home) || ap.byIcao.get('EPKK'), before = o && s.awaiting === 'choice' && s.search;
    const craft = r.aircraft || (before && ac.byType.get(before.type)) || ac.byType.get('A320'), only = r.only?.length ? r.only : null;
    const dep = r.from || (before && ap.byIcao.get(before.from)) || home;
    s.search = { from: dep.icao, assumedFrom: !r.from && (!before || before.assumedFrom), type: craft.type, minutes: r.minutes || 120, byDefault: !r.minutes, anyTime: !r.minutes && !!(r.country || r.weather || only), mountains: r.mountains, country: r.country, weather: r.weather, only, offset: 0 };
    let intro = r.reply || '';
    if (!o) {
      if (r.refused) intro = `I can search for "${r.refused}" but not yet rule it out, so I left that part out.`;
      else if (!r.from && !r.aircraft && !r.minutes && !r.mountains && !r.country && !r.weather && !ps.SUGGEST.test(t)) intro = "I couldn't match the details of that to anything I can search for, so these are general ideas. I understand flight times, aircraft, countries, mountains and live weather; the online model in Settings understands more.";
    }
    return offer(intro);
  }
  return say('I plan flights. Try "fly from Kraków to Bergen in an A320", or "suggest a 2-hour A320 flight arriving near mountains".');
}
/** Short answers to the app's own question, which need no model. */
function quick(state, text) {
  const t = String(text).trim(); if (!state?.awaiting) return false;
  if (state.awaiting === 'callsign') return (!!ps.bareCall(t) && !ac.parse(t)) || /^\W*(pick|choose|any)( one| for me)?\W*$/i.test(t);
  return state.awaiting === 'choice' && (/^\W*(number |option |the )?(1|2|3|first|second|third)( one)?\W*$/i.test(t) || /^(show )?(others|more|show others)\W*$/i.test(t));
}
/** What the online model needs to know about the screen. */
function context(state, home) {
  const s = state || newState(), f = s.flight, q = s.search;
  return { home_airport: home || 'EPKK', app_is_waiting_for: s.awaiting || 'nothing', pending_arrival: s.pendingTo || undefined, current_flight: f ? { from: f.from.icao, to: f.to.icao, aircraft: f.aircraft.type, callsign: f.callsign, minutes: f.minutes, arrival_weather: f.weather } : undefined, suggestions_shown: q && s.awaiting === 'choice' ? { from: q.from, aircraft: q.type, minutes: q.anyTime ? undefined : q.minutes, weather: q.weather || undefined, airports: q.shown } : undefined, aircraft_types: ac.list.map(a => a.type).join(' ') };
}
/** Which live weather this message needs: a kind, or null. */
const weatherFor = (state, text, online) => (online ? (Object.hasOwn(wx.LABEL, online.weather) ? online.weather : null) : ps.parse(text).weather) || state?.search?.weather || null;
/** Where the search will start, so the nearest airports can be checked for lying snow. */
const originFor = (state, text, online, home) => (online ? ap.byIcao.get(online.from) : ps.parse(text).from) || ap.byIcao.get(state?.search?.from) || ap.byIcao.get(home) || ap.byIcao.get('EPKK');
/** Used when the user presses a suggestion instead of typing. */
function choose(state, icao, live) {
  const s = state;
  if (!s || !s.search || !s.search.shown || !s.search.shown.includes(icao)) return null;
  const f = makeFlight(ap.byIcao.get(s.search.from), ap.byIcao.get(icao), ac.byType.get(s.search.type));
  f.weather = wx.describe(live?.get(icao)) || null;
  s.flight = f; s.search = null; s.awaiting = 'callsign';
  return { state: s, reply: `${place(f.from)} to ${place(f.to)}: ${f.distance} nm, about ${fmt(f.minutes)} in the ${f.aircraft.name}. ${askCall(f)}`, flight: f, choices: null };
}
module.exports = { quick, context, weatherFor, originFor, respond, choose, newState, makeFlight, fmt };
