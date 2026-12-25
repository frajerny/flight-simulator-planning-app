'use strict';
// Keeps the installer under GitHub's 100 MiB file limit. The first two only serve WebGPU, which the app doesn't use.
// The others are a software graphics fallback; on Windows, Chromium falls back to the system's own (WARP).
const fs = require('node:fs'), path = require('node:path');
exports.default = async ctx => { for (const f of ['dxcompiler.dll', 'dxil.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll']) fs.rmSync(path.join(ctx.appOutDir, f), { force: true }); };
