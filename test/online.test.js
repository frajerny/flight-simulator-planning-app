'use strict';
const test = require('node:test'), assert = require('node:assert'), http = require('node:http'), zlib = require('node:zlib');
const dl = require('../src/dialog'), wx = require('../src/weather'), { Online, problem, SCHEMA } = require('../src/online'), ap = require('../src/airports');
const obs = o => ({ time: Date.now(), temp: 5, wind: 5, gust: null, vis: 6, wx: '', sky: ['OVC'], depth: null, ...o });
const now = new Date().toISOString();
const CSV = `5 results\nraw_text,station_id,observation_time,latitude,longitude,temp_c,dewpoint_c,wind_speed_kt,wind_gust_kt,visibility_statute_mi,wx_string,sky_cover,cloud_base_ft_agl,sky_cover,cloud_base_ft_agl\n"METAR LOWI, X",LOWI,${now},47,11,-2,-3,5,,3,-SN,FEW,1000,OVC,2000\n"METAR ENBR",ENBR,${now},60,5,4,3,30,42,6,,CLR,,,\n"OLD",EGLL,2020-01-01T00:00:00Z,51,0,4,3,30,42,6,SN,CLR,,,\n`;
test('reads airport reports and skips old ones', () => { const m = wx.parseMetars(CSV); assert.equal(m.size, 2); assert.equal(wx.match(m.get('LOWI'), 'snow'), 2); assert.equal(wx.describe(m.get('LOWI')), 'Light snow, −2 °C'); assert.equal(wx.match(m.get('ENBR'), 'wind'), 1); assert.equal(wx.match(m.get('ENBR'), 'clear'), 1); assert.throws(() => wx.parseMetars('<html>')); });
test('weather matching', () => {
  assert.equal(wx.match(obs({ wx: 'VCSN' }), 'snow'), 0); assert.equal(wx.match(obs({ depth: .3 }), 'snow'), 1); assert.equal(wx.match(obs({ depth: 0 }), 'snow'), 0); assert.equal(wx.match(undefined, 'snow'), 0);
  assert.equal(wx.match(obs({ temp: null }), 'cold'), 0); assert.equal(wx.match(obs({ temp: null }), 'warm'), 0); assert.equal(wx.match(obs({ wx: '+TSRA' }), 'storm'), 1); assert.match(wx.describe(obs({ depth: .3, temp: -4 })), /30 cm of snow on the ground/);
});
test('weather words', () => { for (const [t, k] of [['a place where there is snow right now', 'snow'], ['somewhere snowy', 'snow'], ['sunny please', 'clear'], ['land in fog', 'fog'], ['fly from Krakow to Bergen', null], ['somewhere without snow', null], ['no rain', null]]) assert.equal(wx.wanted(t).kind, k, t); });
const live = new Map([['LOWI', obs({ wx: '-SN', temp: -2 })], ['ENBR', obs({ wx: 'RA' })], ['ENGM', obs({ depth: .4, temp: -6 })], ['EPWA', obs({})]]);
const ASK = 'i want to fly to a place where there is snow right now';
test('the snow question', () => { const r = dl.respond(null, ASK, null, { wx: live }); assert.deepEqual(r.choices.map(f => f.to.icao).sort(), ['ENGM', 'LOWI']); assert.match(r.reply, /where there is snow right now/); assert.ok(r.choices.every(f => /snow/i.test(f.weather))); assert.equal(dl.weatherFor(r.state, 'others', null), 'snow'); });
test('nearer snow comes before far snow', () => { const m = new Map([['LOWI', obs({ wx: '-SN', temp: -2 })], ['ZWWW', obs({ wx: 'SN', temp: -20 })], ['ENGM', obs({ depth: .4, temp: -6 })]]); const r = dl.respond(null, ASK, null, { wx: m }); assert.equal(r.choices.at(-1).to.icao, 'ZWWW'); });
test('says so when live weather is missing', () => { const r = dl.respond(null, ASK, null, { wx: null }); assert.ok(!r.choices); assert.match(r.reply, /couldn't get live weather/); });
test('says so when details were not understood', () => { const r = dl.respond(null, 'I want to see some castles', { intent: 'suggest', from: '', to: '', country: '' }, {}); assert.match(r.reply, /couldn't match the details/); assert.doesNotMatch(dl.respond(null, 'surprise me', null, {}).reply, /couldn't match/); });
test('a normal route needs no weather', () => assert.ok(dl.respond(null, 'fly from Krakow to Bergen', null, { wx: null }).flight));
const act = o => ({ action: 'suggest', from: '', to: '', aircraft: '', minutes: 0, weather: 'none', mountains: false, country: '', candidates: [], callsign: '', reply: '', ...o });
test('online suggestions keep only real airports in reach', () => { const r = dl.respond(null, 'christmas markets', null, { online: act({ candidates: ['EDDN', 'LFST', 'XXXX', 'YSSY', 'LOWW'], reply: 'These cities have markets.' }) }); assert.deepEqual(r.choices.map(f => f.to.icao).sort(), ['EDDN', 'LFST', 'LOWW']); assert.match(r.reply, /^These cities have markets\. Here are 3/); });
test('online route, change and answer', () => {
  let r = dl.respond(null, 'x', null, { online: act({ action: 'route', from: 'EPKK', to: 'ENBR', aircraft: 'B738' }) }); assert.equal(r.flight.aircraft.type, 'B738');
  r = dl.respond(r.state, 'x', null, { online: act({ action: 'change', aircraft: 'A20N' }) }); assert.equal(r.flight.aircraft.type, 'A20N'); assert.equal(r.flight.to.icao, 'ENBR');
  r = dl.respond(r.state, 'x', null, { online: act({ action: 'answer', reply: 'An ILS guides you down.' }) }); assert.equal(r.reply, 'An ILS guides you down.');
  assert.match(dl.respond(null, 'x', null, { online: act({ action: 'route', from: 'EPKK', to: 'QQQQ' }) }).reply, /QQQQ/); assert.match(dl.respond(null, 'x', null, { online: act({ action: 'route', from: 'EPKK', to: 'ENBR', aircraft: 'CONC' }) }).reply, /CONC/);
});
test('short answers need no model', () => { const a = dl.respond(null, 'fly from Krakow to Bergen'); assert.ok(dl.quick(a.state, 'LOT123')); assert.ok(!dl.quick(a.state, 'use a 737')); assert.ok(!dl.quick(null, 'others')); });
test('snow depth', async () => {
  let u; const w = new wx.Weather(async url => { if (/metars/.test(url)) return new Response(zlib.gzipSync(CSV)); u = new URL(url); return Response.json({ current: { snow_depth: .25 } }); });
  await w.get(); assert.ok(await w.addDepth(['LOWI', 'ENBR'].map(i => ap.byIcao.get(i)))); assert.equal(u.searchParams.get('latitude'), '47.2603'); assert.equal(w.map.get('LOWI').depth, .25);
  const bad = new wx.Weather(async url => /metars/.test(url) ? new Response(zlib.gzipSync(CSV)) : new Response('{}', { status: 429 })); await bad.get(); assert.equal(await bad.addDepth([ap.byIcao.get('LOWI')]), false);
});
async function api(t, reply) { const seen = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', c => { b += c; }); q.on('end', () => { seen.push({ url: q.url, headers: q.headers, body: b && JSON.parse(b) }); const [s, j] = reply(q); r.writeHead(s, { 'content-type': 'application/json', 'x-should-retry': 'false' }); r.end(JSON.stringify(j)); }); }); await new Promise(k => srv.listen(0, '127.0.0.1', k)); t.after(() => { srv.closeAllConnections(); srv.close(); }); const o = new Online({ baseURL: `http://127.0.0.1:${srv.address().port}` }); return { o, seen }; }
const msg = (text, stop_reason = 'end_turn') => ({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], stop_reason, usage: { input_tokens: 1, output_tokens: 1 } });
const err = (type, message) => ({ type: 'error', error: { type, message } });
test('request to Claude', async t => {
  const { o, seen } = await api(t, () => [200, msg(JSON.stringify(act({ weather: 'snow' })))]); o.set('k', 'claude-opus-5-6'); assert.equal((await o.ask('snow?', {})).weather, 'snow');
  const b = seen[0].body; assert.equal(seen[0].headers.authorization, 'Bearer k'); assert.match(seen[0].headers['anthropic-beta'], /server-side-fallback-2026-07-01/); assert.equal(b.model, 'claude-opus-5-6'); assert.equal(b.fallbacks, 'default'); assert.deepEqual(b.output_config.format.schema, SCHEMA); assert.ok(!('temperature' in b) && !('thinking' in b));
  o.set('k', 'claude-haiku-5-5'); await o.ask('snow?', {}); assert.ok(!('fallbacks' in seen[1].body));
});
test('Claude errors are explained', async t => {
  for (const [s, j, re] of [[401, err('authentication_error', 'invalid x-api-key'), /not accepted/], [429, err('rate_limit_error', 'slow'), /limiting/], [400, err('invalid_request_error', 'Your credit balance is too low'), /out of credit/], [500, err('api_error', 'x'), /error \(500\)/], [200, msg('{"action":'), /couldn't be used/], [200, msg(JSON.stringify(act({})), 'max_tokens'), /couldn't be used/]]) { const { o } = await api(t, () => [s, j]); o.set('k'); await assert.rejects(o.ask('x', {}), e => re.test(problem(e)) || assert.fail(problem(e))); }
  const { o } = await api(t, () => [200, msg('', 'refusal')]); o.set('k'); assert.equal((await o.ask('x', {})).action, 'answer');
  const off = new Online({ baseURL: 'http://127.0.0.1:1' }); off.set('k'); await assert.rejects(off.ask('x', {}), e => /couldn't reach/.test(problem(e)));
});
