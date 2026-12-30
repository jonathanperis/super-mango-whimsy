# Video Feedback Audit — 2026-12-30 (PT-BR Recording)

Source recording: `2026-12-30 11-01-11.mp4` (`608.416 s` / `10:08.4`, `1920x1080 @ 60 fps`, `H.264` + `AAC` stereo, `209M`), captured against live `jonathanperis.dev/super-mango-whimsy/` (`/`, Three.js) and `jonathanperis.dev/super-mango-whimsy/blood/` (`/blood/`, Blood + Fletch Wasm32 WebGPU) during the Wave 25/26 deployment (`e007c09`).

Repository baseline audited: `main` at `c0376f4dfecc8ecffa0ebed54ca1e2ecf8fe12cb` (Wave 30).

---

## Executive Summary

Jonathan confirmed that core gameplay feel, Blood's real-time CSM shadows, Blood's Wonder Flower shrine, and Blood's living Pause screen are strong wins (*"a mecânica tá boa... estamos chegando muito perto do que deveria ser"*). Five systemic root causes block Blood from full parity:

1. **Physics/Lifecycle Desync (`P0` — `F12`):** `fletch_world_step.blood` parks `en.collider` at `y = -99` on enemy death without moving `en.body`, so `PhysicsWorld3D.step_with_collision()` resurrects the invisible collider on the next tick.
2. **Silent `/blood/` WebAudio (`P0` — `F7`):** `/blood/` produced zero BGM and zero SFX across the entire session while `/` played full audio. `BloodWebAudio.unlock()` marks `unlocked = true` before `ctx.resume()` resolves, defers `setBiome()` via `setTimeout(..., 0)` outside the gesture stack, delays SFX preload by `450ms`, and silently drops cues when `ctx.state !== 'running'`.
3. **Frame-Pacing Stutter & Broken AA Path (`P0`–`P1` — `F8`, `F16`):** Blood Web renders raw un-interpolated fixed-60Hz entity positions while `CameraRig3D` steps on variable `dt`, causing judder/flicker on 60Hz/120Hz displays. Additionally, `msaa_samples` is `1` on Web while Settings advertises `4x MSAA`, `enable_cas = false` on `Balanced`/`High` bypasses FXAA completely via `direct_to_dst`, and `cas_sharpen(0.22)` re-sharpens cloud rims against the dark Wonder twilight sky.
4. **Procedural Substitutes vs Canonical `.glb` Assets (`P0`–`P1` — `F17`, `F5`, `F9`, `F18`, `F20`):** Raw sphere-clump bloomed bounce buds, floating cyan octahedron diamond beneath breaching fish, inverted fish pitch + `0.88` scale, shrunken `0.85` coins, chunkier procedural Goal Arch, muted spider carapace + `1.25x` walk speed, and missing storytelling vignettes (`story_crate`/`story_barrel`/`story_lantern`).
5. **Flattened 2.5D Z-Layering & Per-Stage Hardcoding (`P0`–`P1` — `F13`, `F6`, `F10`, `F2`):** Collapsing hero (`+0.22`), vines (`+0.32`, in front of Mango), bridges, and platforms around `FLOOR_Z_CENTER = +0.08` causes vine Z-clipping and thinner depth feel; stage-1-1 hardcoded prop coordinates violate the Editor-level / all-worlds mandate.

### Priority Counts
- **`P0` (Critical / Architectural Blockers):** 5 (`F7`, `F8`, `F12`, `F13`, `F17`)
- **`P1` (High Visual & Gameplay Parity):** 8 (`F2`, `F3`, `F5`, `F6`, `F10`, `F15`, `F16`, `F20`)
- **`P2` (Polish & Both-Engine Fixes):** 4 (`F9`, `F14`, `F18`, `F19`)
- **`Confirmed Good`:** 4 (`F1`/`F4`, `F11`, `F14` in Blood, `F21`)

---

## Tracking Table (`F1`–`F21`)

| ID | Timestamp | Surface | Category | Priority | Wave | Done | Summary |
|---|---|---|---|---|---|---|---|
| **F1** | `00:01–00:34` | `/blood/` vs `/` | Lighting/PBR/Shader | Confirmed Good | Preserve | [x] | Praises Blood real-time CSM shadows; notes `/` reads slightly lighter/more cartoony with crisper grass detail. |
| **F2** | `00:35–01:11` | `/blood/` vs `/` | Background/Scenery | P1 | Wave 33 | [ ] | Sparser background & lower-quality assets (stone arch); mandates faithful 1:1 backgrounds across **all worlds**. |
| **F3** | `01:12–01:26` | `/blood/` vs `/` | Lighting/PBR/Shader | P1 | Wave 33 | [ ] | Waterfall looks artificial; lacks lush top mist spray and billowing plunge foam cloud. |
| **F4** | `01:27–01:44` | `/blood/` | Lighting/PBR/Shader | Confirmed Good | Preserve | [x] | Re-confirms strong approval of Blood dynamic shadows while traversing 1-1. |
| **F5** | `01:45–02:18`, `03:18–03:45` | `/blood/` vs `/` | Asset/GLB + Physics | P1 | Wave 32 | [x] | Fish has unwanted glowing diamond below belly, backwards pitch/rotation, smaller `0.88` scale, off-center arc, missing bridge splash. |
| **F6** | `01:50–02:54` | `/blood/` vs `/` | Asset/GLB + Physics | P1 | Wave 32 | [x] | Vine Z-clips directly through Mango (`+0.32` vs `+0.22`), lacks player-proximity sway/rustle & climb polish. |
| **F7** | `02:55–03:16` | `/blood/` vs `/` | Audio | P0 | Wave 31 | [x] | `/blood/` completely silent (0 BGM, 0 SFX) while `/` played full audio. |
| **F8** | `03:08–03:17`, `04:50–05:08`, `08:08–08:16`, `09:20–09:50` | `/blood/` vs `/` | Performance/Stutter | P0 | Wave 31 | [x] | Stuttering, flickering, and heavy feel from un-interpolated fixed-60Hz positions vs variable-`dt` camera on 60Hz/120Hz displays. |
| **F9** | `03:46–04:06` | `/blood/` vs `/` | Asset/GLB + Physics | P2 | Wave 32 | [x] | Spider carapace looks duller and walk clip runs faster (`1.25x` vs `1.0x`). |
| **F10** | `04:07–04:22`, `08:17–08:40` | `/blood/` vs `/` | Background/Scenery | P1 | Wave 32 | [x] | Flattened 2.5D Z-depth (*"faixa de progresso muito fininha"*) and compressed framing vs `/`. |
| **F11** | `04:23–04:36` | `/blood/` vs `/` | Confirmed Good | Confirmed Good | Preserve | [x] | Prefers Blood's living Pause screen where coins and ambient scenery keep gently animating. |
| **F12** | `05:09–05:32`, `07:58–08:08` | `/blood/` | Physics/Gameplay | P0 | Wave 31 | [x] | Dead spiders remain solid invisible colliders in midair after stomp (reproduced twice). |
| **F13** | `05:33–05:45`, `07:48–07:57`, `09:52–10:08` | Game-wide | Editor/Studio | P0 | Wave 33 | [ ] | All fixes must live at the **Editor / shared schema / biome-engine level**, never stage-1-1 hardcoding. |
| **F14** | `05:54–06:22` | `/` vs `/blood/` | Asset/GLB | P2 (`/`), Good (Blood) | Wave 34 | [ ] | Three.js `/` Wonder Flower overlaps its stone pedestal; Blood's floating shrine is cleaner and preferred. |
| **F15** | `06:25–07:12` | `/blood/` vs `/` | Background + Shader | P1 | Wave 33 | [ ] | Wonder Mode clouds appear static, background lacks depth parallax sweep, ribbons are pale cyan-white instead of golden sparkling. |
| **F16** | `07:13–07:22` | `/blood/` | Lighting/PBR/Shader | P1 | Wave 31 | [x] | Cloud edge aliasing (*"serrilhamento"*) caused by FXAA bypass on `High`/`Balanced`, `CAS 0.22` ringing, and misleading `4x MSAA` labels. |
| **F17** | `07:23–07:47` | `/blood/` vs `/` | Asset/GLB | P0 | Wave 32 | [x] | Bloomed green bounce Wonder Bud uses 5 raw spheres instead of canonical sculpted 5-petal crown. Mandates 100% asset parity. |
| **F18** | `08:08–08:15`, `08:40–09:00` | `/blood/` vs `/` | Asset/GLB | P2 | Wave 32 | [x] | Coins shrunken (`0.85` / `0.78` vs `1.0`) with simpler spin/glint animation (bright gold shine liked). |
| **F19** | `08:42–09:04` | `/` & `/blood/` | Background/Scenery | P2 | Wave 34 | [ ] | Detached floating green sky branch (`fg_bough_drape` / `fg_boughs_gpu`) in **both** engines. |
| **F20** | `09:05–09:22` | `/blood/` vs `/` | Background + Asset | P1 | Wave 33 | [ ] | Prefers `/` Goal Arch art; missing right-of-goal storytelling props (`story_crate`, `story_barrel`, `story_lantern`, tree/bushes). |
| **F21** | `09:22–09:58` | Overall | Confirmed Good | Confirmed Good | Preserve | [x] | Core mechanics feel good and Blood is very close to the target bar. |

---

## Detailed Findings & Root Causes

### F1 `[00:01–00:34]` & F4 `[01:27–01:44]` — Dynamic Shadows (Confirmed Good)
- **Quote (PT-BR):** *"Aqui eu gostei que a gente tem sombras aqui, tem os shaders de sombras aqui, eu achei ótimo isso... Aqui [original] não tem sombras... [mas] o gráfico parece um pouco mais leve, um pouco mais cartunesco, com um pouco mais de detalhe nas gramas."* / *"Eu gostei bastante [dos shaders de sombra]."*
- **Grounded Cause:** Blood's 2-cascade texel-snapped CSM (`build_snapped_csm` in `blood/pkg/mango_render/scene.blood`) is a major win to preserve; darker grass read is partly from `cas_sharpen(0.22)` (`blood/pkg/mango_render/scene_postfx.blood`) and darker turf shell/AO balance.

### F2 `[00:35–01:11]` — 1:1 Backgrounds Across All Worlds (P1 — Wave 33)
- **Quote (PT-BR):** *"Lá no fundo tá faltando algumas coisas, é mais pobre a versão de Blood do que a versão original... Esse arco aqui, olha a diferença do arco e o arco aqui em Blood... Eu quero uma imitação fiel, um a um, de todos esses fundos aqui, de como são o fundo hoje, de todos os mundos."*
- **Root Cause:** `blood/pkg/mango_render/terrain.blood:1478-1492` hardcodes a shrunken tilted `stone_arch` (`scale = 0.58`) at `(8.78, floor_top_y - 0.52, -2.02)` and skips gap indices `0`/`1`. Biome kits in `biomes_meadow_canopy.blood`, `biomes_magma_cloud.blood`, and `biomes_keep_glacier_whimsy.blood` hand-build sparser primitives rather than sharing canonical placement specs with `src/render/worldBuilder.ts`.

### F3 `[01:12–01:26]` — Waterfall Plunge Foam & Top Mist (P1 — Wave 33)
- **Quote (PT-BR):** *"Água tá mais legal na original do que na versão de Blood. Ela é um pouco mais... sei lá, um pouco mais artificial."*
- **Root Cause:** `plunge_foam_gpu` (`blood/pkg/mango_render/terrain.blood:1226-1248`, `scene_passes.blood:561-570`) draws flat un-animated quads textured with `meadow_flora_atlas` instead of Three.js's animated radial puff shader (`waterfall-plunge-foam-v1` in `src/render/worldBuilder.ts:6947-7075`). Top-lip mist spray (`prewarm_waterfall_mist` in `scene.blood:710`) is also subtler than Three.js.

### F5 `[01:45–02:18]`, `[03:18–03:45]` — Jumping Fish (P1 — Wave 32)
- **Quote (PT-BR):** *"O peixe tá subindo ao contrário... tem até uma marcação de sombra embaixo dele [que não deveria estar lá]... No original ele tá mais centralizado, é maior, tem uma física bonita, sobe e desce, tem até um impacto da água aqui na ponte."*
- **Root Cause:**
  1. `blood/pkg/mango_render/scene_passes.blood:1029-1040` spawns a floating `glint_octa_gpu` diamond at `ep.y - 0.24` (`scale(0.11, 0.14, 0.08)`).
  2. `blood/pkg/mango_render/scene_entities.blood:1192-1201` scales fish to `0.88` (vs `1.0`) and inverts `pitch_sign` with shallow `atan2(vy_f, 2.2)`.
  3. `blood/pkg/mango_core/fletch_world_step.blood:954-993` uses an analytic parabola without bridge-underside deflection splash or water-gap X centering (`fletch_world_loader.blood:780-785` vs `src/gameplay/entities/enemies.ts:1251-1553`).
- **Wave 32 Fix:** Deleted `fish_glows` octahedron draw in `scene_passes.blood`, added 1-to-1 water-gap X centering (`resolve_fish_gap_x_px`) in both `fletch_world_loader.blood` and `stage_visual.blood`, replaced the analytic parabola with true ballistic gravity (`16.6667`, `jump_vy = 8.9583 / 10.8333`), submerged rest + alternating yaw, and bridge-underside deflection splash in `fletch_world_step.blood`, and added `fish_pose_transform` with exact Three.js `YXZ` pitch/roll/nose-stretch at `1.0` scale on `WATER_ACTOR_Z`.

### F6 `[01:50–02:54]` — Vine Climbing & Z-Clipping (P1 — Wave 32)
- **Quote (PT-BR):** *"Para subir na pedra está faltando animação... quando sobe a animação ela é pobre... o cipó entrando dentro do personagem... na versão original tem uma separação de camadas, tem uma animação do cipó quando você passa por ele."*
- **Root Cause:** Pillar vines sit at `FLOOR_Z_CENTER + 0.24 = +0.32` (`blood/pkg/mango_render/scene_entities.blood:1614`), in front of Mango at `FLOOR_Z_CENTER + 0.14 = +0.22` (`blood/pkg/mango_render/scene.blood:1572`). Vine sway is a tiny global sine (`0.05`) with no player-proximity rustle, and `vine_segment` is narrowed to `0.62`.
- **Wave 32 Fix:** Moved vines and ropes to `VINE_ROPE_FRONT_Z = +0.18f32` (ladders to `LADDER_FRONT_Z = +0.54f32`), tracked `on_ladder` via `FwClimbSpan`, interpolated `MangoPoseDriver.visual_z` across `FRONT_LANE_Z` (`+0.52`), `PILLAR_TOP_Z` (`-0.18`), `PLAYER_CLIMB_Z` (`+0.28`, `+0.10m` proud of vines), and `LADDER_FRONT_Z + 0.12` (`+0.66`), restored vine XZ scale `0.62 -> 0.95`, and added proximity-driven vine rustle sway + leaf flutter.

### F7 `[02:55–03:16]` — Silent `/blood/` WebAudio (P0 — Wave 31)
- **Quote (PT-BR):** *"Tem muito mais sons no original, né? Som de moeda, essas coisas no geral."*
- **Root Cause:** `src/web-blood/audio.ts` marked `unlocked = true` immediately before `ctx.resume()` resolved, deferred `setBiome()` into `setTimeout(..., 0)` (outside the user gesture call stack), delayed `preloadSfx()` by `450ms`, lacked a `statechange` handler, and dropped every cue whenever `ctx.state !== 'running'` without retrying `resume()`.
- **Wave 31 Fix:** Added `isNonActivatingKeyEvent`, W3C `userActivation` guard, synchronous `setBiome()` & immediate `preloadSfx()` kickoff on `ctx.state === 'running'` + `.then()` + `statechange`, capture-phase gesture listeners in `src/web-blood/shell.ts`, `unmute`/`unpause` resume triggers, and `getAudioDiagnostics()` on `window.__SMW_BLOOD_WEB__`.

### F8 `[03:08–03:17]`, `[04:50–05:08]`, `[08:08–08:16]`, `[09:20–09:50]` — Stutter, Flicker & Heavy Feel (P0 — Wave 31)
- **Quote (PT-BR):** *"Você vê que tem um stuttering, tem um stutter e não é tão fluido assim."* / *"A versão de Blood parece que ela dá uma empacada, parece que tem um serrilhamento, parece que ela tá meio travada, ela é mais pesada... Tem um stuttering, tem um flickering que acontece."*
- **Root Cause:** Fixed-60Hz accumulator (`blood/apps/mango_web/main.blood`, `blood/pkg/mango_runtime/host.blood`) rendered raw un-interpolated `char_state.pos`, enemy positions, and moving platforms while `CameraRig3D` stepped on variable `dt`, producing alternating 0/1/2-substep judder on 60Hz/120Hz displays.
- **Wave 31 Fix:** Added `prev_player_pos`, `FwEnemy.prev_pos`, `render_alpha`, and teleport-guarded `lerp_player_pos` / `lerp_enemy_pos` / `lerp_moving_plat_pos` in `mango_core`, routed all live entity/platform renders and camera tracking through interpolated coordinates in both `mango_web` and native `mango_runtime`, and eliminated the extra passthrough RT when running FXAA-only (`High`).

### F9 `[03:46–04:06]` — Spider Detail & Speed (P2 — Wave 32)
- **Quote (PT-BR):** *"A aranha aqui tá mais rápida, ela é um pouco mais pobre no acabamento de detalhes do que a outra."*
- **Root Cause:** Muted dark teal carapace in `blood/pkg/mango_render/assets.blood:40-42` vs Three.js jewel-teal (`0x136a7a -> 0x2eb6c9`), `spider_velvet_ext()` matte sheen, and `1.25x` walk playback (`blood/pkg/mango_render/scene_entities.blood:1049`).
- **Wave 32 Fix:** Updated Meadow/Canopy `spider_carapace_palette` to jewel-teal `(19, 106, 122) -> (46, 182, 201)`, added clay clearcoat (`0.32 / 0.20`) on spider carapace while letting `Material3DExt.default()` preserve glossy eye highlights, removed `spider_velvet_ext()`, and slowed walk playback to `1.0x`.

### F10 `[04:07–04:22]`, `[08:17–08:40]` — Platform Z-Depth & Camera Framing (P1 — Wave 32)
- **Quote (PT-BR):** *"O platformer aqui [original] ele tem mais profundidade pra poder dar mais camada no jogo... a nossa faixa aqui de progresso é muito fininha."*
- **Root Cause:** Collapsed actor/prop Z around `FLOOR_Z_CENTER = +0.08` instead of Three.js's multi-lane spread (`FRONT_LANE_Z = +0.52`, `PILLAR_TOP_Z = -0.18`, rear vignettes `-0.58..-0.78`), plus subtle camera pitch/framing delta (`blood/pkg/mango_render/camera_rig.blood` vs `src/core/cameraRig.ts`).
- **Wave 32 Fix:** Exported canonical 2.5D Z constants in `terrain.blood`, routed Mango, shadows, coins, wonder coins, stars, wonder buds, bouncepads, and spiders through `FRONT_LANE_Z` / `resolve_collectible_lane_z`, aligned bridges/posts/ropes/anchors/baked catenary stringers to recessed `PILLAR_TOP_Z = -0.18f32`, and scaled `CameraRig3D` `eff_y` by `/ clamped_zoom` alongside `eff_z`.

### F11 `[04:23–04:36]` — Living Pause Screen (Confirmed Good)
- **Quote (PT-BR):** *"Uma coisa legal é que aqui na versão de Blood as moedas continuam girando quando você pausa, na versão original não. Eu prefiro isso na versão de Blood."*
- **Grounded Note:** Keep `sess.t_sec` advancing while physics is paused in `blood/apps/mango_web/main.blood`.

### F12 `[05:09–05:32]`, `[07:58–08:08]` — Dead Spider Invisible Collider (P0 — Wave 31)
- **Quote (PT-BR):** *"Aqui já tem um bug bem feio: depois que eu matei a aranha... a aranha não foi descarregada do mapa. Eu tô com ela aqui invisível porque a colisão dela tá aqui, ela tá apagada e ela continua aqui."*
- **Root Cause:** Defeat/drop sites in `blood/pkg/mango_core/fletch_world_step.blood` (`939`, `1715`, `2241`, `2302`) set `en.alive = false` and moved `en.collider` to `y = -99`, but left `en.body` at the death spot. On the next tick, `w.pw.step_with_collision(mut w.cw, dt, 6u32)` synced `en.collider` right back onto `en.body`.
- **Wave 31 Fix:** Added shared `despawn_enemy_physics(mut w.pw, mut w.cw, mut en, ep)` parking BOTH `en.body` and `en.collider` at `y = -99.0` at all 4 defeat/drop sites, plus regression tests for stomp and Ground-Pound AoE kills across 15 subsequent physics ticks.

### F13 `[05:33–05:45]`, `[07:48–07:57]`, `[09:52–10:08]` — Editor-Level Architecture Mandate (P0 — Wave 33)
- **Quote (PT-BR):** *"Tudo isso tem que ser resolvido a nível de editor. Eu não quero isso resolvido a nível de código de fase... A gente está construindo um editor que faz fases e não construindo fases."*
- **Root Cause:** Hardcoded stage-1-1 placements in `blood/pkg/mango_render/terrain.blood:1480-1550` and `scene_entities.blood:35-38`. Must migrate to biome/schema-driven placement rules shared across all 7 worlds and Studio.

### F14 `[05:54–06:22]` — Wonder Flower Pedestal Overlap in `/` (P2 in `/`, Confirmed Good in Blood — Wave 34)
- **Quote (PT-BR):** *"A flor aqui na versão original ela tá ruim, tá dando um overlapping aqui... Na versão de Blood ela tá melhor, ela tá mais bonita e eu gostei mais da versão do Blood aqui do que da versão original."*
- **Root Cause:** `src/gameplay/entities/wonder.ts:399-410` places `wonder_flower` slightly too low against `plinthNode` (`+0.28m`). Preserve Blood's clean floating shrine.

### F15 `[06:25–07:12]` — Wonder Mode Clouds, Parallax & Ribbons (P1 — Wave 33)
- **Quote (PT-BR):** *"As nuvens estão paradas aqui, né? Aqui na versão original elas têm movimento que traz mais uma sensação de profundidade. Todo o fundo se movimenta, a própria câmera se movimenta em um estilo de parallax..."*
- **Root Cause:** Slow cloud drift (`0.14 m/s`, `blood/pkg/mango_render/scene_passes.blood:452`) with no billow animation, flatter Z-parallax, and pale cyan-white rigid `wonder_ribbons_gpu` (`scene_passes.blood:728-742`).

### F16 `[07:13–07:22]` — Cloud Edge Aliasing (P1 — Wave 31)
- **Quote (PT-BR):** *"Aqui [original] é tudo muito fluidinho, não tem nenhum serrilhamento. E aqui [Blood] a gente tem um serrilhamento nas nuvens..."*
- **Root Cause:** `msaa_samples = 1` on Web while `src/ui/hud.ts` advertised `4x MSAA`; `apply_session_graphics_options` set `enable_cas = false` on `Balanced`/`High`, hitting `direct_to_dst` in `blood/pkg/mango_render/scene_postfx.blood` and skipping FXAA completely; `cas_sharpen(0.22)` re-sharpened cloud silhouettes against the dark Wonder twilight sky.
- **Wave 31 Fix:** Added explicit `RenderPipelineConfig.enable_fxaa`, decoupled FXAA from `enable_cas` (HQ `PostFxPass.fxaa(0.0625, 0.85)` runs on `High`, `Ultra`, and `Cinematic` even directly to swapchain when `enable_cas == false`), softened CAS from `0.22` to `0.09`, and added truthful `qualityLabels` on `HudUI` for Blood Web (leaving `/` Three.js labels untouched).

### F17 `[07:23–07:47]` — Bloomed Green Bounce Wonder Bud (P0 — Wave 32)
- **Quote (PT-BR):** *"Ó, essa flor, ela não é a mesma flor. O asset não é igual... Eu quero todos os assets 100% iguais dos dois jogos."*
- **Root Cause:** `blood/pkg/mango_render/scene_entities.blood:314-335` draws 5 raw `draw_sphere(0.115)` balls + 1 `0.125` center sphere at `0.86` scale instead of Three.js's sculpted 5-petal flattened teardrop bloom crown + flat pollen pad at `1.0` scale (`src/gameplay/entities/wonder.ts:154-224`).
- **Wave 32 Fix:** Added `bud_petal_gpu` and `bud_pollen_pad_gpu` to `SharedKitMeshes` matching `wonder.ts:174-178` vertex proportions (`0` extra PSOs), deleted the raw sphere clump, restored `wonder_bud` scale `0.86 -> 1.0`, and wired the exact `WonderBudCrown` hierarchy + elastic bloom animation + reward petal palettes.

### F18 `[08:08–08:15]`, `[08:40–09:00]` — Coin Size & Animation (P2 — Wave 32)
- **Quote (PT-BR):** *"O asset da moeda é menor [em Blood]. Ele tem um brilho que é mais bonito, mas o asset é menor."*
- **Root Cause:** `blood/pkg/mango_render/scene_entities.blood:234, 255` scales coins to `0.85` and wonder coins to `0.78` (vs `1.0`), with simpler spin and no sparkle aura. Keep Blood's bright gold specular finish.
- **Wave 32 Fix:** Restored regular coin scale `0.85 -> 0.95` and wonder coin `0.78 -> 1.0` on canonical `resolve_collectible_lane_z` (`FRONT_LANE_Z` / `PILLAR_TOP_Z`), synced Three.js bob/tilt/breathing pulse, and moved wonder coin orbiting sparkles to `wc_z - 0.14f32` behind the coin while preserving Blood's bright gold specular finish.

### F19 `[08:42–09:04]` — Detached Floating Sky Branches (P2 — Wave 34)
- **Quote (PT-BR):** *"Esse galho aqui, ele tá solto aqui... Aquele galho eu preferi que ele não tenha mesmo porque ele tá errado."*
- **Root Cause:** Both `src/render/worldBuilder.ts:11656-11673` (`fg_bough_drape`) and `blood/pkg/mango_render/scene_passes.blood:454-466` (`fg_boughs_gpu`) spawn detached floating sky twigs. Remove from both engines.

### F20 `[09:05–09:22]` — Goal Arch Art & Right-Edge Storytelling Props (P1 — Wave 33)
- **Quote (PT-BR):** *"Esse arco [original] eu acho mais bonito... Aqui tem uma caixinha, tem uma árvore; aqui [Blood] tá cru, não tem nada."*
- **Root Cause:** Procedural boxy `bk_sun_viaduct_arch` (`blood/pkg/mango_render/biomes_meadow_canopy.blood:142-265`) vs canonical Goal Arch silhouette, and missing deterministic `story_crate` / `story_barrel` / `story_lantern` + goal-edge tree/bush dressing (`src/render/worldBuilder.ts:4978-5060`).

### F21 `[09:22–09:58]` — Overall Sentiment & Mechanics (Confirmed Good)
- **Quote (PT-BR):** *"A mecânica tá boa... Mas a gente tá chegando muito perto do que deveria ser, muito perto."*

---

## Remediation Waves
- **Wave 31 (PR #132):** `F12`, `F7`, `F8`, `F16` + durable dossier.
- **Wave 32 (PR #133):** `F17`, `F5`, `F6`, `F10`, `F18`, `F9`.
- **Wave 33 (PR #134):** `F13`, `F2`, `F3`, `F15`, `F20` (all 7 worlds + Editor-driven).
- **Wave 34 (PR #135):** `F14` (`/` Three.js pedestal clearance), `F19` (remove detached sky branches in both `/` and `/blood/`), and paired all-7-worlds visual parity audit.
