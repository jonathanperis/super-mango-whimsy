# Super Mango Whimsy — v1.0.0 (Pure Blood + Fletch Edition)

[![Deploy to GitHub Pages](https://github.com/jonathanperis/super-mango-whimsy/actions/workflows/deploy.yml/badge.svg)](https://github.com/jonathanperis/super-mango-whimsy/actions/workflows/deploy.yml)
[![Build & Release Native Blood Editions](https://github.com/jonathanperis/super-mango-whimsy/actions/workflows/steam-build.yml/badge.svg)](https://github.com/jonathanperis/super-mango-whimsy/actions/workflows/steam-build.yml)

A handcrafted Pixar/storybook-inspired **3D miniature clay diorama platformer** across **7 worlds and 35 stages**, powered end-to-end by **Blood (`v0.0.22`) + Fletch (`v0.1.0-beta.21`)** — shipping as a **zero-import Wasm32 WebGPU / WebGL2** browser app and **native desktop binaries** (macOS Metal, Linux Vulkan, Windows D3D12).

**[Play Live at jonathanperis.dev/super-mango-whimsy](https://jonathanperis.dev/super-mango-whimsy/)** · **[Open Level Studio](https://jonathanperis.dev/super-mango-whimsy/editor/)** · **[Field Guide & About](https://jonathanperis.dev/super-mango-whimsy/about/)**

> Legacy snapshot: the pre-cutover Three.js & Electron codebase is preserved at annotated tag `legacy-threejs-final`.

---

## 7 Canonical Worlds (`35` Stages)

| World | Biome | Stages | Theme & Signature Mechanics |
| --- | --- | --- | --- |
| **1** | **Sunpetal Meadow** | `1-1` → `1-5` | Terracotta clay cliffs, rainbow waterfalls, Whimsy Buds, suspension bridges, aurora bloom finale |
| **2** | **Canopy Glade** | `2-1` → `2-5` | Sculpted redwood trunks, hexagonal clay leaf decks, vines, bouncepads & canopy clearings |
| **3** | **Magma Basalt Depths** | `3-1` → `3-5` | Basalt columns, glowing lava chasms, flame eruptions, moving rafts & thermal updrafts |
| **4** | **Cloudspire Skyway** | `4-1` → `4-5` | Limestone spires, rounded cloud-turf decks, aerial rails, birds & golden-hour cloud seas |
| **5** | **Obsidian Keep** | `5-1` → `5-5` | Moonlit fortress walls, swinging axe pendulums, saws, Keys & P-Switch contraptions |
| **6** | **Frostbite Glacier** | `6-1` → `6-5` | Sculpted alpine snow caps, ice cliffs, slick momentum lines & glacier vistas |
| **7** | **Starlight Whimsy** | `7-1` → `7-5` | Twilight dreamscape, warm-gold crescent moon pendulums, star-studded terraces & grand finale |

Jump straight into any stage with `?stage=1-1` through `?stage=7-5` or switch live inside the HUD drawer.

---

## Architecture

- **Pure Blood + Fletch Engine (`blood/`):**
  - `pkg/mango_core`: canonical world/stage loader, 2.5D swept AABB physics, interaction field, local lights, cloud/Steam merge logic, QR & share-card math.
  - `pkg/mango_render`: shared PBR/clay diorama renderer across WebGPU, WebGL2, Metal, Vulkan, and D3D12 — single shadow pass, fused opaque TBDR/SSAO/DoF/atmosphere/OutputGrade pipeline, 3-mip bloom, FXAA 3.11 + CAS, dynamic resolution scaling (DRS), procedural foliage & biome kits, skeletal Mango animation.
  - `pkg/mango_studio_core` & `pkg/mango_studio`: level studio document model, pack composer, prefabs, 3D gizmos, HUD & modals.
  - `pkg/mango_steam`: flat C23 Steamworks FFI bridge tested under ASan.
  - `apps/mango_web`: Wasm32 `cdylib` target compiled with ThinLTO + Binaryen `wasm-opt -Oz` (`0` Wasm imports, `43` exports, gzipped).
  - `apps/mango_{mac,linux,win}`: native desktop applications (Metal / Vulkan / D3D12).
- **Thin TypeScript Web Shell (`src/`):**
  - `src/web-blood/`: Wasm32 loader, Fletch WebGPU/WebGL2 bridge, prewarmed Web Audio adaptive stem engine (`.mp3` universal), mobile DRS governor, Studio shell & 3D gizmo overlay, GPU telemetry overlay (`F3`).
  - `src/editor/`: 2D Blueprint Canvas, inspector, composer, modals, QR/share card, course pack runner, and creator lock tooling.
  - `src/level/` & `src/physics/`: shared campaign metadata, share-code codecs (`smw1` / `smw1z` / `smwp1z`), clear conditions, and Studio validator.
  - `src/about/`: standalone zero-WebGL Canvas2D living diorama field guide (`/about/`).
- **Assets (`public/` & offline pipelines `scripts/`):**
  - 48 meshopt-friendly GLBs (zero Draco decoder shipped), seamless WebP PBR maps, 50 LUFS-mastered `.mp3` stems/SFX (Lyria 3 + Gemini TTS + DSP, zero `.ogg` shipped), and offline Blender / PBR / KTX2 baking scripts.

---

## Verified v1.0.0 Highlights (Apple Silicon M1 & CI)

| Metric | Verified Result |
| --- | --- |
| **Wasm32 Binary** | `~1.53 MB` gzipped (`~3.85 MB` raw), **`0` imports**, **`43` exports** |
| **All-35-Stage WebGPU Sweep** | **`35/35` stages + `4/4` portraits**, `0` console/page/network errors |
| **60 FPS Hardware Targets (M1)** | **`60.0 FPS @ drs=1.00`** across WebGPU Retina, WebGL2 Retina, Mobile WebGL2, and Studio WebGPU |
| **Wonder `600f` Frame Pacing** | **`60.02 FPS`**, `f=0` **`16.5 ms`** (audio prewarmed pre-gesture, zero first-keydown hitch) |
| **Pipeline / Asset Hygiene** | **`dPipelines=0`**, **`dShaders=0`**, **`0` leaked non-W1 assets**, **`0` Three.js dependencies** |
| **Metal vs WebGPU Parity** | **`7/7` worlds `|ΔmeanY| <= 0.58`** (BT.709 HUD-free) |
| **Native Blood Tests** | **`202/202` unit tests**, **`3/3` ASan Steam FFI tests**, **`0` checked** on proved hot paths |

---

## Controls

| Action | Keyboard | Gamepad (w/ Rumble) | Mobile Touch |
| --- | --- | --- | --- |
| Move / Climb | `Arrows` / `WASD` | Left Stick / D-Pad | Virtual Thumb-Pad |
| Jump / Stomp / Spring Boost | `Space` / `Z` / `K` | `A` / `B` | `JUMP` |
| Sprint / Mid-Air Twirl | `Shift` / `X` / `J` | `X` / `RB` / `RT` | Outer Thumb-Pad / `RUN` |
| Crouch / Drop-Through / Roll / Backflip | `Down` (+ Move / `Jump`) | `Down` (+ Stick / `A`) | `▼` (+ Move / `JUMP`) |
| Fast-Fall / Ground Pound | `Down` / `Down + Run` (air) | `Down` / `Down + X` (air) | `▼` / `▼ + RUN` (air) |
| Pause / Settings / Perf | `Esc` / `P` / `F3` | `Start` | Top-right menu |
| Mute / Restart | `M` / `R` | — | Toggle in Settings / Pause |

---

## Quickstart (Bun + Blood)

Prerequisites: **Bun `>= 1.4`**, **Blood `v0.0.22`**, **`clang`/`lld`**, and **Binaryen `wasm-opt`** (for `build:wasm`).

```bash
bun install
(cd blood && blood pkg fetch)
bun run build
bun run preview
```

### Common Scripts

| Command | Description |
| --- | --- |
| `bun run dev` | Start Vite dev server on port `5173` |
| `bun run build:wasm` | Export `campaign_stages.json.gz` and build `public/wasm/mango_web.wasm.gz` |
| `bun run build` | Build Wasm32 + production web bundle into `dist/` (< 12 MB budget) |
| `bun run typecheck` | Run TypeScript checks across `tsconfig.json` and `tsconfig.test.json` |
| `bun test` | Run native Bun unit tests |
| `bun run test:e2e` | Run headless Chrome smoke gate (`/`, `/editor/`, `/about/`) |
| `bun run test:stages` | Run all-35-stage WebGPU verifier against `dist/` |
| `bun run blood:verify` | Run Blood `check`, `lint`, `test`, ASan Steam FFI tests, and `--prove` checks |
| `bun run blood:bake:hd` | Bake KTX2 desktop textures and meshopt GLBs into gitignored `desktop/assets-hd/` |
| `bun run blood:bake:assets` | Bake runtime pack into gitignored `desktop/assets-blood/` |
| `bun run audio` | Regenerate LUFS-mastered `.mp3` cues via Python/FFmpeg |
| `bun run models:world` / `models:chars` | Rebuild GLBs via Blender 5.3 |

---

## Project Structure

```text
.github/workflows/
  deploy.yml              # Typecheck, Bun + Blood gates, Wasm32 build, CI smoke, GitHub Pages deploy
  steam-build.yml         # Native Blood macOS/Linux/Windows builds, GitHub Release assets, optional SteamPipe
  codeql.yml              # CodeQL (actions, javascript-typescript)
blood/
  workspace.blood         # Blood v0.0.22 workspace manifest
  package.lock            # Pinned Fletch v0.1.0-beta.21 lockfile
  pkg/                    # mango_core, mango_render, mango_runtime, mango_studio_core, mango_studio, mango_steam, mango_legacy_2d
  apps/                   # mango_web (Wasm32), mango_mac (Metal), mango_linux (Vulkan), mango_win (D3D12)
  tools/parity_runner/    # Native fixture parity verifier
index.html                # Root game route (/)
editor/index.html         # Level Studio route (/editor/)
about/index.html          # Field guide & Canvas2D hero route (/about/)
src/
  web-blood/              # Wasm32 runtime shell, Web Audio, Studio shell, 3D gizmos, DRS, GPU profiler, Fletch JS bridges
  editor/                 # 2D Blueprint Canvas, inspector, composer, modals, QR/share cards, viewportTypes
  level/ & physics/       # Campaign data, codecs, clear conditions, Studio validator
  platform/ & themes/     # Runtime bridge, achievements/progress, biome registry
  ui/                     # Shared HUD, CSS, theme-color sync
  about/                  # Pure Canvas2D diorama showcase
desktop/
  steam/                  # SteamPipe VDFs, store kit, capsules
  assets-hd/README.md     # Local KTX2/meshopt pack docs (generated packs are gitignored)
public/
  audio/                  # 50 LUFS-mastered .mp3 stems & SFX
  models/ & textures/     # GLBs & seamless WebP PBR maps
  ui/, fonts/, sw.js      # Icons, Fredoka font, build-stamped offline PWA Service Worker, 404.html
scripts/                  # Wasm build, stage export, CI smoke, 35-stage CDP verifier, Blender/PBR/KTX2/audio pipelines
tests/                    # Bun unit & parity suites (zero Three.js dependencies)
```

---

## License

Project source code and creative assets: All Rights Reserved (source-available for viewing and reference only) — see [LICENSE](LICENSE). Third-party components and provenance notes: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
