---
name: world-biome-pipeline
description: >-
  End-to-end 6-stage runbook for building, polishing, verifying, and shipping a
  new World biome in Super Mango Whimsy (PBR baking, DSP + Lyria 3 audio,
  zero-program-delta Three.js wiring, 48px showcase templates, 5-shot CDP QA,
  and live click-gesture E2E). Use when adding, upgrading, or visually verifying
  a World biome.
---

# Super Mango Whimsy — World Biome Pipeline

## Stage 1: Concept Lock & Palette Extraction
- Confirm the locked Nano Banana 3 concept sheet for the target world before writing code.
- Extract concrete strata hexes (`humus`, `clay`, `loam`, `umber`), `turfTint`, `foliageSssTint`, `bottomBounceColor`, lighting preset, fluid mode, and 5–8 hero prop silhouettes.

## Stage 2: Lazy PBR Textures & DSP Audio First
- Add `bake_<biome>()` in `scripts/textures/bake_biome_pbr.py` and run `--only <biome>` to bake seamless 512×512 WebP sets under `public/textures/`. Verify toroidal seam values are near 0 and total texture kit stays compact (~120–180 KB).
- Add `gen_amb_<biome>()` (10s seamless) and `gen_bgm_<biome>()` (16s integer-beat DSP fallback) in `scripts/audio/generate.py`, register both in `SOUND_MANIFEST`, and run `--only amb_...,bgm_...`.
- Register both stems in `BIOME_AUDIO_STEMS` (`src/audio/audioManager.ts`) and wire `BIOME_THEMES.<id>` (`src/themes/registry.ts`). Keep World 1 (`SOUND_STEMS`, 38 stems) strictly isolated.

## Stage 3: Zero-Program-Delta Rendering Rules
- Drive biome atmosphere/fluids/terrain via uniforms & existing shader caches (`waterShader.ts` `uFluidMode`, `dioramaScene.ts` sky uniforms, `worldBuilder.ts` `createOrganicEarthMaterial` / `buildSculptedCliffGeo`).
- **Standalone clay meshes:** Wrap every standalone `createBackdropClayMaterial` mesh (e.g., waterwheels, cloud decks, pinwheels) in a 1-instance `THREE.InstancedMesh` with identity matrix + white instance color so it reuses the instanced `clay-backdrop-v1` program instead of compiling a duplicate program.
- **Batching order:** Call `batcher.add(...)` strictly **before** `batcher.build(...)`.
- **Static matrix freeze:** Register every animated setpiece node (`waterwheels`, `lilypads`, `butterflies`, `pinwheels`, `skyLanterns`) in `markDynamicSubtree(...)` before `worldGroup.traverse` sets `matrixAutoUpdate = false`.
- **Biome parity guards:**
  - `src/gameplay/particles.ts`: tint `_splashMat` & pool `instanceColor` for the biome fluid (`lava`, `cloud_sea`, etc.) and handle custom `moteKind` in `isSporeOrEmber`.
  - `src/gameplay/entities/index.ts` & `platforms.ts`: lazily acquire biome normal map via `sharedAssetVault`, release it in `dispose()`, and hide/re-tint the default wooden `slab` when custom floating platforms replace it.
  - Anchor foreground props (e.g., ferns) to solid floor rocks/boulders rather than floating in lower negative space so `/editor/`'s straight-on viewport looks grounded too.
  - Guard biome-incompatible meadow props (`waterwheel`, `lilypad`, `waterfall_rocks`, `spillway_culvert`, `plungeFoam`, `shrine_portal`, `viaduct_arch_finale`, `fg_fern_frond`).

## Stage 4: Template & Unit-Test Fast-Pass Checklist
- Use exact `TILE_SIZE = 48` grid math (multiples of 16 px; platform width = `tile_width * 48`).
- `BirdData` uses `base_y` (not `y`).
- Keep `>= 16px` horizontal clearance between interactive ground props (`bouncepad`, `wonder_bud`) and terrace overhangs.
- Place a 1-tile step-down terrace (`tile_height: 1`) immediately right of tall (`tile_height >= 2`) goal podiums so `tests/softLockFixes.test.ts` finds zero enclosed right-edge pockets.
- Update expected `STARTER_TEMPLATES.length` in `tests/editorState.test.ts`.
- Compact share-code codec omits default `fluid`; assert `resolveLevelFluidKind(decoded)` (not `decoded.fluid`).
- For landing/bounce unit tests on `MangoPlayer`: attach `PhysicsWorld.createSync(level)` via `player.setPhysicsWorld(...)` and use `groundWy = FLOOR_Y - 32` (`PLAYER_FRAME_H 48 - PLAYER_FLOOR_SINK 16`).
- Run `bunx tsc --noEmit && bun test --timeout 15000 && bun run build && du -sb dist`.

## Stage 5: Parameterized 5-Shot Visual QA vs Concept Sheet
- Run `bun scripts/verify-e2e.mjs --no-build --no-unit` (confirm World 1 `programs` delta = `0`, net payload `< 4.0 MB`).
- Run the reusable helper (captures 4 gameplay views + `/editor/` Split view, checks `200` on expected textures/audio, `0` leaked cross-biome assets, `maxProgs <= 55`, and `0` console/WebGL errors):
  `bun .agents/skills/world-biome-pipeline/scripts/capture_world_shots.mjs --template <id> --biome <biome_id> --expect <csv> --forbid <csv> --shots <json> --out-dir <dir>`
- `capture_world_shots.mjs` paces `requestAnimationFrame` (`120ms`) to prevent SwiftShader GPU-queue backpressure, uses `rAF`-tail canvas snapshots for gameplay shots (pausing `rAF` during PNG readback), and full `Page.captureScreenshot` (with `rAF` paused + canvas fallback) for `/editor/` Split view and `--live-url`.
- Open all 5 PNGs via `read_file` alongside the concept sheet and fix defects before committing.

## Stage 6: Ship, Optional Lyria 3 BGM & Live Click-Gesture E2E
- Commit code on `main` (conventional message, zero AI attribution) and push to `origin main`.
- If paid Lyria 3 BGM is approved (`$0.04` upfront per world), dispatch ONE delegate task on the Mac Mini host to pull `origin main`, source `.env.local` (never echo secrets), run `python3 scripts/audio/generate.py --use-gemini --only bgm_<stem>`, verify LUFS/seam + `tsc`/tests/build, and commit/push ONLY `public/audio/bgm_<stem>.{ogg,mp3}`.
- Pull on `t3-dev`, confirm `dist/ < 12.0 MB`, watch GitHub Pages via `gh run watch <run-id> --exit-status`.
- Verify `HTTP/2 200`, updated `last-modified`, matching live JS bundle hash, SHA-256 live audio bytes, and run `capture_world_shots.mjs --live-url <url>` to confirm `audioState: "running"`, `0` leaks, and visually verify the live screenshot before reporting & pausing for user approval.
