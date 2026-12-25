// The offline model reads a sentence and fills in a small form. It never decides
// facts: airports, distances and times are always looked up in brain.js.

const PROMPT = `You read messages from a flight simulator pilot and fill in a form. Copy what the pilot said. Never invent anything. Leave a field empty ("" or 0) if the pilot did not mention it. Messages may be in any language and may have typos.

intent:
- "plan": describes a flight, or part of one (a place, a length, scenery, an aircraft)
- "callsign": gives a callsign
- "choose": picks one of the listed options
- "more": wants other suggestions
- "reset": wants to start over
- "chat": anything else, such as greetings, thanks or questions

from, to: departure and arrival, only a city, airport name or airport code, in English. If the pilot describes a city, name it ("the Polish capital" is "Warsaw").
country: country or region to arrive in, in English, when no arrival city is given.
minutes: flight length in minutes.
scenery: what the arrival should be near: "mountains", "island", "coast" or "".
aircraft: aircraft model, such as "A320" or "737-800".
callsign: letters and digits, such as "LOT123".
option: number of the chosen option, 1 to 3, or 0.`;

const F = (intent, o = {}) => JSON.stringify({ intent, from: '', to: '', country: '', minutes: 0, scenery: '', aircraft: '', callsign: '', option: 0, ...o });
const SHOTS = [
  ['Nothing planned yet.', 'I would like to fly from Lisbon to Porto', F('plan', { from: 'Lisbon', to: 'Porto' })],
  ['Nothing planned yet.', 'yo can we do hamburg into split in the embraer', F('plan', { from: 'Hamburg', to: 'Split', aircraft: 'Embraer' })],
  ['Nothing planned yet.', 'something like 3 hours, landing somewhere with big peaks around', F('plan', { minutes: 180, scenery: 'mountains' })],
  ['Nothing planned yet.', 'LFPG EDDF', F('plan', { from: 'LFPG', to: 'EDDF' })],
  ['Nothing planned yet.', 'from cairo to some croatian island', F('plan', { from: 'Cairo', country: 'Croatia', scenery: 'island' })],
  ['Nothing planned yet.', 'chciałbym polecieć z Gdańska gdzieś do Hiszpanii', F('plan', { from: 'Gdansk', country: 'Spain' })],
  ['Nothing planned yet.', 'is it raining in Porto?', F('chat')],
  ['Asked for a callsign.', 'my callsign is TAP 71', F('callsign', { callsign: 'TAP71' })],
  ['Asked for a callsign.', 'hmm wait, make it Dublin instead', F('plan', { to: 'Dublin' })],
  ['Options: 1 Geneva, 2 Turin, 3 Sofia.', 'the italian one', F('choose', { option: 2 })],
  ['Options: 1 Geneva, 2 Turin, 3 Sofia.', 'geneva is nice', F('choose', { option: 1 })],
  ['Options: 1 Geneva, 2 Turin, 3 Sofia.', 'nah, got anything else?', F('more')],
  ['Options: 1 Geneva, 2 Turin, 3 Sofia.', 'longer, 4 hours', F('plan', { minutes: 240 })],
  ['Flight is set up.', 'swap the plane for a 787', F('plan', { aircraft: '787' })],
  ['Flight is set up.', 'another flight please, Cairo to Doha', F('plan', { from: 'Cairo', to: 'Doha' })],
  ['Flight is set up.', 'cool, cheers', F('chat')]
].flatMap(([s, u, a]) => [{ role: 'user', content: `(${s})\n${u}` }, { role: 'assistant', content: a }]);
const str = n => ({ type: 'string', maxLength: n });
const FORM = { type: 'object', additionalProperties: false, required: ['intent', 'from', 'to', 'country', 'minutes', 'scenery', 'aircraft', 'callsign', 'option'],
  properties: { intent: { enum: ['plan', 'callsign', 'choose', 'more', 'reset', 'chat'] }, from: str(40), to: str(40), country: str(40), minutes: { type: 'integer', minimum: 0, maximum: 1200 },
    scenery: { enum: ['', 'mountains', 'island', 'coast'] }, aircraft: str(24), callsign: str(10), option: { type: 'integer', minimum: 0, maximum: 3 } } };

async function ask(text, state) {
  const r = await fetch('/llm/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ messages: [{ role: 'system', content: PROMPT }, ...SHOTS, { role: 'user', content: `(${state})\n${text}` }], temperature: 0, max_tokens: 160, cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name: 'form', strict: true, schema: FORM } } }) });
  if (!r.ok) throw Error('model ' + r.status);
  return JSON.parse((await r.json()).choices[0].message.content);
}

async function modelReady() {
  try { return (await fetch('/llm/health', { signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}

// Spoken callsigns: "speedbird one two alpha" is BAW12A
const RADIO = { speedbird: 'BAW', ryanair: 'RYR', lufthansa: 'DLH', lot: 'LOT', pollot: 'LOT', nordic: 'NOZ', norwegian: 'NOZ', scandinavian: 'SAS', easy: 'EZY', easyjet: 'EZY', wizz: 'WZZ', wizzair: 'WZZ', shamrock: 'EIN', swiss: 'SWR', austrian: 'AUA', finnair: 'FIN', iberia: 'IBE', emirates: 'UAE', qatari: 'QTR', turkish: 'THY', delta: 'DAL', united: 'UAL', american: 'AAL', southwest: 'SWA', qantas: 'QFA', klm: 'KLM', airfrans: 'AFR' };
const SPELL = { alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G', hotel: 'H', india: 'I', juliet: 'J', juliett: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N', oscar: 'O', papa: 'P', quebec: 'Q', romeo: 'R', sierra: 'S', tango: 'T', uniform: 'U', victor: 'V', whiskey: 'W', xray: 'X', yankee: 'Y', zulu: 'Z', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', niner: '9' };
function spoken(text) {
  const w = norm(text).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/);
  for (let i = 0; i < w.length; i++) {
    if (!RADIO[w[i]]) continue;
    let c = '';
    for (const x of w.slice(i + 1)) { const v = SPELL[x] || (/^\d+[a-z]{0,2}$/.test(x) || (c && /^[a-z]{1,2}$/.test(x)) ? x.toUpperCase() : ''); if (!v) break; c += v; }
    if (/^\d[A-Z0-9]{0,3}$/.test(c)) return RADIO[w[i]] + c;
  }
}

// Was this name really in the message? Allows typos and word endings.
function said(name, text) {
  const T = norm(text).replace(/[^a-z0-9 ]/g, ' ').split(' ');
  return norm(name).replace(/[^a-z0-9 ]/g, ' ').split(' ').some(n => n.length > 2 && T.some(t => t === n || (n.length > 3 && t.length > 3 && (lev(t, n) <= (n.length > 6 ? 2 : 1) || t.slice(0, 4) === n.slice(0, 4)))));
}

// Combine the model's form with the exact rules. Numbers, codes and aircraft
// must appear in the message, so a wrong guess by the model is dropped.
function check(text, l) {
  const x = parse(text), t = norm(text), r = { ...x };
  delete r.unknown;
  const described = /\b(capital|city|town|where|home of|stolic\w*)\b/.test(t);
  // A name the rules couldn't place, but which looks like the model's reading of it
  const near = n => (x.unknown || []).some(u => { const a = norm(u.name), b = norm(n); return a.length > 5 && Math.abs(a.length - b.length) < 3 && lev(a, b) <= a.length * .35; });
  const get = n => { const p = n && !FEATURE.test(norm(n)) ? place(n) : null; return p && (said(n, text) || described || near(n) || (p.apt && (said(p.apt.city, text) || Object.entries(CITY).some(([c, i]) => i === p.apt.icao && said(c, text))))) ? p : null; };
  if (!(x.from && x.to)) {
    const f = get(l.from), d = get(l.to);
    if (f && f.apt) { r.from = f.apt.icao; delete r.fromCountry; }
    if (d && d.apt) { r.to = d.apt.icao; delete r.country; } else if (d) r.country = r.country || d.country;
    // The same place on both ends means one of the two readings is wrong
    if (r.from && r.from === r.to && !(f && d && f.apt === d.apt && norm(l.from) === norm(l.to))) { if (f && f.apt && !(d && d.apt)) delete r.to; else delete r.from; }
    else if (r.from && r.from === r.to) delete r.from;
  }
  const land = LANDS[norm(l.country)];
  if (!r.to && !r.country && land) r.country = land;
  if (!r.min && l.minutes >= 20 && /\d|hour|min|godz|short|quick|long|half|krotk|dlug/.test(t)) r.min = l.minutes;
  if (!r.tag && l.scenery) r.tag = l.scenery[0];
  if (!r.type && l.aircraft) { const a = aircraft(norm(l.aircraft)); if (a && (said(l.aircraft, text) || /\b(neo|max|airbus|boeing|jumbo|turboprop|dreamliner)\b/.test(t))) r.type = a.id; }
  const flat = t.replace(/[^a-z0-9]/g, '').toUpperCase(), cs = l.callsign.replace(/[^a-z0-9]/gi, '').toUpperCase();
  const sp = spoken(text);
  if (sp) r.callsign = sp;
  else if (!r.callsign && (l.intent === 'callsign' ? /^[A-Z][A-Z0-9]{2,6}$/ : /^[A-Z]{3}\d[A-Z0-9]{0,3}$/).test(cs) && !aircraft(cs.toLowerCase()) && flat.includes(cs)) r.callsign = cs;
  if (x.unknown && !r.from && !r.to && !r.country) r.unknown = x.unknown;
  else if (x.unknown) { const u = x.unknown.filter(u => u.w === 'from' ? !r.from : !r.to && !r.country); if (u.length) r.unknown = u; }
  r.intent = l.intent; r.option = l.option;
  return r;
}
