'use strict';
const api = window.preflight, $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n; };
const time = m => `${Math.floor(m / 60)} h ${String(Math.round(m) % 60).padStart(2, '0')} min`;
let flight = null, plan = null, saved = [], tab = 'plan', nav = {}, viewing = false;

// ---- chat
const say = (text, me, note) => { const m = el('div', { className: 'msg' + (me ? ' me' : '') }, text); if (note) m.append(el('small', { textContent: note })); $('#log').append(m); m.scrollIntoView({ block: 'end' }); return m; };
function show(r) {
  if (!r) return;
  if (r.flight) { flight = r.flight; plan = null; viewing = false; draw(); }
  if (r.trouble) say(`${r.trouble} I used the built-in rules for this message.`);
  say(r.reply, false, r.model ? `Read by ${r.model} in ${(r.ms / 1000).toFixed(1)} s` : '');
  for (const f of r.choices || []) $('#log').append(el('button', { className: 'choice', onclick: async e => { lock(); e.currentTarget.classList.add('primary'); say(`${f.to.name}`, true); show(await api.choose(f.to.icao)); } }, `${f.to.city || f.to.name}, ${f.to.country}`, el('span', { textContent: `${f.to.name} (${f.to.icao}) · ${f.distance} nm · ${time(f.minutes)}` }), f.weather ? el('span', { className: 'wx', textContent: `Now: ${f.weather}` }) : null));
  if (r.choices && r.more) $('#log').append(el('button', { className: 'choice', textContent: 'Show others', onclick: () => ask('show others') }));
  $('#log').lastElementChild.scrollIntoView({ block: 'end' });
}
const lock = () => document.querySelectorAll('.choice').forEach(b => { b.disabled = true; });
async function ask(text) {
  lock(); say(text, true); const wait = say('…'); $('#form button').disabled = true;
  try { const r = await api.chat(text); wait.remove(); show(r); } catch { wait.remove(); say('Something went wrong. Please try again.'); }
  $('#form button').disabled = false; $('#text').focus();
}
$('#form').onsubmit = e => { e.preventDefault(); const t = $('#text').value.trim(); if (!t || $('#form button').disabled) return; $('#text').value = ''; ask(t); };

// ---- map
const land = topojson.feature(WORLD, WORLD.objects.countries), borders = topojson.mesh(WORLD, WORLD.objects.countries, (a, b) => a !== b);
function drawMap() {
  const c = $('#map'), w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; if (!w || !h) return;
  c.width = w * d; c.height = h * d; const x = c.getContext('2d'); x.scale(d, d);
  const pt = a => [a.lon, a.lat], valid = a => a && a.lat != null && a.lon != null;
  let line = null, ends = [], fixes = [];
  if (plan && valid(plan.from) && valid(plan.to)) { ends = [plan.from, plan.to]; fixes = plan.fixes.filter(f => f.id !== plan.to.icao); line = [pt(plan.from), ...fixes.map(pt), pt(plan.to)]; } else if (flight) { ends = [flight.from, flight.to]; line = ends.map(pt); }
  const proj = d3.geoMercator();
  if (line) {
    const mid = d3.geoInterpolate(line[0], line[line.length - 1])(.5); proj.rotate([-mid[0], 0]);
    proj.fitExtent([[70, 50], [w - 70, h - 50]], { type: 'LineString', coordinates: line }); if (proj.scale() > 6000) { const p = proj.scale(6000).translate([0, 0])(mid); proj.translate([w / 2 - p[0], h / 2 - p[1]]); }
  } else proj.center([12, 50]).scale(Math.min(w, h) * 1.3).translate([w / 2, h / 2]);
  proj.clipExtent([[-5, -5], [w + 5, h + 5]]); const path = d3.geoPath(proj, x);
  x.fillStyle = '#0c1420'; x.fillRect(0, 0, w, h); x.beginPath(); path(land); x.fillStyle = '#223248'; x.fill(); x.beginPath(); path(borders); x.strokeStyle = '#3a4e69'; x.lineWidth = .7; x.stroke();
  if (!line) return;
  x.beginPath(); path({ type: 'LineString', coordinates: line }); x.strokeStyle = '#ffb84d'; x.lineWidth = 2.5; x.stroke();
  x.fillStyle = '#ffb84d'; for (const f of fixes) { const p = proj(pt(f)); if (p) x.fillRect(p[0] - 1.5, p[1] - 1.5, 3, 3); }
  x.font = '600 13px "Segoe UI",sans-serif'; x.textAlign = 'center';
  for (const a of ends) { const p = proj(pt(a)); if (!p) continue; x.beginPath(); x.arc(p[0], p[1], 5, 0, 7); x.fillStyle = '#ffb84d'; x.fill(); x.lineWidth = 4; x.strokeStyle = '#0c1420'; x.strokeText(a.icao, p[0], p[1] - 12); x.fillStyle = '#fff'; x.fillText(a.icao, p[0], p[1] - 12); }
}
const watch = new ResizeObserver(() => { drawMap(); area(); }); watch.observe($('#map')); watch.observe(document.body);

// ---- review card
const facts = o => el('dl', {}, ...Object.entries(o).map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v || '–' }))));
const btn = (t, f, cls = '') => el('button', { textContent: t, className: cls, onclick: f });
function draw(msg, warn) {
  const c = $('#card'); c.replaceChildren(); requestAnimationFrame(drawMap); // after the card has its final height
  if (flight) {
    const p = plan;
    c.append(el('h2', { textContent: `${flight.from.icao} to ${flight.to.icao}` }), el('div', { className: 'dim', textContent: `${flight.from.name} to ${flight.to.name}` }));
    c.append(p ? facts({ Callsign: p.callsign, Aircraft: p.aircraftName || p.aircraft, Distance: p.distance && `${p.distance} nm`, 'Block time': p.block && time(p.block / 60), 'Cruise level': p.level && `FL${Math.round(p.level / 100)}`, 'Ramp fuel': p.fuel && `${p.fuel} ${p.units}`, Alternate: p.alternate, Runways: [p.from.runway, p.to.runway].filter(Boolean).join(' / ') })
      : facts({ Callsign: flight.callsign || 'Not set', Aircraft: flight.aircraft.name, Distance: `${flight.distance} nm`, 'Block time': time(flight.minutes), 'Cruise level': `FL${flight.level}`, Elevation: `${flight.from.elev} / ${flight.to.elev} ft`, 'Longest runway': `${flight.from.runway || '?'} / ${flight.to.runway || '?'} ft` }));
    if (p) c.append(el('div', { className: 'route', textContent: `${p.from.icao} ${p.route} ${p.to.icao}` })); else c.append(el('div', { className: 'dim', textContent: 'Straight-line distance; time and level are estimates until you load a SimBrief plan.' }));
    if (flight.weather && !viewing) c.append(el('div', { className: 'dim', textContent: `Weather at ${flight.to.icao} now: ${flight.weather}` }));
    for (const n of flight.notes || []) c.append(el('p', { className: 'warn', textContent: n }));
    if (msg) c.append(el('p', { className: warn ? 'warn' : 'err', textContent: msg }));
    c.append(el('div', { className: 'row' }, btn('Generate in SimBrief', async () => { const r = await api.generate(); if (r.error) draw(r.error); }, p ? '' : 'primary'), btn('Show my generated plan', load), p && p.pdf ? btn('Open the PDF', () => api.pdf(p.pdf)) : null, btn(`${flight.from.icao} charts`, () => api.charts(flight.from.icao)), btn(`${flight.to.icao} charts`, () => api.charts(flight.to.icao))));
    c.append(el('div', { className: 'row' }, viewing ? btn('Close', () => { api.discard(); reset(); }) : btn('Keep this flight', async () => { const r = await api.keep(plan); if (r.error) return draw(r.error); saved = r.flights; reset(); say('Saved. Ready for the next one.'); }, p ? 'primary' : ''), viewing ? null : btn('Discard', () => { api.discard(); reset(); say('Discarded. What would you like to fly instead?'); })));
    return;
  }
  c.append(el('h2', { textContent: saved.length ? 'Saved flights' : 'No flight yet' }));
  if (!saved.length) c.append(el('div', { className: 'dim', textContent: 'Ask for a route in the chat and it appears here for you to review.' }));
  for (const f of saved) c.append(el('div', { className: 'row' }, el('span', { className: 'grow', textContent: `${f.from.icao} to ${f.to.icao}  ·  ${f.aircraft.name}  ·  ${f.callsign || 'no callsign'}` }), btn('Open', async () => { const r = await api.load(f.id); if (r) { flight = r; plan = r.plan; viewing = true; draw(); } }), btn('Delete', async () => { saved = await api.remove(f.id); draw(); })));
}
function reset() { flight = plan = null; viewing = false; draw(); }
async function load(e) {
  e.target.disabled = true; e.target.textContent = 'Loading…'; const r = await api.import(); if (!flight) return;
  if (r.error) { draw(r.error); if (/^Enter your/.test(r.error)) settings(); return; }
  if (!r.matches) return draw(`Your latest SimBrief plan is ${r.plan.from.icao} to ${r.plan.to.icao}, not this flight. Generate this one first, then try again.`, true);
  plan = r.plan; draw();
}

// ---- tabs and embedded sites
const area = () => { if (tab !== 'plan') { const r = $('#page').getBoundingClientRect(); api.area({ x: r.x, y: r.y, width: r.width, height: r.height }); } };
function paint(name) {
  tab = name; document.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === name); b.setAttribute('aria-selected', b.dataset.tab === name); });
  $('#plan').hidden = name !== 'plan'; $('#web').hidden = name === 'plan'; if (name === 'plan') drawMap(); else { area(); bar(); }
}
function bar() { const n = nav[tab] || {}; $('#url').textContent = (n.loading ? 'Loading… ' : '') + (n.url || ''); $('[data-nav=back]').disabled = !n.back; $('[data-nav=forward]').disabled = !n.forward; $('#fail').textContent = n.error ? `This page couldn't be loaded: ${n.error}. Check your connection, then press Reload.` : 'Loading…'; }
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => { paint(b.dataset.tab); api.show(b.dataset.tab); }; });
document.querySelectorAll('[data-nav]').forEach(b => { b.onclick = () => api.nav(tab, b.dataset.nav); });
api.on('tab', paint); api.on('nav', n => { nav[n.name] = n; if (n.name === tab) bar(); });

// ---- model and settings
const LABEL = { online: 'Model: online', off: 'Model: off', starting: 'Model: loading', ready: 'Model: ready', missing: 'Model: download', failed: 'Model: not running' };
let mstate = 'off', card = null;
function model(s) {
  const was = mstate; mstate = s.state; const m = $('#model'), loading = s.state === 'downloading';
  m.textContent = loading ? `Model: ${s.detail}%` : LABEL[s.state] || s.state; m.className = 'chip ' + s.state;
  m.title = (s.state === 'online' ? `${s.detail}. Your messages are sent to Anthropic.` : !loading && s.detail) || 'The model runs on this PC only. Without it, the chat uses built-in rules.';
  if (loading) {
    if (!card) { card = say(''); card.append(el('span'), el('progress', { max: 100 }), btn('Stop download', () => api.model('stop'))); }
    card.querySelector('span').textContent = +s.detail >= 100 ? 'Checking the model…' : `Downloading the offline model, 1.28 GB, once only: ${s.detail}%. You can already plan flights.`;
    card.querySelector('progress').value = +s.detail;
  } else if (card) {
    card.replaceChildren(s.state === 'online' ? 'Download stopped: the online model is in use.' : s.state === 'missing' ? `${s.detail || 'Download stopped.'} ` : 'The offline model is downloaded.');
    if (s.state === 'missing') card.append(el('small', { textContent: 'The chat works without it. Press "Model: download" at the top to continue.' }));
    card = null;
  } else if (s.state === 'missing' && was !== 'missing' && s.detail) say(s.detail);
}
api.on('model', model); $('#model').onclick = async () => { const r = await api.model({ missing: 'download', failed: 'retry' }[mstate] || 'status'); if (r.error) say(r.error); };
let removeKey = false;
async function settings() {
  const s = await api.settings(); $('#s-sb').value = s.simbrief; $('#s-home').value = s.home; $('#s-charts').value = s.charts; $('#s-key').value = ''; $('#s-online').value = s.onlineModel; $('#s-err').textContent = ''; removeKey = false;
  $('#s-key').placeholder = s.hasKey ? 'Saved. Type a new key to replace it' : 'sk-ant-…'; $('#s-remove').hidden = !s.hasKey; await api.show('hidden'); $('#settings').showModal();
}
$('#s-remove').onclick = () => { removeKey = true; $('#s-key').value = ''; $('#s-key').placeholder = 'The key is removed when you save'; $('#s-remove').hidden = true; };
$('#gear').onclick = settings; $('#settings').addEventListener('close', () => api.show(tab));
$('#s-save').onclick = async () => {
  const b = $('#s-save'); b.disabled = true; b.textContent = 'Checking…'; $('#s-err').textContent = '';
  const r = await api.settings({ simbrief: $('#s-sb').value, home: $('#s-home').value, charts: $('#s-charts').value, key: $('#s-key').value, removeKey: removeKey && !$('#s-key').value, onlineModel: $('#s-online').value }).catch(() => ({ error: "Couldn't save the settings." }));
  b.disabled = false; b.textContent = 'Save'; if (r.error) $('#s-err').textContent = r.error; else $('#settings').close();
};
$('#settings form').onsubmit = e => { if (e.submitter?.value !== 'cancel') { e.preventDefault(); $('#s-save').click(); } };
$('#s-model').onclick = async () => { const r = await api.model('pick'); if (r.error) $('#s-err').textContent = r.error; };

api.model('status').then(model); api.saved().then(s => { saved = s; draw(); });
say('Where to? Write a route, such as "Krakow to Bergen", or what you want, such as "2 hours, mountains" or "place with snow now". Simple words are fine.'); $('#text').focus();
