'use strict';
const { spawn, execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), net = require('node:net'), http = require('node:http'), crypto = require('node:crypto');
const SYSTEM = `You read one message sent to a flight planning app and fill in JSON. The user may write bad English, make spelling mistakes or use another language. Work out what they mean. Copy names exactly as the user typed them. Never invent anything.
"asked" is what the app just asked the user: "callsign", "choice" (pick one of three flights), "from" (departure airport) or "".
intent: "route" if the user names where to fly, "suggest" if they want ideas for a flight, "callsign" if they talk about a callsign or an airline, "more" if they want other suggestions, otherwise "other".
from: departure city, airport or code, or "".
to: arrival city, airport or code, or "". A description such as "near mountains" is not a place.
country: a country the user wants to arrive in when no city is named, or "".
airline: an airline the user names, or "".
weather: the weather they want at the destination, or "none".
Examples:
{"asked":"","message":"im in Oslo and fancy heading over to Rome"} -> {"intent":"route","from":"Oslo","to":"Rome","country":"","airline":"","weather":"none"}
{"asked":"","message":"me want fly place many snow"} -> {"intent":"suggest","from":"","to":"","country":"","airline":"","weather":"snow"}
{"asked":"","message":"starting at Vienna, anywhere in Greece"} -> {"intent":"suggest","from":"Vienna","to":"","country":"Greece","airline":"","weather":"none"}
{"asked":"callsign","message":"ryanair callsign please"} -> {"intent":"callsign","from":"","to":"","country":"","airline":"ryanair","weather":"none"}
{"asked":"choice","message":"no i not like this"} -> {"intent":"more","from":"","to":"","country":"","airline":"","weather":"none"}
{"asked":"","message":"thanks!"} -> {"intent":"other","from":"","to":"","country":"","airline":"","weather":"none"}`;
const s = { type: 'string', maxLength: 60 };
const SCHEMA = { type: 'object', properties: { intent: { type: 'string', enum: ['route', 'suggest', 'callsign', 'more', 'other'] }, from: s, to: s, country: s, airline: s, weather: { type: 'string', enum: ['none', 'snow', 'rain', 'storm', 'fog', 'wind', 'clear', 'warm', 'cold'] } }, required: ['intent', 'from', 'to', 'country', 'airline', 'weather'], additionalProperties: false };
const freePort = () => new Promise((ok, no) => { const x = net.createServer(); x.on('error', no); x.listen(0, '127.0.0.1', () => { const { port } = x.address(); x.close(() => ok(port)); }); });

/** Small local request, one connection per call. */
const request = (port, key, method, url, body, timeout) => new Promise((ok, no) => {
  const data = body ? Buffer.from(JSON.stringify(body)) : null;
  const r = http.request({ host: '127.0.0.1', port, path: url, method, agent: false, signal: AbortSignal.timeout(timeout), headers: { authorization: `Bearer ${key}`, ...(data && { 'content-type': 'application/json', 'content-length': data.length }) } }, res => {
    const parts = []; res.on('data', c => parts.push(c)); res.on('error', no);
    res.on('end', () => res.statusCode === 200 ? ok(Buffer.concat(parts).toString('utf8')) : no(new Error(`HTTP ${res.statusCode}`)));
  });
  r.on('error', no); r.end(data || undefined);
});

class Llm {
  constructor({ server, pidFile, log, onStatus }) { Object.assign(this, { server, pidFile, log, onStatus }); this.state = 'off'; this.child = null; this.gen = 0; }
  set(state, detail) { this.state = state; this.detail = detail || ''; this.onStatus?.({ state, detail: this.detail }); }
  /** A crash can leave the runner behind. Stop it only if that process is our own runner file. */
  async clean() {
    let pid; try { pid = parseInt(fs.readFileSync(this.pidFile, 'utf8'), 10); } catch { return; }
    if (pid > 0) {
      let exe = '';
      if (process.platform === 'win32') exe = await new Promise(r => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Path`], { windowsHide: true, timeout: 8000 }, (e, o) => r(String(o || '').trim())));
      else try { exe = fs.readlinkSync(`/proc/${pid}/exe`); } catch { /* already gone */ }
      if (exe && path.resolve(exe).toLowerCase() === path.resolve(this.server).toLowerCase()) try { process.kill(pid); } catch { /* already gone */ }
    }
    fs.rmSync(this.pidFile, { force: true });
  }
  async start(model) {
    this.stop(); const gen = ++this.gen;
    if (!fs.existsSync(this.server)) return this.set('failed', 'The model runner is missing.');
    this.set('starting');
    await this.clean(); this.port = await freePort(); this.key = crypto.randomBytes(24).toString('hex');
    if (gen !== this.gen) return;
    const threads = Math.max(2, Math.min(6, Math.floor(require('node:os').cpus().length / 2)));
    const out = fs.openSync(this.log, 'w');
    // The key goes through the environment so that it isn't visible in the process list.
    const child = this.child = spawn(this.server, ['-m', model, '--host', '127.0.0.1', '--port', String(this.port), '-c', '2048', '-np', '1', '-t', String(threads), '--no-webui', '--jinja', '--reasoning-budget', '0'], { cwd: path.dirname(this.server), windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, LLAMA_API_KEY: this.key } });
    fs.closeSync(out);
    let dead = false;
    const gone = msg => { dead = true; if (this.child === child) { this.child = null; fs.rmSync(this.pidFile, { force: true }); this.set('failed', msg); } };
    child.on('error', e => gone(e.message)); child.on('exit', c => gone(`The model stopped (code ${c}).`));
    if (child.pid) fs.writeFileSync(this.pidFile, String(child.pid));
    let up = false;
    for (let i = 0; i < 360 && !dead && this.child === child; i++) {
      try {
        await request(this.port, this.key, 'GET', '/health', null, 2000); if (this.child !== child) return;
        up = true; break;
      } catch { /* still loading */ }
      await new Promise(r => setTimeout(r, 500));
    }
    // One trial answer, so "ready" means that it really answers.
    if (up) try { await this.parse('hello', '', 90000); if (this.child === child) this.set('ready'); return; } catch { /* reported below */ }
    if (this.child === child) { this.stop(); this.set('failed', 'The model took too long to answer. The chat is using its built-in rules.'); }
  }
  async parse(text, asked = '', timeout = 12000) {
    const out = await request(this.port, this.key, 'POST', '/v1/chat/completions', { messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify({ asked: asked || '', message: String(text).slice(0, 500) }) }], temperature: 0, max_tokens: 120, cache_prompt: true, chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name: 'flight', strict: true, schema: SCHEMA } } }, timeout);
    return JSON.parse(JSON.parse(out).choices[0].message.content);
  }
  /** Null means "use the built-in rules alone". */
  async tryParse(text, asked) { if (this.state !== 'ready') return null; try { return await this.parse(text, asked); } catch { return null; } }
  stop() {
    this.gen++; const c = this.child; this.child = null;
    if (c && c.exitCode === null && c.pid) {
      if (process.platform === 'win32') { try { c.kill(); } catch { /* gone */ } if (c.exitCode === null) spawnSync('taskkill', ['/PID', String(c.pid), '/F', '/T'], { windowsHide: true, timeout: 5000 }); }
      else c.kill('SIGKILL');
      fs.rmSync(this.pidFile, { force: true });
    }
    if (this.state !== 'off') this.set('off');
  }
}
/** A usable model file: right extension, GGUF header, plausible size. */
function isModel(file) {
  try { if (!/\.gguf$/i.test(file) || fs.statSync(file).size < 50e6) return false; const fd = fs.openSync(file, 'r'), b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return b.toString() === 'GGUF'; } catch { return false; }
}
function findModel(dirs, depth = 5) {
  const walk = (d, n) => {
    let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return null; }
    for (const e of es) if (e.isFile() && /qwen.*\.gguf$/i.test(e.name) && !/mmproj/i.test(e.name) && isModel(path.join(d, e.name))) return path.join(d, e.name);
    if (n > 0) for (const e of es) if (e.isDirectory() && !/^(node_modules|\.git)$/.test(e.name)) { const f = walk(path.join(d, e.name), n - 1); if (f) return f; }
    return null;
  };
  for (const [d, n] of dirs) { const f = walk(d, n ?? depth); if (f) return f; }
  return null;
}
module.exports = { Llm, isModel, findModel };
