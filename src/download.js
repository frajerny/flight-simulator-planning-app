'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
// A fixed revision, so the file can never change under us.
const MODEL = {
  name: 'Qwen3.5-2B-Q4_K_M.gguf', size: 1280835840, sha256: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223',
  url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf',
};
const sizeOf = f => { try { return fs.statSync(f).size; } catch { return 0; } };
async function hash(file, signal) {
  const h = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file, { highWaterMark: 1 << 20, signal })) h.update(c);
  return h.digest('hex');
}
/** Downloads into dir and returns the finished path. A stopped download carries on from where it was. */
async function download({ dir, fetcher, signal, onProgress, model = MODEL, stall = 60000 }) {
  fs.mkdirSync(dir, { recursive: true });
  const done = path.join(dir, model.name), part = done + '.part';
  if (sizeOf(part) > model.size) fs.rmSync(part);
  let have = sizeOf(part);
  const disk = await fs.promises.statfs(dir).catch(() => null);
  if (disk && disk.bavail * disk.bsize < model.size - have + 200e6) throw new Error('There is not enough free disk space for the model (1.3 GB).');
  if (have < model.size) {
    const quiet = new AbortController(), both = AbortSignal.any([signal, quiet.signal]);
    let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), stall); };
    let out;
    try {
      alive();
      const res = await fetcher(model.url, { signal: both, headers: have ? { Range: `bytes=${have}-` } : {} });
      if (res.status === 200) have = 0; // the server ignored the range, so start again
      else if (res.status !== 206) throw new Error(`The download site answered with HTTP ${res.status}.`);
      out = await fs.promises.open(part, have ? 'a' : 'w');
      const reader = res.body.getReader(); let shown = -1;
      for (;;) {
        const { done: end, value } = await reader.read(); if (end) break;
        alive(); both.throwIfAborted();
        await out.writeFile(value); have += value.length;
        if (have > model.size) { reader.cancel().catch(() => {}); break; }
        const pct = Math.floor(have / model.size * 100); if (pct !== shown) onProgress?.(shown = pct);
      }
    } catch (e) {
      if (signal.aborted) throw new Error('stopped');
      if (/^The download site/.test(e.message)) throw e;
      if (e.code === 'ENOSPC') throw new Error('The disk is full.');
      throw new Error('The connection was lost. Try again to carry on from here.');
    } finally { clearTimeout(timer); await out?.close(); }
  }
  if (have < model.size) throw new Error('The connection was lost. Try again to carry on from here.');
  let sum; try { sum = await hash(part, signal); } catch (e) { throw signal.aborted ? new Error('stopped') : e; }
  if (sum !== model.sha256) { fs.rmSync(part, { force: true }); throw new Error('The downloaded model was damaged, so it was removed. Try again.'); }
  fs.renameSync(part, done); return done;
}
module.exports = { download, MODEL };
