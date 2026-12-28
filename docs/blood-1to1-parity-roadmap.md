# Super Mango Whimsy — Blood + Fletch 1:1 Parity Roadmap

This document tracks the 6-milestone execution plan to bring the Blood + Fletch port (`/blood/`, `/blood/editor/`, and native desktop `mango_mac` / `mango_linux` / `mango_win`) to verified 1:1 parity with the original Three.js + TypeScript game (`src/`, ~125.6k LOC).

> **Hard Gate:** Original Three.js remains live and untouched at `https://jonathanperis.dev/super-mango-whimsy/` and `/editor/` throughout all 6 milestones. Flipping `/` or `/editor/` requires explicit approval after Milestone 6 completes.

## Non-Negotiable Invariants & Budgets

- **Repo boundary:** Only `/home/dev/Projetos/jonathanperis/super-mango-whimsy` is edited (`super-mango-editor` and `fletch` stay read-only; engine gaps are filed to the Fletch thread `thread:import:48598984abf2bad50ee61064b232870a`).
- **Pure capabilities:** `mango_core`, `mango_render`, `mango_studio`, and `mango_web` keep `caps: []` and `test_caps: []`.
- **Bundle & payload budgets (every PR):**
  - `dist/` total `< 12.0 MB`
  - `dist-steam/` total `< 12.0 MB`
  - `dist/blood/wasm/mango_web.wasm.gz` decompressed raw `< 4.0 MB` and `0` WebAssembly imports
  - Reachable JS bundles from `dist/blood/index.html` and `dist/blood/editor/index.html` contain `0` Three.js imports/chunks
  - World 1 initial network payload `< 4.0 MB` with `0` leaked non-World-1 textures, models, or pre-gesture audio files
- **Runtime gates (every PR):**
  - Live Chrome 159 Metal WebGPU & WebGL2 CDP (`scripts/verify-blood-web-cdp.mjs`): `ok: true`, `~60 FPS`, `0` console/page/request/GPU/QA errors, `inputMotionOk: true`
  - Native Apple Silicon M1 Metal (`mango_mac --release`): `m_fail=0`, `t_fail=0`, `audio_fail=0`, `frame_failed=false`, `bench_failed=false`, `render_ms < 5.0 ms`, bit-exact cold vs warm
- **Adversarial side-by-side QA:** Every visual milestone compares live Three.js (`/`) and live Blood (`/blood/`) at identical camera poses and viewports across WebGPU, WebGL2, and native Metal.
- **Spend & hygiene:** `$0.00` paid API spend, rebase-only merges, zero AI attribution trailers, zero shell `sleep` polling, clean `/tmp` after every hardware audit.

## Milestones (PR #30 → PR #35)

| Milestone | PR | Target Parity | Scope | Status |
| --- | --- | --- | --- | --- |
| 1 | PR #30 | ~55% → ~68% | 1:1 Web + Desktop Audio (`audioManager.ts`), `SMW_TURF_CLAY_WGSL` + upgraded `SMW_CLAY_STRATA_WGSL` / `SMW_BACKDROP_CLAY_WGSL`, waterline wetness, `7-1` fish scale `0.48`, `3-1` shared `7.2m` chain piers | `in_progress` |
| 2 | PR #31 | ~68% → ~78% | 1:1 Particles & VFX (`particles.ts`, 22 emitters + 7-biome weather), interactive water wake (`waterShader.ts` + `interactionField.ts`), kinetic entity animations (bouncepad recoil, bridge impulse/shatter, checkpoint unfurl, Goal sunburst, enemy/hazard telegraphs, key trail) | `pending` |
| 3 | PR #32 | ~78% → ~88% | Handcrafted World 1 (`worldBuilder.ts`: act color progression, spillway/mill/belfry/gantry/shrine/viaduct setpieces, animated waterwheels & clouds, full grass shell & flora density) + Worlds 2–4 (`canopyGlade.ts`, `magmaBasalt.ts`, `cloudspireSkyway.ts`) | `pending` |
| 4 | PR #33 | ~88% → ~95% | Handcrafted Worlds 5–7 (`obsidianKeep.ts`, `frostbiteGlacier.ts`, `starlightWhimsy.ts`) + PostFX, lighting & all 5 mood presets (`postProcess.ts`, `volumetrics.ts`, `dioramaScene.ts`) | `pending` |
| 5 | PR #34 | ~95% → ~98% | All 35 campaign stages parity audit (`1-1..7-5`), Studio `/blood/editor/` 1:1 parity, HUD/control/gamepad/touch/responsive edge parity | `pending` |
| 6 | PR #35 | ~98% → 100% (flip gate) | Fletch upgrades (additive blend mode, GPU/instanced skinning, Round 12 Metal color/stippling/encoder fixes), paired `/` vs `/blood/` A/B dossier in `docs/blood-ab-benchmark.md` — **STOP before flipping `/`** | `pending` |

## Pending Fletch Thread Dependencies (`thread:import:48598984abf2bad50ee61064b232870a`)

1. Additive / custom blend modes in `RenderState3D` (for clean sun shafts, torch/lantern halos, Goal sunburst, Wonder ribbons, sparkle particles).
2. GPU skinning / instanced skinned meshes (independent per-enemy animation clips/phases without CPU vertex uploads).
3. Round 12 Metal observations: untextured vertex-color prop saturation/luminance parity, KTX2 terrain overhang/snow-cap stippling, and render-encoder consolidation (`encoders=13` vs `4` baseline).
