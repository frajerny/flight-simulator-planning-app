'use strict';
const test = require('node:test'), assert = require('node:assert'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { download } = require('../src/download');
const data = crypto.randomBytes(3e6), sha256 = crypto.createHash('sha256').update(data).digest('hex');
async function setup(t, { cut, range = true, status, hang } = {}) {
  const seen = []; let first = true;
  const srv = http.createServer((q, r) => {
    seen.push(q.headers.range); if (status) { r.writeHead(status); return r.end(); }
    const from = range && q.headers.range ? +q.headers.range.match(/\d+/)[0] : 0;
    r.writeHead(from ? 206 : 200, { 'content-length': data.length - from });
    if (first && (cut || hang)) { first = false; r.write(data.subarray(0, 1e6), () => { if (cut) setTimeout(() => r.destroy(), 50); }); } else r.end(data.subarray(from));
  });
  await new Promise(k => srv.listen(0, '127.0.0.1', k)); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'));
  t.after(() => { srv.closeAllConnections(); srv.close(); fs.rmSync(dir, { recursive: true }); });
  const run = (o = {}) => download({ dir, fetcher: fetch, signal: new AbortController().signal, model: { name: 'm.gguf', size: data.length, sha256, url: `http://127.0.0.1:${srv.address().port}/` }, ...o });
  return { dir, run, seen, ok: f => assert.ok(fs.readFileSync(f).equals(data)) };
}
test('downloads and reports progress', async t => { const s = await setup(t), p = []; s.ok(await s.run({ onProgress: x => p.push(x) })); assert.equal(p.at(-1), 100); assert.deepEqual(fs.readdirSync(s.dir), ['m.gguf']); });
test('resumes after a lost connection', async t => { const s = await setup(t, { cut: true }); await assert.rejects(s.run(), /connection was lost/); s.ok(await s.run()); assert.match(s.seen[1], /^bytes=[1-9]/); });
test('starts again if the server cannot resume', async t => { const s = await setup(t, { cut: true, range: false }); await assert.rejects(s.run()); s.ok(await s.run()); });
test('removes a damaged file', async t => { const s = await setup(t); fs.writeFileSync(path.join(s.dir, 'm.gguf.part'), Buffer.alloc(1e6)); await assert.rejects(s.run(), /damaged/); assert.deepEqual(fs.readdirSync(s.dir), []); s.ok(await s.run()); });
test('stop', async t => { const s = await setup(t, { hang: true }), c = new AbortController(); setTimeout(() => c.abort(), 300); await assert.rejects(s.run({ signal: c.signal }), /^Error: stopped$/); s.ok(await s.run()); });
test('gives up when nothing arrives', async t => { const s = await setup(t, { hang: true }); await assert.rejects(s.run({ stall: 300 }), /connection was lost/); });
test('site error', async t => { const s = await setup(t, { status: 503 }); await assert.rejects(s.run(), /HTTP 503/); });
