# Preflight

Flight planning companion for Microsoft Flight Simulator, in one Windows app.

- **Chat:** say "I want to fly from Kraków to Bergen", or "a 2 hour flight in an A320, landing close to mountains". A small offline AI reads the request, and suggestions and callsigns come from recorded airline flights.
- **SimBrief:** opens with your flight filled in. Press Generate there, and the finished plan appears on Preflight's map.
- **ChartFox and the MSFS planner:** each has its own tab, using your own sign-in.

## Install
Run `Preflight-Setup-2.0.0.exe`, from [Releases](https://github.com/frajerny/flight-simulator-planning-app/releases) once it is posted there, or built with the steps below. It needs about 1.3 GB, installs for your Windows user only, and adds a Start menu shortcut. Windows may warn about an unknown publisher, because the file isn't signed.

## Build it yourself
You need Windows 10 or 11. The compiler that comes with Windows is enough.

1. Put the files from `llama-b13710-bin-win-cpu-x64.zip` ([llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases)) in `engine\`.
2. Put `Qwen3.5-2B-Q4_K_M.gguf` ([unsloth/Qwen3.5-2B-GGUF](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF)) in `models\`. Its SHA-256 is `aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223`.
3. Build the app into `Preflight\`:
   `powershell -ExecutionPolicy Bypass -File build.ps1`
4. Pack it into one setup file:
   `powershell -ExecutionPolicy Bypass -File build-setup.ps1`

To try the page in a normal browser, run `python serve.py` and open http://localhost:8765.

## What's where
| File | What it does |
|---|---|
| `index.html` | The screens, map and conversation |
| `brain.js` | Airports, aircraft, distances and suggestions |
| `llm.js` | Asks the offline AI, then checks its answer |
| `data.js`, `routes.js` | Airports, coastlines and airline routes, made by `build_data.py` and `build_routes.py` |
| `app\Preflight.cs` | The Windows app |
| `app\Setup.cs` | The installer and uninstaller |

## Data and licences
Airports are from [OurAirports](https://ourairports.com/data/), coastlines from [Natural Earth](https://www.naturalearthdata.com/), and routes from [Virtual Radar Server standing data](https://github.com/vradarserver/standing-data). The route list can include past flights. Third-party licences are listed in `app\LICENSES.txt`.

For flight simulation only. Not affiliated with Navigraph, SimBrief, ChartFox or Microsoft.
