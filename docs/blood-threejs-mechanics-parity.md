# Super Mango Whimsy — Three.js (Source of Truth) vs Blood Parity Matrix

This durable dossier maps every phase mechanic, physics constant, asset/audio stem, and Studio editor capability between the production-approved **Three.js** implementation (`src/gameplay/`, `src/physics/`, `src/editor/`) and the **Blood + Fletch** implementation (`blood/pkg/mango_core/`, `blood/pkg/mango_render/`, `src/web-blood/`, `blood/pkg/mango_studio*`).

- **Unit conversion:** `TILE_SIZE = 48 px/m` (`1 m = 48 px`, Y-up in Blood vs Y-down in Three.js screen px).
- **Guardrail:** `/` and `/editor/` remain untouched Three.js until `>= 110%` visual, mechanical, and Studio parity is verified and explicitly approved.
- **Status legend:**
  - `1:1` — Verified exact parity at HEAD.
  - `FIXED IN PR #81` — Aligned to Three.js source of truth in PR #81.
  - `FIXED IN PR #82` — Remaining phase & gameplay mechanics aligned in PR #82.
  - `FIXED IN PR #83` — `/blood/editor/` Studio actions, zero-Three.js 3D gizmos, Endless Workshop, Gamepad Studio & `__EDITOR_API__` aligned in PR #83.
  - `FIXED IN PR #84` — Native `mango_studio` `41/41` entity catalog parity, Three.js-exact hill-flank pine slope seating, and Phase 5 retirement hygiene notes.

---

## 1. Player Physics & Moveset (24 Rows)

Reference: `src/gameplay/player.ts` (`DEFAULT_PHYSICS`, jump/fall/roll/flip/wall/swim/hurt/climb constants).

| # | Mechanic / Constant | Three.js Source of Truth (`px` / `m`) | Blood Pre-PR #81 (`MangoFletchWorld`) | Status | Acceptance Criteria |
|---:|---|---|---|---|---|
| 1 | `walk_max_speed` | `100 px/s` (`2.0833 m/s`) | `2.0833 m/s` | `1:1` | Exact match + overridable via `physics.walk_max_speed`. |
| 2 | `run_max_speed` | `250 px/s` (`5.2083 m/s`) | `5.2083 m/s` | `1:1` | Exact match + overridable via `physics.run_max_speed`. |
| 3 | `walk_ground_accel` | `750 px/s²` (`15.6250 m/s²`) | Hardcoded `15.625` (no JSON override) | `FIXED IN PR #81` | Field `walk_ground_accel`, loaded from `physics`. |
| 4 | `run_ground_accel` | `600 px/s²` (`12.5000 m/s²`) | Hardcoded `12.50` (no JSON override) | `FIXED IN PR #81` | Field `run_ground_accel`, loaded from `physics`. |
| 5 | `ground_friction` | `550 px/s²` (`11.4583 m/s²`) | Hardcoded `11.46` (no JSON override) | `FIXED IN PR #81` | Field `ground_friction`, loaded from `physics`. |
| 6 | `ground_counter_accel` | `accel + ground_counter_accel (100 px/s² = 2.0833 m/s²)` | Hardcoded skid rate `18.0` | `FIXED IN PR #81` | Exact additive `accel + ground_counter_accel * counter_mul` formula. |
| 7 | `air_accel_walk` / `air_accel_run` / `air_friction` | `350 / 180 / 80 px/s²` (`7.2917 / 3.75 / 1.6667 m/s²`) | Hardcoded, no JSON override | `FIXED IN PR #81` | Fields parsed from `physics`, same-dir overshoot decelerates via friction. |
| 8 | `GRAVITY` | `800 px/s²` (`16.6667 m/s²`) | `16.666 m/s²` | `FIXED IN PR #81` | Exact `16.6667 m/s²`. |
| 9 | `JUMP_VY` | `-325 px/s` (`6.7708 m/s`) | `7.45 m/s` (`+10%` higher!) | `FIXED IN PR #81` | `char_cfg.jump_speed = 6.7708 m/s` (overridable by `physics.jump_speed`). |
| 10 | `JUMP_CUT_FACTOR` | `0.45` | `0.48` | `FIXED IN PR #81` | Exact `0.45` on early jump release. |
| 11 | `COYOTE_TIME` / `JUMP_BUFFER_TIME` | `0.10 s` / `0.10 s` | `0.10 s` / `0.10 s` | `1:1` | Verified in `CharacterConfig3D`. |
| 12 | `APEX_GRAVITY_MULT` / `FALL_GRAVITY_MULT` | `0.88` (`|vy|<48 px/s`) / `1.05` (`vy>48 px/s`) | `0.88` / `1.05` | `1:1` | Applied outside water/climb/ground-pound. |
| 13 | `MAX_FALL_SPEED` | `560 px/s` (`11.6667 m/s`) | `14.0 m/s` (`+20%`) | `FIXED IN PR #81` | `char_cfg.max_fall_speed = 11.6667 m/s`. |
| 14 | `FAST_FALL` (`MULT`, `MAX`, `INIT_VY`) | `1.65x`, `640 px/s` (`13.3333 m/s`), init `165 px/s` (`3.4375 m/s`) | Missing `FAST_FALL_INIT_VY` snap | `FIXED IN PR #81` | Snap downward to `-3.4375 m/s` on first frame of fast-fall. |
| 15 | Ground-Pound (`GP_DOUBLE_TAP_WINDOW`, windup, slam, shockwave) | `0.24 s`, `0.095 s`, `540->620 px/s`, `68–76 px` | Matches windup/window; shockwave `1.65 m` (`79px`) | `FIXED IN PR #81` | Shockwave `1.5833 m` (`76 px`) for secret stashes; deals `2` dmg & pops buds. |
| 16 | Roll (`DUR`, `CD`, `BURST`, `COYOTE`, `JUMP_MULT`) | `0.34 s`, `0.28 s`, `325 px/s` (`6.7708`), `0.08 s`, `1.16x` | `roll_coyote = 0.18 s`, jump mult `1.15x`, jump vy `7.85` | `FIXED IN PR #81` | Exact `0.08 s`, `1.16x`, roll-jump `vy = char_cfg.jump_speed` (`6.7708`), taper to `run_max_speed`. |
| 17 | `CROUCH_MAX_SPEED` / `BACKFLIP` | `45 px/s` (`0.9375`), `1.10x jump_vy`, `82 px/s` (`1.7083`), `0.42 s` | `0.94`, `8.45 m/s`, `1.71 m/s` | `FIXED IN PR #81` | `0.9375`, `jump_speed * 1.10` (`7.4479`), `1.7083`. |
| 18 | `SIDE_FLIP` | `1.06x jump_vy`, grace `0.08 s`, dur `0.32 s` | `8.25 m/s`, grace `0.08 s` | `FIXED IN PR #81` | `jump_speed * 1.06` (`7.1771`). |
| 19 | `WALL_SLIDE_MAX_VY` / `WALL_COYOTE_TIME` | `95 px/s` (`1.9792 m/s`) / `0.10 s` | `2.6 m/s` / `0.10 s` | `FIXED IN PR #81` | Clamped to `-1.9792 m/s`. |
| 20 | `WALL_JUMP_VX / VY / KICK_LOCK` | `215 / -310 px/s` (`4.4792 / 6.4583`), lock `0.12 s` | `5.4 / 7.4 m/s`, no kick lock | `FIXED IN PR #81` | Exact `4.4792 / 6.4583` + `wall_jump_kick_timer = 0.12 s`. |
| 21 | `WATER_SKIM_WINDOW / VY` | `0.18 s` / `-315 px/s` (`6.5625 m/s`) | `0.18 s` / `7.65 m/s` | `FIXED IN PR #81` | Exact `6.5625 m/s`. |
| 22 | Hurt knockback (`HURT_TIME`, `PUSH_SPEED`, `PUSH_VY`, `KNOCKBACK_GRAB_LOCK`) | `1.5 s`, `220 px/s` (`4.5833`), `-150 px/s` (`3.125`), `0.25 s` | `1.25 s`, `vel.y = 4.6`, **0 horiz push** | `FIXED IN PR #81` | Directional knockback away from hazard/enemy `src_x`, `1.5 s` invuln, `0.25 s` grab lock. |
| 23 | `LEDGE_AUTO_VAULT_TOL_PX` / `VINE_MANTLE_VAULT_VY` | `10.5 px` (`0.2188 m`) / `-135 px/s` (`2.8125 m/s`) | Missing both | `FIXED IN PR #81` | Raycast-verified ledge auto-vault + climb-top mantle vault impulse. |
| 24 | Stomp bounce (`hold` / `fast_fall`) & `CORNER_SLIP_MAX_PX` / `TEETER` | `295/315/365/385 px/s` (`6.1458/6.5625/7.6042/8.0208`), `8 px` slip, `11 px` teeter | Flat `6.2 m/s`, no corner slip, `0.18 m` teeter | `FIXED IN PR #82` | Stomp bounce (PR #81) + `tryCeilingCornerSlip` `8 px = 0.1667 m` nudge (PR #82). |

---

## 2. 2.5D Depth Layering & Environmental Zones (8 Rows)

Reference: `src/physics/physicsWorld.ts`, `src/gameplay/player.ts` (`_resolvePhysicsLaneZ`), `src/themes/registry.ts`.

| # | Feature | Three.js Source of Truth | Blood Pre-PR #81 | Status | Notes |
|---:|---|---|---|---|---|
| 1 | Terraces (`surface="terrace"` / `tile_width >= 2` or `tile_height == 1`) | Solid on `FRONT_LANE_Z (+0.52)` | Solid at `z=0.08, hz=1.0` | `1:1` | Blocks both front & pillar lanes (`z=0.08, hz=1.2`). |
| 2 | Recessed pillars (`surface="pillar"` / `tile_height >= 2`) | Walk-past in front at `FRONT_LANE_Z`; solid on `PILLAR_TOP_Z (-0.18)` | **Blocked horizontally on front lane!** | `FIXED IN PR #81` | Placed at `z=-0.64, hz=0.34`; player switches between `0.08` and `-0.64`. |
| 3 | Climb/bridge lane transition | Climbing vines/ropes/ladders & standing on bridges/pillar tops uses `PILLAR_TOP_Z` | Single lane `z=0.08` | `FIXED IN PR #81` | `resolve_player_lane_z` tracks climb/bridge/pillar-top vs front lane. |
| 4 | Floor gaps & fluid volumes | Water drowns (`0.45 s` sink beat); lava sears immediately | Void check at `y < -2.2` + lava sensor | `FIXED IN PR #82` | `0.45 s` submerged water drown sink beat + splash SFX before heart loss & respawn. |
| 5 | 10 surface materials (`grass..starlight`) | Per-surface accel/friction/bounce multipliers | Registered in `SurfacePropTable` | `1:1` | Both `platforms` and floor honor biome defaults & `material` override. |
| 6 | Zones: `wind` | Additive `force_x`, `force_y` per tick | Implemented (`FW_ZONE_WIND`) | `1:1` | Exact Y-up sign negation. |
| 7 | Zones: `water` / `ice` (`ice_chasm`) | `water_box` drag + `ice` slip multiplier | Implemented (`FW_ZONE_WATER`, `FW_ZONE_ICE`) | `1:1` | Native Fletch `in_water` & slip clamping. |
| 8 | Zones: `low_grav` (`starlight_nebula`) / `lava` | `0.55x` gravity / instant lava sear | Implemented (`FW_ZONE_LOW_GRAV`, `FW_ZONE_LAVA`) | `1:1` | Verified across `zones` unit tests. |

---

## 3. Platforms, Bridges, Rails, Tracks, Bouncepads & Climbables (14 Rows)

| # | Entity / Mode | Three.js Source of Truth | Blood Pre-PR #81 | Status | Notes |
|---:|---|---|---|---|---|
| 1 | `platforms` (`x, y, tile_width, tile_height, surface, material`) | Terrace vs pillar layering + per-surface physics | Ignored `surface` | `FIXED IN PR #81` | Now checks `surface` / `isTerracePlatform` heuristic. |
| 2 | `float_platforms` `STATIC` | Solid one-way/platform collider | Static collider | `1:1` | Both lanes covered (`z=-0.18, hz=1.1`). |
| 3 | `float_platforms` `CRUMBLE` | `CRUMBLE_STAND_LIMIT = 0.75 s`, decay `2.4x` off, `3.8 s` respawn | Collapsed at `0.45 s`, **never respawned** | `FIXED IN PR #81` | `0.75 s` timer, `2.4x` decay, `3.8 s` respawn restoring collider & visuals. |
| 4 | `float_platforms` `RAIL` | Follows `rails[]` (`HORIZ`/`VERT`/`RECT`), carries player | Implemented | `1:1` | Kinematic carry synced. |
| 5 | `float_platforms` `WONDER_WAVE` | Gentle `5px` hover -> `26px` surge in Wonder Mode | Implemented | `1:1` | Clamped safely above floor turf. |
| 6 | `float_platforms` `trackId` + `trackOffset` | Multi-node polyline tracks | Implemented | `1:1` | Shared `eval_track_px`. |
| 7 | `float_platforms` P-Switch `channel 0..4` | Toggle visibility/solidity on channel | Implemented | `1:1` | Channels `1/3` reveal, `2/4` hide. |
| 8 | `bridges` | **Per-plank** `BRIDGE_FALL_DELAY = 0.20 s` + GP instant shatter | Whole span vanished at `0.45 s` | `FIXED IN PR #81` | `FwBridge` + per-plank `FwBridgePlank` colliders, `0.20 s` collapse, GP shatter, live renderer sync. |
| 9 | `bouncepads_small / medium / high` | Defaults `-380 / -536.25 / -700 px/s` (`7.9167 / 11.1719 / 14.5833 m/s`) | Defaults `9.6 / 11.4 / 13.2` | `FIXED IN PR #81` | Exact defaults + honors `launch_vy` when present (`< -10`). |
| 10 | Bouncepad boosts (`GP`, `hold`, `fast_fall`) | `1.22x`, `1.12x`, `1.08x` | `1.22x`, `1.18x`, **missing `1.08x`** | `FIXED IN PR #81` | Exact `1.22 / 1.12 / 1.08`. |
| 11 | `bouncepads` `pad_type` (`GREEN`/`WOOD`/`RED`) | Overrides cap tint | Tier-only tint in Blood renderer | `FIXED IN PR #82` | `StageBouncepadDesc.pad_type` (`1/2/3`) drives cap tint in `scene_entities.blood`. |
| 12 | `rails` (`HORIZ`, `VERT`, `RECT`, `end_cap`) | Closed loops or bounce/detach | Implemented | `1:1` | Verified in `fletch_world_tests`. |
| 13 | `tracks` (`ping_pong`, `loop`, `open_drop`, `activeByDefault`) | `activeByDefault: false` waits for wire | Implemented except wire wait | `FIXED IN PR #82` | `FwTrack.active`/`elapsed` pauses until `activate_track` wire fires. |
| 14 | `vines` / `ladders` / `ropes` | Exact climb spans + mantle vault `-135 px/s` | Spans matched; missing mantle vault | `FIXED IN PR #81` | Mantle vault impulse added on climbing past top. |

---

## 4. Hazards (7 Rows)

Reference: `src/gameplay/entities/hazards.ts`.

| # | Hazard | Three.js Source of Truth | Blood Pre-PR #81 | Status | Notes |
|---:|---|---|---|---|---|
| 1 | `axe_traps` (`PENDULUM`) | Deterministic `60° sin(2πt/2.0)`, `arm=42px`, `28×28` lethal blade | Damped dynamic joint, **no damage check!** | `FIXED IN PR #81` | Deterministic swing + lethal hitbox + renderer locked to `fw.axes[i].angle_deg` + `axe_whoosh`. |
| 2 | `axe_traps` (`SPIN`) | Continuous `180°/s` rotation, lethal blade | **Ignored `SPIN` mode completely!** | `FIXED IN PR #81` | Exact `180°/s` spin + lethal check + renderer angle sync. |
| 3 | `fire_flames` (36 items / 15 stages) | 4-state geyser (`WAIT 1.5s`, `RISE -627 decel 800`, `FLIP 0.12s`, `FALL 800`), ceiling deflect, `14×15` lethal airborne only | **Static always-on floor sensor!** | `FIXED IN PR #81` | Full `FwFlame` 4-state cycle + ceiling raycast deflect + live renderer sync + `flame_erupt`. |
| 4 | `blue_flames` (28 items / 16 stages) | Same 4-state geyser cycle as fire flames | **Static always-on floor sensor!** | `FIXED IN PR #81` | Unified `FwFlame` (`is_fire: false`). |
| 5 | `circular_saws` | `180 px/s` patrol or track-bound, lethal `24px` core | Implemented | `FIXED IN PR #81` | Added `saw_near` proximity flag for lazy `saw_whir.mp3`. |
| 6 | `spike_rows` & `spike_platforms` | Static hazard strip / solid base + lethal top | Implemented | `1:1` | Both lanes covered (`hz >= 1.1`). |
| 7 | `spike_blocks` | Rail/track traveler, reveal wait, open-end detach | Implemented | `1:1` | Verified in `M7A` regression tests. |

---

## 5. Enemies (6 Rows)

Reference: `src/gameplay/entities/enemies.ts`.

| # | Enemy | Three.js Source of Truth | Blood Pre-PR #81 | Status | Notes |
|---:|---|---|---|---|---|
| 1 | `spiders` | Patrol, gap/bouncepad/bud/wall turn, multi-HP/boss crown & enrage | Implemented | `1:1` | Multi-HP, enrage speed, boss crown rendered. |
| 2 | `jumping_spiders` | `0.18 s` telegraph, `-245/-215` hop arc, `JSPIDER_GRAVITY=600` | Continuous sin hop | `FIXED IN PR #82` | `0.18 s` crouch telegraph (visual squash + pause), gap/bouncepad leap (`5.1042 / 4.4792 m/s`), `12.5 m/s²` ballistic arc, `spider_hop` SFX. |
| 3 | `birds` | Sine wave patrol, stompable | Implemented | `FIXED IN PR #81` | Added periodic `bird_chirp` proximity SFX flag. |
| 4 | `faster_birds` | Faster sine wave patrol, stompable | Implemented | `FIXED IN PR #81` | Shares `bird_chirp` SFX flag. |
| 5 | `fish` | Submerged `0.55 s` telegraph, `-430` breach, ceiling deflect, **non-stompable** | **Stompable!** No ceiling deflect | `FIXED IN PR #81` | Non-stompable (always damages unless Star Power), ceiling raycast deflect, `fish_breach`. |
| 6 | `faster_fish` | `-520` breach, Wonder Mode **Whimsy Bounce** (`-375`, `+250`, non-lethal) | **Stompable & killed!** | `FIXED IN PR #81` | Wonder Mode non-lethal Whimsy Bounce (`7.8125 m/s`, `+250`, `cd=0.22s`); lethal otherwise. |

---

## 6. Collectibles, Triggers, Wires, Sensors, Wonder Mode & Clear Conditions (14 Rows)

| # | Mechanic | Three.js Source of Truth | Blood Pre-PR #81 | Status | Notes |
|---:|---|---|---|---|---|
| 1 | `coins` | `channel`, `coin_score` (`100`), `2x` during P-Switch | No `2x` P-Switch coin bonus, hardcoded `100` | `FIXED IN PR #81` | Parsed `coin_score`; P-Switch active adds `+coin_score` bonus (`2x`). |
| 2 | `wonder_coins` | Tracked toward `total_wonder_coins` & clear conditions | Implemented | `1:1` | `+500` score + celebratory SFX. |
| 3 | `star_yellows` | **Health Star**: `+1 heart` up to `max_hearts`, else `+300` | Treated as Star Power invuln (`8s`) | `FIXED IN PR #81` | Unified with green/red health stars (`stars` legacy key retains Star Power). |
| 4 | `star_greens` | **Health Star**: `+1 heart` up to `max_hearts`, else `+300` | Only incremented counter (no heal!) | `FIXED IN PR #81` | Now heals `+1 heart` or `+300` bonus. |
| 5 | `star_reds` | **Health Star**: `+1 heart` up to `max_hearts`, else `+300` | Implemented | `1:1` | Exact match. |
| 6 | `wonder_buds` | `coins (+500, onTop -215)`, `bounce (-425, ×1.12 GP)`, `sparkle (+300, onTop -215)` | Bounce `9.4 m/s`, non-bounce hop `5.2/6.4` | `FIXED IN PR #81` | Exact `8.8542` (`×1.12` GP) and `4.4792` velocities. |
| 7 | `wonder_flower` / `wonder_seed` | Activates / ends Wonder Mode (`+1000` on seed) | Implemented | `1:1` | Soft halo disc restored (thin pale ring removed in PR #81). |
| 8 | `secret_stashes` | Popped **only** by Ground-Pound shockwave (`76 px`) | Popped on normal walk-through! | `FIXED IN PR #81` | Moved exclusively into GP shockwave loop (`dist <= 1.5833 m`). |
| 9 | `keys` & Goal lock | Unlocks Goal Star directly (no solid wall); checkpoint snapshots keys | Spawned phantom solid gate box; no key snapshot | `FIXED IN PR #81` | Phantom gate removed; `checkpoint_keys_mask` preserves keys on respawn. |
| 10 | `p_switches` | `duration`, `channel 1..4`, timer re-arm | Implemented | `1:1` | Verified in PR34 tests. |
| 11 | `checkpoints` | Explicit list OR auto-placed when `screen_count >= 4` (`[518, 1006]`) | Explicit only | `FIXED IN PR #81` | Auto-placement mirrors `platforms.ts:2736-2754`. |
| 12 | `last_star` + `clear_condition` | All 6 clear conditions (`reach_goal`, `collect_all_wonder`, `collect_all_keys`, `no_damage`, `beat_par_time`, `defeat_all_enemies`) | Implemented | `1:1` | Uses `evaluate_clear_condition`. |
| 13 | `wires[]` & `sensors[]` | `reveal`/`hide`/`toggle`/`activate_track`, `lightingPreset`, `cameraZoom`, `once` | 0% in `MangoFletchWorld` | `FIXED IN PR #82` | Full FNV-1a UID signal graph, `FwSensorZone` (permanent channels, live lighting preset switch, smooth camera zoom), lossless `StudioDoc.verbatim_json`. |
| 14 | `parentUid`, `props[]`, `atmosphere`, `initial_lives`, `score_per_life` | Riding platforms, custom props, sky/fog overrides, lives meta | `initial_lives`/`score_per_life` added PR #81; others 0% | `FIXED IN PR #82` | `parentUid` rider propagation (coins, bouncepads, spike_rows, spiders, jumping_spiders), `props[]` rendering via `AssetBank`, `atmosphere` palette overrides. |

---

## 7. Assets, Audio & Code Hygiene

| Area | Three.js (`/`, `/editor/`) | Blood Pre-PR #81 | Status |
|---|---|---|---|
| 3D GLBs | `48 / 48` | `48 / 48` | `1:1` |
| World 1 PBR Textures | `56` total (`6` Three-only) | `50` registered | `PARTIAL IN PR #81` — Wired the 4 actively sampled prop PBR maps (`carved_wood_normal`, `carved_wood_rough`, `mossy_stone_rough`, `river_boulders_rough`) on Web + native KTX2 with a dielectric guard (`metallic < 0.05`) so metallic iron sub-parts (`WaterwheelIron`, `AnchorIron`) stay intact. Deferred `hero_props_atlas_mask` and `terracotta_clay_rough` until a shader consumes them (zero dead VRAM/bandwidth). |
| Audio SFX & BGM | `100` files (`6` enemy/hazard SFX × mp3+ogg Three-only) | `88` wired | `FIXED IN PR #81` — Wired lazy-loaded `axe_whoosh`, `bird_chirp`, `fish_breach`, `flame_erupt`, `saw_whir`, `spider_hop` via `flags` bits `20..25` (`exports == 43` unchanged!). |
| Legacy 2D physics duplication | N/A | `physics.blood` / `player.blood` / `entities.blood` alongside `MangoFletchWorld` | `RETAINED UNTIL PHASE 5` — Zero live gameplay callers; retained solely as the `parity_runner` `18/18` golden-trace oracle (plus `BENCH_AB` comparison) until Phase 5 sign-off. |
| `src/render/tsl/` | Actively dynamic-imported by `/` Three.js WebGPU (`backendFactory.ts`, `particlesCompute.ts`) + 6 Bun suites | N/A | `RETAINED UNTIL PHASE 5` — Must stay intact until `/` flips off Three.js in Phase 5. |

---

## 8. Studio Editor Parity Matrix

| Surface / Capability | Three.js `/editor/` (`src/editor/main.ts`) | Blood Web `/blood/editor/` (`src/web-blood/studioShell.ts`) | Native Blood `mango_studio` (`mango_studio_core/doc.blood`) | Status |
|---|---|---|---|---|
| Entity catalog | `41` entity kinds | `41` (reuses DOM `EditorStore` + `BlueprintCanvas` + `StudioChrome`) | `41 / 41` (`StudioEntityKind`, single-source `studio_palette_labels()`) | Web `1:1`, Native `FIXED IN PR #84` |
| `StudioHostActions` wired | `54` actions | `54` actions (`studioShell.ts` full parity) | Native subset | `FIXED IN PR #83` — Wired 3D direct-edit toggle, `onCameraPresetChange`, `onQualityChange`, creator seal/unlock, Workshop publish/load/lobby/overlay, `EndlessWorkshopRunner`, `ghostTrail`/`bestClearGhost`/`deathHeatmap` telemetry, and persisted layout prefs. |
| Playtest live sync | Full Three.js live loop | Streams JSON to Blood Wasm32 (`MangoFletchWorld`) | Native live loop | `1:1` (lossless `StudioDoc.verbatim_json` + PR #81/#82 physics parity!) |
| Clear-check, Course Packs, Share Card PNG, QR/URL codec, Custom Prefabs | Complete | Reused directly from `src/editor/` | Partial | Web `1:1` |
| Direct 3D edit gizmos | `viewport3dGizmos.ts` | `src/web-blood/studioGizmos.ts` (zero Three.js) | Missing | `FIXED IN PR #83` — Selection boxes, resize/patrol handles, wire/jump arcs, brush ghost, raycast select/move/clone/place/erase, ghost trails & death pins matching all 4 `CameraRig3D.pose_for_studio_preset` views (`exports == 43` unchanged). |
| `endlessWorkshop.ts` & `gamepadStudio.ts` | Complete | Wired in `src/web-blood/studioShell.ts` | Partial | `FIXED IN PR #83` — Live `EndlessWorkshopRunner` pool + `GamepadStudioController` glyphs/controls yielding during playtest. |
| `window.__EDITOR_API__` automation hooks | Full QA/E2E API | Full QA/E2E API (`studioShell.ts`) | N/A | `FIXED IN PR #83` — Exposes `__EDITOR_READY__` and full `__EDITOR_API__` surface verified in `verify-ci-smoke.mjs`. |
