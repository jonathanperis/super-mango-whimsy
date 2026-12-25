# Physics & Geometry Envelope Reference

Exact constants sourced from `src/level/coordinates.ts`, `src/gameplay/player.ts`, `src/themes/registry.ts`, and `src/physics/validator.ts`.

## 1. Grid & World Coordinates
- `TILE_SIZE = 48` logical px (= `1.0` Three.js world unit)
- `GAME_W = 400` px per screen (world width = `screen_count * 400`)
- `GAME_H = 300` px viewport height (`y = 0` top, `y = 300` bottom)
- `FLOOR_Y = 252` px (top surface of solid ground)
- `FLOOR_GAP_W = 32` px per gap entry (`MAX_FLUID_GAPS = 16` shader uniform cap)
- **Important:** Always calculate goal bases using `GAME_W = 400`, never `384`, so `last_star` sits inside final screen `S_N` with zero empty trailing screens.

| Terrace Height (`tile_height`) | `platformTopY(h)` | Rise Above Floor (`252 - topY`) | Direct Unassisted Jump? |
| ---: | ---: | ---: | :--- |
| `1` | `220` | `32 px` | Yes (comfortable) |
| `2` | `172` | `80 px` | No (`80 > 66`) — needs step-up, bouncepad, climbable, or wall-jump |
| `3` | `124` | `128 px` | No — needs multi-step, `WOOD`/`RED` bouncepad, climbable, or twin-tower chimney |

## 2. Mango Movement & Jump Envelope
- `GRAVITY = 800 px/s²`, `JUMP_VY = -325 px/s`
- `COYOTE_TIME = 0.10 s`, `JUMP_BUFFER_TIME = 0.10 s`, `LEDGE_AUTO_VAULT_TOL_PX = 10.5 px`
- `walk_max_speed = 100 px/s`, `run_max_speed = 250 px/s`, `ROLL_BURST_SPEED = 325 px/s`
- Unassisted max vertical jump: **`MANGO_MAX_JUMP_PX = 66 px`** (generous `~76px` effective with auto-vault; `~72px` with backflip `1.10×`)
- Wall-slide: `WALL_SLIDE_MAX_VY = 95 px/s`; Wall-jump: `WALL_JUMP_VX = 215 px/s`, `WALL_JUMP_VY = -310 px/s`
  - Twin `tile_height: 3` walls spaced `<= 192 px` apart form a valid wall-jump chimney.
- Unassisted sprint-jump horizontal envelope (`airtime ≈ 0.81s`): `~220 px` comfortable, `~265 px` theoretical max with coyote + body width.
- **Recommended Maximum Single Jump Distances by World:**
  - Worlds 1–2: **`<= 110 px`**
  - Worlds 3–4: **`<= 150 px`**
  - Worlds 5–6: **`<= 180 px`**
  - World 7: **`<= 200 px`**

## 3. Bouncepad Launch Heights (`vy² / (2 * 800)`)
| Pad Tier | Typical `launch_vy` | Base Peak Height | Jump-Hold (`×1.12`) | Ground-Pound (`×1.22`) |
| --- | ---: | ---: | ---: | ---: |
| `GREEN` (`small`) | `-410` | `~105 px` | `~132 px` | `~156 px` |
| `WOOD` (`medium`) | `-510` | `~163 px` | `~204 px` | `~242 px` |
| `RED` (`high`) | `-620` | `~240 px` | `~301 px` | `~357 px` |

## 4. Climbables & Moving Platforms
- `FLOAT_PLATFORM_PIECE_W = 16 px` (`tile_count: 3` = `48 px` wide, `tile_count: 4` = `64 px` wide)
- `BRIDGE_TILE_W = 16 px` (`brick_count: 5` = `80 px` wide)
- `LADDER_W = 16, LADDER_H = 22, LADDER_STEP = 8` (`tile_count: 8` reaches `y + 78` to floor from `y = 172`)
- `VINE_W = 16, VINE_H = 32, VINE_STEP = 19` (`tile_count: 3` reaches `y + 70` to floor from `y = 172`)
- `ROPE_W = 16, ROPE_H = 36, ROPE_STEP = 23` (`tile_count: 3` reaches `y + 82` to floor from `y = 172`)
- `RAIL_TILE_W = 16, RAIL_TILE_H = 16` (`HORIZ`, `VERT`, `RECT` rails; every rail MUST be bound by a `RAIL` float platform or `spike_block`).
- `tracks`: custom spline `TrackRailData` (`ping_pong`, `loop`, `open_drop`); every track MUST be referenced by at least one entity.

## 5. Surface Physics Modifiers (`src/themes/registry.ts`)
| Surface | `frictionMul` | `accelMul` | `counterAccelMul` | `bounceRestitution` | Design Implication |
| --- | ---: | ---: | ---: | ---: | :--- |
| `grass` | `1.00` | `1.00` | `1.00` | `0.00` | Exact baseline control |
| `wood` | `1.00` | `1.00` | `1.00` | `0.00` | Bridges & timber props |
| `leaf` | `0.96` | `1.00` | `1.00` | `0.00` | Slightly silky canopy turf |
| `stone` | `1.04` | `1.02` | `1.05` | `0.00` | Crisp alpine masonry footing |
| `brick` | `1.05` | `1.02` | `1.06` | `0.00` | Snappy fortress footing |
| `cloud` | `0.88` | `0.96` | `0.92` | **`0.24`** | Cushion rebound on fast drops (crouch absorbs bounce) |
| `ice` | **`0.22`** | **`0.42`** | **`0.28`** | `0.00` | High-momentum glide! Give `>= 2–3` tile runways + `snow` brake zones |
| `snow` | `0.84` | `0.92` | `0.88` | `0.00` | Soft recovery footing after ice sheets |
| `lava_crust` | `1.02` | `1.00` | `1.02` | `0.00` | Sure-footed basalt over lava hazard |
| `starlight` | `0.92` | **`1.12`** | `1.08` | **`0.28`** | High-speed springy velvet finale surface |

## 6. 2.5D Depth Lanes & Collision Clearances
- `FRONT_LANE_Z = +0.52`: Player walkway & solid `surface: 'terrace'` walls (block horizontally on front lane).
- `PILLAR_VISUAL_FRONT_Z = +0.12`: Recessed `surface: 'pillar'` bridge piers (Mango walks cleanly *in front* of them on lower ground).
- `PILLAR_TOP_Z = -0.18`: Top standing plane after climbing a vine/rope onto a recessed pillar.
- **Hitbox & De-Overlap Clearances (`validator.ts` + visual audit):**
  - Coins (`16px`), heal stars (`24px`), wonder coins (`24px`), wonder seed (`24px`): `>= 28px` clearance between coins & wonder coins/seed, `>= 22px` coin-to-coin, lifted `>= 24px` above solid slabs.
  - `bouncepad` (`x + 24`, radius `15px`) & `wonder_bud` (`x + 11`, radius `8px`): clear of water gaps and terrace overhangs (`+5.1px`), clear of bridges overhead (bouncepads), and clear of ground spider patrol spans.
  - `circular_saw`: `SAW_DISPLAY_H = 32px`, `y <= FLOOR_Y - 32` (`<= 220`), patrol clear of gaps, bouncepads, stars, coins, `wonder_flower`, and `wonder_seed`.
  - `axe_traps` in twin-pier biomes (`magma_basalt`, `obsidian_keep`, `frostbite_glacier`, `starlight_whimsy`): piers at `(pillar_x + 24) ± 49px` must clear floor gaps, terrace edges, float platforms, saws, checkpoints, wonder flowers, and wind zones. Collectibles keep `>= 36px` from hub `(pillar_x + 24, y)`.
  - `spike_platforms`: hanger legs sit at `(x + tile_count * 8) ± 28px`; coins/wonder_coins keep `>= 20px` clearance from legs and above spike row.
  - `p_switches` (`24×20`): MUST sit flush on supporting terrace or floor (`y + 20 === surfaceY`), clear of hazards, checkpoints, coins, stars, and `wonder_flower`.
  - `wonder_flower`: `>= 42px` clear of terrace cliff edges, clear of checkpoints, spikes, saws, and axe piers.
  - Goal podium: place a 1-tile step-up terrace (`tile_height: 1`) immediately left of `tile_height >= 2` podiums and a 1-tile step-down (`tile_height: 1`) immediately right so no right-edge soft-lock pocket exists.
