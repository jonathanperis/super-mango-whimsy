# Kishōtenketsu Pacing, Biome Grammar & 35-Stage Progression

## 1. The 4-Act Kishōtenketsu Arc (Every Phase)
1. **Ki (Screen 1 — Onboarding):** Safe spawn zone `[16..136]` has zero enemies, spikes, saws, axes, or interior gaps. Introduce the phase's primary toy/surface in a low-stakes space guided by coin arcs. Keep `hazard(S1) < peakHazard`.
2. **Shō (Screens 2–3 — Development):** Combine the primary mechanic with a secondary challenge (gap + fish, saw + ladder, updraft + crumble). Place **Checkpoint 1** at `x <= 1450px` (hard cap `1600px` between stops).
3. **Ten (Middle–Late Acts — Twist & Climax):**
   - Wonder arc: `wonder_flower` activates Wonder Mode, driving `WONDER_WAVE` slabs strictly between `wonder_flower.x` and `wonder_seed.x`.
   - Trigger arc (`X-4`, `X-5`): flush `p_switch` spawns `channel: 1` platforms + bonus coin arc (and optionally hides `channel: 2` barriers) with zero timeout soft-lock. Guard `key` in an escapable high shrine or twin-tower vault.
   - Peak hazard screen lives in Acts 2–3 (never Screen 1, never right on top of the Goal podium).
4. **Ketsu (Final Screen `S_N` — Resolution):** `wonder_seed` restores calm after the final `WONDER_WAVE`. Deliver one crisp punctuation beat (bouncepad arc, jump over final saw/gap) onto the framed Goal Podium inside `[(N-1)*400 + 80 .. N*400 - 64]`.

## 2. Hard Pacing Constants
- Checkpoint spacing: `<= 1450 px` target (`<= 1600 px` `EditorStore.computeBalanceReport()` hard cap).
- Threat density: `<= 4` enemies/hazards per `400 px` screen (`>= 5` triggers `Pacing:warn`).
- Coin sightlines: `>= max(4, screens * 2)` (`EditorStore` cap); target `>= screens * 2 + 2` guiding jump arcs and reward lines.
- Complete Wonder set: exactly `1` `wonder_flower`, `1` `wonder_seed`, `3` `wonder_coins`, plus `>= 2` `wonder_buds` and `>= 1` heal star (`star_yellows` / `star_greens`).
- Zero dead screens: every screen `1..N-1` has `action >= 1.5` and `action + hazard + reward >= 3.0`.

## 3. Biome-Cohesive Entity Grammar Matrix
Every world belongs to a tactile physical biome. Never leak incompatible entities across worlds:

| World | Biome ID | Fluid | Platform Materials | Allowed Signature Elements | **Forbidden Entities** |
| :---: | --- | --- | --- | --- | --- |
| 1 | `sunpetal_meadow` | `water` | `grass`, `wood`, `stone` | Bridges, vines, ladders, ropes, fish, birds, saws, `blue_flames` geysers, meadow axes (`1-4`/`1-5`) | `fire_flames` |
| 2 | `canopy_glade` | `water` | `leaf`, `wood` | Vines (`brown`/`green`), ropes, ladders, bridges, birds, fish, saws, `blue_flames` springs, P-Switch roots | `fire_flames`, `axe_traps`, wind `zones` |
| 3 | `magma_basalt` | `lava` | `lava_crust`, `stone` | Thermal wind updrafts, `fire_flames`, lava `fish`/`faster_fish`, `PENDULUM`/`SPIN` iron axes, saws, `CRUMBLE` basalt | `blue_flames` |
| 4 | `cloudspire_skyway` | `cloud_sea` | `cloud`, `grass`, `stone` | Tailwind & updraft `zones`, cushion `cloud` bounce, `birds`/`faster_birds`, rails/tracks, saws, `spike_blocks` | `fish`, `faster_fish`, `fire_flames`, `blue_flames`, `axe_traps`, `vines` |
| 5 | `obsidian_keep` | `lava` | `brick`, `stone` | Twin `h=3` wall-slide towers, `PENDULUM`/`SPIN` castle axes, `circular_saws`, `spike_platforms`, `spike_blocks`, `fire_flames`, P-Switch drawbridges | `vines`, `fish`, `faster_fish`, `birds`, `faster_birds`, `blue_flames` |
| 6 | `frostbite_glacier` | `ice_chasm` | `snow`, `ice`, `stone` | Low-friction `ice` glide sheets + `snow` brakes, `blue_flames` frost fissures, wind gusts, frost axes, saws, `birds`/`faster_birds` | `fire_flames`, `vines`, `fish`, `faster_fish` |
| 7 | `starlight_whimsy` | `starlight_nebula` | `starlight` | Full synthesis: velvet bounce, wind corridors, wall-slide belfry, spline tracks, `SPIN` axes, orbiting `spike_blocks`, dual flames, alternating `ch:1/2` P-Switch bridges | *(none — grand finale synthesis)* |

## 4. Composite Difficulty Index (`CDI`) Formula
Used deterministically by `scripts/audit_campaign.mjs`:

```text
rawLoad =
  spiders*1.6 + jumping_spiders*2.5 + birds*2.2 + faster_birds*3.4 +
  fish*1.8 + faster_fish*2.8 +
  circular_saws*3.2 + spike_rows*2.2 + spike_platforms*3.6 +
  spike_blocks*4.4 + blue_flames*2.8 + fire_flames*3.3 +
  axe_pendulum*4.0 + axe_spin*5.2 +
  interior_gaps*1.8 +
  crumble_floats*1.9 + rail_floats*1.6 + wave_floats*1.1 + tracks*1.8 +
  wind_zones*1.2 + keys*2.6 + p_switches*2.2

surfaceFactor =
  1.00 (W1 meadow) | 1.03 (W2 canopy) | 1.08 (W3 magma) |
  1.12 (W4 cloudspire) | 1.17 (W5 obsidian) | 1.24 (W6 glacier) |
  1.30 (W7 starlight)

enduranceBonus = (screen_count - 5) * 1.4
CDI = round((rawLoad * surfaceFactor + enduranceBonus) * 10) / 10
```

(When a stage omits `biome`, `surfaceFactor` defaults to `1.00`; stages with `ice` platforms receive an extra `+1.0` per ice terrace up to `+4.0`.)

## 5. 3-Axis Progressive Difficulty Target Ladder (35 Stages)
Difficulty rises **strictly** inside every world (`X-1 < X-2 < X-3 < X-4 < X-5` by `>= +3.0` CDI per step) AND **strictly** across worlds (`W-1` rising, `W-5` rising, `meanCDI` rising) in a classic Nintendo sawtooth wave (each world opener gives brief breathing room below the prior world's gauntlet while staying harder than the prior world's opener):

| World | Biome | Stars (`X-1..X-5`) | Screens | Par Time (s) | Shipped CDI (`X-1 → X-5`, mean) |
| :---: | --- | --- | --- | --- | --- |
| 1 | Sunpetal Meadow | `1, 1, 2, 2, 3` | `5, 6, 6, 7, 8` | `40, 48, 54, 62, 72` | `15.5 → 51.0` (`mean 33.0`) |
| 2 | Canopy Glade | `1, 2, 2, 3, 3` | `6, 6, 7, 7, 8` | `48, 54, 62, 70, 80` | `19.9 → 54.2` (`mean 36.6`) |
| 3 | Magma Basalt Depths | `2, 2, 3, 3, 4` | `6, 7, 7, 8, 8` | `56, 64, 70, 78, 86` | `33.2 → 84.3` (`mean 57.4`) |
| 4 | Cloudspire Skyway | `2, 3, 3, 4, 4` | `6, 7, 7, 8, 8` | `60, 68, 74, 82, 90` | `43.1 → 93.8` (`mean 68.0`) |
| 5 | Obsidian Keep | `3, 4, 4, 4, 5` | `6, 7, 8, 8, 9` | `66, 74, 82, 90, 100` | `51.0 → 107.0` (`mean 79.8`) |
| 6 | Frostbite Glacier | `4, 4, 4, 5, 5` | `6, 7, 8, 8, 9` | `68, 76, 84, 92, 102` | `60.7 → 123.4` (`mean 92.6`) |
| 7 | Starlight Whimsy | `5, 5, 5, 5, 5` | `8, 8, 9, 9, 10` | `88, 96, 104, 112, 124` | `72.5 → 146.0` (`mean 108.5`) |

## 6. Causal Contraption Rules
- **Wonder Sequence:** Every `WONDER_WAVE` platform sits strictly inside `(wonder_flower.x, wonder_seed.x)`.
- **P-Switch Channels:** Never place a cosmetic P-Switch. Every `p_switch` must control at least one `float_platform` with matching `channel` (or `channel: 2` companion barrier) plus a rewarding `channel`-gated coin arc. Ensure either a bypass or a safe re-trigger ledge exists if the timer expires.
- **Key Vaults:** Never trap the player inside a one-way pit or unreachable island after collecting a `key`. Verify both `Spawn → Key` and `Key → Goal Star`.
- **Tracks & Rails:** Every `rail` and `track` must be driven by at least one actor/platform.
