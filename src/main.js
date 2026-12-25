'use strict';
const { app, safeStorage, BrowserWindow, WebContentsView, ipcMain, session, shell, dialog, net, Menu } = require('electron');
const path = require('node:path'), fs = require('node:fs'), { pathToFileURL } = require('node:url');
const dlg = require('./dialog'), sb = require('./simbrief'), { Llm, isModel, findModel } = require('./llm'), { download } = require('./download'), { Weather } = require('./weather'), { Online, MODELS, problem } = require('./online'), ap = require('./airports');
const API = app.isPackaged ? undefined : process.env.PREFLIGHT_API; // a test server, never in the installed app
const fetcher = (u, o) => net.fetch(u instanceof URL ? u.href : u, o), weather = new Weather(fetcher), online = new Online({ fetcher, baseURL: API });
const PARTITION = 'persist:web';
const SITES = { simbrief: 'https://dispatch.simbrief.com/options/new', planner: 'https://planner.flightsimulator.com/', chartfox: 'https://chartfox.org/', navigraph: 'https://charts.navigraph.com/' };
const CHARTS = { chartfox: i => `https://chartfox.org/${i}`, navigraph: i => `https://charts.navigraph.com/airport/${i}?section=Charts` };
const chartSite = () => { const c = read('settings.json', {}).charts; return Object.hasOwn(CHARTS, c) ? c : 'chartfox'; };
if (process.env.PREFLIGHT_DATA) app.setPath('userData', process.env.PREFLIGHT_DATA);
if (!app.requestSingleInstanceLock()) app.exit(0);
// Sites see plain Chrome. Some sign-in pages reject the extra app name.
app.userAgentFallback = app.userAgentFallback.replace(/ (Electron|Preflight|preflight)\/\S+/g, '');

let win, llm, state = dlg.newState(), busy = false;
const views = {}; let active = 'plan', area = { x: 0, y: 0, width: 0, height: 0 };
const file = n => path.join(app.getPath('userData'), n);
const read = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } };
const write = (n, v) => { fs.writeFileSync(file(n) + '.tmp', JSON.stringify(v, null, 2)); fs.renameSync(file(n) + '.tmp', file(n)); };
const web = u => { try { return ['https:', 'http:'].includes(new URL(u).protocol); } catch { return false; } };
const send = (c, v) => { if (win && !win.isDestroyed()) win.webContents.send(c, v); };
const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'vendor');

function guard(wc) {
  wc.on('will-navigate', (e, u) => { if (!web(u)) e.preventDefault(); });
  // Sign-in pop-ups open as real windows that share the same sign-ins.
  wc.setWindowOpenHandler(({ url }) => web(url) || url === 'about:blank'
    ? { action: 'allow', overrideBrowserWindowOptions: { width: 1000, height: 760, autoHideMenuBar: true, parent: undefined, webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } } } : { action: 'deny' });
  wc.on('did-create-window', w => guard(w.webContents));
}
function view(name) {
  if (views[name]) return views[name];
  const v = views[name] = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const wc = v.webContents; guard(wc);
  const tell = extra => send('nav', { name, url: wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), back: wc.navigationHistory.canGoBack(), forward: wc.navigationHistory.canGoForward(), error: v.failed || null, ...extra });
  wc.on('did-start-navigation', d => { if (d.isMainFrame && !d.isSameDocument) v.failed = null; });
  for (const e of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated']) wc.on(e, () => tell());
  wc.on('did-fail-load', (e, code, desc, url, main) => { if (main && code !== -3) { v.failed = `${desc || 'Load failed'} (${code})`; layout(); tell(); } });
  wc.on('did-navigate', () => layout());
  wc.on('render-process-gone', () => { v.failed = 'The page crashed. Reload to try again.'; layout(); tell(); });
  win.contentView.addChildView(v); v.setVisible(false);
  return v;
}
function layout() { for (const [n, v] of Object.entries(views)) { const on = n === active && !v.failed; v.setVisible(on); if (on) v.setBounds(area); } }
function open(name, url) {
  const v = view(name);
  if (url || !v.webContents.getURL()) v.webContents.loadURL(url || SITES[name]).catch(() => { /* did-fail-load reports it */ });
  active = name; layout(); send('tab', name);
}
function modelDirs() {
  const exe = path.dirname(process.env.PORTABLE_EXECUTABLE_FILE || app.getPath('exe'));
  return [[path.join(resources, 'model'), 0], [path.join(exe, 'model'), 0], [exe, 0], [file('model'), 0], ...(process.platform === 'win32' ? [['C:\\flighbad', 5]] : [])];
}
let fetching = null; // the running model download
function startModel(auto) {
  fetching?.abort(); fetching = null;
  const saved = read('settings.json', {}).model, m = saved && isModel(saved) ? saved : findModel(modelDirs());
  if (m) llm.start(m).catch(e => llm.set('failed', e.message));
  else if (auto && read('settings.json', {}).noDownload) llm.set('missing');
  else fetchModel();
}
/** The key is encrypted by Windows for this user and never sent to the page. */
function readKey() { const k = read('settings.json', {}).key; try { return k ? safeStorage.decryptString(Buffer.from(k, 'base64')) : null; } catch { return null; } }
/** With an online model there is no need to load or download the offline one. */
function startAny(auto) {
  if (!online.on) return startModel(auto);
  fetching?.abort(); fetching = null; llm.stop(); llm.set('online', MODELS[online.model]);
}
async function fetchModel() {
  const job = fetching = new AbortController(), mine = () => fetching === job;
  const tell = pct => { if (mine()) llm.set('downloading', String(pct)); };
  tell(0);
  try {
    const m = await download({ dir: file('model'), signal: job.signal, fetcher: (u, o) => net.fetch(u, o), onProgress: tell });
    if (mine()) { fetching = null; llm.start(m).catch(e => llm.set('failed', e.message)); }
  } catch (e) { if (mine()) { fetching = null; llm.set('missing', e.message); } }
}
const settle = noDownload => write('settings.json', { ...read('settings.json', {}), noDownload });
// Only the app's own page may call these.
const handle = (name, fn) => ipcMain.handle(name, async (e, ...a) => { if (!win || e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame) throw new Error('Not allowed'); return fn(...a); });
function ipc() {
  handle('chat', async text => {
    if (busy) return { reply: "I'm still working on your last message." };
    busy = true; try {
      text = String(text).slice(0, 500); const started = Date.now(), home = read('settings.json', {}).home, quick = dlg.quick(state, text);
      let answer = null, parsed = null, trouble = null;
      if (online.on && !quick) try { answer = await online.ask(text, dlg.context(state, home)); } catch (e) { trouble = problem(e); }
      if (!answer && !quick && !dlg.clear(text)) parsed = await llm.tryParse(text, state.awaiting);
      const kind = dlg.weatherFor(state, text, answer, parsed), o = { home, online: answer, wx: null, noDepth: false };
      try {
        o.wx = await weather.get();
        if (kind === 'snow') { const from = dlg.originFor(state, text, answer, home); o.noDepth = !await weather.addDepth(ap.airports.filter(a => a.scheduled && a.runway >= 5000).sort((a, b) => ap.distance(from, a) - ap.distance(from, b))); }
      } catch { /* the reply says so if the message needed it */ }
      const r = dlg.respond(state, text, parsed, o); state = r.state;
      const { state: _, ...out } = r; if (online.on) online.remember(text, out.reply + (out.choices ? ' Shown: ' + out.choices.map(f => f.to.icao).join(', ') : ''));
      return { ...out, trouble, model: answer ? MODELS[online.model] : parsed ? 'the offline model' : null, ms: Date.now() - started };
    } finally { busy = false; }
  });
  handle('choose', icao => { const r = dlg.choose(state, String(icao), weather.map); if (!r) return null; const { state: s, ...out } = r; state = s; return out; });
  handle('area', r => { const n = v => Math.max(0, Math.round(Number(v) || 0)); area = { x: n(r.x), y: n(r.y), width: n(r.width), height: n(r.height) }; layout(); });
  handle('show', name => { if (name === 'plan' || name === 'hidden') { active = name; layout(); } else if (Object.hasOwn(SITES, name)) open(name); });
  handle('nav', (name, act) => {
    const v = views[name]; if (!v) return; const wc = v.webContents, h = wc.navigationHistory;
    if (act === 'back' && h.canGoBack()) h.goBack(); else if (act === 'forward' && h.canGoForward()) h.goForward();
    else if (act === 'reload') { if (v.failed && !wc.getURL()) wc.loadURL(SITES[name]).catch(() => {}); else wc.reload(); }
    else if (act === 'home') wc.loadURL(SITES[name]).catch(() => {}); else if (act === 'external' && web(wc.getURL())) shell.openExternal(wc.getURL());
  });
  handle('charts', icao => { if (/^[A-Z0-9]{4}$/.test(icao)) open(chartSite(), CHARTS[chartSite()](icao)); });
  handle('generate', () => { if (!state.flight) return { error: 'Plan a flight first.' }; open('simbrief', sb.dispatchUrl(state.flight)); return {}; });
  handle('import', async () => {
    try { const plan = await sb.getPlan(read('settings.json', {}).simbrief, (u, o) => net.fetch(u, o)); const f = state.flight; return { plan, matches: !f || (f.from.icao === plan.from.icao && f.to.icao === plan.to.icao) }; } catch (e) { return { error: e.message }; }
  });
  handle('pdf', u => { try { const x = new URL(u); if (x.protocol === 'https:' && /(^|\.)simbrief\.com$/.test(x.hostname)) open('simbrief', x.href); } catch { /* ignore */ } });
  handle('saved', () => read('flights.json', []));
  handle('keep', plan => { if (!state.flight) return { error: 'There is no flight to keep.' }; const all = read('flights.json', []); all.unshift({ ...state.flight, id: `${Date.now()}`, saved: new Date().toISOString(), plan: plan || null }); write('flights.json', all.slice(0, 200)); state = dlg.newState(); return { flights: read('flights.json', []) }; });
  handle('discard', () => { state = dlg.newState(); });
  handle('load', id => { const f = read('flights.json', []).find(x => x.id === id); if (!f) return null; state = { ...dlg.newState(), flight: { ...f, plan: undefined } }; return f; });
  handle('remove', id => { write('flights.json', read('flights.json', []).filter(x => x.id !== id)); return read('flights.json', []); });
  handle('settings', async v => {
    const s = read('settings.json', {});
    if (v) {
      const a = ap.find(v.home || ''); if (v.home && !a) return { error: `I couldn't find an airport for "${v.home}".` };
      const model = Object.hasOwn(MODELS, v.onlineModel) ? v.onlineModel : 'claude-opus-5-6', typed = String(v.key || '').trim(), had = online.on;
      let key = v.removeKey ? null : typed || readKey();
      if (typed) {
        if (!/^sk-ant-[\w-]{20,}$/.test(typed)) return { error: "That doesn't look like a Claude API key. It starts with sk-ant-." };
        if (!safeStorage.isEncryptionAvailable()) return { error: "This PC can't store the key safely, so it wasn't saved." };
      }
      if (key && (typed || model !== online.model)) {
        const test = new Online({ fetcher, baseURL: API }); test.set(key, model);
        const bad = await test.check(); if (bad) return { error: bad };
      }
      Object.assign(s, { simbrief: String(v.simbrief || '').trim().slice(0, 60), home: a ? a.icao : '', onlineModel: model, charts: Object.hasOwn(CHARTS, v.charts) ? v.charts : 'chartfox' });
      if (typed) s.key = safeStorage.encryptString(typed).toString('base64'); if (v.removeKey) delete s.key;
      write('settings.json', s); if (typed || v.removeKey || model !== online.model) online.set(key, model);
      if (online.on !== had) startAny(true);
    }
    return { simbrief: s.simbrief || '', home: s.home || '', charts: chartSite(), hasKey: !!s.key, onlineModel: s.onlineModel || 'claude-opus-5-6' };
  });
  handle('model', async act => {
    if (online.on) return { state: 'online', detail: MODELS[online.model] };
    if (act === 'pick') {
      const r = await dialog.showOpenDialog(win, { title: 'Choose the model file', filters: [{ name: 'GGUF model', extensions: ['gguf'] }], properties: ['openFile'] });
      if (r.canceled) return { state: llm.state }; if (!isModel(r.filePaths[0])) return { state: llm.state, error: "That file isn't a usable GGUF model." };
      write('settings.json', { ...read('settings.json', {}), model: r.filePaths[0] }); startModel();
    } else if (act === 'retry' || act === 'download') { settle(false); startModel(); }
    else if (act === 'stop' && fetching) { fetching.abort(); fetching = null; settle(true); llm.set('missing'); }
    return { state: llm.state, detail: llm.detail };
  });
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const ses = session.fromPartition(PARTITION);
  const allowed = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
  ses.setPermissionRequestHandler((wc, p, cb) => cb(allowed.has(p))); ses.setPermissionCheckHandler((wc, p) => allowed.has(p));
  session.defaultSession.setPermissionRequestHandler((wc, p, cb) => cb(false));
  llm = new Llm({ server: path.join(resources, 'llama', process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'), pidFile: file('runner.pid'), log: file('model.log'), onStatus: s => send('model', s) });
  ipc();
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 980, minHeight: 640, title: 'Preflight', backgroundColor: '#0f1722', show: false, webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const page = pathToFileURL(path.join(__dirname, '..', 'ui', 'index.html')).href;
  win.webContents.on('will-navigate', (e, u) => { if (u !== page) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.once('ready-to-show', () => win.show()); win.loadURL(page);
  win.webContents.once('did-finish-load', () => { online.set(readKey(), read('settings.json', {}).onlineModel); startAny(true); });
  win.on('closed', () => { win = null; app.quit(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { const f = fetching; fetching = null; f?.abort(); llm?.stop(); });
process.on('exit', () => llm?.stop());
