'use strict';
const ap = require('./airports'), ac = require('./aircraft'), wx = require('./weather');
const WORDS = { one: 1, an: 1, a: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, fifty: 50, ninety: 90 };
function parseMinutes(text) {
  let t = String(text).toLowerCase().replace(/-/g, ' ').replace(/(\d),(\d)/g, '$1.$2');
  if (/\bhalf an? hour\b/.test(t) && !/and (a )?half/.test(t)) return 30;
  t = t.replace(/\b(forty five|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|ninety|an?)(?= (and a half )?(hours?|hrs?|minutes?|mins?)\b)/g, m => WORDS[m]);
  t = t.replace(/\b(\w+) and a half hours?\b/g, (m, n) => { const v = WORDS[n] ?? Number(n); return Number.isFinite(v) ? `${v + .5} hours` : m; });
  t = t.replace(/\b(\d+) hours? and a half\b/g, (m, n) => `${+n + .5} hours`);
  const h = t.match(/\b(\d{1,2}(?:\.\d+)?) ?(?:hours?|hrs?|hr|h)(?: ?(?:and )?(\d{1,2}) ?(?:minutes?|mins?|m)?)?\b/);
  if (h) return Math.round(+h[1] * 60 + (+h[2] || 0)) || null;
  const m = t.match(/\b(\d{2,3}) ?(?:minutes?|mins?|min)\b/);
  return m ? +m[1] : null;
}
const MOUNTAIN = /\b(mountains?|mountainous|alps|alpine|peaks?|terrain|himalayas?|dolomites|andes|rockies|pyrenees)\b/i;
const CALL = /\bcall ?sign\b\W*(?:is|of|as|to|will be|should be|:|=)?\W*([a-z]{2,3} ?\d{1,4}[a-z]{0,2}|[a-z]-?[a-z]{4}|n\d{1,5}[a-z]{0,2})\b/i;
const cleanCall = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const bareCall = s => /^\s*(?:use |it'?s |call me |make it )?([a-z]{2,3} ?\d{1,4}[a-z]{0,2}|[a-z]-[a-z]{4}|n\d{1,5}[a-z]{0,2})[.!]?\s*$/i.exec(s);
const SUGGEST = /\b(suggest|propose|recommend|surprise|idea|ideas|random|somewhere|anywhere|pick|choose|find me|give me|options?)\b/i;
const STOP = /\s+(?:in an?|using|with|on an?|by|callsign|call sign|for|please|at|today|tomorrow|tonight|via|flight|that|and|around|about|taking|lasting|near|where|which|as)\b.*$/i;

function slot(s) { return ap.findPrefix(s) || ap.findPrefix(s.replace(STOP, '')); }
const vague = s => /^\s*(somewhere|anywhere|a |an |the |some|any|mountain|place)/i.test(s);
function parse(text) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  const out = { from: null, to: null, badFrom: null, badTo: null, aircraft: ac.parse(t), minutes: parseMinutes(t), mountains: MOUNTAIN.test(t), country: null, callsign: null, suggest: false, sure: false };
  const w = wx.wanted(t); out.weather = w.kind; out.refused = w.refused;
  const c = t.match(CALL); if (c) out.callsign = cleanCall(c[1]);
  const body = t.replace(CALL, ' ');
  const trim = s => s.replace(STOP, '').replace(/[.,!?;].*$/, '').trim();
  let f, d, m;
  if ((m = body.match(/\bfrom (.+?) (?:to|into|towards?|->) (.+)$/i))) [, f, d] = m;
  else if ((m = body.match(/^.*\b(?:to|into) (.+?) from (.+)$/i))) [, d, f] = m;
  else if ((m = body.match(/^(.+?)\s*(?:->|→|–| - )\s*(.+)$/))) { if (slot(m[1]) && slot(m[2])) [, f, d] = m; }
  else if ((m = body.match(/\bfrom (.+)$/i))) f = m[1];
  else if ((m = body.match(/^(?:(?:please )?(?:fly|plan|do|create|make)(?: me)?(?: a flight| a route)? )?(.+?) to (.+)$/i)) && slot(m[1]) && !/\b(want|like|go|need|love|change|switch)$/i.test(m[1])) [, f, d] = m;
  else if ((m = body.match(/\b(?:fly|go|going|flight|get|travel|route|me|destination|head|land|arrive) (?:to|into|in|at) (.+)$/i))) d = m[1];
  if (f && !vague(f)) { out.from = slot(f); if (!out.from) out.badFrom = trim(f); }
  if (d && !vague(d)) { out.to = slot(d); if (!out.to) { const cc = ap.findCountry(d); if (cc) out.country = cc; else if (!MOUNTAIN.test(trim(d)) && !out.weather && !out.refused && !ac.parse(trim(d)) && parseMinutes(trim(d)) == null) out.badTo = trim(d); } }
  const cm = body.match(/\b(?:in|somewhere in|to|over) ((?:the )?[a-z]+(?: [a-z]+){0,2})/gi);
  if (!out.country && !out.to && cm) for (const x of cm) { const cc = ap.findCountry(x); if (cc) out.country = cc; }
  if (out.badFrom === '') out.badFrom = null;
  if (out.badTo === '') out.badTo = null;
  out.sure = !!(out.from && out.to);
  out.suggest = !out.to && !out.badTo && (SUGGEST.test(t) || out.mountains || out.minutes != null || !!out.country || !!out.weather || !!out.refused);
  return out;
}
module.exports = { parse, parseMinutes, bareCall, cleanCall, SUGGEST, MOUNTAIN };
