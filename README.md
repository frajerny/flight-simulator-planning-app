# flight-simulator-planning-app

**Preflight** (working name)
Flight planning companion: chat, live weather, offline or online model, SimBrief, MSFS planner, ChartFox and Navigraph Charts in one Windows app.

- Run from source: `npm install`, put the Windows llama.cpp files in `vendor/llama`, then `npm start`
- Logic tests: `npm test`. With the real offline model: `node test/model.js` (about 5 minutes)
- Installer (about 105 MB): `npm run dist` (needs `vendor/win-llama`). The app downloads the model on first start.
- Installer with the model inside (1.4 GB): `npx electron-builder --win --x64 --config build/with-model.json` (also needs `vendor/model`)
- Airport data: `python data/build.py <folder with OurAirports CSVs> data/airports.json`

The runner is llama.cpp b13710 (Windows CPU x64). The model is unsloth/Qwen3.5-2B-GGUF, `Qwen3.5-2B-Q4_K_M.gguf`,
SHA-256 aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223.

## Weather and the online model
Requests such as "somewhere with snow right now" use live airport reports from aviationweather.gov and snow depth from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0, free for non-commercial use). Neither needs a key.

The online model is optional. Put your own Claude API key in Settings to use Claude instead of the offline model. The key is stored encrypted for your Windows user, and never belongs in this repository. `npm run bundle` builds `src/sdk.js` from the Anthropic SDK; the start, test and dist scripts run it for you.

## Download
The Windows installer is on the [`installer` branch](https://github.com/frajerny/flight-simulator-planning-app/tree/installer). It must stay under GitHub's 100 MiB file limit, so `build/trim.js` and the `filter` in `package.json` leave out parts the app doesn't need.
