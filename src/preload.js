'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const calls = ['chat', 'choose', 'area', 'show', 'nav', 'charts', 'generate', 'import', 'pdf', 'saved', 'keep', 'discard', 'load', 'remove', 'settings', 'model'];
contextBridge.exposeInMainWorld('preflight', { ...Object.fromEntries(calls.map(c => [c, (...a) => ipcRenderer.invoke(c, ...a)])),
  on: (c, f) => { if (['nav', 'tab', 'model'].includes(c)) ipcRenderer.on(c, (e, v) => f(v)); } });
