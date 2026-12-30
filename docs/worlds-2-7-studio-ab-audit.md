# Worlds 2–7 & Studio Paired A/B Parity Audit (Baseline: PR #136 / `c2f5ce3`)

Source baseline: strictly read-only Apple Silicon Mac Mini M1 paired A/B capture (`c3c45a76`) comparing canonical Three.js (`/` `?stage=2-1..7-1`, `/editor/?nohub=1`) against live Blood WebGPU (`/blood/`, `/blood/editor/?nohub=1`) and Native Metal (`2_1..7_1.png`, `studio_split.png`) at `1280x720`.

Cross-backend luminance convergence `|WebGPU - Metal| <= 1.14` across all 6 worlds proves every world-level gap originates in shared Blood scene/biome code (`blood/pkg/mango_render/`), while Studio has distinct Web-only and Native Metal-only UX gaps.

## Wave 36 — PR #137: Studio Web & Native Layout, Split Camera, Blueprint Glyphs & 3D Directional Handles
- [x] **`AB4` (P0, Web-only `/blood/editor/`):** Compact `WebGPU` / `WebGL2` status pill + `justify-content: safe flex-end` preventing left-edge clipping; removed mobile portrait sky-lift (`+ t * 1.10`) and horizontal framing shift in Studio Edit mode (`apply_viewport_aspect_to_camera_ex(..., false)` across `scene.blood`, `mango_web/main.blood`, `studioGizmos.ts`).
- [x] **`AB10` (P1, Native Metal-only):** Full-bleed Studio 3D HDR preview rect (`renderer.resize(pr.w, pr.h)` eliminating dark-navy side pillarboxes, restoring `eff_w x eff_h` on return to Campaign); top-bar segmented `2D | Spl | 3D` view-mode switch; semantic `fletch_2d` Blueprint entity glyphs across all gameplay kinds; 3D gizmo X (coral) / Y (emerald) directional move arrows, center diamond, and West + East resize handles.

## Wave 37 — Planned (P0/P1 High-Leverage World 4, 5 & 7 Structural Fixes)
- [ ] **`AB1` (P0, Shared `4-1`):** `material: "cloud"` terraces render sculpted billowing white cloud pillars instead of grass/limestone cliffs (`terrain.blood`).
- [ ] **`AB2` (P0, Shared `5-1`):** Obsidian Keep dark charcoal-indigo recessed stone back wall (fix `+24.80` over-bright luminance `82.15 -> ~57`), round cylindrical columns + capitals, cool lavender-grey coping caps, rear glowing lava moat, and remove extraneous right floor brazier.
- [ ] **`AB3` (P0, Shared `7-1`):** Add sweeping upper-right lavender-white celestial starlight ribbons, smooth cream-lavender Axe Arch with luminous gold crescent blade (remove extra top finial), lower lavender fog wash (`113.10 -> ~91`).
- [ ] **`AB11` (P2, Shared `4-1`, `5-1`):** Compact sleek stone-grey Wonder Flower pedestal harmonizing with Cloudspire & Obsidian Keep.
- [ ] **`AB12` (P2, Shared `5-1`):** Brighter chamfered lavender-grey floating stone slabs with amber corner studs & recessed brackets.

## Wave 38 — Planned (P1 Biome Identity & Asset Craft: Worlds 2, 3, 6 & 7)
- [ ] **`AB5` (P1, Shared `2-1` Canopy Glade):** Replace balloon spheres & floating meadow dirt islands/blue lake with branching Y-fork trunks, misty deep-forest backdrop, curved hanging vine loops, fern-scalloped turf overhangs, woody cliff vines, mossy bridge abutments, and bottom-edge foreground ferns.
- [ ] **`AB6` (P1, Shared `3-1` Magma Basalt):** Cracked dark basalt volcano cones + billowing amber-red caldera plumes, darker charcoal-plum cliff walls with magma cracks, sculpted dark basalt float block with underside vents, foreground bottom basalt rocks, and move giant violet crystal cluster clear of Mango spawn.
- [ ] **`AB7` (P1, Shared `4-1` Cloudspire):** Dense foreground bottom cloud sea, mid-sky translucent breeze swirl ribbons, plump 3D cloud floating platforms, and flush spike bed.
- [ ] **`AB8` (P1, Shared `6-1` Frostbite Glacier):** Grounded alpine snow-peak panorama with snow pines (remove cartoon floating sky islands), plump billowing snow-cloud float platforms + cyan icicle cones, smooth continuous snow overhang, calmer blue-teal ice faces (dial back white Voronoi cracks), and matte blue-stone Axe Arch (remove cyan LED squares).
- [ ] **`AB9` (P1, Shared `7-1` Starlight Whimsy):** Beveled purple-velvet float platform with gold corner orbs/tassels/royal-purple pennants, smoother deep-indigo cliff with plump rounded 3D gold lip stars, and low dark obsidian spike plate flush with turf.
- [ ] **`AB13` (P2, Shared `3-1`, `6-1`):** Spider specular & biome palette tuning (darker crimson `3-1`, darker slate-teal glossy `6-1`).
- [ ] **`AB14` (P2, Shared `7-1`):** Recess midground pom-pom trees and soften oversized yellow chandelier tear-drops.
