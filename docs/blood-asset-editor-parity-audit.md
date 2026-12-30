# Blood vs Three.js Asset, Audio & Studio Parity Master Dossier

Source of truth: original Three.js implementation (`src/`, `public/`).
Target: Blood Web (`/blood/`, `/blood/editor/`) and Blood Native (`mango_core`, `mango_render`, `mango_studio_core`, `mango_studio`, `mango_runtime`).

## Non-Negotiable Guardrails
- Keep `/` and `/editor/` untouched Three.js (`htmlWasm=false`, `wasmInJs=[]`, `window.__SMW_BLOOD_WEB__ === undefined`).
- Keep `/blood/` and `/blood/editor/` free of Three.js (`threeHits=[]`).
- Keep World 1 `1-1` initial load free of non-W1 assets (`leakedNonW1Assets === []`).
- Keep `caps: []` / `test_caps: []` on `mango_core`, `mango_render`, `mango_steam`, `mango_studio_core`, `mango_studio`, `mango_web`.
- Wasm32: `imports === 0`, `exports === 43`.
- No `.contains("...")` WGSL literal tests; no edits to sibling repos; no `blood update`.

## Inventory Baseline (Verified on Disk)
- **48 `.glb` models** (`14` in `public/models/characters/`, `34` in `public/models/world/`; 48 byte-identical copies in `desktop/assets-blood/models/`).
- **56 `.webp` textures** in `public/textures/` + **16 desktop-only `.ktx2`** (`13` Poisson height maps + `3` craft micro-maps = **72 `.ktx2`** in `desktop/assets-blood/textures/`).
- **50 `.mp3` (+ 50 `.ogg` mirror) audio stems** in `public/audio/` (`7` ambients, `9` BGMs, `34` SFX = `ALL_AUDIO_STEMS`).
- **Original Editor:** `37,002` LOC across `38` files (`src/editor/**` + `editor/index.html`).

---

## Wave Plan

### PR #92 — Asset, Model, PBR Texture & Shared Entity Simulation Parity (Part 1, merged `0c7d36f`)
- [x] **P0:** Web W1 phases `1-2..1-5` call `ensureExtraModels()` without leaking non-W1 assets on `w1_p1` boot (`src/web-blood/shell.ts`).
- [x] **P0:** `bird` & `faster_bird` 90° yaw fix (`Math.PI - 0.34 / 0.34`) + live `en.vx` facing + `1.35x` `faster_bird` animation phase (`scene_entities.blood`).
- [x] **P0:** `faster_fish` scale fix (`0.48 -> 0.88`, static `0.36 -> 0.72`), explicit `FwEnemy.is_fast`, `FishData` authored `vx`/`patrol_x0`/`patrol_x1`, `MouthGasp`/`EyeWide` morph driving, `Swim`/`Breach`/`ApexFlip` clip switching, lava biome fish tint (`fletch_world*.blood`, `scene_entities.blood`, `assets.blood`).
- [x] **P0:** `star_yellows` pickup hides visually in 3D playtest (`FW_SENSOR_RED_STAR` + `FW_SENSOR_STAR_POWER` check in `scene_entities.blood`).
- [x] **P1:** Atlas `.Clamp` wrap mode on `meadow_flora_atlas` and `hero_props_atlas*` in both `register_ktx2` and `register_rgba8_retained` (`assets.blood`).
- [x] **P1:** Prop PBR map patching fix (`stone_arch`, `wooden_fence`, `ladder_rail_post`, `ladder_rung`, `bridge_anchor_bracket`, `signpost`, `waterwheel`, `bridge_plank`, `bridge_post`, `rope_segment`, `float_platform`), `disable_vcol` vertex-color reset matching Three.js `vertexColors = false` on the 5 atlas props (`signpost`, `waterwheel`, `bridge_plank`, `bridge_post`, `float_platform`), + `last_patched_model_count` re-patch on lazy load (`assets.blood`, `scene.blood`).
- [x] **P1:** Non-W1 floating platform biome textures (`canopy_leaf_*`, `basalt_cap_*`, `cloud_turf_*`, `castle_cap_*`, `glacier_snow_*`, `whimsy_cap_*`) + Canopy Glade bridge bark textures (`scene_entities.blood`).
- [x] **P1:** Bobbing `lilypad.glb` placement (1 per merged contiguous water-gap interval `<= 0.75m`) in Meadow & Canopy water gaps (`scene_entities.blood`).
- [x] **P1:** Sub-material tinting via `GpuModelPart.is_tintable` for `star.glb` (preserve eyes) and `checkpoint_flag.glb` (tint banner only) (`assets.blood`).
- [x] **P1:** `jumping_spider` keep native orange/red clay palette (no biome carapace recolor) + dynamic `Telegraph`/`Jump`/`Walk` clip switching (`assets.blood`, `scene_entities.blood`).
- [x] **P1:** `cloud_abyss` zone classification (`FW_ZONE_CLOUD_ABYSS`, never `FW_ZONE_WIND`) (`fletch_world*.blood`).
- [x] **P1:** `cam_lookahead_vx_factor` & `cam_lookahead_max` physics overrides (`fletch_world*.blood`, `camera_rig.blood`, `mango_web/main.blood`, `mango_runtime/host.blood`).
- [x] **P1:** Elevated `Bouncepad` visual Y seated on `terrace_top_y_at_px` (`scene_entities.blood`).
- [x] **P1:** `PlacedPropData.flip_x` & `z_layer` parsing and rendering (`stage_visual.blood`, `terrain.blood`).
- [x] **P1:** `PlatformData.material` visual cap tint override (`stage_visual.blood`, `terrain.blood`).
- [x] **P1:** `trackId`/`trackOffset` support on `coins`, `spiders`, `jumping_spiders`, `birds`, `faster_birds` (`fletch_world*.blood`, `stage_visual.blood`, `scene_entities.blood`).
- Verified Wasm32 (`public/wasm/mango_web.wasm.gz`): `1502800` B gz / `3969357` B raw (`gzSha256=4fc0540a061bcf3f9dd3e50d3f09c66514df7b0c274eb29fb366fc7a09f65604`, `rawSha256=4791f758c15a0b7765bc567ab3de50aa293f8bcfb93edef10612e52ef92e6e0e`), `imports=0`, `exports=43`; `w1_p1=36` models (`leakedNonW1Assets=[]`), `w1_p2=48` models (both `selectStage` and direct load), `5_1` `gameplayDarkY18Pct=6.665%`.

### PR #93 — Asset & Visual Attachment Parity (Part 2, merged `aa0a479`)
- [x] **P1:** Pruned unused dead VRAM texture loads (`grass_turf_rough`, `terracotta_clay_albedo`, `river_boulders_albedo`, `canopy_bark_height` on Web; plus `craft_thickness_sss` on Desktop — files kept on disk; Web `w1_p1` `texturesLoaded: 24 -> 21`).
- [x] **P1:** Dedicated sculpted `SharedKitMeshes` geometry for Keys (`clay_key_gpu`), P-Switches (`p_switch_base_gpu` + `p_switch_cap_gpu` with embossed `P`), Secret Stashes (`secret_stash_ring_gpu`), and Boss Crowns (`boss_crown_gpu`). Confirmed `bouncepad.glb`/`flame.glb`/`butterfly.glb`/`checkpoint_flag.glb` contain `skins=0` rigid-node clips and are animated via Blood's dedicated procedural spring/flicker/flap/wave drivers.
- [x] **P1:** Enemy/Hazard/Wonder craft attachments (`bridge_post_collar_gpu`, `axe_crest_gpu`, `saw_bed_gpu`, `wonder_plinth_gpu`, Jumping Spider `TelegraphGlint`, Faster Bird `WingWisp`, Wonder Fish `WhimsyHalo`, Flame `CoronaGlint`, SensorZone top lintel & central orb).
- [x] **P2:** Hazard & water actor Z-lane separation (`circular_saw` `+0.14`, `axe_trap` `+0.08`, `fish`/`faster_fish` `+0.12`).
- [ ] **Remaining deferred:** Unify `*_rough` -> `*_height` naming across Web/Native (`organic_earth_rough`, `terracotta_clay_rough`, `hero_props_atlas_mask`, `felt_wool_normal`, `terracotta_clay_normal`) and remaining micro-attachments (`AxeSwingSmear`, `SawSpeedBlurHalo`, `FloatIslandSkirt`, `FloatRailBogie`, `FloatCrumbleSeams`).
- Verified Wasm32 (`public/wasm/mango_web.wasm.gz`): `1507009` B gz / `3983378` B raw (`gzSha256=c916d52141c7b1e1cae959998f3ff878eb59257e347f83cc458442c56f0b1e8c`, `rawSha256=02dc1f7a49e5438e382c3dd8c24dfa65ead2afb7aee3ad41e4bfc17ec907be3a`), `imports=0`, `exports=43`; `w1_p1=36` models / `21` textures (`leakedNonW1Assets=[]`), `w3_p1=48` models / `26` textures, `5_1` `gameplayDarkY18Pct=6.628%`.

### PR #94 — Audio & DSP Parity (Core + Web + Native)
- [x] **P0 (Native):** Kill 60 Hz `saw_whir.mp3` voice spam (`0.42s` cooldown on `AudioFeedbackTracker`); fix 3D listener positioning (`cam_rig.cam_x, cam_rig.target_y, 4.5` instead of dead-center mono); wire `extra_life.mp3`; add volume/mute controls (`KeyM`, `toggle_mute()`, `set_volumes()`, `apply_bus_volumes()`).
- [x] **P0 (Core/Web/Native):** Emit stomp SFX for armored/boss non-lethal hits & Wonder `faster_fish` bounces (`stomp_bounced`, `en.is_fast || abs(vx) >= 2.3`, plus deferred landing `stomp_combo` reset so solid `npc()` enemy colliders stop breaking air stomp chains & 4x 1-UP rewards).
- [x] **P0 (Web):** Remove pre-gesture `audio.prewarm()`; add `visibilitychange` suspend/resume (removed in `dispose()`); procedural synth fallback during SFX decode; stop Studio Edit BGM leak (`autoMusic: false`, `stopMusicForEdit(0.25)`).
- [x] **P1 (Core — partial):** 4x stomp combo 1-UP (`extra_life_gained` on `MangoFletchStepReport` + `sess.lives` increment).
- [x] **P1 (Web — partial):** Major pentatonic coin combo `[0,2,4,7,9,12,14,16,19]` / `1400ms`; default volumes `0.78/0.36/0.90/0.24`; W2–W7 single-BGM dynamic mix scaling; `KeyM` mute + `super_mango_audio_v1` `localStorage` persistence (with `smw_audio_volumes_v1` read fallback); `pause_open` on Esc/Start (`hSnap.paused` `false -> true`); Wonder `2600Hz` shimmer shelf & enter/exit cues; `0.026s` MP3 loop trim & `0.65s` crossfades; warmth EQ (`lowshelf` 175 Hz `+1.8 dB`); Studio cues (`place`/`erase`/`undo`/`redo`).
- [x] **P1 (Native):** Replace `.AutoOnSfx` with `.Manual` bus ducking (`0.36/0.04/0.55`) with timed `duck_timer` release + reset on biome swap; `swap_biome_music` keeps all 34 decoded SFX slots resident across all 13 biome switches; wire movement/event flourishes (`wall_jumped`, `is_rolling`, `is_backflipping`, `is_side_flipping`, `is_fast_falling`, Wonder exit).
- [ ] **Remaining deferred:** 10-surface `get_surface_audio_profile` static-terrain foley lookup; per-entity X stereo pan; continuous waterfall & saw proximity ambient loops; micro-cues (ledge vault, vine mantle, lava sear, fish dive splash, P-Switch 2s warn, goal locked, drown hurt, distinct Key vs P-Switch cues, native `pause_open`); W1 3-stem fine curve & bus compressor tuning.
- Verified local Wasm32 (`public/wasm/mango_web.wasm.gz`): `1507070` B gz / `3983658` B raw (`gzSha256=9825111bf8b0d7ced689b166207cdd3d7c40dcc5c1bb0526710dff1a46c0d8b7`, `rawSha256=bcee313bfa7cc00f1158b9ed4b431da5db6f8d2f79f8d78745a0182f807614eb`), `imports=0`, `exports=43`; `blood test 116/116`, `asan mango_steam 3/3`, `3/3 --prove` (`0 checked`), `parity_runner PASS`, `webBloodAudio 7/7`, `verify-ci-smoke ok: true`.
- **Merged `f399db8` + M1 hardware PASS (PRs #92–#94):** `35/35` WebGPU (`w5p1GameplayDarkY18Pct=6.727%`), `60.13 / 60.21 FPS`, `leakedNonW1Assets=[]`, `36` models / `21` textures, native M1 Metal `7/7` worlds (`m_fail=0 t_fail=0 audio_fail=0`), `5_1 |dMeanY(M-G)| = 0.7616`, Three.js isolation `3/3`.

### PR #95 — Web `/blood/editor/` Runtime, Shortcuts, Lifecycle, Security, Autosave, Snapshots & PWA
- [x] **P0:** Wire all 25+ global Studio keyboard shortcuts (`onKeyDown` matching `src/editor/main.ts:2210-2406`); gate `shell.ts` key forwarding & gamepad input while typing in Studio inputs or in Edit mode.
- [x] **P0:** Fix Pack & Endless death/lives (`playtestDeaths` telemetry, `gameOver` stop, pit death heatmap, non-lethal damage excluded, `1600ms` pack auto-advance, fullscreen play auto-enter, `2d` view auto-switch/restore, 2D split follow, `x === 0` & game-over cursor spawn preservation, `wonderPreview` reset on playtest).
- [x] **P0:** Guard Wasm 3D sync on `levelVersion` / `lastSyncedLevelJson` + 3-tier sync (no rebuild on select/tool/layer toggle).
- [x] **P0:** Creator `#editKey=` URL stripping on boot, `initialPack.creatorSeal`, `onLoadFromLibrary` lock check, `onCopyEditorLink`/`onCopyShareCode` lock guards.
- [x] **P0:** Autosave draft restore on boot + 450ms debounced autosave.
- [x] **P0:** Synchronous 3D canvas capture (`captureCanvasSnapshot` rendering fresh frame before `toDataURL` for ShareCard 3D Shot / Workshop preview / `capture3dSnapshot` on WebGL2 & WebGPU).
- [x] **P1:** Start Hub on boot, drag-and-drop import (`.json`/`.smwlevel`/`.smwpack`), `#level=`/`#pack=`/`?template=`/`?view=`/`?hub=`/`?nohub=`/`?smoke=`/`?lobby=`, eliminate double-load with `shell.ts`, missing playtest HUD pills (`keysCollected`/`totalKeys`, `pSwitchRemainingSec`/`pSwitchDurationSec`, `clearConditionLabel`/`clearConditionMet`), `isPackVerified` persisted digests, `saveCurrentToLibrary` thumbnail + `sealCreator`, `onDownloadJson`/`onCopyTypeScript` seal + slug + desktop dialog, Steam desktop boot hooks, `blood/editor/index.html` manifest/PWA meta + `sw.js` `./blood/` & `./blood/editor/` precache + `getPwaStatus().swScope` + Studio asset warming, layout pref persistence & `<1100px` drawer, `document.title` sync, `__EDITOR_ERROR__`, live `get3dStats()`.
- Verified local Wasm32 (`public/wasm/mango_web.wasm.gz`): `1507276` B gz / `3984472` B raw (`gzSha256=8b274aec67ca37a94b40a3cd18f4dac86881428026c792e45c37aa70b1fd8d8b`, `rawSha256=38f0747e2427cd123760b312e1ad7c0602b8ca69d1567bf7f5b1b33333d99569`), `imports=0`, `exports=43`; `blood test 116/116`, `asan mango_steam 3/3`, `3/3 --prove` (`0 checked`), `parity_runner PASS`, `bun test 551/551`, `verify-ci-smoke ok: true`, headless `/blood/editor/` probe (`calls=100`, `tris=9464`, `geometries=138`, `snapStats.ok=true`, `swScope` active, `syncGuard.unchanged=true`, `KeyG` cycled & blocked in `<input>`).

### PR #96 — Web `/blood/editor/` 3D Direct-Edit Gizmos, Camera Sync & Physics Debug Overlay
- [x] **P0:** 3D gizmo/raycast aspect alignment when `vpW/vpH < 1.15` + live playtest camera tracking (`studioGizmos.ts`).
- [x] **P0:** 60fps drag visual offset without 50ms terrain rebuild thrash (`studioGizmos.ts`).
- [x] **P1:** `paint`, `prefab`, `coin_arc`, `play_cursor` tools in 3D pane, `Alt+Click` eyedropper, right-click erase, wheel zoom/scrub, `Space` pan, handle hover cursors/highlights, smooth camera preset easing.
- [x] **P1:** `PhysicsDebugOverlay` (`F3`) velocity arrow, hurtbox color coding, live telemetry HUD (`VX/VY`, `GROUND/AIR`, `COYOTE ms`, `BUF ms`, `timeScale`, `STEP #`) + `GpuPerfOverlay` (`Shift+F3`).
- [x] **P2:** Ghost trail & jump arc `layerVisible` gating, ground/air/wonder coloring, apex/landing dots, accurate `onGround` sampling.
- Verified local Wasm32 (`public/wasm/mango_web.wasm.gz`): `1508312` B gz / `3985847` B raw (`gzSha256=7b1a4e0da39c7e26927a9925a4bb9ae7a73786c5167ef6fb4996e63ae8f83950`, `rawSha256=c894b5e88dc73dc26a0fcd85a22f77edde6741837f8f2fd20b850ed04a34f6c3`), `imports=0`, `exports=43`, `ROOT_WASM_REF=0`, `ED_WASM_REF=0`; moved `src/render/gpuProfiler.` to `engine-core` in `vite.config.ts` so `bloodEditor` chunk has zero `engine-shaders`/`vendor-three` imports; `blood test 116/116`, `asan mango_steam 3/3`, `3/3 --prove` (`0 checked`), `parity_runner PASS`, `bun test 554/554`, `verify-ci-smoke ok: true` (`threeRequests: []`, `leakedNonW1Assets: []`), headless `/blood/editor/` probe (`Shift+F3` `GpuPerfOverlay` toggles in Edit & Playtest, `F3` overlay `0 -> 33017` px + `13936` px telemetry chip + `.` step update + `Esc` exit, `hero_angle` eased across `11` unique Y frames `364.5 -> 371.21` and `gameplay` snapped back to `364.5`, `0` errors).
- **Merged `398fed4` + M1 hardware PASS (PRs #95+#96):** `6/6` gates PASS (`7/7 HTTP/2 200`, `35/35` WebGPU `w5p1GameplayDarkY18Pct=6.698%`, CDP `60.15 / 60.25 FPS`, `leakedNonW1Assets=[]`, `/blood/editor/?backend=webgpu` `Shift+F3` `57.6/59.9 FPS`, `F3` chip hash step progression, `hero_angle` `28` distinct Y frames `354.86 -> 363.17` + `snapDelta=0`, `capture3dSnapshot` `meanLuminance=147.58`, `KeyG` blocked in `<input>`, native M1 Metal `CAPTURE_WORLDS 7/7`, Three.js isolation `3/3`).

### PR #97 — Native Blood Studio P0 Core Integrity, Creator Lock & Controls (`mango_studio_core`, `mango_studio`, `mango_runtime/host.blood`, merged `066c5f4`)
- [x] **P0:** Fix Rail round-trip corruption (`RECT`/`HORIZ`/`VERT`, exact pixel `w`/`h`, `end_cap`, `uid` preserved after clearing `verbatim_json`).
- [x] **P0:** Preserve all entity properties in `StudioDoc` (`uid`, `parentUid`, `trackId`, `trackOffset`, `channel`, `Platform.material`, `32px -> 48px` height, `WONDER_WAVE`, `launch_vy`/`pad_type`, `vine_type`, `Saw.direction`, `PSwitch.duration/channel`, `SecretStash.id/reward_score`, `Enemy.frame_index`, `tracks`/`sensors` full round-trip) via `StudioEntityMeta` + expanded `StudioEntity`/`StudioPrefabEntity`.
- [x] **P0:** Clear `verbatim_json = ""` on all 5 stale-cache edit paths (`insert_prefab_into_doc`, `difficulty`, `par_time_sec`, `description`, `Seal Stage`).
- [x] **P0:** Creator-lock `SharePack` gating (plus `PackComposer` add & `WorkshopBrowser` publish lock guards), Workshop Play Now & Remix, fix RT sprint vs `toggle_playtest` conflict (`.Select`), Studio keyboard shortcuts + `Esc` exit playtest (`apply_studio_keyboard_nav`).
- Verified live (`066c5f4`): `7/7 HTTP/2 200`, CI/live Wasm exact match (`1505727` B gz / `3965443` B raw, `rawSha256=55ced6bce718251597c6d810be64ba8c00dda3431aa6311884b4b100573854d1`, `imports=0`, `exports=43`), `ROOT_WASM_REF=0`, `ED_WASM_REF=0`.

### PR #98 — Native Blood Studio P1 UI, 7 Blueprint Tools, Inspector, Layers, 3D Preview & 1200×630 ShareCard (merged `cb61e0b`)
- [x] **P1:** `clearCondition` first-class round-trip (`StudioDoc.clear_condition`) + `6` built-in prefabs (`prefab_saw_gauntlet`, `prefab_wonder_shrine`).
- [x] **P1:** 2D Blueprint accurate `48px` tile dimensions, `7` tools (`Select`, `Place`, `Paint`, `CoinArc`, `Erase`, `Pan`, `PlayCursor`), interactive East/South/SE resize handles, and `T`/`C`/`E`/`H` tool hotkeys.
- [x] **P1:** Inspector `Stage`/`Entity` sub-tabs (Clear Condition cycle + per-entity `X`/`Y`/`W`/`H`/surface/mode/channel/speed/HP/boss/dir/reward/vine/duration/once editors) + Layers `Enemies & Hazards` section & `[V]/[H]` visibility + `[U]/[L]` lock toggles across all 3 layer groups.
- [x] **P1:** 3D Edit preview `Cam: Game/Hero/Close/Wide` presets, `Wonder` toggle, live Edit `Col Debug`, and `PlayCursor` spawn placement.
- [x] **P1:** `1200×630` canonical ShareCard PNG renderer with bounds-clamped `fill_rect_img` and `400px` QR matrix.
- Verified live (`cb61e0b`, deploy `52686186508`): `7/7 HTTP/2 200`, exact CI/live Wasm match (`1505974` B gz / `3966296` B raw, `rawSha256=9e9b93ebaef0c344d11edb97d899beb76e7156399899d21a6f5a005689634a26`, `gzSha256=f3e932d4b7e72c752d2f08e085990c8eb6dff9b1d35fc569c17d7073ba152c00`, `imports=0`, `exports=43`), `ROOT_WASM_REF=0`, `ED_WASM_REF=0`.

### PR #99 — Native Blood Studio P1 Modals, Physics/Fluid/Atmosphere Inspector, Marquee Multi-Select, Multi-CP ClearCheck & Custom Prefabs
- [x] **P1:** `StudioDoc` first-class `fluid`, `physics` (`walk_max_speed`, `run_max_speed`, `gravity`, `jump_speed`, `cam_lookahead_vx_factor`, `cam_lookahead_max` + lossless `phys_extra_json`), and `atmosphere` (`skyTop`, `skyHorizon`, `fogColor`, `sunAngleDeg` + lossless `atmo_extra_json`) round-trip; Inspector `Stage` (`Fluid`/`Atmo`/`Sun Deg`) and `Phys` (`Classic`/`Kaizo`/`Moon`/`Reset` presets + 6 steppers).
- [x] **P1:** Marquee box selection, multi-select cyan outlines, group drag, and batch `move_entities_by_ids` / `duplicate_entities_by_ids` / `remove_entities_by_ids` wired into Blueprint 2D and keyboard nav.
- [x] **P1:** Multi-CP ClearCheck segment tracking (`Start -> Goal`, `CP #1..N -> Goal` with rename-safe digest tracking & structural reset) + clickable toolbar badge + Validator auto-fix (`FloatPlatform`/`BouncepadMedium`/`GoalStar`).
- [x] **P1:** 6 new native modals in `mango_studio/modals.blood` (`StartHub`, `CommandPalette` `Ctrl/Cmd+K`, `Shortcuts` `?`, `Validator` `F4`, `SavedLibrary`, `EndlessOverlay`) + `4` starter templates + persistent `custom_prefabs.json` & `studio_library.json` in `mango_runtime/host.blood`.
- [x] **P1:** Responsive collapsible dock drawer (`vw < 720`, `Tab` toggle) + gamepad placement crosshair reticle (`RightX/Y`) & 7-segment radial tool wheel (`LeftTrigger`).
- Verified live (`0702504`, deploy `52688765967`): `7/7 HTTP/2 200`, exact CI/live Wasm match (`1511387` B gz / `3981194` B raw, `gzSha256=b8863643385e2960a0fd3abc8227e54f2c92b7836b35d21b36357d8ecabfa99d`, `rawSha256=e93b88e644d304daf970a7e6ce9261401c830cf99ea2f240ef75b67f99e8d7db`, `imports=0`, `exports=43`), `ROOT_WASM_REF=0`, `ED_WASM_REF=0`.
- **M1 hardware audit PASS (PRs #97–#99 @ `0702504`):** `mango_steam` ASan `3/3`, `mango_runtime` ASan `2/2`, `mango_studio_core + mango_studio` `20/20`, `CAPTURE_STUDIO` `4/4` (`share_card.png` `1200x630`), `CAPTURE_WORLDS 7/7` (`m_fail=0 t_fail=0 audio_fail=0`), live 35/35 WebGPU (`w5p1GameplayDarkY18Pct=6.693%`, `0` errors), CDP `60.2 / 60.37 FPS` (`leakedNonW1Assets=[]`, `0` errors), Three.js isolation `3/3`. Visual inspection of the 4 native Studio PNG captures surfaced 5 concrete UI/ShareCard layout issues scheduled for Wave 10 (PR #101).

### PR #100 — Wave 9: Deferred Visual Micro-Attachments & Audio/DSP Micro-Parity
- [x] **P2 (Wave 2 micro-attachments):** Confirmed unified `*_height` logical PBR texture keys in `src/web-blood/assets.ts` and added 5 pure procedural `SharedKitMeshes` (`axe_smear_gpu`, `saw_blur_gpu`, `float_skirt_gpu`, `float_bogie_gpu`, `float_crumble_seams_gpu`) wired in `scene_entities.blood` using existing procedural material state (zero new GPU programs).
- [x] **P2 (Wave 3 Audio/DSP micro-parity):**
  - `mango_core` (`fletch_world.blood`, `fletch_world_step.blood`): added `prev_p_switch_timer` and 13 defaulted `MangoFletchStepReport` telemetry fields (`grounded_surface`, `ledge_vaulted`, `vine_mantled`, `lava_seared`, `fish_dived`, `p_switch_warn`, `goal_locked_bumped`, `drown_hurt`, `event_world_x`, `nearest_waterfall_intensity`/`x`, `nearest_saw_intensity`/`x`).
  - `mango_render/audio_rumble.blood`: 10-surface foley via `get_surface_audio_profile` (with `on_wood_surface` -> `.Wood` override), spatialized `ev_pos`, separate Key (`sfx_star_id` @ `1.18x`) vs P-Switch (`sfx_checkpoint_id` @ `1.10x`), micro-cues + `goal_locked_timer` throttle.
  - `apps/mango_web/main.blood`: zero new Wasm exports (`exports=43`); exported `f[22..26]` (`waterfall`/`saw` proximity & pan, `eventPan`) and `u[22..23]` (`surfaceIdx` with `on_wood_surface` override, `microCueMask` bits `1..256`).
  - `src/web-blood/audio.ts` + `shell.ts`: exact `evalWorld1StemGains` parity with `mango_core.eval_world1_intensity_curve`, `limiter` (`-4/8/10/0.002/0.12`) + bus `compressor` (`-14/18/3.5/0.005/0.18`), 10-surface `SURFACE_AUDIO_PROFILES`, distinct Key/P-Switch/Secret-Stash cues, micro-cues, `eventPan`, continuous `setWaterfallProximity`/`setSawProximity` loops (2.2s idle sleep + cleanup in `stopMusicForEdit`/`dispose`).
- Verified live (`da026e9`, deploy `52690803881`): `7/7 HTTP/2 200`, exact CI/live Wasm match (`1514312` B gz / `3988049` B raw, `rawSha256=ced9f7eb647c727e3379d2cb2290597462e5251fca6a1eccb1d9a42f5eb2a451`, `imports=0`, `exports=43`), `ROOT_WASM_REF=0`, `ED_WASM_REF=0`.

### PR #101 — Wave 10: Native Studio UI Layout, 4-Module QR Quiet Zone & ShareCard Bitmap Typography
- [x] **P1:** Top bar `Pacing OK` / `Hub` overlap fixed (`Col Debug 628/90`, `Snap 16 722/78`, `VERIFIED`/`CP 804/88`, `Pacing OK 896/88`, `Hub 992/42`, `Cmd 1038/44`, `? 1086/28`) with clean `4–8px` gutters at `1280x720`.
- [x] **P1:** 2D viewport screen labels (`S1..S4`) moved below the top-right 7-tool strip (`canvas_r.y + 28`) with right-edge clipping guard, plus `tool_w=36` and dark translucent backing bar behind `[Sel..Ply]`.
- [x] **P1:** Inspector `Notes` multiline clipping fixed (`ui_color_picker` `h=74`, dynamic `notes_h = clamp(inner.y + inner.h - (y + 18), 64, 88)`).
- [x] **P1:** `.SharePack` modal enlarged (`720x430`, `qr_sz=316`), `draw_qr_widget` upgraded to ISO/IEC 18004 standard `4`-module quiet zone, and modal preview backdrop replaced with calm 2-band slate-blue gradient instead of black void.
- [x] **P1:** `share_card.png` (`1200x630`) upgraded with pure-Blood `5x7` ASCII bitmap font (`caps: []`, panic-proof byte iteration) rendering stage title, biome/screens/par subtitle, difficulty stars + label, centered ClearCheck badge text, contrast-aware footer digest bar, `"SCAN QR TO PLAY"` caption, and `4`-module white quiet-zone QR box (`736, 72, 424`).
- Verified local: `blood check`, `apps/mango_linux`, `blood lint` (`0` warnings), `blood test --skip-tag display` (`124/124`), `asan mango_steam 3/3`, `3/3 --prove` (`0 checked`), `parity_runner PASS`, `build-web-wasm` (`1533152` B gz / `4068461` B raw, `imports=0`, `exports=43` — zero Wasm bloat), `bunx tsc --noEmit`, `bun test 555/555`, `bun run build` (`11.31 MB`), `ROOT_WASM_REF=0`, `ED_WASM_REF=0`, `verify-ci-smoke ok: true`, `caps: []` intact.
