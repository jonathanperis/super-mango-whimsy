# Super Mango Whimsy — A/B Benchmark Report (TS/Three.js/Electron vs Native Blood + Fletch)

- **Baseline Stack:** TypeScript + Three.js + WebGL2 + Electron (`dist/` / `dist-steam/` / `desktop/assets-hd/`)
- **Native Stack:** Blood `0.0.22` + Fletch `v0.1.0-beta.5` (`373097e47ee2451da82a6a521a7af1cc3daf5405`) (`blood/` / `desktop/assets-blood/`)
- **Spend:** `$0.00` (zero paid API calls)
- **Live Web Budget Impact:** `dist/` unchanged at `11,358,073 B` (`< 12.0 MB`), `0` new `WebGLPrograms` delta

## 1. Footprint, Codebase & Memory (RSS)

| Metric | TS / Three.js / Electron | Native Blood + Fletch | Ratio / Delta |
| --- | ---: | ---: | ---: |
| Runtime binary / shell | `287,860,535 B` (`274.5 MiB` Electron dist) | `5,061,680 B` (`4.83 MiB` Linux) · `4,534,538 B` (`4.32 MiB` macOS) | **56.9× – 63.5× smaller** |
| Web bundle (`dist/`) | `11,358,073 B` (`10.83 MiB`) | Unchanged (static shell kept) | `0 B` regression |
| Steam web assets (`dist-steam/`) | `8,907,573 B` (`8.49 MiB`, `0` `.mp3`, `0` `/about/`) | Eliminated for native desktop | **−8.49 MiB** |
| Asset pack (textures + GLBs + audio) | `132,777,730 B` (`assets-hd/`, Basis UASTC) | `112,360,632 B` (`assets-blood/`, direct BC7+Zstd + MP3) | **−20.42 MB (−15.4%)** |
| Audio stems (`50` MP3 vs uncompressed PCM) | `96,827,528 B` eager PCM | `1,973,128 B` streaming MP3 | **49.1× RAM reduction** |
| Source LOC | `125,553` LOC (`src/` TS/CSS) | `20,753` LOC (`blood/` Blood/C23) | **6.0× smaller** |
| Peak RSS (compute bench) | `69,427,200 B` (`66.2 MiB` Bun) | `15,728,640 B` (`15.0 MiB` native Linux) | **4.4× lower RSS** |

## 2. Cold-Start & Asset Decode

| Metric | Native Linux (`mango_linux`, Lavapipe) | Native macOS (`mango_mac`, M1 Metal `v0.1.0-beta.5`) |
| --- | ---: | ---: |
| Stage `1-1` cold start (GLB+KTX2+audio+setup) | `2,770.13 ms` (software Vulkan) | `154.80 ms` |
| World 1 meshopt GLBs decode (`32` models) | — | `15.69 ms` |
| World 1 BC7+Zstd KTX2 decode (`13` textures) | — | `114.80 ms` |
| `4` streaming MP3 stems init | — | `16.53 ms` |
| Renderer setup (shaders, terrain, HDR RTs) | — | `7.78 ms` |
| `parity_runner --release` (all 5 suites) | `50 ms` (`5,120 KB` peak RSS) | — |

## 3. Core Compute (Reproducible via `scripts/run-ab-benchmark.mjs`)

| Workload | TS / Bun `v1.4.3` | Native Blood Linux x64 (`--release`) | Native Blood macOS ARM64 (`--release`) | Speedup |
| --- | ---: | ---: | ---: | ---: |
| `smw1z.` 36-stage round-trip (5× avg) | `23.955 ms` | `1.316 ms` | `2.044 ms` | **18.2×** (Linux) · **11.7×** (Mac) |
| ClearCheck + Pacing + Audit (36 stages, 10× avg) | `6.337 ms` | `1.133 ms` | `1.358 ms` | **5.6×** (Linux) · **4.7×** (Mac) |
| Stage `1-1` QR matrix encode (10× avg) | `13.282 ms` | `2.625 ms` | `2.876 ms` | **5.1×** (Linux) · **4.6×** (Mac) |
| Legacy 2.5D Physics (`36 × 60 = 2,160` steps) | `5.688 ms` (`2.633 µs/step`) | `0.697 ms` (`0.323 µs/step`) | `0.672 ms` (`0.311 µs/step`) | **8.2×** (Linux) · **8.5×** (Mac) |
| Fletch-native 3D `MangoFletchWorld` (`2,160` steps) | N/A (no 3D engine physics) | `37.636 ms` (`17.424 µs/step`) | `43.840 ms` (`20.296 µs/step`) | Full 3D collision + joints + particles at `0.10%–0.12%` of 60 Hz frame |

## 4. GPU `1280×720` Frame Pacing

| Backend | Avg Frame (ms) | Render (ms) | Present (ms) | FPS | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| Linux Lavapipe (CPU Vulkan, Stage `1-1`, `4b7f832`) | `752.79 ms` | — | — | `1.33` | Software rasterizer (CI/smoke only, `shaders=5/5`, `depth_copy_ok=true`) |
| macOS M1 Metal (`v0.1.0-beta.4`, Stage `1-1`) | `23.68 ms` | `3.74 ms` | `19.94 ms` | `42.22` | Bound by Fletch per-draw `MTLRenderCommandEncoder` |
| macOS M1 Metal (`v0.1.0-beta.5`, Stage `1-1`, `ff06efe`) | `24.52 ms` (`p50=24.92`, `p95=26.94`) | `4.99 ms` | `19.54 ms` | `40.78` | `shaders=5/5`, `depth_copy_ok=true`, `m_fail=0`, `t_fail=0`, `audio_fail=0` |
| macOS M1 Metal Studio (`v0.1.0-beta.5`, `4b7f832`) | — | — | — | — | `CAPTURE_STUDIO` `pngs=true,true,true,true`, `share_card_bytes=10066`, `studio_playtest.png` `169,980 B` (full UI chrome + HDR 3D + wireframes) |

## 5. Safety, Capabilities & Verification

| Gate | TS / Web | Native Blood + Fletch |
| --- | ---: | ---: |
| Pure package isolation | Runtime JS (ambient DOM/FS) | `mango_core`, `mango_render`, `mango_studio`, `mango_steam`: `caps: []`, `test_caps: []` |
| Formal loop bounds proofs | None | `3/3 --prove` kernels (`2 proved, 0 checked` each) |
| Blood unit + software render tests | `519/519` Bun tests | `40/40` Blood tests Linux · `mango_studio` `8/8` macOS (`0` fail, `0` refused) |
| AddressSanitizer / leak check | None | **`35/35` `--asan` tests across all 4 `mango_*` packages**, `0` leaks on Linux (`mango_steam` `1/1` on macOS) |
| Golden parity fixtures | Producer (`519/519` Bun tests) | `parity_runner`: `5/5` headers, `36/36` `smw1z.` + pack, `18/18` traces, `36/36×60t` `MangoFletchWorld`, `creator/QR/pacing`, `biomes/systems` |
| Real-asset probe (`tools/round4_probe`) | N/A | `9/9` passed (`48/48` meshopt GLBs, `72/72` BC7+Zstd KTX2, `50/50` MP3s, `4/4` `Shader3D` × 5 targets) |

## 6. Visual Parity Roadmap (Queued Fletch `M85` / `v0.1.0-beta.6` Upgrades)

To hit **>= 1:1 visual parity** vs the live Three.js diorama AND **60–120 FPS** on Apple Silicon Metal, these 4 Fletch-side upgrades are already queued in `docs/ROADMAP.md` (`M85`):
1. **Metal `MTLRenderCommandEncoder` per-pass batching** (`fletch_mac.m`) — eliminates the `19.54 ms` present/TBDR overhead.
2. **F0-tinted sky-IBL + prefiltered PMREM / equirectangular env map** — crisp metallic/gold/ice specular pop.
3. **`Shader3D` per-vertex `vec4` tangents (`TBN`)** — full tangent-space normal perturbation.
4. **Procedural sky shader hook** — seamless cosmic aurora / twilight / arctic domes.

## 7. Remaining External Gates
1. **Steamworks KYC approval:** live production AppID, `Shift+Tab` overlay on real Steam client, and physical Steam Deck verification.
2. **Windows D3D11 (`apps/mango_win`, Phase 4B) & Web Wasm32 (`apps/mango_web`, Phase 5):** gated behind Windows runner and upstream `R5-03` (`GpuPassCanvas` custom 2D PostFX on Web).
