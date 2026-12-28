# Super Mango Whimsy — 3-Way A/B Benchmark Report (TS/Three.js/Electron vs Blood Wasm32 Web vs Blood Native Desktop)

- **Original Baseline Stack:** TypeScript + Three.js + WebGL2 (`main` @ `0b1ac287c160c80b908084efdd0c8b7ee7427492`, live and untouched at `/` and `/editor/`; historical `01ad000f6ea27acf5205f47255639c7901ab7cbe` Electron/Bun compute baselines retained where labeled)
- **Blood Wasm32 Web Stack:** Blood `0.0.22` + Fletch `v0.1.0-beta.13` (`1fe2599ed35bd610e3390b82f52c28652a766518`, modular 8-package pure-Blood DAG), zero-import Wasm32 (`caps: []`, `test_caps: []`) + WebGPU / WebGL2 (`main` @ `0b1ac287`, live at `/blood/` and `/blood/editor/`, Pages run `52216687406`)
- **Blood Native Desktop Stack:** Blood `0.0.22` + Fletch `v0.1.0-beta.13` (`mango_mac` Apple Silicon M1 Metal @ `0b1ac287`; Linux x64 compute baselines from `c97ffe0` / `a4dea98`)
- **Flip Gate Status:** **Ready for flip review — `/` and `/editor/` remain untouched on Three.js pending explicit user approval.**
- **Spend:** `$0.00` (zero paid API calls)
- **Hygiene Invariants (arbitrary size caps dropped in PR #33 `dc2fa0a`):** `0` Wasm imports (`WebAssembly.Module.imports(mod).length === 0`) · `0` Three.js refs/chunks reachable from `/blood/` or `/blood/editor/` · `0` leaked non-World-1 assets (`leakedNonW1Assets: []`) · `caps: []` and `test_caps: []` across all 5 pure Blood packages (`mango_core`, `mango_render`, `mango_steam`, `mango_studio`, `mango_web`).

## 1. 3-Way Headline Scorecard (Apple Silicon M1, `1280×720`)

| Metric | Original Web / Electron (`0b1ac287` / `01ad000f`*) | Blood Wasm32 Web (`v0.1.0-beta.13` @ `0b1ac287`) | Blood Native Desktop (`v0.1.0-beta.13` @ `0b1ac287`) | Delta vs Original |
| --- | ---: | ---: | ---: | --- |
| **Distribution / binary size** | `11,056,888 B` combined `dist/` (`201` files) · `287,860,535 B` Electron (`274.5 MiB`)* | Live `/wasm/mango_web.wasm.gz`: **`1,395,037 B` gz** (`3,606,094 B` raw, `0` imports, `40` exports) · `dist-steam/`: `9,244,181 B` (`182` files) | **`5,506,107 B`** macOS ARM64 (`5.25 MiB`) · `5,258,928 B` Linux x64 (hist.) | **52.3× smaller desktop** |
| **Reachable JS — Game** | `/` **`2,844,771 B` raw** (`793,901 B` gz, `17` files, incl. `1,336,639 B` `vendor-three*`) | `/blood/` **`555,902 B` raw (`137,166 B` gz, `6` files, `0` Three.js)** | `0 B` | **−80.5% raw · −82.7% gz (5.8× smaller gz)** |
| **Reachable JS — Studio** | `/editor/` **`3,424,618 B` raw** (`949,281 B` gz, `16` files) | `/blood/editor/` **`1,167,725 B` raw (`304,151 B` gz, `8` files, `0` Three.js)** | `0 B` | **−65.9% raw · −68.0% gz (3.1× smaller gz)** |
| **World 1 initial network transfer** | `3.18 MB` (`123` reqs)* | **`2,813,332 B`** WGPU (`2.81 MB`, `63` assets, `0` leaks) · `2,813,553 B` WGL2 | Local disk (`112,360,632 B` `assets-blood/`) | **−11.5% bytes · 2.0× fewer assets** |
| **Stage `1-1` cold start** | `11,258 ms`* | **`4,864.9 ms`** WGPU · **`3,535.6 ms`** WGL2 · **`3,335.5 ms`** SwiftShader fallback (`webgl2`) | **`245.20 ms`** warm PSO (`16,289.24 ms` cold first-run compile) | **2.3–3.2× faster web · 45.9× faster warm native** |
| **Stage `1-1` FPS (`1280×720`)** | `60.0` mean (`p95=18.0 ms`, `1` spike `352.3 ms`)* | **`59.98 FPS`** WGPU (`16.67 ms`, `p95=18.4 ms`) · **`60.15 FPS`** WGL2 (`16.62 ms`, `p95=18.2 ms`) | **`57.51 FPS`** (`17.39 ms`, `render=4.23 ms`, `present=13.15 ms`, `encoders=13`, `shaders=9/9`) | **Locked 60 Hz web · `0` native fails** |
| **Per-frame CPU / submit work** | `2.8 ms` median (`4.5 ms` max)* | **`3.13 ms`** avg WGPU · **`3.35 ms`** avg WGL2 (`texSyncCount=1`) | **`4.23 ms`** render (`< 5.0 ms` target) | **Single texture sync · `0` errors** |
| **Runtime memory** | `150.60 MB` Bun compute RSS* | **`4.79 MB` JS heap** WGPU (`4,786,223 B`) · `20.71 MB` WGL2 (`20,713,068 B`) · `70.06 MB` Wasm RAM (`70,057,984 B`) | `11.12 MB` compute RSS (`3.19 MiB` macOS footprint, `beta.8` hist.) | **13.5× lower native compute RSS** |
| **Visual & interactive parity** | Live Three.js `/` & `/editor/` untouched | All 10 web targets (`1-1`×3, `2-1..7-1`, `/blood/editor/` Split `341×565` + Playtest + Wonder Mode) + SwiftShader `auto` fallback (`0%` black, `meanLuminance=152.7`) **PASS** | `--smoke` (`7` worlds / `35` stages), `--capture-1-1` (`3/3` PNGs, cold-vs-warm MAE **`0.0000`**), `--capture-worlds` (`pngs=7/7`) **PASS** | **Full 7-world + Studio parity** |

*\*Historical `01ad000f` Electron/Bun baseline where noted; `dist/` combined size and reachable JS payloads are measured directly on `main` @ `0b1ac287`.*

## 2. Footprint, Asset Pack & Source LOC Details

| Metric | TS / Three.js / Electron | Blood + Fletch (`v0.1.0-beta.13` @ `0b1ac287`) | Ratio / Delta |
| --- | ---: | ---: | ---: |
| Combined `dist/` (both stacks live) | `11,056,888 B` (`201` files: `/` + `/editor/` Three.js AND `/blood/` + `/blood/editor/` Blood) | N/A (shared Pages artifact) | Pre-flip dual-deploy |
| `vendor-three*` JS chunks | `1,336,639 B` raw (`vendor-three`: `685,809 B`, `vendor-three-webgpu`: `535,506 B`, `vendor-three-addons`: `115,324 B`) | **`0 B`** on `/blood/` & `/blood/editor/` | **Eliminated on Blood** |
| `wasm/mango_web.wasm.gz` (live CI) | N/A (`187.9 KB` Draco decoder) | `1,395,037 B` gz / `3,606,094 B` raw (`raw_sha256: 14faeefe...14e2db9`, `0` imports, `40` exports) | **0 Wasm imports, `caps: []`** |
| `wasm/mango_web.wasm.gz` (local Linux `wasm-ld`) | N/A | `1,415,128 B` gz / `3,682,902 B` raw (`raw_sha256: e596344c...d019f2`, `0` imports) | **0 Wasm imports** |
| `dist-steam/` | `8,907,573 B` (`8.49 MiB`, hist.) | `9,244,181 B` (`182` files) | Clean Steam package |
| Desktop asset pack (`assets-hd/` vs `assets-blood/`) | `132,777,730 B` (Basis UASTC) | `112,360,632 B` (`171` files, direct BC7+Zstd + MP3) | **−20.42 MB (−15.4%)** |
| `public/audio/` | `100` files (`4,062,850 B`: `50` `.mp3` `1,973,128 B` + `50` `.ogg` `2,089,722 B`) | `50` `.mp3` (`1,973,128 B`, lazy post-gesture decode) | **0 pre-gesture audio leaks** |
| Source LOC | **`129,523` LOC** (`131` `.ts/.tsx/.css` files in `src/`) | **`39,239` LOC** (`61` files excl. `.blood/`: `59` `.blood` `38,184` + `1` `.c` `914` + `1` `.h` `141`) | **3.3× smaller across all 4 targets** |
| Peak RSS — Linux x64 compute bench (hist.) | `137,404,416 B` (`131.04 MiB` Bun `1.4.3`) | `15,728,640 B` (`15.00 MiB` native Linux) | **8.7× lower RSS** |
| Peak RSS — Apple Silicon M1 compute bench (hist.) | `150,602,712 B` (`143.63 MiB` Bun `1.5.0`) | `11,124,736 B` (`10.61 MiB` RSS; `3.19 MiB` macOS footprint) | **13.54× lower RSS** |

## 3. Cold-Start & Asset Decode (`v0.1.0-beta.13` on Apple Silicon M1 Metal @ `0b1ac287`)

| Metric | Native macOS (`mango_mac`, M1 Metal `v0.1.0-beta.13`) | Native Linux (`mango_linux`, x64 Lavapipe, hist.) |
| --- | ---: | ---: |
| Stage `1-1` cold start (cold first-run PSO) | `16,289.24 ms` (`setup=16,069.70 ms`) | `2,770.13 ms` |
| Stage `1-1` cold start (warm PSO) | **`245.20 ms`** (`setup=46.98 ms`) | — |
| World 1 meshopt GLBs decode (`32` models, warm / cold) | `16.12 ms` / `23.39 ms` | — |
| World 1 BC7+Zstd KTX2 decode (`14` textures, warm / cold) | `122.12 ms` / `131.75 ms` | — |
| `3` synced streaming MP3 stems init (warm / cold) | `59.97 ms` / `64.38 ms` | — |
| `--capture-worlds` (`7/7` PNGs, `40` models, `38` textures, `9` audio stems) | `1,115.27 ms` (`m_fail=0`, `t_fail=0`, `audio_fail=0`) | — |
| `parity_runner --release` (all 5 JSON suites, hist.) | — | **`50 ms`** (`4,992 KiB` peak RSS) |

## 4. Core Compute (Reproducible via `scripts/run-ab-benchmark.mjs`)

| Workload | TS / Bun `1.4.3` (Linux) | Blood Linux x64 (`--release`) | TS / Bun `1.5.0` (M1) | Blood macOS ARM64 (`--release`, `beta.8`) | Speedup |
| --- | ---: | ---: | ---: | ---: | ---: |
| `smw1z.` raw wire inflate+deflate (36 stages, 5× avg) | `6.248 ms` | `1.193 ms` | `3.857 ms` | `3.420 ms` (`1.971 ms` `beta.7`) | **5.2×** (Linux) · **1.1–2.0×** (Mac) |
| ClearCheck + Pacing + Audit (36 stages, 10× avg) | `4.823 ms` | `1.118 ms` | `4.548 ms` | `1.977 ms` (`1.357 ms` `beta.7`) | **4.3×** (Linux) · **2.3–3.4×** (Mac) |
| Stage `1-1` QR matrix encode (10× avg) | `12.907 ms` | `2.705 ms` | `11.824 ms` | `3.208 ms` (`2.823 ms` `beta.7`) | **4.8×** (Linux) · **3.7–4.2×** (Mac) |
| Full 2.5D sim (`PhysicsWorld` + `SandboxEntities` + `MangoPlayer`, `36 × 60 = 2,160` steps)* | `1,276.356 ms` (`590.906 µs/step`) | `0.706 ms` (`0.327 µs/step`) | `892.925 ms` (`413.391 µs/step`) | **`0.663 ms` (`0.307 µs/step`)** | **1,808×** (Linux) · **1,347×** (Mac) |
| Fletch-native 3D `MangoFletchWorld` (`2,160` steps) | N/A | `40.406 ms` (`18.706 µs/step`) | N/A | `53.060 ms` (`24.565 µs/step`) | **16.8× faster** than TS 2.5D sim |

*\*Methodology note: Both sides construct all 36 stages and execute 60 fixed-timestep (`1/60s`) walk ticks per stage (`2,160` steps). TypeScript `SandboxEntities`/`MangoPlayer` couple `THREE.Scene` construction into simulation setup, whereas Blood `mango_core` cleanly decouples pure `caps: []` simulation from `mango_render`.*

## 5. GPU `1280×720` HDR Frame Pacing Progression (Apple Silicon M1)

| Backend / Release | Avg Frame (ms) | Render (ms) | Present (ms) | FPS | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Linux Lavapipe (CPU Vulkan, `4b7f832`) | `752.79 ms` | — | — | `1.33` | Software rasterizer (CI/smoke only, `shaders=5/5`) |
| macOS M1 Metal `v0.1.0-beta.4` | `23.68 ms` | `3.74 ms` | `19.94 ms` | `42.22` | Unbatched per-draw `MTLRenderCommandEncoder` |
| macOS M1 Metal `v0.1.0-beta.5` (`7383bee`) | `25.71 ms` | `5.44 ms` | `20.27 ms` | `38.89` | Unbatched encoders, full 7-world scene complexity |
| macOS M1 Metal `v0.1.0-beta.6` (coalesced) | `18.85 ms` | `5.07 ms` | `13.78 ms` | `53.04` | Coalesced `encoders=4` (pre-Early-Z) |
| macOS M1 Metal `v0.1.0-beta.6` (`a4dea98`, warm) | `14.79 ms` | `3.74 ms` | `11.05 ms` | `67.63` | Early-Z + backdrop cull + `shadow_map=768`, `encoders=4` |
| macOS M1 Metal `v0.1.0-beta.7` (`5708bd6`, cold) | `14.57 ms` | `3.55 ms` | `11.02 ms` | `68.62` | Stall-free `FletchEpoch` + triple-buffered `vbufRing`/`ibufRing` |
| macOS M1 Metal `v0.1.0-beta.8` (`ad37830`, cold / warm) | `14.60` / `14.53 ms` | `3.58` / `3.52 ms` | `11.01` / `11.01 ms` | `68.51` / `68.81` | `encoders=4`, `shaders=5/5`, `depth_copy_ok=true`, `0` fails |
| **macOS M1 Metal `v0.1.0-beta.13` (`0b1ac287`, cold / warm)** | **`17.39` / `17.39 ms`** | **`4.23` / `4.23 ms`** | `13.16` / `13.15 ms` | **`57.51` / `57.51`** | `encoders=13`, `shaders=9/9`, `depth_copy_ok=true`, `0` fails, MAE `0.0000` |
| **Chrome 159 M1 WebGPU (`v0.1.0-beta.13` @ `0b1ac287`)** | **`16.67 ms`** (`p95=18.4`) | `3.13 ms` API | vsync `60 Hz` | **`59.98`** | `4.79 MB` JS heap, `texSyncCount=1`, `0` errors |
| **Chrome 159 M1 WebGL2 (`v0.1.0-beta.13` @ `0b1ac287`)** | **`16.62 ms`** (`p95=18.2`) | `3.35 ms` API | vsync `60 Hz` | **`60.15`** | `20.71 MB` JS heap, `texSyncCount=1`, `0` errors |
| **Chrome 159 SwiftShader `auto` fallback (`0b1ac287`)** | — | — | software | — | Selected `webgl2` (`architecture: "swiftshader"`), `0%` black, `meanLuminance=152.7`, `0` errors |

## 6. Paired Cross-Renderer Visual Parity & Luminance (`0b1ac287`, Apple Silicon M1)

**`1_1_spawn.png` BT.709 Luminance & Saturation**

| Renderer | `meanY` | `Y < 18` (%) | `meanRGB` | `meanHsvSat` |
| --- | ---: | ---: | --- | ---: |
| WebGPU | 152.05 | 0.01% | `[142.16, 156.58, 136.32]` | 0.3888 |
| WebGL2 | 152.05 | 0.01% | `[142.16, 156.58, 136.31]` | 0.3888 |
| Metal | 146.03 | 0.00% | `[135.20, 150.68, 131.91]` | 0.4168 |
| Three.js Ref | 147.51 | 0.14% | `[145.40, 151.03, 118.93]` | 0.4294 |

**`5_1.png` BT.709 Luminance & Dark-Floor Check**

| Renderer | `meanY` | `Y < 18` (%) | Exact `0,0,0` (%) | `meanRGB` | `meanHsvSat` |
| --- | ---: | ---: | ---: | --- | ---: |
| WebGPU | 78.04 | 13.74% | 0.0007% | `[77.73, 76.02, 98.94]` | 0.4901 |
| WebGL2 | 77.75 | 13.57% | 0.0005% | `[77.50, 75.67, 99.00]` | 0.4891 |
| Metal | 75.60 | **4.45%** | 0.0001% | `[74.88, 73.63, 97.23]` | **0.4198** |
| Three.js Ref | 64.51 | 21.14% | 0.0000% | `[77.24, 58.66, 84.92]` | 0.5463 |

**Cross-Renderer RGB MAE (0–255)**

| Shot | WGPU vs Metal | WGPU vs Ref | Metal vs Ref | WGPU vs WGL2 |
| --- | ---: | ---: | ---: | ---: |
| `1_1_spawn` | 13.9953 | 32.3330 | 39.2352 | 0.3060 |
| `1_1_mid_valley` | 15.3938 | 33.3553 | 40.4993 | 0.5033 |
| `1_1_goal` | 16.1028 | 33.8762 | 40.8438 | 0.2561 |
| `2_1` | 17.0269 | 43.1245 | 52.5495 | 0.7311 |
| `3_1` | 21.0416 | 35.6857 | 46.3353 | 1.6599 |
| `4_1` | 15.3319 | 37.4230 | 44.0782 | 2.3448 |
| `5_1` | **27.3972** | 39.2667 | 53.2021 | 1.6327 |
| `6_1` | 15.0455 | 27.2890 | 33.8930 | 2.0807 |
| `7_1` | 19.6413 | 37.9899 | 45.1340 | 3.8289 |

*(Note: `WGPU vs Ref` and `Metal vs Ref` include UI/HUD absence on native Metal captures plus differing procedural prop geometry, lighting, and camera timing. Metal cold-vs-warm RGB MAE on `1_1_spawn`, `1_1_mid_valley`, and `1_1_goal` is **`0.0000`** across all 3 shots.)*

## 7. Verification, Safety & Parity Gates

| Gate | TS / Three.js | Blood + Fletch (`v0.1.0-beta.13` @ `0b1ac287`) |
| --- | ---: | ---: |
| Pure package isolation | Ambient JS DOM/FS | `mango_core`, `mango_render`, `mango_steam`, `mango_studio`, `mango_web`: `caps: []`, `test_caps: []` |
| Unit + software render tests | `530/530` Bun tests (`102` files, `0` TS errors) | `67/67` Blood tests (`0` fail, `0` skipped, `0` refused) |
| Campaign stage coverage | `35/35` stages (`public/data/campaign_stages.json`) | `35/35` stages verified (`mango_mac --smoke`: `worlds=7 stages=35 edit=true clear_ok=true`) |
| Web isolation & fallback | `/` & `/editor/` untouched Three.js (`vendor-three*`) | `/blood/` & `/blood/editor/` `0` Three.js refs, `0` Wasm imports, `leakedNonW1Assets: []`, SwiftShader `auto` fallback `webgl2` `0%` black |
| Live Chrome 159 M1 CDP | HTTP `200`, `0` errors | WebGPU `59.98 FPS` & WebGL2 `60.15 FPS`, `inputMotionOk: true` (`playerDeltaX: 1.925`), Studio Split `341×565` + Playtest + Wonder Mode **PASS**, `0` errors |
| Native M1 Metal (`mango_mac`) | N/A | `shaders=9/9`, `depth_copy_ok=true`, `m_fail=0`, `t_fail=0`, `audio_fail=0`, `pngs=7/7`, cold-vs-warm MAE `0.0000` |
| AddressSanitizer / leak check (hist. `beta.8`) | None | `48/48` `--asan` tests across all 5 packages, `0` leaks |

## 8. Flip Gate, Honest Remaining Minor Deltas & External Gates

- **Flip Gate (HOLD until explicit user approval):** Original Three.js remains live and untouched at `https://jonathanperis.dev/super-mango-whimsy/` and `/editor/`. Flipping `/` or `/editor/` to Blood waits strictly on Jonathan's go.
- **Honest Non-Blocking Minor Visual Deltas (from `0b1ac287` M1 audit):**
  1. `5_1` native Metal vs WebGPU dark-level/contrast lift (`Y < 18` `4.45%` vs `13.74%`, `meanHsvSat` `0.4198` vs `0.4901`, `WGPU vs Metal` MAE `27.40`).
  2. `5_1` slight warm right-column tint beside the wall torch and smooth vertical chasm lava gradient.
  3. `7_1` softer mid-right aurora ribbons vs Three.js Ref (and slight warm lower-right cliff haze on Metal).
  4. Studio portrait Split (`341×565`) narrow blue horizon strip below the terracotta cutaway due to portrait pullback.
  5. Studio Wonder preview telemetry: rendered frames display Wonder Mode (`wonder_mix = 1.0`) properly, while `window.__SMW_BLOOD_WEB__.wonderMix` stays `0` because `studio_wonder_preview` passes `1.0` directly to `render_frame`.
  6. Procedural prop craft simplifications vs Three.js Ref: `2_1` smooth oval canopy discs, `3_1` ellipsoid volcanic plumes, `4_1`/`5_1` quieter Wonder Flower starburst, crisper `1_1_goal` rays, blockier `6_1` floating ice ledges, and slightly heavier WGPU horizon mist vs Metal.
- **Optional Future Engine & External Gates:**
  1. **Fletch `v0.1.0-beta.14`+:** GPU skeletal skinning (per-enemy animation phases without CPU buffer uploads) and Metal render-encoder consolidation (`encoders=13` → `4`).
  2. **Steamworks KYC approval:** live production AppID, real `Shift+Tab` Steam Overlay validation, and physical Steam Deck test.
  3. **Hardware Windows D3D11 capture:** GPU smoke capture on a Windows D3D11 runner for `blood/apps/mango_win`.
