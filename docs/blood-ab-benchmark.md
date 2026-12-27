# Super Mango Whimsy — A/B Benchmark Report (TS/Three.js/Electron vs Native Blood + Fletch)

- **Baseline Stack:** TypeScript + Three.js + WebGL2 + Electron (`dist/` / `dist-steam/` / `desktop/assets-hd/`)
- **Native Stack:** Blood `0.0.22` + Fletch `v0.1.0-beta.7` (`444440365ccb9010fcf01fd7aa1713c098d4c3d6`) (`blood/` / `desktop/assets-blood/`)
- **Measured Commits:** Apple Silicon M1 Metal `v0.1.0-beta.7` @ `5708bd6` · Compute baselines `a4dea98` (`beta.6` M1) / `c97ffe0` (`PR #13` Linux & `mango_web.wasm`)
- **Spend:** `$0.00` (zero paid API calls)
- **Live Web Budget Impact:** `dist/` unchanged at `11,358,073 B` (`< 12.0 MB`), `0` new `WebGLPrograms` delta

## 1. Footprint, Codebase & Memory (RSS)

| Metric | TS / Three.js / Electron | Native Blood + Fletch (`v0.1.0-beta.7`) | Ratio / Delta |
| --- | ---: | ---: | ---: |
| Runtime binary / shell | `287,860,535 B` (`274.5 MiB` Electron dist, symlink-free `lstatSync`) | `5,258,928 B` (`5.02 MiB` Linux) · `4,751,529 B` (`4.53 MiB` macOS) | **54.7× – 60.6× smaller** |
| Freestanding Wasm32 (`mango_web.wasm`, `--release --opt z`) | `11,358,073 B` (`dist/` bundle) | `495,742 B` (`484.1 KiB`, `0` Wasm imports, `caps: []`) | **8.1×** under `4.0 MB` initial web budget |
| Web bundle (`dist/`) | `11,358,073 B` (`10.83 MiB`) | Unchanged (static shell kept) | `0 B` regression |
| Steam web assets (`dist-steam/`) | `8,907,573 B` (`8.49 MiB`, `0` `.mp3`, `0` `/about/`) | Eliminated for native desktop | **−8.49 MiB** |
| Asset pack (textures + GLBs + audio) | `132,777,730 B` (`assets-hd/`, Basis UASTC) | `112,360,632 B` (`assets-blood/`, direct BC7+Zstd + MP3) | **−20.42 MB (−15.4%)** |
| Audio stems (`50` MP3 vs uncompressed PCM) | `96,827,528 B` eager PCM | `1,973,128 B` streaming MP3 | **49.1× RAM reduction** |
| Source LOC | `125,431` LOC (`src/` TS/CSS) | `23,835` LOC (`blood/` Blood/C23, all 4 targets) | **5.3× smaller** |
| Peak RSS — Linux x64 compute bench | `137,404,416 B` (`131.04 MiB` Bun `1.4.3`) | `15,728,640 B` (`15.00 MiB` native Linux) | **8.7× lower RSS** |
| Peak RSS — Apple Silicon M1 compute bench | `150,602,712 B` (`143.63 MiB` Bun `1.5.0`) | `11,124,736 B` (`10.61 MiB` RSS; `3.19 MiB` macOS peak footprint) | **13.54× lower RSS** |

## 2. Cold-Start & Asset Decode (`v0.1.0-beta.7` on Apple Silicon M1 Metal @ `5708bd6`)

| Metric | Native macOS (`mango_mac`, M1 Metal `v0.1.0-beta.7`) | Native Linux (`mango_linux`, x64) |
| --- | ---: | ---: |
| Stage `1-1` cold start (cold PSO) | `203.95 ms` | `2,770.13 ms` (Lavapipe software Vulkan) |
| Stage `1-1` cold start (warm PSO) | **`176.73 ms`** | — |
| World 1 meshopt GLBs decode (`32` models, warm PSO) | `15.97 ms` | — |
| World 1 BC7+Zstd KTX2 decode (`13` textures, warm PSO) | `110.11 ms` | — |
| `3` synced streaming MP3 stems init (warm PSO) | `14.49 ms` | — |
| Renderer setup (shaders, terrain, HDR RTs, warm PSO) | `36.15 ms` | — |
| 7-world sweep (`CAPTURE_WORLDS`, `7/7` PNGs @ `1280×720`, `44` models, `37` textures, `9` audio stems, `0` fails) | **`665.64 ms`** | — |
| `parity_runner --release` (all 5 JSON suites) | — | **`50 ms`** (`4,992 KiB` / `4.88 MiB` peak RSS) |

## 3. Core Compute (Reproducible via `scripts/run-ab-benchmark.mjs`)

| Workload | TS / Bun `1.4.3` (Linux) | Blood Linux x64 (`--release`) | TS / Bun `1.5.0` (M1) | Blood macOS ARM64 (`--release`, warm Mach-O) | Speedup |
| --- | ---: | ---: | ---: | ---: | ---: |
| `smw1z.` raw wire inflate+deflate (36 stages, 5× avg) | `6.248 ms` | `1.193 ms` | `3.857 ms` | `1.971 ms` (`1.957 ms` standalone) | **5.2×** (Linux) · **2.0×** (Mac) |
| ClearCheck + Pacing + Audit (36 stages, 10× avg) | `4.823 ms` | `1.118 ms` | `4.548 ms` | `1.357 ms` | **4.3×** (Linux) · **3.4×** (Mac) |
| Stage `1-1` QR matrix encode (10× avg) | `12.907 ms` | `2.705 ms` | `11.824 ms` | `2.823 ms` | **4.8×** (Linux) · **4.2×** (Mac) |
| Full 2.5D sim (`PhysicsWorld` + `SandboxEntities` + `MangoPlayer`, `36 × 60 = 2,160` steps)* | `1,276.356 ms` (`590.906 µs/step`) | `0.706 ms` (`0.327 µs/step`; `0.612 ms` standalone) | `892.925 ms` (`413.391 µs/step`) | `0.632 ms` (`0.292 µs/step`) | **1,808×** (Linux) · **1,413×** (Mac) |
| Fletch-native 3D `MangoFletchWorld` (`2,160` steps) | N/A (no 3D engine physics) | `40.406 ms` (`18.706 µs/step`) | N/A (no 3D engine physics) | `41.328 ms` (`19.133 µs/step`) | **21.6× faster** than TS 2.5D sim (`0.11%` of 60 Hz frame budget) |

*\*Methodology note: Both sides construct all 36 stages and execute 60 fixed-timestep (`1/60s`) walk ticks per stage (`2,160` steps). TypeScript `SandboxEntities`/`MangoPlayer` couple `THREE.Scene` object construction directly into simulation setup, whereas Blood `mango_core` cleanly decouples pure `caps: []` simulation from `mango_render`. `smw1z.` measures raw base64url + `deflate-raw` inflate/deflate on both sides (matching native `decode_smw1z_json` / `encode_smw1z_json`). Mac standalone Mach-O warm runs remove macOS first-launch AMFI page-in overhead.*

## 4. GPU `1280×720` HDR Frame Pacing (Metal M1 Progression)

| Backend / Build | Avg Frame (ms) | Render (ms) | Present (ms) | FPS | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Linux Lavapipe (CPU Vulkan, Stage `1-1`, `4b7f832`) | `752.79 ms` | — | — | `1.33` | Software rasterizer (CI/smoke only, `shaders=5/5`, `depth_copy_ok=true`) |
| macOS M1 Metal `v0.1.0-beta.4` (Stage `1-1`) | `23.68 ms` | `3.74 ms` | `19.94 ms` | `42.22` | Unbatched per-draw `MTLRenderCommandEncoder` |
| macOS M1 Metal `v0.1.0-beta.5` (`7383bee`, 7-world parity) | `25.71 ms` | `5.44 ms` | `20.27 ms` | `38.89` | Unbatched encoders, full 7-world scene complexity |
| macOS M1 Metal `v0.1.0-beta.6` (encoder coalescing, pre-Early-Z) | `18.85 ms` | `5.07 ms` | `13.78 ms` | `53.04` | Coalesced `encoders=4` |
| macOS M1 Metal `v0.1.0-beta.6` (`a4dea98`, Cold PSO) | `14.72 ms` (`min=10.22`, `p50=15.18`, `p95=16.24`, `max=16.69`) | `3.73 ms` | `10.99 ms` (`91.0 FPS` GPU-only) | `67.94` | Early-Z front-to-back + backdrop light cull + `shadow_map=768`, `encoders=4` |
| macOS M1 Metal `v0.1.0-beta.6` (`a4dea98`, Warm PSO) | `14.79 ms` (`min=10.00`, `p50=15.00`, `p95=16.54`, `max=16.94`) | `3.74 ms` | `11.05 ms` | `67.63` | `shaders=5/5`, `depth_copy_ok=true`, `m_fail=0`, `t_fail=0`, `audio_fail=0` |
| **macOS M1 Metal `v0.1.0-beta.7` (`5708bd6`, Cold PSO)** | **`14.57 ms`** (`min=10.13`, `p50=14.86`, `p95=16.30`, `max=16.62`) | **`3.55 ms`** (`−4.8%` vs `beta.6`) | `11.02 ms` | **`68.62`** | Stall-free `FletchEpoch` + triple-buffered `vbufRing`/`ibufRing`, `encoders=4`, `0` fails |
| **macOS M1 Metal `v0.1.0-beta.7` (`5708bd6`, Warm PSO)** | **`14.87 ms`** (`min=10.17`, `p50=15.22`, `p95=16.74`, `max=18.60`) | `3.70 ms` | `11.18 ms` | **`67.23`** | `shaders=5/5`, `depth_copy_ok=true`, `m_fail=0`, `t_fail=0`, `audio_fail=0` |
| macOS M1 Metal Studio (`CAPTURE_STUDIO`) | — | — | — | — | `pngs=4/4`, `share_card_bytes=10066`, `studio_playtest.png` `169,980 B` |

## 5. Visual Parity Verification (`>= 1:1` Across Worlds 1–7 on Apple Silicon Metal)

Verified on Fletch `v0.1.0-beta.6` (`a4dea98`) and re-verified on `v0.1.0-beta.7` (`5708bd6`) with zero model, texture, shader, or audio failures (`models=44`, `textures=37`, `audio_synced=9`), and zero vertex corruption or glitches across all 3 skinned meshes (`mango`, `fish`, `spider`) under the new triple-buffered `vbufRing`/`ibufRing` dynamic mesh ring (`1_1_spawn` `Y_max=251.09`, `1_1_mid_valley` `Y_max=248.62`, `1_1_goal` `Y_max=254.08`, `3_1` `Y_max=245.69`, `6_1` `Y_max=251.81`):

- **Linearized `AgxTonemap` (`gamma = 2.2`, `punch = 1.18`):** Replaced the temporary `gamma = 1.0` workaround; crisp white headroom `Y_max = 244.9–254.6` across all 10 shots (`<= 0.02%` pixels `> 240`, zero black crush).
- **F0-tinted `64×32` equirect sky-IBL + 24k metallic gold:** Untextured gold props (coins, stars, crowns) reflect warm gold (`G/R = 0.66–0.73`) across all outdoor worlds instead of grey/blue wash.
- **Per-vertex `vec4` tangents (`TBN`) & `Fog3D.height_mist`:** Wired `compute_tangents()` + `tangent_to_world()` across sculpted clay/strata/foliage shaders; added Canopy Glade height mist at `0.0 ms` extra pass cost.
- **Translucent rayed aurora & volcanic horizon glow:** `128`-segment `RenderState3D.translucent()` aurora behind Nordic cobalt-twilight sky in `6-1` (`ΔY = +86.6..+119.2`, `2.25–2.72×` luma contrast); flush molten-ember band in `3-1` (`base_y = -3.35, h = 5.55`, zero plum horizon gap).
- **Landmark silhouette clearances:** Verified across `1-1` (butterfly & viaduct), `3-1` (lava sea horizon), `4-1` (terrace capture pose), `5-1` (moonlit indigo lancet windows & banners), `6-1` (cobalt aurora backdrop), and `7-1` (Star-Lamp amber orb & spike clearance).

## 6. 4-Platform Target Matrix, Safety & Verification

| Target | Graphics / Audio / Platform | Status |
| --- | --- | --- |
| `blood/apps/mango_linux` | Vulkan + ALSA + Steam (`mango_steam`) | Release binary `5,258,928 B` (`5.02 MiB`), Lavapipe smoke green |
| `blood/apps/mango_mac` | Metal + CoreAudio + Steam (`mango_steam`) | Release binary `4,751,529 B` (`4.53 MiB`), `68.62 FPS` M1 Metal (`encoders=4`, `v0.1.0-beta.7`), 7/7 worlds verified |
| `blood/apps/mango_win` | D3D11 + WASAPI + Steam (`mango_steam`) | Landed on `main` (`PR #13` / `c97ffe0`), Windows temp-dir capture defaults & `d3d_is_active()` guard |
| `blood/apps/mango_web` | Freestanding Wasm32 (`caps: []`, `test_caps: []`, `0` imports) | Landed on `main` (`PR #13` / `c97ffe0`), `495,742 B` (`484.1 KiB`), 64 B `@repr(C)` state, phase-continuous stereo audio |

| Gate | TS / Web | Native Blood + Fletch |
| --- | ---: | ---: |
| Pure package isolation | Runtime JS (ambient DOM/FS) | `mango_core`, `mango_render`, `mango_studio`, `mango_steam`, `mango_web`: `caps: []`, `test_caps: []` |
| Formal loop bounds proofs | None | `3/3 --prove` kernels (`2 proved, 0 checked` each) |
| Unit + software render tests | `519/519` Bun tests (`0` TS errors) | `42/42` Blood tests (`0` fail, `0` refused) |
| AddressSanitizer / leak check | None | **`37/37` `--asan` tests across all 5 packages (`mango_core`, `mango_render`, `mango_steam`, `mango_studio`, `mango_web`)**, `0` leaks |
| Golden parity fixtures | Producer (`519/519` Bun tests) | `parity_runner`: `5/5` suites (`36/36` `smw1z.` + pack, `18/18` traces, `36/36×60t` `MangoFletchWorld`, `creator/QR/pacing`, `biomes/systems`) |
| Real-asset probe (`tools/round4_probe`) | N/A | `9/9` passed (`48/48` meshopt GLBs, `72/72` BC7+Zstd KTX2, `50/50` MP3s, `4/4` `Shader3D` × 5 targets) |

## 7. Remaining External Gates
1. **Steamworks KYC approval:** live production AppID, real `Shift+Tab` Steam Overlay validation, and physical Steam Deck test (automated 4-hour Mac Mini KYC watcher active).
2. **Hardware Windows D3D11 & Browser Wasm32 shell integration:** GPU capture on a Windows D3D11 runner for `mango_win`, and wiring `mango_web.wasm` (`495,742 B`, `0` imports) into the minified `bridge.mjs` + `AudioWorklet` shell while keeping static `src/about/`, `public/sw.js`, `public/404.html`, and GA4 Consent Mode v2 untouched.
