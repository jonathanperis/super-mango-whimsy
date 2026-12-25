# Anti-Patterns & Visual/Playtest QA Rubric

## 1. Twelve Banned Level-Design Anti-Patterns
1. **Clone-stamped factory stages:** Reusing one skeleton helper across `X-2..X-5` with minor swaps. Pairwise platform-X Jaccard similarity inside any world must stay `< 0.45`.
2. **Inverted difficulty curve:** `X-1` harder than `X-2`, or World 1 harder than World 7. Fix the geometry/hazards rather than faking `difficulty` stars.
3. **Dead trailing screens (`384` bug):** Computing goal X with `384` instead of `GAME_W = 400`, pushing `last_star` into screen `S_{N-1}` and leaving `S_N` empty.
4. **`WONDER_WAVE` before `wonder_flower`:** Placing oscillating Wonder slabs ahead of the Wonder Flower breaks cause-and-effect.
5. **Cosmetic-only P-Switches:** A P-Switch with zero `channel: 1|2` platforms makes the button meaningless; conversely, an un-bypassable timed void soft-locks players when it expires.
6. **Front-loaded Screen 1 spikes:** Placing enemies, spikes, saws, axes, or interior gaps inside `[16..136]` kills first-time players before they feel the controls.
7. **Crowded threat screens (`>= 5` threats/screen):** Stacks overlapping hitboxes and breaks visual readability. Spread encounters cleanly across beats.
8. **Unbraced floating bridges:** Bridges hovering mid-air with zero flanking piers or ground-approach ledges look accidental and break tactile diorama craft.
9. **Disconnected climbables / impossible cliffs:** Vines/ladders/ropes ending `> 78px` above the floor or terrace tops `> 66px` with zero helper step/bouncepad/wall-jump chimney.
10. **Cross-biome entity leakage:** Fire flames in Meadow/Canopy/Glacier, fish in Skyway/Keep/Glacier, vines in Keep/Skyway/Glacier, or wind tunnels in Canopy.
11. **One-way Key traps:** A `key` placed inside a valley/vault with no exit path back to `last_star` soft-locks completion.
12. **Missing right-side Goal step-down:** A tall (`tile_height >= 2`) Goal podium without a `tile_height: 1` step-down terrace on the right allows players who overshoot the star to fall into an inescapable corner pocket.

## 2. Visual & Playtest QA Rubric
Before marking any redesigned world done, check every item below:
- **Zero audit errors:** `bun .agents/skills/phase-design-craft/scripts/audit_campaign.mjs --world <N> --strict` exits `0`.
- **Sightlines & coin arcs:** Next jump or bouncepad reads unmistakably from the player's current landing spot without blind leaps.
- **Tactile composition:** Background arches, axe piers, torch sconces, spike hanger legs, and wind ribbons frame the action cleanly with zero clipping or cluttered overlap.
- **Breath & rhythm:** Every intense beat (axe + saw, wall-slide chimney, Wonder canyon) is followed by a short calm landing pad, coin reward, or checkpoint.
- **Studio parity:** Open at least one showcase stage in `/editor/` (`1440×900` / `1280×800`) to confirm the Pacing Curve sparkline climbs toward Acts 2–3, Reachability Audit reports `OK`, and Balance reports 100% `ok`.
- **Live gameplay check:** `glErr: 0`, `ERRORS []`, World 1 cold-boot network `< 4.0 MB`, `glCreateProgramDelta = 0`, and visual inspection of captured mid-level PNGs via `read_file`.
