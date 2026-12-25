'use strict';
function dispatchUrl(f) {
  const u = new URL('https://dispatch.simbrief.com/options/custom');
  u.searchParams.set('type', f.aircraft.type); u.searchParams.set('orig', f.from.icao); u.searchParams.set('dest', f.to.icao);
  if (f.callsign) {
    const m = f.callsign.match(/^([A-Z]{3})(\d{1,4}[A-Z]{0,2})$/);
    if (m) { u.searchParams.set('airline', m[1]); u.searchParams.set('fltnum', m[2]); }
    u.searchParams.set('callsign', f.callsign);
  }
  return u.href;
}
function fetchUrl(user) {
  const id = String(user || '').trim();
  if (!/^[\w.\- ]{1,60}$/.test(id)) throw new Error('Enter your SimBrief username or Pilot ID first.');
  const u = new URL('https://www.simbrief.com/api/xml.fetcher.php');
  u.searchParams.set(/^\d+$/.test(id) ? 'userid' : 'username', id); u.searchParams.set('json', '1');
  return u.href;
}
const str = v => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 4000) : '';
const num = v => { const n = parseFloat(str(v)); return Number.isFinite(n) ? n : null; };
function parsePlan(j) {
  const status = str(j && j.fetch && j.fetch.status);
  if (status && !/^success/i.test(status)) throw new Error(`SimBrief says: ${status.replace(/^error:\s*/i, '')}`);
  if (!j || !j.origin || !j.destination || !str(j.origin.icao_code) || !str(j.destination.icao_code)) throw new Error("SimBrief's answer didn't contain a flight plan.");
  const ap = o => ({ icao: str(o.icao_code), name: str(o.name), lat: num(o.pos_lat), lon: num(o.pos_long), runway: str(o.plan_rwy) });
  const g = j.general || {}, t = j.times || {}, fx = j.navlog && j.navlog.fix;
  const files = j.files || {}, link = str(files.pdf && files.pdf.link), dir = str(files.directory);
  let pdf = null; try { const u = new URL(link, dir); if (link && u.protocol === 'https:' && /(^|\.)simbrief\.com$/.test(u.hostname)) pdf = u.href; } catch { /* no usable PDF link */ }
  const alt = Array.isArray(j.alternate) ? j.alternate[0] : j.alternate;
  return {
    from: ap(j.origin), to: ap(j.destination), alternate: str(alt && alt.icao_code) || null,
    callsign: str(j.atc && j.atc.callsign), aircraft: str(j.aircraft && j.aircraft.icaocode), aircraftName: str(j.aircraft && j.aircraft.name),
    route: str(g.route), level: num(g.initial_altitude), distance: num(g.route_distance) ?? num(g.air_distance),
    enroute: num(t.est_time_enroute), block: num(t.est_block), fuel: num(j.fuel && j.fuel.plan_ramp), units: str(j.params && j.params.units), created: num(j.params && j.params.time_generated),
    fixes: (Array.isArray(fx) ? fx : fx ? [fx] : []).map(x => ({ id: str(x.ident), lat: num(x.pos_lat), lon: num(x.pos_long) })).filter(x => x.lat != null && x.lon != null), pdf,
  };
}
async function getPlan(user, fetcher) {
  let res;
  try { res = await fetcher(fetchUrl(user), { signal: AbortSignal.timeout(20000) }); } catch (e) { if (/^Enter your/.test(e.message)) throw e; throw new Error("Couldn't reach SimBrief. Check your internet connection."); }
  let j; try { j = JSON.parse(await res.text()); } catch { throw new Error(`SimBrief sent an answer I couldn't read (HTTP ${res.status}).`); }
  return parsePlan(j);
}
module.exports = { dispatchUrl, fetchUrl, parsePlan, getPlan };
