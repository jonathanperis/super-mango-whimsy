---
name: phase-design-craft
description: >-
  Expert runbook and automated playability/progression auditor for designing
  cohesive, escalating, finishable 2.5D diorama phases in Super Mango Whimsy
  across all 7 worlds (physics jump envelopes, Kishōtenketsu 4-act arcs,
  biome-cohesive entity grammar, causal P-Switch/Key/Wonder mechanics, and
  3-axis progressive difficulty). Use when creating, redesigning, balancing, or
  auditing any campaign stage or Studio level.
---

# Super Mango Whimsy — Phase Design Craft

Every playable stage must satisfy four pillars before shipping: **fun flow**, **causal readability**, **guaranteed finishability**, and **progressive difficulty** (inside each phase, across `X-1..X-5`, and across Worlds `1..7`).

## 6-Stage Phase-Craft Workflow

### Stage 1: Biome, Surface & Role Lock
- Confirm the target world's biome, fluid, ground surface, and allowed vs forbidden entity list in [kishotenketsu-and-progression.md](./references/kishotenketsu-and-progression.md).
- Pick the phase archetype before placing geometry:
  - `X-1` **Biome Showcase** — teaches the biome's signature surface & fluid safely.
  - `X-2` **Traversal Twist** — introduces rail, climbable, crumble, wind, or ice-glide flow.
  - `X-3` **Hazard Synthesis** — combines biome traps, saw tracks, axes, or fast enemies.
  - `X-4` **Key Vault & P-Switch** — causal puzzle stage with flush P-Switch channel bridge/coins + escapable Golden Key vault.
  - `X-5` **World Gauntlet** — full multi-act crescendo culminating in a dramatic Wonder climax & Goal Star podium.
- Lock `screen_count`, `difficulty` stars (`1–5`), `par_time`, and target Composite Difficulty Index (`CDI`) band from the 35-stage ladder.

### Stage 2: 4-Act Kishōtenketsu Blueprint
- **Ki (Intro, Screen 1):** Zero enemies, spikes, saws, axes, or interior floor gaps in `[16..136]`. Show the core mechanic safely with coin arcs pointing along the jump parabola. Keep `hazard(S1) < peakHazard`.
- **Shō (Development, Screens 2–3):** Escalate the biome mechanic on solid or generous spans. Place **Checkpoint 1** at or before `x <= 1450px` (`max stretch <= 1600px`).
- **Ten (Twist / Climax, Middle–Late Acts):** Place `wonder_flower` **strictly before** the first `WONDER_WAVE` platform (`wonder_flower.x < min(WONDER_WAVE.x)`). For `X-4`/`X-5`, pair a flush `p_switch` with real `channel: 1|2` platforms + bonus coins, and guard the `key` inside an escapable setpiece. Place **Checkpoint 2+** so every checkpoint-to-checkpoint span stays `<= 1600px`.
- **Ketsu (Resolution, Final Screen `S_N`):** Place `wonder_seed` **strictly after** the last `WONDER_WAVE` (`max(WONDER_WAVE.x) < wonder_seed.x`). Finish with one brisk punctuation jump/bouncepad onto a framed Goal Podium inside `[(N-1)*400 + 80 .. N*400 - 64]` with a 1-tile step-up and a 1-tile right step-down.

### Stage 3: Physics Envelope & Clearance Rules
- Consult [physics-and-geometry-envelope.md](./references/physics-and-geometry-envelope.md) for exact constants (`TILE_SIZE = 48`, `GAME_W = 400`, `FLOOR_Y = 252`, `MANGO_MAX_JUMP_PX = 66`, `bounceHeight(vy)`, `SURFACE_PHYSICS`).
- Respect world jump budgets: W1–2 `<= 110px`, W3–4 `<= 150px`, W5–6 `<= 180px`, W7 `<= 200px`.
- Ground every `p_switch` flush (`sw.y + 20 === supportingSurfaceY`). Brace bridges cleanly with recessed `surface: 'pillar'` piers when elevated. Keep `wonder_flower` `>= 42px` clear of terrace cliff edges, coins `>= 20px` clear of `spike_platform` hanger legs, and `axe_traps` piers (`cx ± 49`) clear of gaps, floats, saws, and wind zones.
- Provide `>= 2–3` tile runways on `ice` with `snow` braking zones so momentum feels fair and joyful.

### Stage 4: Causal Mechanics & Zero Dead Weight
- Every `WONDER_WAVE` slab lives strictly inside `(wonder_flower.x, wonder_seed.x)`.
- Every `p_switch` drives `>= 1` channeled `float_platform` (`channel: 1` reveal or `channel: 2` hide) AND channeled coins, with a safe approach ledge so timing out never soft-locks the player.
- Every `key` is both reachable from spawn and allows returning/continuing to `last_star` (no one-way key traps).
- Zero unused `rails`, zero unused `tracks`, zero dangling `wires`, and zero dead trailing screens (`last_star` must occupy `S_N`, never `S_{N-1}`).

### Stage 5: Automated 10-Gate Audit
Run the executable auditor [audit_campaign.mjs](./scripts/audit_campaign.mjs) (also imported by `tests/campaignProgressionCraft.test.ts`):
```bash
bun .agents/skills/phase-design-craft/scripts/audit_campaign.mjs --strict
# Or target one world / stage:
bun .agents/skills/phase-design-craft/scripts/audit_campaign.mjs --world 1 --strict
bun .agents/skills/phase-design-craft/scripts/audit_campaign.mjs --stage 3-4 --strict
```
Confirm **0 errors** across all 10 gates:
1. Physics volume validation (`overlaps === 0`, `reachabilityIssues === 0`, `adjustments === 0`).
2. Studio validation & Balance (`issues === 0`, every Balance category `ok`).
3. Directed physics reachability graph proof (`Spawn -> last_star`, `Spawn -> keys -> last_star`, `Spawn -> Flower/Seed/3 Wonder Coins`).
4. Causal mechanics (`WF < WONDER_WAVE < WS`, real P-Switch channels, zero unused rails/tracks).
5. Biome-cohesive entity grammar (zero cross-biome entity leakage).
6. Internal Kishōtenketsu pacing (safe spawn, non-front-loaded S1, zero dead screens, Goal in `S_N`).
7. Anti-clone distinctness (pairwise platform-X Jaccard `< 0.45` inside each world).
8. Intra-world progression (`CDI`, `par_time` strictly rising `X-1..X-5`; `difficulty`, `screen_count` non-decreasing).
9. Inter-world progression (`X-1`, `X-5`, and `meanCDI` strictly rising across Worlds `1..7`).
10. Visual de-overlap polish (hanger legs, axe hubs, flower cliff clearance, wind zone clearance, saw floor height).

### Stage 6: Verification, Visual Inspection & Live QA
- Review [anti-patterns-and-qa-rubric.md](./references/anti-patterns-and-qa-rubric.md) before approving a world.
- Run `bun run typecheck && bun test --timeout 15000 && bun run build && bun run build:steam`.
- Verify Studio Pacing Curve & Reachability Audit (`0` flags) plus `bun scripts/verify-e2e.mjs --no-build --no-unit` (`programs` delta `0`, cold-boot net `< 4.0 MB`, `glbOk >= 34`).
- Capture & visually inspect gameplay screenshots via `read_file` before committing and deploying.
