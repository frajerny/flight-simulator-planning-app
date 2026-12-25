'use strict';
// Live weather: airport reports (METAR) from aviationweather.gov and snow depth from Open-Meteo. Neither needs a key.
const zlib = require('node:zlib'), { promisify } = require('node:util');
const METARS = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz', FRESH = 15 * 60e3, OLD = 3 * 3600e3;
const LABEL = { snow: 'where there is snow right now', rain: 'where it is raining right now', storm: 'with thunderstorms right now', fog: 'with fog or low visibility right now', wind: 'with strong wind right now', clear: 'with clear weather right now', warm: 'where it is warm right now', cold: 'where it is freezing right now' };
const RULES = [['snow', /\b(snow\w*|blizzards?|sniegu?|nieve|schnee|neige|neve)\b/], ['storm', /\b(thunder\w*|storms?|stormy|lightning)\b/], ['fog', /\b(fog|foggy|mist|misty|(low|bad|poor|no) (visibility|vis)|cat ?(iii|3))\b/], ['wind', /\b(winds?|windy|wiatr|viento|vento|gusts?|gusty|crosswinds?|gales?|breezy|blowing|blustery)\b/], ['rain', /\b(rain\w*|showers|deszcz|lluvia|regen|pluie|pioggia|drizzle|wet)\b/], ['clear', /\b(sun|sunny|slonce|slonecznie|soleil|sonne|soleado|sunshine|blue sky|no clouds?|cloudless|clear (skies|sky|weather|day)|good weather|nice weather|cavok)\b/], ['warm', /\b(warm|hot|heat|heatwave)\b/], ['cold', /\b(freezing|cold|icy|ice|frost|frosty|below zero|minus)\b/]];
const CALM = /\b(low|light|little|calm|weak|small)\s+$/;
const NOT = /\b(no|not|without|avoid\w*|away from|isn'?t|less)\b(\s+\w+){0,3}\s*$/;
/** Which weather a message asks for. refused is set for "no snow", which can't be searched. */
function wanted(text) {
  const t = String(text).toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  for (const [k, re] of RULES) { const m = re.exec(t); if (m) return NOT.test(t.slice(0, m.index)) || (k === 'wind' && CALM.test(t.slice(0, m.index))) ? { kind: null, refused: m[0] } : { kind: k, refused: null }; }
  return { kind: null, refused: null };
}
function csv(line) { const out = []; let cur = '', q = false; for (const c of line) if (c === '"') q = !q; else if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c; out.push(cur); return out; }
function parseMetars(text, now = Date.now()) {
  const lines = text.split(/\r?\n/), h = lines.findIndex(l => l.startsWith('raw_text,')); if (h < 0) throw new Error('Unexpected weather data');
  const cols = csv(lines[h]), at = n => cols.indexOf(n), I = { id: at('station_id'), time: at('observation_time'), t: at('temp_c'), w: at('wind_speed_kt'), g: at('wind_gust_kt'), v: at('visibility_statute_mi'), wx: at('wx_string'), sky: at('sky_cover') };
  if (Object.values(I).some(i => i < 0)) throw new Error('Unexpected weather data');
  const map = new Map(), num = s => { const n = parseFloat(s); return s !== '' && Number.isFinite(n) ? n : null; };
  for (const l of lines.slice(h + 1)) {
    if (!l) continue; const c = csv(l), time = Date.parse(c[I.time]); if (!(now - time < OLD) || (map.get(c[I.id])?.time || 0) >= time) continue;
    // sky_cover repeats every second column, up to four layers
    map.set(c[I.id], { time, temp: num(c[I.t]), wind: num(c[I.w]), gust: num(c[I.g]), vis: num(c[I.v]), wx: c[I.wx] || '', sky: [0, 2, 4, 6].map(n => c[I.sky + n]).filter(Boolean), depth: null });
  }
  if (!map.size) throw new Error('No recent weather reports'); return map;
}
const has = (o, re) => o.wx.split(' ').some(w => !w.startsWith('VC') && re.test(w)); // VC means nearby, not at the airport
/** 0 when it doesn't match, higher for a stronger match. */
function match(o, kind) {
  if (!o) return 0;
  switch (kind) {
    case 'snow': return has(o, /SN|SG/) && (o.temp == null || o.temp <= 4) ? 2 : o.depth >= .02 ? 1 : 0;
    case 'rain': return has(o, /RA|DZ/) ? 1 : 0;
    case 'storm': return has(o, /TS/) ? 1 : 0;
    case 'fog': return has(o, /FG/) ? 2 : o.vis != null && o.vis <= 1 ? 1 : 0;
    case 'wind': { const w = Math.max(o.wind || 0, o.gust || 0); return w >= 35 ? 2 : w >= 25 ? 1 : 0; }
    case 'clear': return !o.wx && (o.vis == null || o.vis >= 5) && o.sky.length && o.sky.every(s => /^(CLR|SKC|CAVOK|NSC|NCD|FEW)$/.test(s)) ? 1 : 0;
    case 'warm': return o.temp >= 25 ? 2 : o.temp >= 20 ? 1 : 0;
    case 'cold': return o.temp != null && o.temp <= 0 ? 1 : 0;
    default: return 0;
  }
}
function describe(o) {
  if (!o) return ''; const p = [];
  if (has(o, /TS/)) p.push('thunderstorm');
  if (has(o, /SN|SG/)) p.push(/\+\w*SN/.test(o.wx) ? 'heavy snow' : /-\w*SN/.test(o.wx) ? 'light snow' : 'snow'); else if (has(o, /RA|DZ/)) p.push('rain');
  if (has(o, /FG/)) p.push('fog');
  if (o.depth >= .02) p.push(`${Math.round(o.depth * 100)} cm of snow on the ground`);
  if (!p.length && match(o, 'clear')) p.push('clear');
  if (o.temp != null) p.push(`${Math.round(o.temp)} °C`.replace('-', '−'));
  if (Math.max(o.wind || 0, o.gust || 0) >= 20) p.push(`wind ${o.wind} kt${o.gust ? `, gusts ${o.gust} kt` : ''}`);
  const s = p.join(', '); return s && s[0].toUpperCase() + s.slice(1);
}
class Weather {
  constructor(fetcher) { this.fetcher = fetcher; this.map = null; this.at = 0; this.depths = new Map(); }
  async get() {
    if (this.map && Date.now() - this.at < FRESH) return this.map;
    const res = await this.fetcher(METARS, { signal: AbortSignal.timeout(20000) }); if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let b = Buffer.from(await res.arrayBuffer()); if (b[0] === 0x1f && b[1] === 0x8b) b = await promisify(zlib.gunzip)(b);
    this.map = parseMetars(b.toString('utf8')); this.at = Date.now();
    for (const [k, d] of this.depths) if (Date.now() - d.at < OLD && this.map.has(k)) this.map.get(k).depth = d.v;
    return this.map;
  }
  /** Snow lying on the ground isn't in airport reports. Failure is fine: falling snow still works. */
  async addDepth(airports) {
    const list = airports.filter(a => this.map.get(a.icao)?.temp <= 3 && !(Date.now() - this.depths.get(a.icao)?.at < OLD)).slice(0, 200);
    if (!list.length) return true;
    const u = new URL('https://api.open-meteo.com/v1/forecast');
    u.searchParams.set('latitude', list.map(a => a.lat).join()); u.searchParams.set('longitude', list.map(a => a.lon).join()); u.searchParams.set('current', 'snow_depth');
    try {
      const res = await this.fetcher(u.href, { signal: AbortSignal.timeout(12000) }); if (!res.ok) return false;
      const j = await res.json(), all = Array.isArray(j) ? j : [j]; if (all.length !== list.length) return false;
      all.forEach((x, i) => { const v = x?.current?.snow_depth; if (Number.isFinite(v)) { this.depths.set(list[i].icao, { v, at: Date.now() }); this.map.get(list[i].icao).depth = v; } });
      return true;
    } catch { return false; }
  }
}
module.exports = { Weather, wanted, parseMetars, match, describe, LABEL };
