# Super Mango Whimsy — Blood + Fletch 1:1 Parity Roadmap

This document tracks the 6-milestone execution plan to bring the Blood + Fletch port (`/blood/`, `/blood/editor/`, and native desktop `mango_mac` / `mango_linux` / `mango_win`) to verified 1:1 parity with the original Three.js + TypeScript game (`src/`, `129,523` LOC vs `39,239` LOC in `blood/`).

> **Hard Gate:** Original Three.js remains live and untouched at `https://jonathanperis.dev/super-mango-whimsy/` and `/editor/` throughout all 6 milestones. Flipping `/` or `/editor/` requires explicit approval after Milestone 6 completes.

## Non-Negotiable Invariants & Budgets

- **Repo boundary:** Only `/home/dev/Projetos/jonathanperis/super-mango-whimsy` is edited (`super-mango-editor` and `fletch` stay read-only; engine gaps are filed to the Fletch thread `thread:import:48598984abf2bad50ee61064b232870a`).
- **Pure capabilities:** `mango_core`, `mango_render`, `mango_studio`, and `mango_web` keep `caps: []` and `test_caps: []`.
- **Hygiene & isolation checks (every PR):**
  - `dist/wasm/mango_web.wasm.gz` has `0` WebAssembly imports (sizes logged informationally; no arbitrary raw Wasm / `dist/` / `dist-steam/` caps)
  - Reachable JS bundles from `dist/blood/index.html` and `dist/blood/editor/index.html` contain `0` Three.js imports/chunks
  - `0` leaked non-World-1 textures, models, or pre-gesture audio files on World 1 initial load
- **Runtime gates (every PR):**
  - Live Chrome 159 Metal WebGPU & WebGL2 CDP (`scripts/verify-blood-web-cdp.mjs`): `ok: true`, `~60 FPS`, `0` console/page/request/GPU/QA errors, `inputMotionOk: true`
  - Native Apple Silicon M1 Metal (`mango_mac --release`): `m_fail=0`, `t_fail=0`, `audio_fail=0`, `frame_failed=false`, `bench_failed=false`, `render_ms < 5.0 ms`, bit-exact cold vs warm
- **Adversarial side-by-side QA:** Every visual milestone compares live Three.js (`/`) and live Blood (`/blood/`) at identical camera poses and viewports across WebGPU, WebGL2, and native Metal.
- **Spend & hygiene:** `$0.00` paid API spend, rebase-only merges, zero AI attribution trailers, zero shell `sleep` polling, clean `/tmp` after every hardware audit.

## Milestones (PR #30 → PR #36)

| Milestone | PR | Target Parity | Scope | Status |
| --- | --- | --- | --- | --- |
| 1 | PR #30 | ~55% → ~68% | 1:1 Web + Desktop Audio (`audioManager.ts`), `SMW_TURF_CLAY_WGSL` + upgraded `SMW_CLAY_STRATA_WGSL` / `SMW_BACKDROP_CLAY_WGSL`, waterline wetness, `7-1` fish scale `0.48`, `3-1` shared `7.2m` chain piers | `done` (`e6c24ed`, M1 **PASS**: `60.08 fps` WGPU / `60.04 fps` WGL2, `2.76 MB` W1, `3.35 ms` Metal, `9/9` shaders, `0.27%` `5_1.png` dark px, `0.0000` MAE) |
| 2 | PR #31 | ~68% → ~78% | 1:1 Particles & VFX (`particles.ts`, 22 emitters + 7-biome weather), interactive water wake (`waterShader.ts` + `interactionField.ts`), kinetic entity animations (bouncepad recoil, bridge impulse/shatter, checkpoint unfurl, Goal sunburst, enemy/hazard telegraphs, key trail) | `done` (`f63f57a`, M1 **PASS**: `60.23 fps` WGPU / `60.26 fps` WGL2, `2.79 MB` W1, `4.16 ms` Metal, `9/9` shaders, `0.27%` `5_1.png` dark px, `0.0000` MAE) |
| 3 | PR #32 | ~78% → ~88% | Handcrafted World 1 (`worldBuilder.ts`: act color progression, spillway/mill/belfry/gantry/shrine/viaduct setpieces, animated waterwheels & clouds, dense 3D grass blades, ruined mossy arches/mushrooms/bushes, remove anomalous lower-cliff green rock) + Worlds 2–4 (`canopyGlade.ts` organic trunks/vines/soil cutaway, `magmaBasalt.ts` dusk gradient/smoke plumes/glowing lava domes/warm basalt, `cloudspireSkyway.ts` emerald-on-limestone turf) | `done` (`3db86c6`, M1 **PASS**: `60.02 fps` WGPU / `60.15 fps` WGL2, `2.67 MiB` W1, `3.88 ms` Metal warm, `pngs=7/7`, `0.34%` `5_1.png` dark px, W1 luminance within `+3.3%..+6.0%` of Three.js, `0.0000` MAE) |
| 4 | PR #33 | ~88% → ~95% | Handcrafted Worlds 5–7 (`obsidianKeep.ts`, `frostbiteGlacier.ts`, `starlightWhimsy.ts` cotton-candy swirl trees/crystals/curved star-lanterns/ringed islands/gold rim stars) + PostFX, lighting & all 5 mood presets (`postProcess.ts` exposure/ACES contrast/cerulean sky/grounded shadows, `volumetrics.ts` translucent cyan waterfalls + deeper shoreline wetness, `dioramaScene.ts`, Goal volumetric starburst rays) + 5 folded PR #32 M1 visual delta fixes (neutral enemy shadow disc, smooth W6/W7 water shaders, clean W3 magma smoke plumes, moody W5 stone, emerald W4 skyway turf) | `done` (`dc2fa0a`, M1 **PASS**: `60.26 fps` WGPU / `59.99 fps` WGL2, `2.80 MB` W1, `4.15 ms` Metal warm, `shaders=9/9`, `pngs=7/7`, `5_1.png` `1.55%` WGPU / `1.07%` Metal, all 5 folded PR #32 fixes PASS, HUD-free Metal/WGPU sat Δ `0.001`) |
| 5 | PR #34 | ~95% → ~98% | All 35 campaign stages parity audit (`1-1..7-5`: P-Switch channels, authored `launch_vy`, brown/green vines), Studio `/blood/editor/` zero-Three.js `StudioHostActions` parity (`ClearCheck`, `CoursePackRunner`, `CustomPrefabs`, `ShareCard`, slow-mo, single-step, Wonder preview, edit-here), + 6 folded PR #33 M1 visual fixes (skinned `bird`/`faster_bird`/`jumping_spider`/`faster_fish`, silver steel spikes/saws/axes, biome spider carapaces, moody W5 keep + flat lancet rose window + Wonder Flower pedestal, softened hero landing ring, aligned 3-way world CDP cameras) | `done` (`3f00df8`, M1 **PASS**: `60.11 fps` WGPU / `53.26 fps` WGL2, `846.6 ms` cold start, `2.81 MB` W1, `4.91 ms` Metal warm, `shaders=9/9`, `pngs=7/7`, `0.0000` MAE, `5_1.png` `6.94%` WGPU / `3.78%` Metal, all 6 PR #33 fixes verified) |
| 6 | PR #35 + PR #36 | ~98% → 100% (flip gate) | Fletch `v0.1.0-beta.12` modular 8-package DAG → `v0.1.0-beta.13` (`1fe2599e`) `BlendMode3D.Additive` VFX & HDR untextured vertex-color linear decode, Worlds 1–4 handcrafted landmarks, Studio Split `341×565` framing, exact 1:1 clear-rank parity, PR #34 & PR #35 M1 visual fixes, and final paired `/` vs `/blood/` A/B dossier in `docs/blood-ab-benchmark.md` — **STOP before flipping `/`** | `done` (`c26ae41` + `0b1ac28`, M1 **PASS**: `59.98 fps` WGPU / `60.15 fps` WGL2, `2.81 MB` W1, `0` leaks/errors, SwiftShader auto-fallback `webgl2` `0%` black, `4.23 ms` Metal warm, `shaders=9/9`, `pngs=7/7`, cold-vs-warm MAE `0.0000`, `/blood/editor/` Split + Playtest + Wonder Mode PASS, `/` & `/editor/` untouched Three.js) |

## PR #30 Mac Mini M1 Side-by-Side Visual Deltas (Tracked into Milestones 3–4)

1. **[P0 — Global]** Over-exposed tone curve, pale sky zenith (`RGB 211/211/210` vs Three.js cerulean `157/173/185`), bright terrain/cliffs (`+45–70%`), and weak grounded contact/cast shadows (makes `5-1` read pale lilac-grey instead of moody Obsidian Keep).
2. **[P0 — Worlds 2, 3, 7]** Backdrop & hero-prop silhouette parity: W2 organic trunks/hanging vines/layered leaf overhangs/soil cliff cutaway; W3 violet-to-amber dusk gradient/volumetric smoke plumes/lava domes/burgundy-lit basalt; W7 starry aurora sky/swirl trees/curved star-lanterns/ringed floating islands/gold 3D rim stars.
3. **[P1 — World 1]** Dense wind-swaying 3D grass blades, red spotted mushrooms, bushes, ruined mossy stone archways, textured checkpoint/goal arches, and remove anomalous lone green-topped rock centered on the lower dirt cliff face.
4. **[P1 — Fluid & Atmosphere]** Translucent cyan waterfall sheets with misty spray foam + wider/deeper `compute_clay_water_mask` shoreline wetness contrast once exposure drops.
5. **[P2 — Goal & World 4]** Volumetric starburst rays behind the Goal Star and fresher emerald-on-limestone `CloudMarble` contrast in `4-1`.

## Fletch Thread Dependencies (`thread:import:48598984abf2bad50ee61064b232870a`) — Status

- **Resolved in Fletch `v0.1.0-beta.13` (`1fe2599e`, integrated in PR #36 `0b1ac28`):**
  1. Hardware additive blending (`RenderState3D.additive()` / `BlendMode3D.Additive`) wired onto `goal_halo_gpu`, luminous-biome `aurora_gpu`, `wonder_ribbons_gpu`, `bloom_ring_gpu`, `scratch_glint`, and glowing-biome `scratch_ambient`.
  2. HDR untextured vertex-color linear decode + slope-scaled shadow bias (plus explicit linear decode in `SMW_BACKDROP_CLAY_WGSL` and removal of duplicate sRGB→linear encodes).
- **Optional / future non-blocking items:**
  1. GPU skinning / instanced skinned meshes (`v0.1.0-beta.14`+) for independent per-enemy animation clips/phases without CPU vertex uploads.
  2. Metal render-encoder consolidation (`encoders=13` vs `4` historical baseline) and `5_1` native Metal dark-level/contrast parity (`WGPU vs Metal` MAE `27.40`).

## Flip Gate Status

All 6 milestones (`PR #30` → `PR #36`, `main` @ `0b1ac28`) are complete, deployed, and hardware-verified on Apple Silicon M1 at `/blood/` and `/blood/editor/` (see [blood-ab-benchmark.md](./blood-ab-benchmark.md)). Original Three.js remains live and untouched at `/` and `/editor/` pending explicit approval to flip default routes.
