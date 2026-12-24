# Super Mango Whimsy Studio — Steam Edition Architecture & Roadmap

This document locks the product positioning, desktop packaging architecture, size budgets, compliance rails, and phased execution plan for shipping **Super Mango Whimsy Studio** on Steam.

## Locked Decisions

- **Product Positioning — Editor-First Maker (`Super Mango Whimsy Studio`):**
  - Steam build launches directly into **Level Studio** (`/editor/`), positioning the product as a tactile 2.5D clay diorama platformer **maker & Steam Workshop tool** rather than a traditional campaign-only platformer.
  - Integrated instant Playtest, full-screen Play Mode, and an in-app Steam Workshop browser live inside the same desktop shell.
- **Runtime Wrapper — Stripped Electron + `steamworks.js`:**
  - Expected Steam download: **`~75–90 MB`** (app payload **`~7.5 MB` uncompressed / `~5.8 MB` depot compressed**; Chromium ANGLE WebGL2 runtime accounts for the rest).
  - Guarantees identical WebGL2 / `EffectComposer` / GTAO rendering across Windows, Linux/SteamOS, and Steam Deck, unlike Tauri v2 where Windows WebView2 breaks under Proton and Linux WebKitGTK carries recurring WebGL2 / DMABUF regressions.
  - Native Steamworks features via `steamworks.js`: `electronEnableSteamOverlay()` (`Shift+Tab`), Steam Cloud (`ISteamRemoteStorage`), Steam Workshop (`ISteamUGC`), Achievements, Rich Presence, and `ISteamUtils::ShowGamepadTextInput`.
- **Built-In Template Library — 35 Progressively Harder Reference Stages (7 Worlds × 5 Phases):**
  - Expands from the current 11 showcase stages (`1-1..1-5` + `2-1..7-1`) to **5 phases per world across all 7 worlds (35 templates)**, escalating progressively both **within each world (`X-1..X-5`)** and **across Worlds (`1..7`)**.
  - Authored, Studio-dogfooded, physics-validated, and decoupled from the initial Editor + Workshop desktop ship (Phase 4) so Studio can ship lean first without delaying desktop tooling.
- **Web Build Parity:**
  - GitHub Pages Web build (`dist/`) remains untouched in behavior, URLs, PWA offline caching, `/about/` page, and budgets. All desktop/Steam differences sit behind `src/platform/bridge.ts` and `vite build --mode steam`.

## Payload, Performance & Compliance Budgets

| Target | Hard Budget | Notes |
| --- | --- | --- |
| Steam app payload (`dist-steam/`) | `< 8.0 MB` uncompressed (`~7.5 MB` target; hard build fail at `8.5 MB`) | Drops all 50 `.mp3` fallbacks (Chromium plays Opus `.ogg`), `/about/`, `404.html`, `sw.js`, `manifest.webmanifest`, `robots.txt`, `.nojekyll`, `ui/og_card.jpg`, and GA4 |
| Web build (`dist/`) | `< 12.0 MB` total; World 1 initial net `< 4.0 MB` | Unchanged; zero extra JS chunks (`src/platform/` folds into `engine-core`) |
| Shader programs | `0` new `WebGLPrograms` | Atmosphere & material overrides drive uniforms only |
| External payment/donation links | `0` inside Steam builds | `/about/` (Pix / Buy Me a Coffee) excluded from `dist-steam/` and gated via `shouldShowExternalLinks()` |
| Platform dependencies | `three` only in renderer | Electron + `steamworks.js` isolated strictly inside `desktop/` (Phase 1+) |

## Upfront Costs & Distribution Targets

- **Steam Direct:** `$100 USD` one-time per AppID (recoupable after `$1,000` adjusted gross revenue).
- **Primary Targets:** **Windows + Linux/SteamOS (Steam Deck)** first (`$0` mandatory code-signing cost on Steam).
- **Deferred:** macOS notarization (`$99/yr` Apple Developer Program) deferred until post-launch demand justifies it.

## Phased Execution Roadmap

### Phase 0 — `PlatformBridge`, Unified Storage & Lean `--mode steam` Build *(current milestone)*
- Add `src/platform/bridge.ts` defining the runtime-agnostic `PlatformBridge` and `window.__SMW_DESKTOP__` preload contract (web `localStorage` adapter vs synchronous in-memory mirrored desktop adapter + Steamworks stubs).
- Route all persistence in `src/core/storage.ts`, `src/level/codec.ts`, and `src/editor/chrome.ts` through `PlatformBridge`.
- Gate external `/about/` links (`shouldShowExternalLinks()`) in `src/ui/hud.ts` and `src/editor/chrome.ts`, and gate Service Worker registration (`shouldRegisterServiceWorker()`) in `src/editor/main.ts`.
- Add `npm`/`bun` script `build:steam` (`vite build --mode steam`) emitting pruned `dist-steam/` (`< 8.0 MB`) with `window.__SMW_STEAM_MODE__ = true`.
- Verify unit tests (`tests/steamPlatform.test.ts`), `dist-steam/` headless Chromium smoke check, Web `verify-e2e.mjs`, and live GitHub Pages deployment.

### Phase 1 — Stripped Electron + `steamworks.js` Desktop Shell
- Scaffold `desktop/` with minimal Electron main + preload scripts exposing `window.__SMW_DESKTOP__`.
- Boot directly into **Studio** (`editor/index.html`) inside a single frameless-friendly window; unify Studio ↔ full-screen Play Mode with one shared `WebGLRenderer` and zero reload.
- Call `electronEnableSteamOverlay()` before creating `BrowserWindow`; unpack `.node` + `steam_api64.dll` / `libsteam_api.so` via `asarUnpack`.
- Replace browser `localStorage` limits with native `.smwlevel` / `.smwpack` project files synced through **Steam Cloud (`ISteamRemoteStorage`)**, keeping `smw1z.` / `smwp1z.` codes 100% compatible.
- Strip unused Chromium locale `.pak` files (ship `en-US`, `pt-BR`, and target store locales only).
- Dev AppID: Spacewar (`480`) via `steam_appid.txt` until production AppID is assigned.

### Phase 2 — Steam Workshop (`ISteamUGC`) End-to-End
- **1-Click Publish from Studio:** Require `creatorVerified` clear-check pass, auto-capture 16:9 3D diorama cover via `viewport3d.ts`, attach biome/difficulty/clear-condition tags, and upload via `ISteamUGC`.
- **In-App Workshop Browser:** Browse Trending, Top Rated, New, and Subscribed single stages or course packs; cache offline; instant play, rate/favorite, and remix with creator attribution preserved.

### Phase 3 — Editor Power Pass (High Depth per KB)
- **Clear Conditions & Triggers Lite:** `Key + Locked Goal/Door`, `P-Switch / Timed Coin-Block toggle`, and selectable Clear Conditions (*Reach Goal*, *All Wonder Coins*, *No-Damage*, *Speedrun Par*, *Clear All Enemies*).
- **Custom Atmosphere & Material Mixing:** Per-terrace surface material painting plus sky/fog/sun-angle/strata uniform overrides (`0` new `WebGLPrograms`).
- **20-Stage Course Pack Builder:** Lift `MAX_PACK_STAGES` from `5` to `20` with visual world-order strip, custom title card, and shared lives/score rules — publishable as one Workshop Campaign.
- **Playtest Death Heatmap & Best-Clear Ghost:** Render failure clusters and recorded `GhostPoint[]` clear paths directly on the 2D blueprint.
- **Steam Deck / Gamepad Studio Controls:** D-pad/stick cursor snap, radial tool wheel, and `ISteamUtils::ShowGamepadTextInput` for stage naming.

### Phase 4 — Decoupled Template Library Expansion (35 Stages: 7 Worlds × 5 Phases)
- Author, Studio-dogfood, physics-validate, and visually verify Phases `X-2..X-5` across Worlds 2–7 (24 new phases -> **35 total** progressively harder reference stages):
  - Within each world: `X-1` Intro → `X-2` Twist → `X-3` Precision/Hazards → `X-4` Combination/Whimsy → `X-5` Grand Gauntlet.
  - Across worlds: escalating difficulty floor and mechanical vocabulary from World 1 (*Sunpetal Meadow*) through World 7 (*Starlight Dreamspire*).
- Ship one world at a time so every phase passes `EditorStore` validation, `validateAndResolveWorldVolumes`, and visual diorama review.

### Phase 5 — SteamPipe CI, Achievements & Store Launch
- Automated GitHub Actions build + `steamcmd` VDF upload (`beta` → `default`) for Windows x64 and Linux x64 / SteamOS.
- 18+ Player & Creator Achievements + Rich Presence strings (e.g., `"Building in Starlight Dreamspire"`, `"Playtesting 7-1"`).
- Real Steam Deck hardware verification (controller glyphs, overlay, sleep/resume, offline Workshop playback).
- Steam Store capsules/trailer captured directly from live 3D diorama renders; Coming Soon page live ≥ 14 days prior to launch.
