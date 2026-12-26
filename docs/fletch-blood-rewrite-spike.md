# Spike: 100% Rewrite of Super Mango Whimsy Studio on Blood `0.0.22` + Fletch `v0.1.0-alpha1`

- **Date:** 2026-12-25
- **Source Baseline:** `super-mango-whimsy` `main` @ `52f6b19450da17afbb70bae300c1ab42ba7f5475`
- **Target Engine:** `jonathanperis/fletch` tag **`v0.1.0-alpha1`** (note: published as git tag `v0.1.0-alpha1` on `main`, not branch `version/0-1-0-alpha1`) pinned to **Blood `0.0.22`**
- **Scope:** Research & feasibility spike only — zero rewrite code written yet.
- **Follow-up contract & golden fixtures:** See [docs/blood-migration-contract.md](./blood-migration-contract.md) for the updated 95%/5% migration boundary, full 11-interface `pkg/mango_steam` C23 flat-API contract, verified `BC7+Zstd` asset pack metrics, and Round 4 exit gate, plus [tests/fixtures/blood-parity/README.md](../tests/fixtures/blood-parity/README.md) for all 5 deterministic parity fixtures.

---

## 1. Executive Verdict: **Conditional Go (Native-First)**

A 100% rewrite of Super Mango Whimsy Studio on Blood + Fletch is **technically sound and high-leverage for Steam Desktop / Steam Deck**, turning a `264 MB` Electron/Chromium shell into a `~20–30 MB` native executable + assets with `< 200 ms` cold start, zero GC pauses, deterministic `Headless.Software` + `image.diff` + `FRPL` replay verification, and statically loop-proved (`--prove`) physics/audio/render kernels.

It is **not** a drop-in port today against unmodified `fletch@v0.1.0-alpha1`. Two hard gates determine whether this hits flagship quality or stalls in engine work:

1. **Upstream Fletch pre-requisites (`F1`–`F5` below)** must land first — most critically retained GPU vertex/index buffers (`GpuMeshId`), custom 3D vertex/fragment shaders + fog, `RGBA16F` HDR render targets with readable depth (for AgX tonemapping, Dual-Kawase bloom, tilt-shift split DoF, and AO), and OS clipboard/file-dialog/URL hooks (plus `PKG-04` split on `fletch_web`).
2. **Phase 2 Visual Parity Gate:** Port World 1 (`1-1` Sunpetal Meadow) *before* committing to porting the `40,778`-LOC Studio editor UI. If Fletch's clay diorama matches or beats the current WebGL2/Three.js look at `60–120 fps` on Apple M1 and Steam Deck, proceed to full rewrite; otherwise stop and tune the render pipeline while risk is still small.

> **Recommendation:** Take **Option B** — execute a 100% native Blood/Fletch rewrite (macOS Metal, Linux/Steam Deck Vulkan, Windows D3D11) in Phases 0–4 while keeping the existing TS/Three.js build live on GitHub Pages, then cut Web over to zero-import `mango_web` Wasm32 in Phase 5 once Fletch `PKG-04` and dynamic staging buffers ship.

---

## 2. Verified Codebase & Engine Inventory

### 2.1 `super-mango-whimsy` (`main` @ `52f6b19`)

Total tracked source surveyed across `src/` + `desktop/src/`: **`126,948 LOC`** (`124` source files, `498` passing unit tests across `95` test files).

| Area | Files | LOC | Rewrite Disposition |
|---|---:|---:|---|
| `src/editor` | 38 | 40,778 | Largest port — DOM/CSS -> immediate-mode Blood Studio UI |
| `src/render` | 27 | 30,581 | Biggest technical gap — Three.js/GLSL/TSL -> Fletch `F1`–`F3` |
| `src/gameplay` | 12 | 20,668 | Direct pure-Blood port (`caps: []`, deterministic) |
| `src/level` | 21 | 8,351 | Direct port via `std.json` + lossless `smw1z` codec |
| `src/ui` | 2 | 7,050 | Immediate-mode HUD, pause/victory screens, touch overlay |
| `src/about` | 4 | 4,595 | Web marketing page (stays HTML/Astro or static site) |
| `src/audio` | 1 | 2,906 | Port to `fletch.Mixer` + DSP + spatial voices |
| `desktop/src` | 5 | 2,358 | **Eliminated** (replaced by thin `pkg/mango_steam` flat C API) |
| `src/core` | 8 | 2,326 | CameraRig, storage, asset vault, math helpers |
| `src/physics` | 3 | 2,287 | Direct pure-Blood port (`@budget(max_heap_allocs: 0)` + `--prove`) |
| `src/platform` | 2 | 1,113 | Replaced by Blood `service` boundaries (`Platform`, `Steam`) |
| `src/themes` | 1 | 801 | Declarative biome palettes -> `materials.MatSpec` + data tables |

**Verified Runtime Assets (`public/`):**

- **Models (`public/models/**/*.glb`):** `48` files, **`1,424.0 KB`** Draco-compressed.
  - All **`48/48`** use `KHR_draco_mesh_compression`.
  - **`10`** skinned skeletons (max **`17`** joints), **`21`** files with animations.
  - Material extensions: `KHR_materials_clearcoat` (`14`), `KHR_materials_specular` (`14`), `KHR_materials_emissive_strength` (`2`).
  - Uncompressed geometry total: **`69,810` verts / `333,462` indices (~`3.67 MB` raw)** at 36B `Vertex3D` + 4B index.
- **Textures (`public/textures/`):** `57` `.webp` files (`1.4 MB`).
- **Audio (`public/audio/`):** `50` `.ogg` + `50` `.mp3` files (`4.1 MB`).
  - Verified codec on disk: **`.ogg` files are Ogg Opus (48 kHz stereo)**, **`.mp3` files are MPEG-1 Layer III 64 kbps 48 kHz JntStereo**.
- **Campaign:** `35` stages (`1-1..7-5`) across `7` biomes, plus `smw1.` / `smw1z.` / `smwp1.` / `smwp1z.` share codes.

### 2.2 `jonathanperis/fletch` @ `v0.1.0-alpha1` (`Blood 0.0.22`, M0–M51)

- **Core invariant:** All `7` `pkg/*` packages declare `caps: []` and `test_caps: []`, zero `pkg/audio` dependency.
- **Blood first-party deps on `pkg/fletch`:** `math`, `color`, `image` (PNG/JPEG/GIF/WebP/BMP/QOI/PPM), `shader` (WGSL parser/CPU/MSL 3.x), `noise`, `materials` (OpenPBR 1.0), `flac`. (`abi` in native backends; `std.json` in `std`.)
- **7 backends:** `Headless.Software`, `fletch_mac` (Metal + CoreAudio), `fletch_ios` (Metal + UIKit + AudioQueue), `fletch_linux` (Vulkan 1.0 + `shaderc` + Wayland/X11 + Pulse/ALSA), `fletch_android` (Vulkan 1.0/1.1 + NDK + AAudio), `fletch_win` (D3D11 + HLSL 5.0 + WASAPI + XInput), `fletch_web` (zero-import Wasm32 WebGPU/WebGL2/Canvas2D + `AudioWorklet`).
- **Proof & test posture:** `203/203` unit tests (`--skip-tag display`), `55/55` property tests (`--seeds 0:64`), **`52/52` strict `--prove` kernels** (`0 checked`), `8/8` macOS ASan suites, `hello_frame` golden FNV-1a determinism across OSes.
- **Verified subsystems relevant to Mango:**
  - `model.blood`: pure-Blood binary glTF 2.0 `.glb` parser + `parse_glb_animated_bytes` (skins, `JOINTS_0`/`WEIGHTS_0`, morph targets, hierarchy, animations) + embedded image decoding via `pkg/image`.
  - `anim.blood`: `SkeletonPose`, `sample_skeleton_pose_into`, `blend_skeleton_poses_into`, `skin_mesh_into` (loop-proved CPU skinning), `AnimBlender3D` crossfader.
  - `audio.blood`: `Mixer` with WAV/FLAC/QOA/Ogg **Vorbis I**/MP3 decoding, 3D spatial voices, procedural `sfx.blood`, zero-alloc master DSP (`Reverb`, `Chorus`, `SoftClip`) at `508.5×` realtime (`249.3×` with DSP).
  - `ui.blood`: zero-global `UiContext` + 9 immediate-mode widgets (`ui_panel`, `ui_label`, `ui_progress_bar`, `ui_button`, `ui_checkbox`, `ui_slider_f32`, `ui_stepper_i32`, `ui_textbox`, `ui_begin_scroll`/`ui_end_scroll`).
  - `ttf.blood` + `text_layout.blood`: pure-Blood TTF/SDF/multi-page fonts, `FontStack`, OpenType `GSUB`/`GPOS` shaping & bidi layout.
  - `postfx.blood`: 7 presets (`Passthrough`, `Bloom`, `CrtScanline`, `ChromaticAberration`, `VignetteGrade`, `WaterRipple`, `EdgeDetect`).
  - `replay.blood`: binary `"FRPL"` deterministic input replay (`Headless.Replay`).
  - `render3d.blood` / `fletch_mac.m`: universal 400B `Uniforms3D` PBR block, 4-light `LightRig`, `PbrMaterialMaps` (albedo/normal/MR+AO/emissive with dedicated per-map samplers), `3×3 PCF` directional shadow map, procedural `Skybox3D` IBL, `Instance3D` instancing, `4× MSAA` offscreen `RenderTextureId`.
- **Known `v0.1.0-alpha1` deferred items (from `docs/ADVERSARIAL-REVIEW-M50.md` & `CHANGELOG.md`):**
  - `PKG-04`: `pkg/fletch_web` bundles 7 `@export("fletch_web_*")` demo exports & `ffi:` in the library package (split planned for Fletch M52).
  - `PKG-07`: `batches` test isolation deferred.
  - Blood `0.0.22` itself is pre-alpha (no back-compat guarantees before `1.0`, no stored capturing closures, no `dyn` traits, known ownership-checker soundness gaps mitigated via `caps: []` + `--asan`).

---

## 3. 10-Axis Compatibility Matrix

| # | Axis | Status | Key Ground-Truth Finding |
|---|---|---|---|
| A | 2.5D Physics, Gameplay & 35 Stages | **GREEN** | Direct port of `src/physics` + `src/gameplay` to `caps: []` Blood with `@budget(max_heap_allocs: 0)` and `--prove`. Keep exact custom platformer feel (coyote, jump buffer, mantle, wall-slide, ground-pound); optionally use `fletch.CollisionWorld3D` only where beneficial. |
| B | 3D Models & Animation | **GREEN-YELLOW** | **Catch #1:** `48/48` `.glb` files use `KHR_draco_mesh_compression`, which `model.blood` does not decode. Fix is trivial offline build-time decompression (`gltf-transform` / Blender uncompressed `.glb`): all 48 models total only **`~3.67 MB`** uncompressed. Max `17` joints fits CPU `skin_mesh_into` + `AnimBlender3D` effortlessly. |
| C | Textures | **GREEN** | `pkg/image` natively decodes all `57` `.webp` textures (`caps: []`). Steam 2K HD pack can ship as lossless QOI/WebP now, or adopt KTX2/BC7/ASTC later if added to Fletch. |
| D | Audio | **GREEN** | **Catch #2:** Our `.ogg` assets are **Ogg Opus**; `fletch/audio.blood` decodes **Ogg Vorbis, MP3, QOA, FLAC, WAV** (no Opus decoder). Either load our existing `50` `.mp3` files immediately via `load_music_mp3`/`load_sound_mp3`, or emit QOA/Vorbis from `scripts/audio/generate.py` (QOA streams at `508.5×` realtime). |
| E | 3D Diorama Graphics Fidelity | **RED-YELLOW** | **Biggest technical gap** (see §3.1 below — 5 exact shader/pipeline limits verified in `fletch_mac.m:352–495` and `render3d.blood:1552–1569`). |
| F | Studio Editor UI (`40,778` LOC) | **RED-YELLOW** | **Largest porting effort.** `ui.blood` has 9 widgets & default 8×8 bitmap font (TTF/SDF exists). Missing: ComboBox/Dropdown, TabBar, SplitPane/Docking, ContextMenu, Tooltip, ColorPicker, Modal focus-trap + Steam Deck D-pad nav, OS Clipboard, Native File Open/Save dialogs. |
| G | Share Codes (`smw1z`) & Persistence | **GREEN-YELLOW** | `std.json` handles serialization. Need RFC 1951 raw deflate/inflate (~600 LOC pure Blood or tiny `miniz` shim), Base64url (~80 LOC), SHA-256 (~120 LOC), and QR SVG/bitmap (~250 LOC) for **100% wire compatibility** with existing `smw1z.` / `smwp1z.` codes. `pkg/image` `png_encode` covers Share Card PNG export. |
| H | Steamworks & Desktop Shell | **YELLOW** | Eliminates Electron (`264 MB` -> `~20–30 MB`). Build thin `pkg/mango_steam` wrapping ~25 flat C functions from `steam_api_flat.h` (Init, RunCallbacks, Overlay, Cloud, Workshop UGC, Stats/Achievements, Rich Presence, Lobbies, Floating OSK, IsSteamRunningOnSteamDeck), verified under `--asan`. |
| I | Web Target (`fletch_web` Wasm32) | **YELLOW** | **Catch #3:** `pkg/fletch_web` carries `PKG-04` until Fletch M52, and `bridge.mjs:4–9` ships fixed base staging buffers (`MAX_V3 = 4096`, `MAX_I3 = 8192`). Keep current TS/Three.js web build live on GitHub Pages until native Steam ships and Fletch M52+ lands. |
| J | Blood `0.0.22` Pre-Alpha Risk | **YELLOW** | Pin `toolchain: "0.0.22"` explicitly, model callbacks via `service`s (no capturing closures), dispatch via tagged `enum`s (no `dyn` traits), isolate FFI in `mango_steam`/`mango_os`, run `--asan` across native shims just like Fletch CI. |

### 3.1 Deep Dive: 3D Miniature Diorama Graphics Gap (`render3d.blood` + `fletch_mac.m`)

Current `super-mango-whimsy` renders World 1 at **`253,438` scene tris + `50,792` shadow tris (`304,257` tris/frame, `130` draw calls)** with AgX tonemapping, 5-level Dual-Kawase bloom, `4× MSAA` + CAS, tilt-shift split DoF, 2-cascade CSM + PCSS + SSCS, GTAO, Hi-Z SSR, animated water/lava/nebula shaders, and clearcoat/SSS sculpted clay.

Inspecting `pkg/fletch/render3d.blood:1552–1569` and `pkg/fletch_mac/mac/fletch_mac.m:352–495` reveals **5 concrete gaps**:

1. **No retained GPU `MeshId` / static VBO:** `Draw3D.push_mesh_3d` streams `Vertex3D` CPU->GPU every frame via `submit_batch_3d`. Streaming `304k` tris/frame at 60 fps (`36 B × 3 × ~304k × 60 ≈ ~1.9 GB/s` worst-case vertex upload without reuse) will bottleneck bandwidth on Steam Deck unless static terrain/diorama meshes live in GPU buffers.
2. **LDR Blinn-Phong clamped `[0, 1]` per draw (`fletch_mac.m:467,486`):** No linear HDR `RGBA16F` render target, no Cook-Torrance GGX specular, no clearcoat (`14` GLBs use `KHR_materials_clearcoat`) or subsurface clay wrap term, no AgX filmic tonemapping, and no multi-mip Dual-Kawase bloom.
3. **No readable depth attachment on `RenderTextureId`:** Blocks tilt-shift split DoF (the signature miniature-diorama look), GTAO/SSAO, SSCS contact shadows, Hi-Z SSR, and depth-aware volumetric sunbeams.
4. **No custom 3D vertex/fragment shader API:** `ShaderId` (`pkg/shader`) only drives 2D fullscreen/quad passes (`draw_shader_*`). Needed for animated water/lava/nebula (`waterShader.ts` `1,242` LOC), procedural strata blending, foliage sway, and interactive grass/snow ripples.
5. **Bounded 4-light `LightRig` & single shadow map (`3×3 PCF`):** 4 lights works cleanly for 2.5D via per-frame nearest-3 local light culling + sun key, but distance/height fog and optional 2-cascade CSM are missing from `EnvShadowUniforms`.

> **Also note (toolchain check):** The Linux VPS currently does **not** have `blood` installed (`~/.blood/bin` absent). Build/test execution for Phase 0+ will run on Jonathan's Apple M1 Mac Mini (which already builds Fletch and runs Metal 3 + ASan) or after installing Blood `0.0.22` on the VPS.

---

## 4. Required Upstream Fletch Additions (`F1`–`F5`)

Keep these in `jonathanperis/fletch` (reusable for every future Fletch 3D game, incl. Cold Crank) rather than hacking forks inside Mango:

| ID | Feature | Scope |
|---|---|---|
| **F1** | **Retained `GpuMeshId` (static VBO/IBO)** | Upload `Mesh3D` once to GPU memory (`load_mesh_gpu`, `draw_mesh_gpu`, `draw_mesh_gpu_instanced`, `unload_mesh_gpu`) across Metal, Vulkan, D3D11, and Wasm32. Unlocks `300k+` tris at 120 fps with near-zero CPU->GPU traffic. |
| **F2** | **HDR `RGBA16F` RT + Readable Depth + Post-FX** | Extend `RenderTextureId` with linear HDR color + sampled `Depth32F` texture, add **AgX tonemapping**, **5-level Dual-Kawase bloom**, **tilt-shift split DoF**, and **screen-space AO/contact shadows** to `postfx.blood` & hardware backends. |
| **F3** | **Custom 3D Material/Shader Hook + Fog & Clearcoat** | Allow `Draw3D` meshes to bind custom `pkg/shader` vertex/fragment variants (for water/lava/nebula, foliage sway, trails), add exponential height/distance fog to `EnvShadowUniforms`, and add GGX + clearcoat + wrap-SSS clay toggle matching `KHR_materials_clearcoat`. |
| **F4** | **Desktop Shell Services + `PKG-04`** | Add `Clipboard` (get/set UTF-8), native `FileDialog` (open/save), `OpenUrl` (`about`/Workshop links), and split demo exports out of `pkg/fletch_web` (`PKG-04`, already slated for Fletch M52) + growable WebGPU/WebGL2 staging buffers. |
| **F5** | **Immediate-Mode Studio Widget Kit** | Layer atop `ui.blood` + `ttf.blood`: `ComboBox`/`Dropdown`, `TabBar`, draggable `SplitPane`, `ContextMenu`, `Tooltip`, `ColorPicker`, modal focus-trap + Gamepad D-pad navigation (reusing Mango M53's focus rules). |

---

## 5. Proposed Workspace Architecture (Blood + Fletch)

Separating pure simulation/authoring from thin OS/GPU/Steam shims keeps `~127K LOC` of TS/CSS/Electron/WebGL2/WebGPU shims down to an estimated **`~55–70K LOC` of Blood**:

```text
mango-blood/
  workspace.blood          # pins toolchain: "0.0.22" + fletch v0.2.x
  pkg/
    mango_core/            # caps: [] — LevelData, codec (smw1z), ClearCheck, physics, 2.5D gameplay, 35 stages, replay
    mango_render/          # caps: [] — 7 biome diorama builders, cameras, mood zones, water/lava/nebula shaders, particles, 3D ghost ribbon
    mango_studio/          # caps: [] — immediate-mode Blueprint 2D, Inspector, Library, Share/QR, Validator, Palette, Gamepad modals
    mango_steam/           # thin FFI (~25 funcs from steam_api_flat.h, --asan tested)
    mango_os/              # thin clipboard / file dialog / open URL hooks (if not yet upstream in F4)
  apps/
    mango_mac/             # Apple Silicon Metal + CoreAudio desktop app (~150 LOC glue)
    mango_linux/           # Steam Deck / Linux Vulkan + Pulse/ALSA app (~150 LOC glue)
    mango_win/             # Windows D3D11 + WASAPI + XInput app (~150 LOC glue)
    mango_web/             # Phase 5 zero-import Wasm32 target (post Fletch M52 / F4)
  tools/
    convert_assets/        # offline Draco->uncompressed GLB + Opus->QOA/MP3 manifest check
```

**Note on cross-engine parity:** Because M51–M53 already kept `LevelData`, `ClearCheck`, `GhostPoint`, and dynamic `SensorZoneData` mood triggers declarative and engine-agnostic, **all 35 campaign stages (`1-1..7-5`) and every user `smw1z.` / `smwp1z.` code load identically** in both the TS/Three.js build and the Blood/Fletch binary from Day 1.

---

## 6. Phased Rewrite Roadmap & Kill/Go Gates (~10–15 Weeks)

| Phase | Est. Effort | Deliverable & Exit Gate |
|---|---|---|
| **0. Asset Pipeline & Fletch `F1`–`F3`** | 2–3 wks | Offline script converts `48` Draco `.glb` -> uncompressed `.glb` (`~3.67 MB`) and checks audio (`mp3` or `qoa`). Land `GpuMeshId`, HDR `RGBA16F` + depth RT, AgX, Dual-Kawase bloom, tilt-shift DoF, fog, and custom 3D shader hook in `jonathanperis/fletch`. |
| **1. `mango_core` (Pure Simulation)** | 2 wks | Port `LevelData`, `smw1z` codec, `ClearCheck`, 2.5D physics, all entities/contraptions, and all 35 stages (`caps: []`). **Gate:** `blood test` matches TS physics invariants + `FRPL` replays + `--prove` on physics step. |
| **2. `mango_render` World 1 Vertical Slice** | 2 wks | Render `1-1` Sunpetal Meadow natively on Mac M1 Metal + `Headless.Software` golden PNGs with clay materials, waterfall, shadows, skybox IBL, AgX, bloom, DoF, and QOA/MP3 audio. **HARD KILL/GO GATE:** side-by-side visual parity >= current WebGL2 build at locked `60–120 fps`. |
| **3. Remaining 6 Biomes + `mango_steam`** | 2–3 wks | Port Canopy Glade, Magma Basalt, Cloudspire Skyway, Obsidian Keep, Frostbite Glacier, Starlight Whimsy, mood zones, 3D ghost ribbon, and `pkg/mango_steam` (`--asan`). **Gate:** all 35 stages playable end-to-end on Mac + Steam Deck Linux build (`< 30 MB` binary + assets). |
| **4. `mango_studio` (Full Native Editor)** | 3–4 wks | Build `F5` widgets and port Blueprint 2D, 3D Direct-Edit gizmos, Inspector, Outline, Layers, Library, Course Packs, Share/QR, Validator, Undo/Redo, and zero-mouse Steam Deck modal navigation. **Gate:** build, clear-check seal, publish, download, and remix a stage via Steam Workshop on real hardware. |
| **5. Windows D3D11 + `mango_web` Wasm32** | 1–2 wks | Verify Windows D3D11 WARP + Steam Deck native AppImage/depot. Cut GitHub Pages over from TS/Three.js to zero-import `mango_web` Wasm32 once Fletch `PKG-04` and growable staging buffers land. |

---

## 7. Strategic Options Comparison

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **A. Big-Bang 100% Rewrite (Desktop + Web together)** | Single codebase immediately. | Blocks Web launch on Fletch `PKG-04` + dynamic WebGPU staging buffers; higher schedule risk. | Skip |
| **B. 100% Rewrite, Native-First (Keep TS Web live until Phase 5)** | Full Electron-free Steam win (`~20–30 MB`, `< 200 ms` boot, `F1`–`F5` improve Fletch for every future game); zero regression risk on live GitHub Pages; hard Phase 2 visual gate protects sunk cost. | Temporary dual-maintenance during Phases 1–4 (mitigated by shared declarative `smw1z` stage data). | **Recommended** |
| **C. Hybrid (Blood physics Wasm inside TS/Three.js)** | Zero renderer rewrite. | Keeps `264 MB` Electron + Chromium + JS GC pauses + Three.js shader debt — misses the point of owning Blood/Fletch. | Reject |

---

## 8. Immediate Next Decision

Nothing in `super-mango-whimsy` or `jonathanperis/fletch` has been modified for a rewrite. To begin **Phase 0** when ready:

1. Confirm **Option B** (native-first 100% rewrite, keeping live TS Web up until Phase 5).
2. Confirm whether to run Blood `0.0.22` builds on your **Mac Mini** (already equipped for Fletch Metal + ASan) or also install Blood `0.0.22` on this Linux VPS.
3. Green-light starting **Fletch `F1` (`GpuMeshId` static buffers)** + the offline Draco-decompress / audio-check script as the first atomic milestone.
