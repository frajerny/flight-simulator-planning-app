# flight-simulator-planning-app

**Preflight** (working name)
Flight planning companion: chat, offline model, SimBrief, MSFS planner and ChartFox in one Windows app.

- Run from source: `npm install`, put the Windows llama.cpp files in `vendor/llama`, then `npm start`
- Logic tests: `npm test`
- Installer (about 113 MB): `npm run dist` (needs `vendor/win-llama`). The app downloads the model on first start.
- Installer with the model inside (1.4 GB): `npx electron-builder --win --x64 --config build/with-model.json` (also needs `vendor/model`)
- Airport data: `python data/build.py <folder with OurAirports CSVs> data/airports.json`

The runner is llama.cpp b13710 (Windows CPU x64). The model is unsloth/Qwen3.5-2B-GGUF, `Qwen3.5-2B-Q4_K_M.gguf`,
SHA-256 aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223.
