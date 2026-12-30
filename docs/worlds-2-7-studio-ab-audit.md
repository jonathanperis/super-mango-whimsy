# Worlds 2–7 & Studio Paired A/B Parity Audit (Baseline: PR #136 / `c2f5ce3`)

Source baseline: strictly read-only Apple Silicon Mac Mini M1 paired A/B capture (`c3c45a76`) comparing canonical Three.js (`/` `?stage=2-1..7-1`, `/editor/?nohub=1`) against live Blood WebGPU (`/blood/`, `/blood/editor/?nohub=1`) and Native Metal (`2_1..7_1.png`, `studio_split.png`) at `1280x720`.

Cross-backend luminance convergence `|WebGPU - Metal| <= 1.14` across all 6 worlds proves every world-level gap originates in shared Blood scene/biome code (`blood/pkg/mango_render/`), while Studio has distinct Web-only and Native Metal-only UX gaps.

## Wave 36 — PR #137: Studio Web & Native Layout, Split Camera, Blueprint Glyphs & 3D Directional Handles
- [x] **`AB4` (P0, Web-only `/blood/editor/`):** Compact `WebGPU` / `WebGL2` status pill + `justify-content: safe flex-end` preventing left-edge clipping; removed mobile portrait sky-lift (`+ t * 1.10`) and horizontal framing shift in Studio Edit mode (`apply_viewport_aspect_to_camera_ex(..., false)` across `scene.blood`, `mango_web/main.blood`, `studioGizmos.ts`).
- [x] **`AB10` (P1, Native Metal-only):** Full-bleed Studio 3D HDR preview rect (`renderer.resize(pr.w, pr.h)` eliminating dark-navy side pillarboxes, restoring `eff_w x eff_h` on return to Campaign); top-bar segmented `2D | Spl | 3D` view-mode switch; semantic `fletch_2d` Blueprint entity glyphs across all gameplay kinds; 3D gizmo X (coral) / Y (emerald) directional move arrows, center diamond, and West + East resize handles.

## Wave 37 — Worlds 4 & 5 Full Parity (`AB1`, `AB2`, `AB7`, `AB11`, `AB12`) & Native Studio 3× Polish
- [x] **Wave 36 Native Studio 3× Polish:** Widened top-bar `[Spl]` (`w: 44`), `[Edit]` (`w: 54`), `Col Debug` (`w: 104`), and `Snap 16` (`w: 86`) with clean `>= 4px` gutters across `1280×720`; added shared `move_gizmo_axes` clearing the coral X-axis arrow from the East `10×10` resize handle (lifting on narrow platforms) and replaced overlapping circle caps with crisp filled white-outlined triangle arrowheads (`ui_shell.blood`, `gizmo3d.blood`).
- [x] **`AB1` (P0, Shared `4-1`):** `material: "cloud"` terraces skip turf/cliff/flora and render sculpted billowing white cloud pillars via `bk_sky_cloud_deck`, and sky gaps omit water blocks (`terrain.blood`, `biomes_magma_cloud.blood`).
- [x] **`AB2` (P0, Shared `5-1`):** Obsidian Keep deep charcoal-indigo recessed back wall (`wall_c`), fluted round cylindrical colonnade columns + capitals, cool lavender-grey coping caps & strata, glowing recessed rear lava moat (`y = -0.52, z = [0.2, -6.2]`), calmer torchlights, and removed unauthored floor-lip brazier loop (`biomes_keep_glacier_whimsy.blood`, `terrain.blood`, `biome_palettes.blood`, `shaders.blood`).
- [x] **`AB7` (P1, Shared `4-1` Cloudspire):** Dense foreground bottom cloud-sea, crisp multi-strand mid-sky pearlescent breeze swirl ribbons + curls, plump tiled 3D cloud float platforms (zero flat gold box seam & no 3× horizontal stretching), and flush biome-matched ground spike bed (`sr.y_px + 16.0` in `biomes_kit.blood` & `scene_entities.blood`, sleek low-profile `bk_spike_girder`).
- [x] **`AB11` (P2, Shared `4-1`, `5-1`):** Removed duplicate hardcoded tall marble dais in `biomes_kit.blood` and sculpted compact octagonal stone-grey Wonder Flower pedestal with soft moss-teal rim (`biomes_props_shared.blood`).
- [x] **`AB12` (P2, Shared `5-1`):** Bright chamfered lavender-grey floating stone slabs with warm amber-gold corner studs & recessed corbel brackets (`biomes_props_shared.blood`).

## Wave 38 — Planned (Worlds 6 & 7 Full Parity: `AB3`, `AB8`, `AB9`, `AB14`)
- [ ] **`AB3` (P0, Shared `7-1`):** Add sweeping upper-right lavender-white celestial starlight ribbons, smooth cream-lavender Axe Arch with luminous gold crescent blade (remove extra top finial), lower lavender fog wash (`113.10 -> ~91`).
- [ ] **`AB8` (P1, Shared `6-1` Frostbite Glacier):** Grounded alpine snow-peak panorama with snow pines (remove cartoon floating sky islands), plump billowing snow-cloud float platforms + cyan icicle cones, smooth continuous snow overhang, calmer blue-teal ice faces (dial back white Voronoi cracks), and matte blue-stone Axe Arch (remove cyan LED squares).
- [ ] **`AB9` (P1, Shared `7-1` Starlight Whimsy):** Beveled purple-velvet float platform with gold corner orbs/tassels/royal-purple pennants, smoother deep-indigo cliff with plump rounded 3D gold lip stars, and low dark obsidian spike plate flush with turf.
- [ ] **`AB14` (P2, Shared `7-1`):** Recess midground pom-pom trees and soften oversized yellow chandelier tear-drops.

## Wave 39 — Planned (Worlds 2 & 3 Full Parity: `AB5`, `AB6`, `AB13`)
- [ ] **`AB5` (P1, Shared `2-1` Canopy Glade):** Replace balloon spheres & floating meadow dirt islands/blue lake with branching Y-fork trunks, misty deep-forest backdrop, curved hanging vine loops, fern-scalloped turf overhangs, woody cliff vines, mossy bridge abutments, and bottom-edge foreground ferns.
- [ ] **`AB6` (P1, Shared `3-1` Magma Basalt):** Cracked dark basalt volcano cones + billowing amber-red caldera plumes, darker charcoal-plum cliff walls with magma cracks, sculpted dark basalt float block with underside vents, foreground bottom basalt rocks, and move giant violet crystal cluster clear of Mango spawn.
- [ ] **`AB13` (P2, Shared `3-1`, `6-1`):** Spider specular & biome palette tuning (darker crimson `3-1`, darker slate-teal glossy `6-1`).
