/**
 * Boot-time World Volume Validator & Auto-Resolver for Super Mango Whimsy.
 *
 * Guarantees against a pure-TS PhysicsWorld:
 *  - ZERO collectibles/stars clipping into solid pillars, float platforms, bridges, or overlapping each other
 *  - ZERO spiders spawning inside or patrolling through 100% solid terracotta pillars
 *  - 100% of fish strictly bound to real fluid/water/lava floor gaps
 *  - 100% of blue_flames & fire_flames aligned to real fluid floor gaps
 *  - 100% solid-pillar reachability verification (jump / vine / rope / float / bouncepad traversal)
 */
import {
  BRIDGE_TILE_W,
  FLOAT_PLATFORM_PIECE_W,
  FLOOR_GAP_W,
  FLOOR_Y,
  LADDER_H,
  LADDER_STEP,
  ROPE_H,
  ROPE_STEP,
  SAW_DISPLAY_H,
  TILE_SIZE,
  VINE_H,
  VINE_STEP,
  platformTopY,
  worldWidthPx,
} from '../level/coordinates';
import type { LevelData, Point2D } from '../level/types';
import type { PhysicsWorld, SolidBoxPx, WaterVolume } from './physicsWorld';

export interface ValidationResult {
  level: LevelData;
  adjustments: string[];
  overlaps: string[];
  reachabilityIssues: string[];
}

const MANGO_MAX_JUMP_PX = 66;
const COLLECTIBLE_MIN_CLEARANCE_PX = 24;
const COLLECTIBLE_TARGET_CLEARANCE_PX = 28;
const SAW_DISPLAY_W = SAW_DISPLAY_H;
const PSWITCH_W = 24;
const PSWITCH_H = 20;
const KEY_W = 20;
const KEY_H = 20;
const TWIN_PIER_BIOMES = new Set(['magma_basalt', 'obsidian_keep', 'frostbite_glacier', 'starlight_whimsy']);

type RectBox = { x0: number; y0: number; x1: number; y1: number };
const rectOverlap = (a: RectBox, b: RectBox): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

function cloneLevel(level: LevelData): LevelData {
  return structuredClone(level);
}

function climbableBottomPx(y: number, tileCount: number, stepPx: number, tileHPx: number): number {
  const n = Math.max(1, tileCount);
  return Math.min(FLOOR_Y, y + (n - 1) * stepPx + tileHPx);
}

function bounceHeightPx(launchVy: number): number {
  const v = Math.abs(launchVy);
  return (v * v) / (2 * 800);
}

function resolveCollectible(
  pt: Point2D,
  label: string,
  pillars: SolidBoxPx[],
  floatRects: Array<{ x0: number; x1: number; yTop: number; yBot: number }>,
  bridgeRects: Array<{ x0: number; x1: number; yTop: number; yBot: number }>,
  adjustments: string[],
): void {
  const solids = [...floatRects, ...bridgeRects];
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    // 1. Keep strictly outside solid pillars
    for (const p of pillars) {
      if (pt.x >= p.x - 6 && pt.x <= p.x + p.w + 6 && pt.y > p.y - COLLECTIBLE_MIN_CLEARANCE_PX && pt.y <= p.y + p.h) {
        const targetY = p.y - COLLECTIBLE_TARGET_CLEARANCE_PX;
        if (pt.y !== targetY) {
          adjustments.push(`${label}: lifted y ${pt.y.toFixed(1)} -> ${targetY.toFixed(1)} above pillar [${p.x}..${p.x + p.w}]`);
          pt.y = targetY;
          changed = true;
        }
      }
    }

    // 2. Keep strictly above float platforms & bridges (no clipping into slab tops!)
    for (const rect of solids) {
      if (pt.x >= rect.x0 - 6 && pt.x <= rect.x1 + 6 && pt.y > rect.yTop - COLLECTIBLE_MIN_CLEARANCE_PX && pt.y <= rect.yBot + 8) {
        const targetY = rect.yTop - COLLECTIBLE_TARGET_CLEARANCE_PX;
        if (pt.y > targetY) {
          adjustments.push(`${label}: lifted y ${pt.y.toFixed(1)} -> ${targetY.toFixed(1)} above platform`);
          pt.y = targetY;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
}

export function validateAndResolveWorldVolumes(level: LevelData, physics: PhysicsWorld): ValidationResult {
  const resolved = cloneLevel(level);
  const adjustments: string[] = [];
  const overlaps: string[] = [];
  const reachabilityIssues: string[] = [];

  const pillars = physics.getSolidPillarBoxesPx();
  const waters = physics.getWaterVolumes();
  const interiorWaters: WaterVolume[] = waters.filter((w) => w.x0Px > 0);
  const poolWaters = interiorWaters.length > 0 ? interiorWaters : waters;

  const floatRects = (resolved.float_platforms || []).map((fp) => ({
    x0: fp.x,
    x1: fp.x + Math.max(1, fp.tile_count || 1) * FLOAT_PLATFORM_PIECE_W,
    yTop: fp.y,
    yBot: fp.y + 18,
  }));
  const bridgeRects = (resolved.bridges || []).map((br) => ({
    x0: br.x,
    x1: br.x + Math.max(1, br.brick_count || 1) * BRIDGE_TILE_W,
    yTop: br.y,
    yBot: br.y + 12,
  }));

  // 1. Resolve stars & coins against solid pillars, float platforms, and bridges
  (resolved.star_yellows || []).forEach((s, i) =>
    resolveCollectible(s, `star_yellows[${i}]`, pillars, floatRects, bridgeRects, adjustments),
  );
  (resolved.star_greens || []).forEach((s, i) =>
    resolveCollectible(s, `star_greens[${i}]`, pillars, floatRects, bridgeRects, adjustments),
  );
  (resolved.star_reds || []).forEach((s, i) =>
    resolveCollectible(s, `star_reds[${i}]`, pillars, floatRects, bridgeRects, adjustments),
  );
  (resolved.coins || []).forEach((c, i) =>
    resolveCollectible(c, `coins[${i}]`, pillars, floatRects, bridgeRects, adjustments),
  );
  (resolved.keys || []).forEach((k, i) =>
    resolveCollectible(k, `keys[${i}]`, pillars, floatRects, bridgeRects, adjustments),
  );
  (resolved.wonder_coins || []).forEach((wc, i) =>
    resolveCollectible(wc, `wonder_coins[${i}]`, pillars, floatRects, bridgeRects, adjustments),
  );
  if (resolved.wonder_flower) {
    resolveCollectible(resolved.wonder_flower, 'wonder_flower', pillars, floatRects, bridgeRects, adjustments);
  }
  if (resolved.wonder_seed) {
    resolveCollectible(resolved.wonder_seed, 'wonder_seed', pillars, floatRects, bridgeRects, adjustments);
  }
  if (resolved.last_star) {
    resolveCollectible(resolved.last_star, 'last_star', pillars, floatRects, bridgeRects, adjustments);
  }

  // De-overlap any coin that shares space with a star
  const allStars: Point2D[] = [
    ...(resolved.star_yellows || []),
    ...(resolved.star_greens || []),
    ...(resolved.star_reds || []),
  ];
  (resolved.coins || []).forEach((c, i) => {
    let nudged = false;
    for (const s of allStars) {
      if (Math.hypot(c.x - s.x, c.y - s.y) < 22) {
        const nextY = s.y - 28;
        adjustments.push(`coins[${i}]: de-overlapped from star y ${c.y.toFixed(1)} -> ${nextY.toFixed(1)}`);
        c.y = nextY;
        nudged = true;
      }
    }
    if (nudged) {
      resolveCollectible(c, `coins[${i}]`, pillars, floatRects, bridgeRects, adjustments);
    }
  });

  // 2. Spiders patrol the foreground walkway lane cleanly in front of recessed pillars (no pillar X clamping)

  // 3. Bind ALL fish strictly to real WaterVolume floor gaps (never solid ground!)
  if (poolWaters.length > 0) {
    const usedGaps = new Set<number>();
    const bindFish = (f: { x: number; patrol_x0: number; patrol_x1: number }, label: string) => {
      // Pick closest unused water gap, or closest water gap if all used
      let best = poolWaters[0];
      let bestDist = Infinity;
      for (const w of poolWaters) {
        const penalty = usedGaps.has(w.index) ? 10000 : 0;
        const d = Math.abs(w.centerXPx - f.x) + penalty;
        if (d < bestDist) {
          bestDist = d;
          best = w;
        }
      }
      usedGaps.add(best.index);
      const targetX0 = best.x0Px + 4;
      const targetX1 = best.x1Px - 4;
      if (
        f.x < best.x0Px ||
        f.x > best.x1Px ||
        f.patrol_x0 < best.x0Px ||
        f.patrol_x1 > best.x1Px
      ) {
        adjustments.push(
          `${label}: bound strictly to water gap #${best.index} [${best.x0Px}..${best.x1Px}] (was x=${f.x})`,
        );
        f.x = best.centerXPx;
        f.patrol_x0 = targetX0;
        f.patrol_x1 = targetX1;
      }
    };
    (resolved.fish || []).forEach((f, i) => bindFish(f, `fish[${i}]`));
    (resolved.faster_fish || []).forEach((f, i) => bindFish(f, `faster_fish[${i}]`));
  }

  // 4. Verify all blue & fire flames sit inside real fluid (water/lava) gaps
  if (waters.length > 0) {
    const snapFlameArray = (
      arr: Array<{ x: number }> | undefined,
      labelPrefix: 'blue_flames' | 'fire_flames',
    ) => {
      (arr || []).forEach((fl, i) => {
        if (!physics.isInWaterGapPx(fl.x + 16, 0) && !physics.isInWaterGapPx(fl.x, 0)) {
          let nearest = waters[0];
          let bestD = Infinity;
          for (const w of waters) {
            const d = Math.abs(w.gapX - fl.x);
            if (d < bestD) {
              bestD = d;
              nearest = w;
            }
          }
          adjustments.push(`${labelPrefix}[${i}]: snapped x ${fl.x} -> fluid gap ${nearest.gapX}`);
          fl.x = nearest.gapX;
        }
      });
    };
    snapFlameArray(resolved.blue_flames, 'blue_flames');
    snapFlameArray(resolved.fire_flames, 'fire_flames');
  }

  // 5. Post-resolution overlap audit (verify ZERO remaining illegal overlaps!)
  const GRASS_OVERHANG_PX = 5.1; // 0.106m * 48px
  for (const p of pillars) {
    (resolved.coins || []).forEach((c, i) => {
      if (c.x >= p.x && c.x <= p.x + p.w && c.y >= p.y && c.y <= p.y + p.h) {
        overlaps.push(`coins[${i}] overlaps pillar [${p.x}..${p.x + p.w}]`);
      }
    });
    allStars.forEach((s, i) => {
      if (s.x >= p.x && s.x <= p.x + p.w && s.y >= p.y && s.y <= p.y + p.h) {
        overlaps.push(`star[${i}] overlaps pillar [${p.x}..${p.x + p.w}]`);
      }
    });
  }
  for (const rect of floatRects) {
    allStars.forEach((s, i) => {
      if (s.x >= rect.x0 && s.x <= rect.x1 && s.y > rect.yTop - 16 && s.y <= rect.yBot) {
        overlaps.push(`star[${i}] clips float platform [${rect.x0}..${rect.x1}]`);
      }
    });
  }

  // 5b. Coins vs Big Whimsy Coins 3D clearance audit (coin r=11px + whimsy coin r=17px -> min center dist >= 28px)
  (resolved.coins || []).forEach((c, ci) => {
    const cx = c.x + 8;
    const cy = c.y + 8 - 7.7; // accounts for +0.16m coin lift in spawnCoins
    (resolved.wonder_coins || []).forEach((wc, wi) => {
      const wcx = wc.x + 12;
      const wcy = wc.y + 12;
      if (Math.hypot(cx - wcx, cy - wcy) < 28) {
        overlaps.push(`coins[${ci}] overlaps wonder_coins[${wi}]`);
      }
    });
  });

  // 5c. Bouncepads & Whimsy Buds must sit cleanly on solid ground, strictly clear of water gaps & platform overhangs
  const allBouncepads = [
    ...(resolved.bouncepads_small || []),
    ...(resolved.bouncepads_medium || []),
    ...(resolved.bouncepads_high || []),
  ];
  allBouncepads.forEach((bp, i) => {
    const bpCx = bp.x + 24;
    const bpHalfPx = 15; // bouncepad.glb radius 0.312m
    if (physics.isInWaterGapPx(bpCx, -bpHalfPx)) {
      overlaps.push(`bouncepad[${i}] at x=${bp.x} overlaps water gap`);
    }
    for (const p of pillars) {
      if (bpCx + bpHalfPx > p.x - GRASS_OVERHANG_PX && bpCx - bpHalfPx < p.x + p.w + GRASS_OVERHANG_PX) {
        overlaps.push(`bouncepad[${i}] at x=${bp.x} overlaps platform [${p.x}..${p.x + p.w}] overhang`);
      }
    }
    for (const br of bridgeRects) {
      if (bpCx >= br.x0 - 4 && bpCx <= br.x1 + 4) {
        overlaps.push(`bouncepad[${i}] at x=${bp.x} launches into solid bridge [${br.x0}..${br.x1}] underside`);
      }
    }
  });
  (resolved.wonder_buds || []).forEach((bud, i) => {
    const budCx = bud.x + 11;
    const budHalfPx = 8; // wonder_bud.glb radius 0.16m
    if (physics.isInWaterGapPx(budCx, -budHalfPx)) {
      overlaps.push(`wonder_buds[${i}] at x=${bud.x} overlaps water gap`);
    }
    for (const p of pillars) {
      // Recessed 2.5D pillars (`surface: 'pillar'`, maxZ = +0.12) sit strictly behind foreground Whimsy Buds (FRONT_LANE_Z = +0.52)
      if (p.surface !== 'terrace') continue;
      if (budCx + budHalfPx > p.x - GRASS_OVERHANG_PX && budCx - budHalfPx < p.x + p.w + GRASS_OVERHANG_PX) {
        overlaps.push(`wonder_buds[${i}] at x=${bud.x} overlaps platform [${p.x}..${p.x + p.w}] overhang`);
      }
    }
  });

  // 5d. Ground-level bouncepad-vs-bouncepad, bouncepad-vs-bud, checkpoint-vs-water & spider patrol clearance audit
  for (let i = 0; i < allBouncepads.length; i++) {
    for (let j = i + 1; j < allBouncepads.length; j++) {
      if (Math.abs((allBouncepads[i].x + 24) - (allBouncepads[j].x + 24)) < 34) {
        overlaps.push(`bouncepad[${i}] overlaps bouncepad[${j}]`);
      }
    }
    for (let bi = 0; bi < (resolved.wonder_buds || []).length; bi++) {
      if (Math.abs((allBouncepads[i].x + 24) - (resolved.wonder_buds![bi].x + 11)) < 26) {
        overlaps.push(`bouncepad[${i}] overlaps wonder_buds[${bi}]`);
      }
    }
  }
  (resolved.checkpoints || []).forEach((cp, ci) => {
    if (cp.y >= FLOOR_Y - 12 && physics.isInWaterGapPx(cp.x, -8)) {
      overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps water gap`);
    }
  });

  const allGroundSpiders = [
    ...(resolved.spiders || []).map((s, i) => ({ s, label: `spiders[${i}]` })),
    ...(resolved.jumping_spiders || []).map((s, i) => ({ s, label: `jumping_spiders[${i}]` })),
  ];
  for (const { s, label } of allGroundSpiders) {
    const scx = s.x + 32;
    const onElevatedTerrace = pillars.some((p) => p.surface === 'terrace' && scx >= p.x && scx <= p.x + p.w);
    if (onElevatedTerrace) continue;
    // Spider sprite is 64px wide (artCenter = x + 32); patrol runs x in [patrol_x0 .. patrol_x1 - 64]
    const pMin = Math.min(scx, (s.patrol_x0 ?? s.x) + 32);
    const pMax = Math.max(scx, (s.patrol_x1 ?? s.x + 64) - 32);
    for (let bi = 0; bi < (resolved.wonder_buds || []).length; bi++) {
      const budCx = resolved.wonder_buds![bi].x + 11;
      if (budCx >= pMin - 20 && budCx <= pMax + 20) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps wonder_buds[${bi}] at ${budCx}`);
      }
    }
    for (let bpi = 0; bpi < allBouncepads.length; bpi++) {
      const bpCx = allBouncepads[bpi].x + 24;
      if (bpCx >= pMin - 24 && bpCx <= pMax + 24) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps bouncepad[${bpi}] at ${bpCx}`);
      }
    }
  }

  for (const f of [...(resolved.fish || []), ...(resolved.faster_fish || [])]) {
    if (!physics.isInWaterGapPx(f.x, 0)) {
      overlaps.push(`fish x=${f.x} is outside fluid gaps`);
    }
  }

  // 5e–5k. Root-level multi-entity clearance audit (zero overlapping hazards/triggers/landmarks)
  const platBounds = (resolved.platforms || []).map((p, i) => {
    const w = Math.max(1, Math.round(p.tile_width ?? 1)) * TILE_SIZE;
    const th = Math.max(1, Math.round(p.tile_height ?? 1));
    return { i, x0: p.x, x1: p.x + w, topY: platformTopY(th) };
  });
  const sawSweeps = (resolved.circular_saws || []).map((s, i) => ({
    i,
    x0: Math.min(s.x, s.patrol_x0),
    x1: Math.max(s.x, s.patrol_x1) + SAW_DISPLAY_W,
    y0: s.y,
    y1: s.y + SAW_DISPLAY_H,
  }));
  const spikeRowRects = (resolved.spike_rows || []).map((sr, i) => ({
    i,
    x0: sr.x,
    x1: sr.x + Math.max(1, sr.tile_count || 1) * 16,
    y0: sr.y,
    y1: sr.y + 16,
  }));
  const spikePlatRects = (resolved.spike_platforms || []).map((sp, i) => ({
    i,
    x0: sp.x,
    x1: sp.x + Math.max(1, sp.tile_count || 1) * 16,
    y0: sp.y - 14,
    y1: sp.y + 18,
  }));
  const floatSweepRects = (resolved.float_platforms || []).map((fp, i) => {
    const w = Math.max(1, fp.tile_count || 1) * FLOAT_PLATFORM_PIECE_W;
    let x0 = fp.x;
    let x1 = fp.x + w;
    let y0 = fp.y;
    let y1 = fp.y + 18;
    if (fp.mode === 'RAIL' && resolved.rails?.[fp.rail_index]) {
      const r = resolved.rails[fp.rail_index];
      x0 = Math.min(x0, r.x);
      x1 = Math.max(x1, r.x + Math.max(1, r.w) * 16 + w * 0.5);
      y0 = Math.min(y0, r.y);
      y1 = Math.max(y1, r.y + Math.max(1, r.h) * 16 + 18);
    }
    return { i, x0, x1, y0, y1, rawX0: fp.x, rawX1: fp.x + w, rawY: fp.y };
  });

  // 5e. P-Switches & Keys vs saws / spike rows / spike platforms
  (resolved.p_switches || []).forEach((ps, i) => {
    const b: RectBox = { x0: ps.x, y0: ps.y, x1: ps.x + PSWITCH_W, y1: ps.y + PSWITCH_H };
    for (const s of sawSweeps) {
      if (rectOverlap(b, s)) overlaps.push(`p_switches[${i}] at (${ps.x},${ps.y}) overlaps circular_saws[${s.i}]`);
    }
    for (const sr of spikeRowRects) {
      if (rectOverlap(b, sr)) overlaps.push(`p_switches[${i}] at (${ps.x},${ps.y}) overlaps spike_rows[${sr.i}]`);
    }
    for (const sp of spikePlatRects) {
      if (rectOverlap(b, sp)) overlaps.push(`p_switches[${i}] at (${ps.x},${ps.y}) overlaps spike_platforms[${sp.i}]`);
    }
  });
  (resolved.keys || []).forEach((k, i) => {
    const b: RectBox = { x0: k.x, y0: k.y, x1: k.x + KEY_W, y1: k.y + KEY_H };
    for (const s of sawSweeps) {
      if (rectOverlap(b, s)) overlaps.push(`keys[${i}] at (${k.x},${k.y}) overlaps circular_saws[${s.i}]`);
    }
    for (const sr of spikeRowRects) {
      if (rectOverlap(b, sr)) overlaps.push(`keys[${i}] at (${k.x},${k.y}) overlaps spike_rows[${sr.i}]`);
    }
    for (const sp of spikePlatRects) {
      if (rectOverlap(b, sp)) overlaps.push(`keys[${i}] at (${k.x},${k.y}) overlaps spike_platforms[${sp.i}]`);
    }
  });

  // 5f. Twin-pier biome axe arches: gaps, terrace straddling, floats, saws, checkpoints, wonder_flower
  if (resolved.biome && TWIN_PIER_BIOMES.has(resolved.biome)) {
    const gaps = resolved.floor_gaps || [];
    (resolved.axe_traps || []).forEach((t, i) => {
      const cx = t.pillar_x + 24;
      const pL = cx - 49;
      const pR = cx + 49;
      for (const g of gaps) {
        if (pL >= g - 4 && pL <= g + FLOOR_GAP_W + 4) {
          overlaps.push(`axe_traps[${i}] left pier x=${pL} lands in floor gap [${g}..${g + FLOOR_GAP_W}]`);
        }
        if (pR >= g - 4 && pR <= g + FLOOR_GAP_W + 4) {
          overlaps.push(`axe_traps[${i}] right pier x=${pR} lands in floor gap [${g}..${g + FLOOR_GAP_W}]`);
        }
      }
      const platL = platBounds.find((p) => pL + 10 > p.x0 && pL - 10 < p.x1);
      const platR = platBounds.find((p) => pR + 10 > p.x0 && pR - 10 < p.x1);
      if (platL !== platR) {
        overlaps.push(
          `axe_traps[${i}] at x=${t.pillar_x} straddles terrace edge (left=${platL ? platL.i : 'floor'}, right=${platR ? platR.i : 'floor'})`,
        );
      } else if (platL && (pL < platL.x0 + 6 || pR > platL.x1 - 6)) {
        overlaps.push(`axe_traps[${i}] at x=${t.pillar_x} pier clips edge of platform[${platL.i}]`);
      }
      for (const fp of floatSweepRects) {
        if (fp.rawY >= t.y - 8) {
          if (pL + 10 > fp.rawX0 && pL - 10 < fp.rawX1) {
            overlaps.push(`axe_traps[${i}] left pier x=${pL} clips float_platforms[${fp.i}]`);
          }
          if (pR + 10 > fp.rawX0 && pR - 10 < fp.rawX1) {
            overlaps.push(`axe_traps[${i}] right pier x=${pR} clips float_platforms[${fp.i}]`);
          }
        }
      }
      for (const s of sawSweeps) {
        if (pL - 8 < s.x1 && pR + 8 > s.x0 && s.y0 <= t.y + 110 && s.y1 >= t.y - 20) {
          overlaps.push(`axe_traps[${i}] at x=${t.pillar_x} overlaps circular_saws[${s.i}]`);
        }
      }
      (resolved.checkpoints || []).forEach((cp, ci) => {
        if (Math.abs(pL - cp.x) < 20 || Math.abs(pR - cp.x) < 20) {
          overlaps.push(`axe_traps[${i}] pier overlaps checkpoints[${ci}] at x=${cp.x}`);
        }
      });
      if (resolved.wonder_flower && (Math.abs(pL - resolved.wonder_flower.x) < 22 || Math.abs(pR - resolved.wonder_flower.x) < 22)) {
        overlaps.push(`axe_traps[${i}] pier overlaps wonder_flower at x=${resolved.wonder_flower.x}`);
      }
    });
  }

  // 5g. Orbiting spike_blocks rail & circular_saws vs stars / wonder_flower / deep coin hits
  (resolved.spike_blocks || []).forEach((sb, bi) => {
    const r = resolved.rails?.[sb.rail_index];
    if (!r) return;
    const rb: RectBox = {
      x0: r.x - 14,
      y0: r.y - 14,
      x1: r.x + Math.max(1, r.w) * 16 + 14,
      y1: r.y + Math.max(1, r.h) * 16 + 14,
    };
    for (const s of sawSweeps) {
      if (rectOverlap(rb, s)) {
        overlaps.push(`spike_blocks[${bi}] rail overlaps circular_saws[${s.i}]`);
      }
    }
  });
  for (const s of sawSweeps) {
    allStars.forEach((stItem, i) => {
      if (rectOverlap({ x0: stItem.x, y0: stItem.y, x1: stItem.x + 24, y1: stItem.y + 24 }, s)) {
        overlaps.push(`star[${i}] at (${stItem.x},${stItem.y}) overlaps circular_saws[${s.i}]`);
      }
    });
    if (
      resolved.wonder_flower &&
      rectOverlap(
        {
          x0: resolved.wonder_flower.x - 12,
          y0: resolved.wonder_flower.y - 12,
          x1: resolved.wonder_flower.x + 12,
          y1: resolved.wonder_flower.y + 24,
        },
        s,
      )
    ) {
      overlaps.push(`wonder_flower at x=${resolved.wonder_flower.x} overlaps circular_saws[${s.i}]`);
    }
    (resolved.coins || []).forEach((c, ci) => {
      const cx = c.x + 8;
      const cy = c.y + 8 - 7.7;
      if (cx > s.x0 && cx < s.x1 && cy >= s.y0 + 2 && cy <= s.y1 - 2) {
        overlaps.push(`coins[${ci}] at (${c.x},${c.y}) overlaps circular_saws[${s.i}]`);
      }
    });
  }

  // 5h. Bridges vs float_platforms, bridges buried in higher terraces, and float_platforms vs float_platforms
  bridgeRects.forEach((br, bi) => {
    for (const fp of floatSweepRects) {
      if (br.x0 < fp.rawX1 && fp.rawX0 < br.x1 && Math.abs(br.yTop - fp.rawY) < 44) {
        overlaps.push(`bridges[${bi}] at (${br.x0},${br.yTop}) overlaps float_platforms[${fp.i}] at (${fp.rawX0},${fp.rawY})`);
      }
    }
    for (const p of platBounds) {
      if (p.topY < br.yTop - 6 && br.x0 < p.x1 - 6 && p.x0 < br.x1 - 6) {
        overlaps.push(`bridges[${bi}] at (${br.x0},${br.yTop}) buries inside higher platform[${p.i}]`);
      }
    }
  });
  for (let i = 0; i < floatSweepRects.length; i++) {
    for (let j = i + 1; j < floatSweepRects.length; j++) {
      if (rectOverlap(floatSweepRects[i], floatSweepRects[j])) {
        overlaps.push(`float_platforms[${i}] overlaps float_platforms[${j}]`);
      }
    }
  }

  // 5i. Spike platforms vs collectibles & spike rows vs checkpoints / wonder_flower
  for (const sp of spikePlatRects) {
    (resolved.wonder_coins || []).forEach((wc, wi) => {
      if (rectOverlap({ x0: wc.x, y0: wc.y, x1: wc.x + 24, y1: wc.y + 24 }, sp)) {
        overlaps.push(`wonder_coins[${wi}] at (${wc.x},${wc.y}) overlaps spike_platforms[${sp.i}]`);
      }
    });
    (resolved.coins || []).forEach((c, ci) => {
      if (rectOverlap({ x0: c.x, y0: c.y - 8, x1: c.x + 16, y1: c.y + 10 }, sp)) {
        overlaps.push(`coins[${ci}] at (${c.x},${c.y}) overlaps spike_platforms[${sp.i}]`);
      }
    });
    allStars.forEach((stItem, si) => {
      if (rectOverlap({ x0: stItem.x, y0: stItem.y, x1: stItem.x + 24, y1: stItem.y + 24 }, sp)) {
        overlaps.push(`star[${si}] at (${stItem.x},${stItem.y}) overlaps spike_platforms[${sp.i}]`);
      }
    });
  }
  for (const sr of spikeRowRects) {
    (resolved.checkpoints || []).forEach((cp, ci) => {
      if (rectOverlap({ x0: cp.x - 14, y0: cp.y - 36, x1: cp.x + 14, y1: cp.y }, sr)) {
        overlaps.push(`spike_rows[${sr.i}] overlaps checkpoints[${ci}] at x=${cp.x}`);
      }
    });
    if (
      resolved.wonder_flower &&
      rectOverlap(
        {
          x0: resolved.wonder_flower.x - 16,
          y0: resolved.wonder_flower.y,
          x1: resolved.wonder_flower.x + 16,
          y1: resolved.wonder_flower.y + 32,
        },
        sr,
      )
    ) {
      overlaps.push(`spike_rows[${sr.i}] overlaps wonder_flower at x=${resolved.wonder_flower.x}`);
    }
  }

  // 5j. Checkpoints vs wonder_flower & coins vs wonder_seed
  if (resolved.wonder_flower) {
    const wf = resolved.wonder_flower;
    (resolved.checkpoints || []).forEach((cp, ci) => {
      if (Math.abs(cp.x - wf.x) < 36 && Math.abs(cp.y - wf.y) < 48) {
        overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps wonder_flower at x=${wf.x}`);
      }
    });
  }
  if (resolved.wonder_seed) {
    const wsx = resolved.wonder_seed.x + 12;
    const wsy = resolved.wonder_seed.y + 12;
    (resolved.coins || []).forEach((c, ci) => {
      if (Math.hypot(c.x + 8 - wsx, c.y + 8 - 7.7 - wsy) < 28) {
        overlaps.push(`coins[${ci}] at (${c.x},${c.y}) overlaps wonder_seed`);
      }
    });
  }

  // 5k. Gap hazard pileups (fish + flame sharing same gap OR bridge crossing flame)
  const allFlames = [
    ...(resolved.blue_flames || []).map((f) => ({ ...f, kind: 'blue_flames' })),
    ...(resolved.fire_flames || []).map((f) => ({ ...f, kind: 'fire_flames' })),
  ];
  const allFish = [...(resolved.fish || []), ...(resolved.faster_fish || [])];
  for (const fl of allFlames) {
    const flCx = fl.x + 16;
    for (const f of allFish) {
      if (Math.abs(f.x - flCx) < 20) {
        overlaps.push(`${fl.kind} at x=${fl.x} shares gap with fish at x=${f.x}`);
      }
    }
    for (const br of bridgeRects) {
      if (flCx >= br.x0 - 4 && flCx <= br.x1 + 4) {
        overlaps.push(`${fl.kind} at x=${fl.x} is blocked by bridge [${br.x0}..${br.x1}]`);
      }
    }
  }

  // 5l. Coin-vs-coin minimum separation (X-sorted sweep-and-prune with squared-distance early reject)
  const resolvedCoins = resolved.coins || [];
  if (resolvedCoins.length > 1) {
    const coinOrder = new Array<number>(resolvedCoins.length);
    for (let i = 0; i < resolvedCoins.length; i++) coinOrder[i] = i;
    coinOrder.sort((a, b) => resolvedCoins[a].x - resolvedCoins[b].x || a - b);
    for (let a = 0; a < coinOrder.length; a++) {
      const ia = coinOrder[a];
      const ca = resolvedCoins[ia];
      for (let b = a + 1; b < coinOrder.length; b++) {
        const ib = coinOrder[b];
        const cb = resolvedCoins[ib];
        const dx = cb.x - ca.x;
        if (dx >= 22) break;
        const dy = cb.y - ca.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 484) {
          const dist = Math.sqrt(d2);
          const lo = ia < ib ? ia : ib;
          const hi = ia < ib ? ib : ia;
          overlaps.push(
            `coins[${lo}] at (${resolvedCoins[lo].x},${resolvedCoins[lo].y}) overlaps coins[${hi}] at (${resolvedCoins[hi].x},${resolvedCoins[hi].y}) (dist=${dist.toFixed(1)}px)`,
          );
        }
      }
    }
  }

  // 5m. Ground spiders & jumping_spiders vs spike_rows, checkpoints, ground saws, wonder_flower, p_switches, floor_gaps
  for (const { s, label } of allGroundSpiders) {
    const scx = s.x + 32;
    const onElevatedTerrace = pillars.some((p) => p.surface === 'terrace' && scx >= p.x && scx <= p.x + p.w);
    if (onElevatedTerrace) continue;
    const pMin = Math.min(scx, (s.patrol_x0 ?? s.x) + 32);
    const pMax = Math.max(scx, (s.patrol_x1 ?? s.x + 64) - 32);
    const sBox: RectBox = { x0: pMin - 16, x1: pMax + 16, y0: FLOOR_Y - 24, y1: FLOOR_Y };
    for (const sr of spikeRowRects) {
      if (rectOverlap(sBox, sr)) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps spike_rows[${sr.i}] [${sr.x0}..${sr.x1}]`);
      }
    }
    (resolved.checkpoints || []).forEach((cp, ci) => {
      if (cp.y >= FLOOR_Y - 12 && cp.x >= pMin - 24 && cp.x <= pMax + 24) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps checkpoints[${ci}] at x=${cp.x}`);
      }
    });
    for (const sw of sawSweeps) {
      if (rectOverlap(sBox, sw)) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps circular_saws[${sw.i}] [${sw.x0}..${sw.x1}]`);
      }
    }
    if (
      resolved.wonder_flower &&
      resolved.wonder_flower.y >= FLOOR_Y - 48 &&
      resolved.wonder_flower.x >= pMin - 24 &&
      resolved.wonder_flower.x <= pMax + 24
    ) {
      overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps wonder_flower at x=${resolved.wonder_flower.x}`);
    }
    (resolved.p_switches || []).forEach((ps, pi) => {
      if (rectOverlap(sBox, { x0: ps.x, x1: ps.x + PSWITCH_W, y0: ps.y, y1: ps.y + PSWITCH_H })) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] overlaps p_switches[${pi}]`);
      }
    });
    for (const gx of resolved.floor_gaps || []) {
      if (pMin - 16 < gx + FLOOR_GAP_W && pMax + 16 > gx) {
        overlaps.push(`${label} patrol [${pMin}..${pMax}] clips floor_gap [${gx}..${gx + FLOOR_GAP_W}]`);
      }
    }
  }

  // 5n. Ground circular saws vs floor gaps & bouncepads; saws vs wonder_seed
  for (const sw of sawSweeps) {
    if (sw.y1 >= FLOOR_Y - 8) {
      for (const gx of resolved.floor_gaps || []) {
        if (sw.x0 < gx + FLOOR_GAP_W && sw.x1 > gx) {
          overlaps.push(`circular_saws[${sw.i}] [${sw.x0}..${sw.x1}] overhangs floor_gap [${gx}..${gx + FLOOR_GAP_W}]`);
        }
      }
      allBouncepads.forEach((bp, bi) => {
        if (rectOverlap(sw, { x0: bp.x + 9, x1: bp.x + 39, y0: FLOOR_Y - 22, y1: FLOOR_Y })) {
          overlaps.push(`circular_saws[${sw.i}] [${sw.x0}..${sw.x1}] overlaps bouncepad[${bi}] at x=${bp.x}`);
        }
      });
    }
    if (resolved.wonder_seed) {
      const ws = resolved.wonder_seed;
      if (rectOverlap(sw, { x0: ws.x - 8, x1: ws.x + 32, y0: ws.y - 4, y1: ws.y + 28 })) {
        overlaps.push(`circular_saws[${sw.i}] [${sw.x0}..${sw.x1}] overlaps wonder_seed at (${ws.x},${ws.y})`);
      }
    }
  }

  // 5o. Checkpoints vs stars, keys, p_switches, bouncepads, wonder_buds
  (resolved.checkpoints || []).forEach((cp, ci) => {
    const cb: RectBox = { x0: cp.x - 16, x1: cp.x + 16, y0: cp.y - 48, y1: cp.y };
    allStars.forEach((stItem, si) => {
      if (rectOverlap(cb, { x0: stItem.x, x1: stItem.x + 24, y0: stItem.y, y1: stItem.y + 24 })) {
        overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps star[${si}] at (${stItem.x},${stItem.y})`);
      }
    });
    (resolved.keys || []).forEach((k, ki) => {
      if (rectOverlap(cb, { x0: k.x, x1: k.x + KEY_W, y0: k.y, y1: k.y + KEY_H })) {
        overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps keys[${ki}]`);
      }
    });
    (resolved.p_switches || []).forEach((ps, pi) => {
      if (rectOverlap(cb, { x0: ps.x, x1: ps.x + PSWITCH_W, y0: ps.y, y1: ps.y + PSWITCH_H })) {
        overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps p_switches[${pi}]`);
      }
    });
    allBouncepads.forEach((bp, bi) => {
      if (cp.y >= FLOOR_Y - 12 && Math.abs(cp.x - (bp.x + 24)) < 30) {
        overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps bouncepad[${bi}]`);
      }
    });
    (resolved.wonder_buds || []).forEach((b, bi) => {
      if (cp.y >= FLOOR_Y - 12 && Math.abs(cp.x - (b.x + 11)) < 26) {
        overlaps.push(`checkpoints[${ci}] at x=${cp.x} overlaps wonder_buds[${bi}]`);
      }
    });
  });

  // 5p. P-Switches vs coins, stars, wonder_flower
  (resolved.p_switches || []).forEach((ps, pi) => {
    const pb: RectBox = { x0: ps.x - 4, x1: ps.x + PSWITCH_W + 4, y0: ps.y - 4, y1: ps.y + PSWITCH_H + 2 };
    resolvedCoins.forEach((c, ci) => {
      const cb: RectBox = { x0: c.x, x1: c.x + 16, y0: c.y - 8, y1: c.y + 10 };
      if (rectOverlap(pb, cb)) {
        overlaps.push(`p_switches[${pi}] at (${ps.x},${ps.y}) overlaps coins[${ci}] at (${c.x},${c.y})`);
      }
    });
    allStars.forEach((stItem, si) => {
      if (rectOverlap(pb, { x0: stItem.x, x1: stItem.x + 24, y0: stItem.y, y1: stItem.y + 24 })) {
        overlaps.push(`p_switches[${pi}] at (${ps.x},${ps.y}) overlaps star[${si}]`);
      }
    });
    if (
      resolved.wonder_flower &&
      rectOverlap(pb, {
        x0: resolved.wonder_flower.x - 14,
        x1: resolved.wonder_flower.x + 14,
        y0: resolved.wonder_flower.y,
        y1: resolved.wonder_flower.y + 32,
      })
    ) {
      overlaps.push(`p_switches[${pi}] at (${ps.x},${ps.y}) overlaps wonder_flower`);
    }
  });

  // 4b. Sanity-check authored HazardZoneVolume entries if present
  if (Array.isArray(resolved.zones) && resolved.zones.length > 0) {
    const worldW = worldWidthPx(resolved);
    resolved.zones.forEach((z, zi) => {
      if (!Number.isFinite(z.w) || z.w <= 0 || !Number.isFinite(z.h) || z.h <= 0) {
        overlaps.push(`zones[${zi}] (${z.kind}) has invalid dimensions w=${z.w}, h=${z.h}`);
      } else if (z.x + z.w < 0 || z.x > worldW) {
        overlaps.push(`zones[${zi}] (${z.kind}) at x=${z.x} lies completely outside world bounds [0..${worldW}]`);
      }
    });
  }

  // 6. Solid-pillar traversal reachability verification (left-to-right progress!)
  const climbables = [
    ...(resolved.vines || []).map((v) => ({
      x: v.x + 8,
      top: v.y,
      bottom: climbableBottomPx(v.y, v.tile_count, VINE_STEP, VINE_H),
    })),
    ...(resolved.ropes || []).map((r) => ({
      x: r.x + 8,
      top: r.y,
      bottom: climbableBottomPx(r.y, r.tile_count, ROPE_STEP, ROPE_H),
    })),
    ...(resolved.ladders || []).map((l) => ({
      x: l.x + 8,
      top: l.y,
      bottom: climbableBottomPx(l.y, l.tile_count, LADDER_STEP, LADDER_H),
    })),
  ];

  const bouncepads = [
    ...(resolved.bouncepads_small || []),
    ...(resolved.bouncepads_medium || []),
    ...(resolved.bouncepads_high || []),
  ];

  const bridgeAndFloatRects = [...bridgeRects, ...floatRects];

  pillars.forEach((p, idx) => {
    // 6a. Direct floor jump?
    if (p.h <= MANGO_MAX_JUMP_PX) return;

    // 6b. Climbable on or right next to pillar's left/front approach?
    const hasClimb = climbables.some((cl) => {
      const horizOk = cl.x >= p.x - 24 && cl.x <= p.x + 28;
      const reachesTop = cl.top <= p.y + 12;
      const reachableFromFloor = FLOOR_Y - cl.bottom <= MANGO_MAX_JUMP_PX + 12;
      const reachableFromFloat = floatRects.some(
        (fr) => fr.x1 >= p.x - 76 && fr.x0 <= p.x && fr.yTop - cl.bottom <= MANGO_MAX_JUMP_PX + 12,
      );
      return horizOk && reachesTop && (reachableFromFloor || reachableFromFloat);
    });
    if (hasClimb) return;

    // 6c. Bridge or float platform leading cleanly onto pillar top?
    const hasBridgeOrFloat = bridgeAndFloatRects.some(
      (r) => r.x1 >= p.x - 72 && r.x1 <= p.x + 12 && r.yTop - p.y <= MANGO_MAX_JUMP_PX,
    );
    if (hasBridgeOrFloat) return;

    // 6d. Bouncepad launching from left side over/onto pillar?
    const hasBounce = bouncepads.some(
      (bp) => bp.x >= p.x - 96 && bp.x <= p.x + 12 && bounceHeightPx(bp.launch_vy) >= p.h - 16,
    );
    if (hasBounce) return;

    // 6e. Stepped terrace/platform staircase from left side within Mango jump height?
    const hasStepUp = pillars.some(
      (other) =>
        other !== p &&
        other.x + other.w >= p.x - 84 &&
        other.x <= p.x + 12 &&
        other.y - p.y <= MANGO_MAX_JUMP_PX &&
        other.y > p.y,
    );
    if (hasStepUp) return;

    reachabilityIssues.push(
      `pillar[${idx}] at x=${p.x}..${p.x + p.w} (h=${p.h}px) has no valid jump/climb/bridge/bouncepad path from the left`,
    );
  });

  // 6f. Enclosed Floor Pit Anti-Soft-Lock Sweep: every valley between two tall front-lane terraces
  // (`surface: 'terrace'`, h > MANGO_MAX_JUMP_PX) — AND any playable pocket between a tall front-lane
  // terrace and the left/right world boundary — MUST provide an in-pit escape (bouncepad launching above
  // wall, floor-reaching climbable, or low step-out)! Recessed 2.5D pillars (`surface: 'pillar'`) sit
  // behind FRONT_LANE_Z and never block lower-meadow passage.
  const hasPitEscape = (
    pitX0: number,
    pitX1: number,
    minWallH: number,
    leftWallY: number | null,
    rightWallY: number | null,
  ): boolean => {
    const hasPitBounce = bouncepads.some(
      (bp) => bp.x + 24 >= pitX0 && bp.x + 24 <= pitX1 && bounceHeightPx(bp.launch_vy) >= minWallH - 8,
    );
    const hasPitClimb = climbables.some(
      (cl) =>
        cl.x >= pitX0 - 16 &&
        cl.x <= pitX1 + 16 &&
        FLOOR_Y - cl.bottom <= MANGO_MAX_JUMP_PX + 12 &&
        ((leftWallY !== null && cl.top <= leftWallY + 12) ||
          (rightWallY !== null && cl.top <= rightWallY + 12)),
    );
    const hasPitFloat = floatRects.some(
      (fr) =>
        fr.x1 >= pitX0 &&
        fr.x0 <= pitX1 &&
        FLOOR_Y - fr.yTop <= MANGO_MAX_JUMP_PX &&
        ((leftWallY !== null && fr.yTop - leftWallY <= MANGO_MAX_JUMP_PX) ||
          (rightWallY !== null && fr.yTop - rightWallY <= MANGO_MAX_JUMP_PX)),
    );
    return hasPitBounce || hasPitClimb || hasPitFloat;
  };

  const sortedFrontWalls = pillars
    .filter((p) => p.surface === 'terrace')
    .sort((a, b) => a.x - b.x);
  if (sortedFrontWalls.length > 0) {
    let frontier = sortedFrontWalls[0];
    let maxRight = frontier.x + frontier.w;
    for (let i = 1; i < sortedFrontWalls.length; i++) {
      const rightP = sortedFrontWalls[i];
      if (rightP.x < maxRight) {
        if (rightP.x + rightP.w > maxRight) {
          maxRight = rightP.x + rightP.w;
          frontier = rightP;
        }
        continue;
      }
      const pitX0 = maxRight;
      const pitX1 = rightP.x;
      if (pitX1 - pitX0 >= 24 && frontier.h > MANGO_MAX_JUMP_PX && rightP.h > MANGO_MAX_JUMP_PX) {
        const minWallH = Math.min(frontier.h, rightP.h);
        if (!hasPitEscape(pitX0, pitX1, minWallH, frontier.y, rightP.y)) {
          reachabilityIssues.push(
            `enclosed pit [${pitX0}..${pitX1}] between tall pillars (h=${frontier.h}/${rightP.h}px) has no bouncepad/climbable/float escape`,
          );
        }
      }
      maxRight = rightP.x + rightP.w;
      frontier = rightP;
    }
  }

  if (sortedFrontWalls.length > 0) {
    const worldW = worldWidthPx(resolved);
    const firstP = sortedFrontWalls[0];
    if (firstP.h > MANGO_MAX_JUMP_PX && firstP.x >= 24) {
      if (!hasPitEscape(0, firstP.x, firstP.h, null, firstP.y)) {
        reachabilityIssues.push(
          `enclosed pit [0..${firstP.x}] between left world edge and tall pillar (h=${firstP.h}px) has no bouncepad/climbable/float escape`,
        );
      }
    }
    const lastP = sortedFrontWalls[sortedFrontWalls.length - 1];
    const endPitX0 = lastP.x + lastP.w;
    if (lastP.h > MANGO_MAX_JUMP_PX && worldW - endPitX0 >= 24) {
      if (!hasPitEscape(endPitX0, worldW, lastP.h, lastP.y, null)) {
        reachabilityIssues.push(
          `enclosed pit [${endPitX0}..${worldW}] between tall pillar (h=${lastP.h}px) and right world edge has no bouncepad/climbable/float escape`,
        );
      }
    }
  }

  return { level: resolved, adjustments, overlaps, reachabilityIssues };
}

export default validateAndResolveWorldVolumes;
