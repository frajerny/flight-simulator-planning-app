'use strict';
// Manual check with the real model: node test/model.js
const { Llm } = require('../src/llm'), path = require('node:path'), dl = require('../src/dialog'), os = require('node:os');
const v = path.join(__dirname, '..', 'vendor');
const llm = new Llm({ server: path.join(v, 'llama', 'llama-server'), pidFile: path.join(os.tmpdir(), 'pf.pid'), log: path.join(os.tmpdir(), 'pf.log'), onStatus: s => console.log(s) });
const R = [['im sitting in Krakow and fancy ending up in Bergen', 'EPKK', 'ENBR'], ['Krakow is where I start, Bergen is where I finish', 'EPKK', 'ENBR'], ['departing Oslo, arriving Rome', 'ENGM', 'LIRF'], ['depart from Vienna and land in Zurich with a 737', 'LOWW', 'LSZH'], ['take me from Lisbon over to Madeira', 'LPPT', 'LPMA'], ['Berlin then Prague pls', 'EDDB', 'LKPR'], ['need a hop between Geneva and Nice', 'LSGG', 'LFMN'], ['could you do Dublin - Edinburgh in an atr', 'EIDW', 'EGPH'], ['leaving Paris for Barcelona', 'LFPG', 'LEBL'], ['I am at Heathrow and I need to be in Amsterdam', 'EGLL', 'EHAM'], ['starting point Munich destination Athens', 'EDDM', 'LGAV'], ['fly me to Bergen, I am in Krakow', 'EPKK', 'ENBR'], ['whats a flight out of Warsaw into Stockholm', 'EPWA', 'ESSA'], ['Tokyo to Seoul 777', 'RJTT', 'RKSI'], ['going from new york to london overnight', 'KJFK', 'EGLL'], ['I wanna leave Innsbruck and get to Split', 'LOWI', 'LDSP']];
const S = ['got a couple of hours to kill, something with pretty hills', 'surprise me', 'anything scenic from Oslo?', 'what should I fly tonight in the a320', 'starting at Vienna, anywhere in Greece', 'I have 90 minutes and a 737, ideas?'];
const O = ['hello', 'thanks a lot', 'what is the weather like', 'who are you', 'how does ILS work'];
(async () => {
  await llm.start(path.join(v, 'model', 'Qwen3.5-2B-Q4_K_M.gguf')); if (llm.state !== 'ready') process.exit(1);
  let bad = 0, max = 0, sum = 0, n = 0;
  const run = async (t, ok) => { const a = Date.now(), j = await llm.tryParse(t), ms = Date.now() - a; max = Math.max(max, ms); sum += ms; n++; const r = dl.respond(null, t, j); const good = j && ok(r); if (!good) { bad++; console.log('BAD', t, JSON.stringify(j), '=>', r.reply.slice(0, 160)); } };
  for (const [t, a, b] of R) await run(t, r => r.flight && r.flight.from.icao === a && r.flight.to.icao === b);
  for (const t of S) await run(t, r => r.choices);
  for (const t of O) await run(t, r => !r.flight && !r.choices);
  console.log(`${n - bad}/${n} right, average ${Math.round(sum / n)} ms, slowest ${max} ms`); llm.stop();
})();
