# Super Mango Whimsy — 3-Way A/B Benchmark Report (TS/Three.js/Electron vs Blood Wasm32 Web vs Blood Native Desktop)

- **Original Baseline Stack:** TypeScript + Three.js + WebGL2 + Electron (`main` @ `01ad000f6ea27acf5205f47255639c7901ab7cbe`)
- **Blood Wasm32 Web Stack:** Blood `0.0.22` + Fletch `v0.1.0-beta.8` (`35e8199c888cb9e49df6a784a68763e195cea5f5`), zero-import Wasm32 (`caps: []`) + WebGPU / WebGL2 (`feat/blood-m7b-web-cutover` @ `1d96a74`)
- **Blood Native Desktop Stack:** Blood `0.0.22` + Fletch `v0.1.0-beta.8` (`ad37830` M1 Metal) · Linux x64 compute baselines (`c97ffe0` / `a4dea98`)
- **Spend:** `$0.00` (zero paid API calls)
- **Live Web Budget Result:** `dist/` = **`9,243,019 B` (`9.24 MB`, `< 12.0 MB`, `2.76 MB` headroom)** · `dist-steam/` = **`9,244,320 B` (`9.24 MB`, `< 12.0 MB`)** · `0` `vendor-three*`, `0` `draco`, `0` `.ogg`

## 1. 3-Way Headline Scorecard (Apple Silicon M1, `1280×720`)

| Metric | Original Web / Electron (`main` @ `01ad000f`) | Blood Wasm32 Web (`v0.1.0-beta.8` @ `1d96a74`) | Blood Native Desktop (`v0.1.0-beta.8` @ `ad37830`) | Improvement vs Original |
| --- | ---: | ---: | ---: | --- |
| **Distribution / binary size** | `11,358,067 B` web (`244` files) · `287,860,535 B` Electron (`274.5 MiB`) | **`9,243,019 B`** web (`181` files, **`-63` files**) · `mango_web.wasm` `3,143,510 B` (`1,214,026 B` gz, **`0` imports**) | **`4,711,850 B`** macOS (`4.49 MiB`) · `5,258,928 B` Linux (`5.02 MiB`) | **−18.6% web** · **61.1× smaller desktop** |
| **JavaScript payload (`dist/**/*.js`)** | `3,660,759 B` raw (`1,020,084 B` gz, `20` files) | **`266,878 B` raw (`74,458 B` gz, `7` files)** | `0 B` | **−92.7% (13.7× smaller JS)** |
| **Vite bundle build time** | `2,440 ms` | **`306 ms`** (`~10s` incl. full Wasm32 ThinLTO) | N/A (`15.5s` Mach-O release) | **8.0× faster Vite** |
| **World 1 initial network transfer** | `3.18 MB` (`123` requests) | **`2.53 MB` (`58` requests, `0` leaked non-W1 assets)** | Local disk (`112.36 MB` `assets-blood/` pack) | **−20.5% bytes · 2.1× fewer reqs** |
| **Stage `1-1` cold start** | `11,258 ms` | **`2,205.3 ms`** WebGPU · **`2,283.1 ms`** WebGL2 | **`184.53 ms`** warm PSO (`205.33 ms` cold) | **5.1× faster web · 61.0× faster native** |
| **Stage `1-1` FPS (`1280×720`)** | `60.0` mean (`16.65 ms`, `p95=18.0 ms`, `1` spike `352.3 ms`) | **`60.04 FPS`** WebGPU (`16.66 ms`, `p95=18.1 ms`) · **`60.03 FPS`** WebGL2 (`16.66 ms`, `p95=17.8 ms`) | **`68.81 FPS`** warm (`14.53 ms`, `encoders=4`) · `68.51 FPS` cold | **Locked 60 Hz web · +14.7% uncapped native** |
| **Per-frame CPU / submit work** | `2.8 ms` median (`4.5 ms` max, `133` draw calls) | `4.28 ms` avg WebGPU · `4.32 ms` avg WebGL2 (`texSyncCount=1`, `0 B/f` steady-state) | `3.52 ms` render (`11.01 ms` GPU present) | **0 steady-state texture re-uploads** |
| **Runtime memory** | `150.60 MB` Bun compute RSS (JS heap N/R in `verify-e2e.mjs`) | **`3.48 MB` JS heap** (WebGPU) · `22.30 MB` JS heap (WebGL2) · `65.1 MB` Wasm RAM | **`11.12 MB` RSS** (`3.19 MiB` macOS footprint) | **13.5× lower native RSS** |
| **Visual parity (`1280×720` HDR)** | Baseline `1-1` WebGL2 | **`10/10` PNGs PASS** (`1-1` ×3, Worlds `2-1..7-1`, `/editor/` Studio; `0` errors) | **`7/7` worlds + `4/4` Studio PASS** (`encoders=4`) | **Full 7-world + Studio parity** |

## 2. Footprint, Asset Pack & Source LOC Details

| Metric | TS / Three.js / Electron | Blood + Fletch (`v0.1.0-beta.8`) | Ratio / Delta |
| --- | ---: | ---: | ---: |
| `dist/assets/*.js` | `3,594,207 B` raw (`1,006,070 B` gz, `18` files) | `258,789 B` raw (`71,952 B` gz, `6` files) | **−92.8% (13.9× smaller)** |
| `dist/wasm/mango_web.wasm` | N/A (`187.9 KB` Draco decoder) | `3,143,510 B` raw (`1,214,026 B` gz, `0` imports, SHA-256 `0536b76f...723da`) | **0 Wasm imports, `caps: []`** |
| `dist-steam/` | `8,907,573 B` (`8.49 MiB`, `0` `.mp3`, `0` `/about/`) | `9,244,320 B` (`9.24 MB`, `182` files, `0` `.mp3`, `0` `wasm/`, `0` `data/`) | **< `12.0 MB` budget preserved** |
| Desktop asset pack (textures + GLBs + audio) | `132,777,730 B` (`assets-hd/`, Basis UASTC) | `112,360,632 B` (`assets-blood/`, direct BC7+Zstd + MP3) | **−20.42 MB (−15.4%)** |
| Audio stems (`50` MP3 vs uncompressed PCM) | `96,827,528 B` eager PCM | `1,973,128 B` streaming MP3 (lazy-loaded after gesture) | **49.1× RAM reduction** |
| Source LOC | `125,431` LOC (`src/` TS/CSS) | `23,835` LOC (`blood/` Blood/C23, all 4 targets) | **5.3× smaller** |
| Peak RSS — Linux x64 compute bench | `137,404,416 B` (`131.04 MiB` Bun `1.4.3`) | `15,728,640 B` (`15.00 MiB` native Linux) | **8.7× lower RSS** |
| Peak RSS — Apple Silicon M1 compute bench | `150,602,712 B` (`143.63 MiB` Bun `1.5.0`) | `11,124,736 B` (`10.61 MiB` RSS; `3.19 MiB` macOS footprint) | **13.54× lower RSS** |

## 3. Cold-Start & Asset Decode (`v0.1.0-beta.8` on Apple Silicon M1 Metal @ `ad37830`)

| Metric | Native macOS (`mango_mac`, M1 Metal `v0.1.0-beta.8`) | Native Linux (`mango_linux`, x64 Lavapipe) |
| --- | ---: | ---: |
| Stage `1-1` cold start (cold PSO) | `205.33 ms` | `2,770.13 ms` |
| Stage `1-1` cold start (warm PSO) | **`184.53 ms`** | — |
| World 1 meshopt GLBs decode (`32` models, warm PSO) | `17.15 ms` | — |
| World 1 BC7+Zstd KTX2 decode (`13` textures, warm PSO) | `115.04 ms` | — |
| `3` synced streaming MP3 stems init (warm PSO) | `15.30 ms` | — |
| Renderer setup (shaders, terrain, HDR RTs, warm PSO) | `37.03 ms` | — |
| `parity_runner --release` (all 5 JSON suites) | — | **`50 ms`** (`4,992 KiB` peak RSS) |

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
| **macOS M1 Metal `v0.1.0-beta.8` (`ad37830`, cold / warm)** | **`14.60` / `14.53 ms`** | **`3.58` / `3.52 ms`** | `11.01` / `11.01 ms` | **`68.51` / `68.81`** | `encoders=4`, `shaders=5/5`, `depth_copy_ok=true`, `0` fails |
| **Chrome 159 M1 WebGPU (`v0.1.0-beta.8` @ `1d96a74`)** | **`16.66 ms`** (`p95=18.1`) | `4.28 ms` CPU/submit | vsync `60 Hz` | **`60.04`** | `3.48 MB` JS heap, `texSyncCount=1`, `10/10` PNGs PASS |
| **Chrome 159 M1 WebGL2 (`v0.1.0-beta.8` @ `1d96a74`)** | **`16.66 ms`** (`p95=17.8`) | `4.32 ms` CPU/submit | vsync `60 Hz` | **`60.03`** | `22.30 MB` JS heap, `texSyncCount=1`, `0` errors |

## 6. Verification, Safety & Parity Gates

| Gate | TS / Three.js | Blood + Fletch (`v0.1.0-beta.8`) |
| --- | ---: | ---: |
| Pure package isolation | Ambient JS DOM/FS | `mango_core`, `mango_render`, `mango_studio`, `mango_steam`, `mango_web`: `caps: []`, `test_caps: []` |
| Formal loop bounds proofs | None | `3/3 --prove` kernels (`2 proved, 0 checked` each) |
| Unit + software render tests | `519/519` Bun tests (`0` TS errors) | `53/53` Blood tests (`0` fail, `0` refused) |
| AddressSanitizer / leak check | None | **`48/48` `--asan` tests across all 5 packages (`mango_core`, `mango_render`, `mango_steam`, `mango_studio`, `mango_web`)**, `0` leaks |
| Golden parity fixtures | Producer (`519/519` Bun tests) | `parity_runner`: `5/5` suites (`36/36` `smw1z.` + pack, `18/18` traces, `36/36×60t` `MangoFletchWorld`) |
| Real-asset probe (`tools/round4_probe`) | N/A | `9/9` passed (`48/48` meshopt GLBs, `72/72` BC7+Zstd KTX2, `50/50` MP3s, `4/4` `Shader3D` × 5 targets) |
| Chrome 159 Metal WebGPU visual audit | Baseline `1-1` (`1` spike `352.3 ms`) | `10/10` PNGs (`1_1_spawn/mid_valley/goal`, `worlds/2_1..7_1`, `editor_studio`) PASS, `0` shader/blank/magenta artifacts |

*(Web follow-up polish tracked non-blocking: `5-1` Obsidian Keep interior shadow lift, `2-1` Canopy fog saturation, `3-1`/`6-1` crystal base rim cutouts, `1-1` goal camera framing, and `editor_studio` preview letterbox/Notes padding.)*

## 7. Remaining External Gates
1. **Steamworks KYC approval:** live production AppID, real `Shift+Tab` Steam Overlay validation, and physical Steam Deck test.
2. **Hardware Windows D3D11 capture:** GPU smoke capture on a Windows D3D11 runner for `blood/apps/mango_win`.
*(Wasm32 Web Cutover on `/` and `/editor/` is complete and live via PR #18.)*
