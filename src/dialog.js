'use strict';
const ap = require('./airports'), ac = require('./aircraft'), ps = require('./parser'), wx = require('./weather'), al = require('./airlines'), { near } = require('./fuzzy');
const fmt = m => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
const pub = a => ({ icao: a.icao, iata: a.iata, name: a.name, city: a.city, country: a.country, lat: a.lat, lon: a.lon, elev: a.elev, runway: a.runway, mountains: a.mountains });
const place = a => `${a.name} (${a.icao})`;
const newState = () => ({ flight: null, awaiting: null, search: null });

function makeFlight(from, to, craft, assumed) {
  const nm = Math.round(ap.distance(from, to));
  const f = { id: null, from: pub(from), to: pub(to), aircraft: { type: craft.type, name: craft.name }, assumedAircraft: !!assumed, distance: nm, minutes: ac.blockMinutes(craft, nm), level: ac.cruise(craft, nm), callsign: null, notes: [] };
  if (nm > craft.range) f.notes.push(`At ${nm} nm this is beyond the ${craft.name}'s planning range of about ${craft.range} nm.`);
  for (const a of [from, to]) if (a.runway && a.runway < craft.runway) f.notes.push(`The longest runway at ${a.icao} is ${a.runway} ft, which may be short for the ${craft.name}.`);
  // The user may still fly it; the app only says that it is unusual.
  const other = ac.suitable(nm, from, to), odd = [from, to].filter(a => a.runway >= craft.runway && !ac.usable(craft, a));
  if (odd.length && craft.size) f.notes.push(`The ${craft.name} doesn't normally use ${odd.map(a => a.icao).join(' or ')}.`);
  if (nm < craft.min && craft.size) f.notes.push(`At ${nm} nm this is very short for the ${craft.name}.`);
  if (f.notes.length && other !== craft && nm <= other.range) f.notes.push(`Say "use the ${other.name.replace(/^(Airbus|Boeing) /, '')}" for a more usual aircraft.`);
  return f;
}
function suggest(s, live) {
  const from = ap.byIcao.get(s.from), craft = ac.byType.get(s.type), tol = Math.max(12, s.minutes * .12), only = s.only && new Set(s.only);
  const off = nm => Math.abs(ac.blockMinutes(craft, nm) - s.minutes);
  const pool = ap.airports.filter(a => a !== from && (only ? only.has(a.icao) : a.scheduled) && ac.usable(craft, a) && (!s.mountains || a.mountains) && (!s.country || a.cc === s.country))
    .map(a => ({ a, nm: ap.distance(from, a), hit: s.weather ? wx.match(live?.get(a.icao), s.weather) : 1 })).filter(x => x.hit && x.nm <= craft.range && (!s.byDefault || x.nm >= craft.min) && (s.anyTime || off(x.nm) <= tol))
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
  r.airline = o.callsign && !r.callsign ? al.findAirline(o.callsign, true) : null;
  r.only = [...new Set(o.candidates.map(c => at(c)?.icao).filter(Boolean))].slice(0, 25);
  r.suggest = o.action === 'suggest'; r.reply = String(o.reply || '').trim().slice(0, 1200); r.answer = o.action === 'answer';
  return r;
}
function verify(llm, text) {
  // The model only points at words. Anything it names must really be in the message.
  if (!llm || typeof llm !== 'object') return null;
  const t = ` ${ap.norm(text)} `;
  const has = v => typeof v === 'string' && ap.norm(v) && t.includes(` ${ap.norm(v)} `);
  // The model may correct a spelling mistake: "viena" comes back as "Vienna".
  const like = v => typeof v === 'string' && !!v && (has(v) || ap.norm(text).split(' ').some(w => near(w, ap.norm(v))));
  const at = v => like(v) ? ap.find(v) || ap.findPrefix(v) || ap.findNear(v) : null;
  const o = { from: at(llm.from), to: at(llm.to), country: has(llm.country) ? ap.findCountry(llm.country) : null, suggest: llm.intent === 'suggest', intent: llm.intent, airline: like(llm.airline) && !ac.parse(llm.airline) ? al.findAirline(llm.airline, true) : null, weather: llm.intent === 'suggest' && Object.hasOwn(wx.LABEL, llm.weather) ? llm.weather : null };
  o.badFrom = has(llm.from) && !o.from ? llm.from : null;
  o.badTo = has(llm.to) && !o.to && !ap.findCountry(llm.to) && !ps.MOUNTAIN.test(llm.to) ? llm.to : null;
  return o;
}
function merge(rule, llm) {
  if (!llm || rule.sure) return rule;
  const o = { ...rule, intent: llm.intent, airline: llm.airline, weather: rule.weather || (rule.refused || rule.minutes || rule.mountains || rule.country || rule.aircraft || ps.SUGGEST.test(rule.text) ? null : llm.weather) };
  o.from = rule.from || llm.from; o.to = rule.to || llm.to;
  if (o.from && o.to && o.from === o.to) { o.from = rule.from; o.to = rule.to; }
  o.country = rule.country || llm.country;
  o.badFrom = o.from ? null : (llm.intent === 'route' ? rule.badFrom : null) || llm.badFrom; o.badTo = o.to ? null : (llm.intent === 'route' ? rule.badTo : null) || llm.badTo;
  o.suggest = !o.to && !o.badTo && (rule.suggest || llm.suggest);
  return o;
}
const digits = f => 100 + (f.distance * 7 + f.minutes) % 900;
const sampleCall = (f, airline) => (airline || al.FLAG.get(ap.byIcao.get(f.from.icao).cc))?.code + digits(f);
const example = f => { const c = sampleCall(f); return /^undefined/.test(c) ? `PFL${digits(f)}` : c; };
const askCall = f => `Which callsign? Type an airline, such as "Wizz Air", or a full one like ${example(f)}. Say "pick one" and I'll choose, or "skip".`;
/** Puts a flight on screen, with the callsign or airline that was asked for. */
function finish(s, f, lead, live, airline) {
  if (!f.callsign && airline) f.callsign = sampleCall(f, airline);
  f.weather = wx.describe(live?.get(f.to.icao)) || null; s.flight = f; s.search = null; s.pendingTo = null; s.awaiting = f.callsign ? null : 'callsign';
  const a = f.assumedAircraft ? ` I assumed the ${f.aircraft.name}; name another aircraft to change it.` : '', n = f.notes.length ? ` Note: ${f.notes.join(' ')}` : '';
  return `${lead} ${place(f.from)} to ${place(f.to)}: ${f.distance} nm, about ${fmt(f.minutes)} in the ${f.aircraft.name}.${a}${n} ${f.callsign ? `Callsign ${f.callsign}. Review it on the right, then keep it or generate it in SimBrief.` : askCall(f)}`;
}
/** A callsign from free text: "WZZ123", "W6 1234", "speedbird 12", "wizzair callsign please". */
function callsignIn(text, f, asked, named) {
  const NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, niner: 9 }, t = String(text).replace(/\bspeed bird\b/gi, 'speedbird').replace(/\b(zero|one|two|three|four|five|six|seven|eight|niner?)\b(?=(?: \w+)?$)/gi, w => NUM[w.toLowerCase()]), joined = t.replace(/(\d) (?=\d|[a-z]$)/gi, '$1'), plain = joined.replace(/\b(please|pls|plz|thanks|thank you|i want|i would like|use|call ?sign|my|is|the|it|be|to|ok|okay|yes|with|set|change)\b/gi, ' ').trim();
  const code = al.flightNumber(joined); if (code) return { call: code };
  const m = ps.bareCall(plain); if (m && asked && !ac.parse(t) && !/^(in|at|on|no|for|is|fl) ?\d/i.test(plain)) { const c = ps.cleanCall(m[1]); return { call: c }; }
  const airline = al.findAirline(t, asked) || named; if (!airline) return null;
  const n = ac.parse(t) ? null : al.number(t); return { call: n ? airline.code + n : sampleCall(f, airline), airline };
}
const ANY = /^\W*((ok|okay|yes|sure|please|just|you|can|for|me|it|a|one|random|any|anything|whatever|choose|pick|decide|surprise|dont care|don'?t care|idk|i|no|idea|not sure|don'?t know|up to you|callsign|airline|which|do|your|choice)\W*)+$/i;
const NONE = /^\W*(no|nope|none|nothing|skip|later|no thanks?( you)?|without( one)?|leave it|not now|no callsign|no need|(i )?(don'?t|do not|not) (want|need)( any| a)?)( callsign| it| please| pls)?\W*$/i;
const NEW = /\b(another|new|different|other) (flight|route|one|place|trip)\b|\b(somewhere|anywhere)\b|\b(suggest|recommend|propose)\b/i;
const ORD = [/\b(1st|first|number 1|number one|no 1|option 1)\b/i, /\b(2nd|second|middle|number 2|number two|no 2|option 2)\b/i, /\b(3rd|third|number 3|number three|no 3|option 3)\b/i];
/** Which of the suggestions a message picks, or null. */
function pickOf(t, s, llm) {
  const shown = s.search.shown, w = ` ${ap.norm(t)} `, bare = w.trim().match(/^(?:i want |take |the )?(1|2|3|one|two|three)(?: please| pls)?$/);
  if (bare) return shown[{ 1: 0, 2: 1, 3: 2, one: 0, two: 1, three: 2 }[bare[1]]] || null;
  if (/\bfrom\b/i.test(t) || ps.parseMinutes(t)) return null;
  for (const i of shown) { const a = ap.byIcao.get(i); if (w.includes(` ${i.toLowerCase()} `) || (ap.norm(a.city) && w.includes(` ${ap.norm(a.city)} `)) || ap.findNear(t.replace(/^(i |want|like|take|go|to|the|fly|\s)+/i, '')) === a) return i; }
  if (/\blast\b/i.test(t)) return shown.at(-1);
  const n = ORD.findIndex(re => re.test(t)); if (n >= 0) return shown[n] || null;
  const cc = ap.findCountry(t), same = cc && shown.filter(i => ap.byIcao.get(i).cc === cc); if (same && same.length === 1 && w.split(' ').length <= 9) return same[0];
  return shown.length === 1 && /^\W*(yes|ok|okay|sure|good|great|perfect|nice|i like it|take it|that one|this one)\b/i.test(t) ? shown[0] : null;
}
/** Plain questions about the flight on screen, and small talk. */
function smallTalk(t, s) {
  const f = s.flight;
  if (/\bwhat('?s| is| does| are)?\b.*\bcall ?signs?\b/i.test(t) && !al.findAirline(t, true)) return `A callsign is the name air traffic control uses for your flight: an airline code and a number, such as ${f ? example(f) : 'LOT321'}.${f && s.awaiting === 'callsign' ? ' Type an airline name, or say "pick one".' : ''}`;
  if (f && !NEW.test(t) && /\b(how (long|far|much time|many (time|hours|minutes|miles|km))|what (time|distance|aircraft|plane)|which (aircraft|plane)|distance|duration)\b/i.test(t) && !ps.parse(t).to) return `${f.from.icao} to ${f.to.icao} is ${f.distance} nm, about ${fmt(f.minutes)} in the ${f.aircraft.name}.`;
  if (f && /\bweather\b/i.test(t) && !ps.parse(t).suggest) return f.weather ? `Weather at ${f.to.icao} when I planned this: ${f.weather}.` : `I have no weather report for ${f.to.icao}.`;
  if (/^\W*(thanks?|thank you|thx|cheers|great|perfect|nice|cool|good|super|bye|goodbye)\b[\w\s,!.]{0,20}$/i.test(t) && !ps.SUGGEST.test(t) || /\bthank(s| you)\W*$/i.test(t) && t.split(' ').length < 6 && !NEW.test(t) && !al.findAirline(t, true) && !ps.parse(t).lone && !NONE.test(t)) return f ? "You're welcome. Your flight is on the right: keep it, or generate it in SimBrief." : "You're welcome. Tell me where to fly when you're ready.";
  if (/^\W*(hi|hello|hey|good (morning|evening|afternoon)|czesc|hola|hallo)\b\W*(there)?\W*$/i.test(t)) return 'Hello! Where do you want to fly? You can write simply, for example: "Krakow to Bergen", or "2 hours, mountains".';
  if (/^\W*who are you|^\W*what are you\b/i.test(t)) return "I'm Preflight, a flight planner for flight simulators. Tell me where to fly, or ask for ideas.";
  if (/^\W*(help|what can you do|how (does this|do i use this|to use).*|i (don'?t|not) understand.*)\W*$/i.test(t)) return 'Write a route, such as "Krakow to Bergen A320". Or tell me what you want, such as "2 hours from Oslo", "mountains", or "place with snow". Short words are fine.';
  return null;
}
function respond(state, text, llmRaw, opts = {}) {
  const s = state || newState(), t = ps.tidy(String(text).slice(0, 500));
  const say = (reply, extra = {}) => ({ state: s, reply, flight: null, choices: null, ...extra });
  const live = opts.wx || null, seenAt = a => wx.describe(live?.get(a.icao));
  const chosen = (f, lead, airline) => { const reply = finish(s, f, lead, live, airline); return say(reply, { flight: f }); };
  const offer = (intro = '') => {
    const q = s.search, craft = ac.byType.get(q.type), from = ap.byIcao.get(q.from), lead = intro ? intro + ' ' : '';
    if (q.weather && !live) { s.awaiting = null; s.search = null; return say(`I couldn't get live weather just now, so I can't tell ${q.weather === 'snow' ? 'where there is snow' : 'which airports have that weather'}. Try again in a moment, or ask for a flight without weather.`); }
    let all = suggest(q, live);
    if (!all.length && q.only && q.weather) { q.only = null; all = suggest(q, live); }
    const about = `${q.mountains ? ' near mountains' : ''}${q.weather ? ` ${wx.LABEL[q.weather]}` : ''}`, noDepth = q.weather === 'snow' && opts.noDepth ? ' I could only check for falling snow, not snow on the ground.' : '';
    const odd = !craft.size ? '' : !ac.usable(craft, from) ? ` The ${craft.name} doesn't normally use ${from.icao}.` : !q.byDefault && q.minutes < ac.blockMinutes(craft, craft.min) ? ` The ${craft.name} normally flies much longer routes than this. For a more usual flight, type "A320".` : '';
    if (!all.length) { s.awaiting = null; return say(`${lead}I found no airport${about} that fits a flight${q.anyTime ? '' : ` of about ${fmt(q.minutes)}`} from ${place(from)} in the ${craft.name}.${odd}${noDepth} Try another flight time, aircraft or departure airport.`); }
    if (q.offset >= all.length) q.offset = 0;
    const pick = all.slice(q.offset, q.offset + 3);
    s.awaiting = 'choice'; q.shown = pick.map(a => a.icao);
    return say(`${lead}Here ${pick.length === 1 ? 'is one flight' : `are ${pick.length} flights`}${q.anyTime ? '' : ` of about ${fmt(q.minutes)}`} from ${place(from)} in the ${craft.name}${about ? `, arriving${about}` : ''}.${odd}${noDepth}${q.assumedFrom ? ' I chose the departure; say "from" and a city to change it.' : ''} Pick one, or ask for others.`,
      { choices: pick.map(a => ({ ...makeFlight(from, a, craft), weather: seenAt(a) || null })), more: all.length > 3 });
  };
  if (!t) return say('Type a route, such as "Krakow to Bergen", or ask for a suggestion.');
  const rule = ps.parse(t), said = verify(llmRaw, t), o = opts.online, r = o ? fromOnline(o, rule) : merge(rule, said);
  if (rule.fromHome && !r.from) { r.from = ap.byIcao.get(opts.home) || ap.byIcao.get('EPKK'); r.badFrom = null; }
  const places = !!(rule.from || rule.fromHome || rule.to || rule.lone), wishes = !!(rule.minutes || rule.mountains || rule.weather || rule.country);

  // 1. Answers to the question just asked. These never throw away what is on screen.
  if (s.awaiting === 'choice' && s.search) {
    const icao = pickOf(t, s); if (icao) { const q = s.search; return chosen(makeFlight(ap.byIcao.get(q.from), ap.byIcao.get(icao), ac.byType.get(q.type)), 'Good choice.', al.byCode.get(q.airline)); }
    const step = /\btoo short\b/i.test(t) ? 1.5 : /\b(too (long|far)|shorter|short|closer|nearer|less time)\b/i.test(t) ? .6 : /\b(longer|long|further|farther|more time|too (short|close))\b/i.test(t) ? 1.5 : 0;
    if (step && !rule.minutes) { const q = s.search, now = q.anyTime ? ac.byType.get(q.type).usual : q.minutes; Object.assign(q, { minutes: Math.max(35, Math.round(now * step / 5) * 5), byDefault: false, anyTime: false, offset: 0 }); return offer(); }
    if (!places && !wishes && !rule.aircraft && (/\b(others?|more|different|another|next|else|dont like|don'?t like|not (these|this|good))\b/i.test(t) || NONE.test(t) || (!o && said?.intent === 'more' && t.includes(' ')))) { s.search.offset += 3; return offer(); }
  }
  const talk = smallTalk(t, s); if (talk) return say(talk);
  const nearer = s.flight && !places && !wishes && !rule.aircraft ? /\b(too (long|far)|shorter|closer|nearer|something (short|near|close))\b/i.test(t) ? .6 : /\b(longer|further|too short)\b/i.test(t) ? 1.5 : 0 : 0;
  if (nearer) { const f = s.flight; s.search = { from: f.from.icao, assumedFrom: false, type: f.aircraft.type, minutes: Math.max(35, Math.round(f.minutes * nearer / 5) * 5), byDefault: false, anyTime: false, mountains: false, country: null, weather: null, only: null, airline: null, offset: 0 }; return offer(); }
  if (s.flight && !NEW.test(t) && !(rule.from && rule.to)) {
    const asked = s.awaiting === 'callsign', about = asked || /\b(call ?sign|airline)\b/i.test(t);
    const c = !wishes && !rule.aircraft && !(rule.from || rule.to) ? callsignIn(t, s.flight, about, about ? said?.airline || null : null) : null;
    const mine = o && !asked && !about ? null : c, set = (call, lead) => { s.flight.callsign = call; s.awaiting = null; return say(`${lead} Check the flight on the right, then keep it or generate it in SimBrief.`, { flight: s.flight }); };
    if (mine) return set(mine.call, `Callsign ${mine.call} it is${mine.airline ? ` (${mine.airline.name})` : ''}.`);
    if (asked && NONE.test(t)) return set(null, 'No callsign, then.');
    if (asked && ANY.test(t)) { const call = example(s.flight); return set(call, `Callsign ${call} it is.`); }
    if (asked && !o && !places && !wishes && !rule.aircraft && !rule.badFrom && !rule.badTo && !(said && (said.from || said.to)) && !/\b(fly|flight|route|go to)\b/i.test(t)) return say(`I didn't understand that as a callsign. ${askCall(s.flight)} Your flight is still on the right.`);
  }
  if (r.answer && r.reply) return say(r.reply);
  if (r.unknownAircraft) return say(`I don't have performance figures for the ${r.unknownAircraft} yet. Try another aircraft.`);

  // 2. Places that were named but not recognised
  if (r.badFrom || r.badTo) return say(`I couldn't find an airport for "${r.badFrom || r.badTo}". Try the city, the airport's name or its ICAO code.`);

  const airline = al.findAirline(t) || r.airline || al.byCode.get(s.search?.airline) || null;
  // 3. A full route. It never inherits the previous flight's aircraft.
  const route = (from, to, craft, lead = "Here's the route:") => {
    if (from === to) return say(`Departure and arrival are both ${place(from)}. Where would you like to fly to?`);
    const f = makeFlight(from, to, craft || ac.suitable(ap.distance(from, to), from, to), !craft); f.callsign = r.callsign; return chosen(f, lead, airline);
  };
  if (r.from && r.to) return route(r.from, r.to, r.aircraft);
  if (s.awaiting === 'from' && s.pendingTo && !r.to) {
    const a = r.from || rule.lone || ap.findPrefix(t) || ap.findNear(t);
    if (a && a.icao !== s.pendingTo) return route(a, ap.byIcao.get(s.pendingTo), r.aircraft || ac.byType.get(s.pendingType) || null);
    if (/^\W*((from )?(my )?(home|here)|any(where)?|you (choose|pick)|whatever)\b/i.test(t)) return route(ap.byIcao.get(opts.home) || ap.byIcao.get('EPKK'), ap.byIcao.get(s.pendingTo), r.aircraft || ac.byType.get(s.pendingType) || null);
    if (!wishes && !SUGGESTS(t)) return say(`I didn't recognise that airport. Where do you depart from? For example "Warsaw" or "EPWA".`);
  }
  // One end of the flight on screen changes: "from Oslo instead", "actually to Rome".
  if (s.flight && (r.to || (r.from && !wishes)) && /\b(actually|instead|change|rather|switch|not|make it)\b/i.test(t)) return route(r.from || ap.byIcao.get(s.flight.from.icao), r.to || ap.byIcao.get(s.flight.to.icao), r.aircraft, 'Changed:');
  const to = r.to || (!r.from && !o && !wishes && s.awaiting !== 'choice' ? rule.lone : null);
  if (to) { s.awaiting = 'from'; s.pendingTo = to.icao; s.pendingType = r.aircraft && r.aircraft.type; s.search = airline ? { airline: airline.code } : null; return say(`To ${place(to)}. Where do you depart from?`); }

  // 4. Changes to the search on screen
  if (!o && s.search && s.awaiting === 'choice' && (r.from || rule.lone || r.aircraft || r.minutes || r.mountains || r.country || r.weather || airline) && !/\b(suggest|propose|recommend)\b/i.test(t)) {
    const q = s.search, from = r.from || rule.lone; if (from) { q.from = from.icao; q.assumedFrom = false; }
    if (r.aircraft) { q.type = r.aircraft.type; if (q.byDefault) q.minutes = r.aircraft.usual; }
    if (r.minutes) { q.minutes = r.minutes; q.anyTime = q.byDefault = false; }
    if (r.mountains) q.mountains = true;
    if (r.country) q.country = r.country;
    if (r.weather) q.weather = r.weather;
    if (q.byDefault && (q.country || q.weather)) q.anyTime = true;
    if (airline) q.airline = airline.code;
    q.offset = 0; return offer();
  }
  // 5. Changes to the flight on screen
  if (s.flight && !r.from && !NEW.test(t) && (r.aircraft || r.callsign || (o && o.action === 'change' && airline)) && !(r.suggest && wishes)) {
    const f = r.aircraft ? makeFlight(ap.byIcao.get(s.flight.from.icao), ap.byIcao.get(s.flight.to.icao), r.aircraft) : { ...s.flight };
    f.callsign = r.callsign || (airline ? null : s.flight.callsign); return chosen(f, 'Updated.', airline);
  }
  // 6. A suggestion
  if (r.suggest || r.from || r.aircraft || (airline && !s.flight)) {
    const home = ap.byIcao.get(opts.home) || ap.byIcao.get('EPKK'), before = o && s.awaiting === 'choice' && s.search;
    const only = r.only?.length ? r.only : null, dep = r.from || rule.lone || (before && ap.byIcao.get(before.from)) || home;
    const craft = r.aircraft || (before && ac.byType.get(before.type)) || ac.byType.get(r.minutes > 390 ? 'A359' : r.minutes && r.minutes < 50 ? 'AT76' : 'A320');
    s.search = { from: dep.icao, assumedFrom: !r.from && !rule.lone && (!before || before.assumedFrom), type: craft.type, minutes: r.minutes || craft.usual, byDefault: !r.minutes, anyTime: !r.minutes && !!(r.country || r.weather || only), mountains: r.mountains, country: r.country, weather: r.weather, only, airline: airline?.code || null, offset: 0 };
    if (!r.aircraft && !before && r.country && !suggest(s.search, live).length) Object.assign(s.search, { type: 'A359', minutes: r.minutes || 450 }); // too far for the A320
    let intro = r.reply || '';
    const left = !o && t.match(/\b(islands?|beach(es)?|castles?|deserts?|jungles?|lakes?|sea|coast|night|sunset|short runways?|difficult|challenging)\b/i);
    if (!o) {
      if (r.refused) intro = `I can search for "${r.refused}" but not yet rule it out, so I left that part out.`;
      else if (left && (wishes || r.from || r.aircraft)) intro = `I can't search for "${left[0]}" offline, so I left that part out.`;
      else if (!r.from && !rule.lone && !r.aircraft && !r.minutes && !r.mountains && !r.country && !r.weather && !airline && !SUGGESTS(t)) intro = "I couldn't match the details of that to anything I can search for, so these are general ideas. I understand flight times, aircraft, airlines, countries, mountains and live weather; the online model in Settings understands more.";
    }
    return offer(intro);
  }
  if (!s.awaiting && /^\W*(how|why|what|who|when|explain|tell me)\b/i.test(t)) return say("I can't answer general questions offline; the online model in Settings can. I can plan a flight: write a route, such as \"Krakow to Bergen\", or \"2 hours, mountains\".");
  if (s.awaiting === 'choice' && s.search) return say('I didn\'t understand that. Press a flight, or type 1, 2 or 3. You can also say "others", "shorter", "longer" or name an aircraft.');
  if (s.flight) return say('I didn\'t understand that, so I changed nothing. You can name another aircraft or callsign, write a new route such as "Oslo to Rome", or keep the flight on the right.');
  return say('I didn\'t understand that. Write a route, such as "Krakow to Bergen A320", or say what you want, such as "2 hours, mountains" or "place with snow". Short words are fine.');
}
const SUGGESTS = t => ps.SUGGEST.test(t);
/** Short answers to the app's own question, which need no model. */
function quick(state, text) {
  const t = ps.tidy(text); if (smallTalk(t, state || newState())) return true; if (!state?.awaiting) return false;
  if (state.awaiting === 'callsign' && state.flight) { const p = ps.parse(t); return NONE.test(t) || ANY.test(t) || (!p.from && !p.to && !p.minutes && !p.weather && !p.country && !p.aircraft && !NEW.test(t) && !!callsignIn(t, state.flight, true)); }
  return state.awaiting === 'choice' && !!state.search?.shown && (!!pickOf(t, state) || /^\W*(number |option |the )?(1|2|3|first|second|third)( one)?\W*$/i.test(t) || /^(show )?(others|more|show others)\W*$/i.test(t));
}
/** A full route needs no model either. */
const clear = text => ps.parse(text).sure;
/** What the online model needs to know about the screen. */
function context(state, home) {
  const s = state || newState(), f = s.flight, q = s.search;
  return { home_airport: home || 'EPKK', app_is_waiting_for: s.awaiting || 'nothing', pending_arrival: s.pendingTo || undefined, current_flight: f ? { from: f.from.icao, to: f.to.icao, aircraft: f.aircraft.type, callsign: f.callsign, minutes: f.minutes, arrival_weather: f.weather } : undefined, suggestions_shown: q && s.awaiting === 'choice' ? { from: q.from, aircraft: q.type, minutes: q.anyTime ? undefined : q.minutes, weather: q.weather || undefined, airports: q.shown } : undefined, aircraft_types: ac.list.map(a => a.type).join(' ') };
}
/** Which live weather this message needs: a kind, or null. */
const weatherFor = (state, text, online, llm) => (online ? (Object.hasOwn(wx.LABEL, online.weather) ? online.weather : null) : ps.parse(text).weather || (llm && Object.hasOwn(wx.LABEL, llm.weather) ? llm.weather : null)) || state?.search?.weather || null;
/** Where the search will start, so the nearest airports can be checked for lying snow. */
const originFor = (state, text, online, home) => (online ? ap.byIcao.get(online.from) : ps.parse(text).from) || ap.byIcao.get(state?.search?.from) || ap.byIcao.get(home) || ap.byIcao.get('EPKK');
/** Used when the user presses a suggestion instead of typing. */
function choose(state, icao, live) {
  const s = state;
  if (!s || !s.search || !s.search.shown || !s.search.shown.includes(icao)) return null;
  const f = makeFlight(ap.byIcao.get(s.search.from), ap.byIcao.get(icao), ac.byType.get(s.search.type)), airline = al.byCode.get(s.search.airline);
  return { state: s, reply: finish(s, f, 'Good choice.', live, airline), flight: f, choices: null };
}
module.exports = { quick, clear, context, weatherFor, originFor, respond, choose, newState, makeFlight, fmt };
