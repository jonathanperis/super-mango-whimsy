#!/usr/bin/env bun
/**
 * Super Mango Whimsy — Phase Design Craft 10-Gate Automated Auditor
 *
 * Usage:
 *   bun .agents/skills/phase-design-craft/scripts/audit_campaign.mjs [--strict] [--world N] [--stage X-Y] [--json]
 *
 * Also exports `computeCompositeDifficultyIndex`, `auditStageCraft`, and
 * `auditCampaignProgression` for direct import by unit tests.
 */
import { analyzePacingByScreen, auditLevelReachability } from '../../../../src/editor/pacingAnalyzer';
import { EditorStore } from '../../../../src/editor/state';
import {
  BRIDGE_TILE_W,
  FLOAT_PLATFORM_PIECE_W,
  FLOOR_GAP_W,
  FLOOR_Y,
  GAME_W,
  LADDER_H,
  LADDER_STEP,
  ROPE_H,
  ROPE_STEP,
  SAW_DISPLAY_H,
  TILE_SIZE,
  VINE_H,
  VINE_STEP,
  platformTopY,
  screenCount,
  worldWidthPx,
} from '../../../../src/level/coordinates';
import { ALL_CAMPAIGN_STAGES } from '../../../../src/level/worlds';
import { PhysicsWorld } from '../../../../src/physics/physicsWorld';
import { validateAndResolveWorldVolumes } from '../../../../src/physics/validator';

const SURFACE_FACTORS = {
  sunpetal_meadow: 1.0,
  canopy_glade: 1.03,
  magma_basalt: 1.08,
  cloudspire_skyway: 1.12,
  obsidian_keep: 1.17,
  frostbite_glacier: 1.24,
  starlight_whimsy: 1.3,
};

const BIOME_GRAMMAR = {
  sunpetal_meadow: {
    allowedMaterials: new Set(['grass', 'wood', 'stone']),
    forbiddenKeys: ['fire_flames'],
  },
  canopy_glade: {
    allowedMaterials: new Set(['leaf', 'wood']),
    forbiddenKeys: ['fire_flames', 'axe_traps', 'wind_zones'],
  },
  magma_basalt: {
    allowedMaterials: new Set(['lava_crust', 'stone']),
    forbiddenKeys: ['blue_flames'],
  },
  cloudspire_skyway: {
    allowedMaterials: new Set(['cloud', 'grass', 'stone']),
    forbiddenKeys: ['fish', 'faster_fish', 'fire_flames', 'blue_flames', 'axe_traps', 'vines'],
  },
  obsidian_keep: {
    allowedMaterials: new Set(['brick', 'stone']),
    forbiddenKeys: ['vines', 'fish', 'faster_fish', 'birds', 'faster_birds', 'blue_flames'],
  },
  frostbite_glacier: {
    allowedMaterials: new Set(['snow', 'ice', 'stone']),
    forbiddenKeys: ['fire_flames', 'vines', 'fish', 'faster_fish'],
  },
  starlight_whimsy: {
    allowedMaterials: new Set(['starlight']),
    forbiddenKeys: [],
  },
};

const MAX_JUMP_BY_WORLD = {
  1: 110,
  2: 110,
  3: 150,
  4: 150,
  5: 180,
  6: 180,
  7: 200,
};

const PSWITCH_W = 24;
const PSWITCH_H = 20;

export function computeCompositeDifficultyIndex(level) {
  const spiders = level.spiders?.length ?? 0;
  const jumpingSpiders = level.jumping_spiders?.length ?? 0;
  const birds = level.birds?.length ?? 0;
  const fasterBirds = level.faster_birds?.length ?? 0;
  const fish = level.fish?.length ?? 0;
  const fasterFish = level.faster_fish?.length ?? 0;
  const saws = level.circular_saws?.length ?? 0;
  const spikeRows = level.spike_rows?.length ?? 0;
  const spikePlatforms = level.spike_platforms?.length ?? 0;
  const spikeBlocks = level.spike_blocks?.length ?? 0;
  const blueFlames = level.blue_flames?.length ?? 0;
  const fireFlames = level.fire_flames?.length ?? 0;
  const axePendulum = (level.axe_traps || []).filter((a) => a.mode !== 'SPIN').length;
  const axeSpin = (level.axe_traps || []).filter((a) => a.mode === 'SPIN').length;
  const interiorGaps = (level.floor_gaps || []).filter((g) => g > 0).length;
  const crumbleFloats = (level.float_platforms || []).filter((f) => f.mode === 'CRUMBLE').length;
  const railFloats = (level.float_platforms || []).filter((f) => f.mode === 'RAIL').length;
  const waveFloats = (level.float_platforms || []).filter((f) => f.mode === 'WONDER_WAVE').length;
  const tracks = level.tracks?.length ?? 0;
  const windZones = (level.zones || []).filter((z) => z.kind === 'wind').length;
  const keys = level.keys?.length ?? 0;
  const pSwitches = level.p_switches?.length ?? 0;
  const iceTerraces = (level.platforms || []).filter((p) => p.material === 'ice').length;

  const rawLoad =
    spiders * 1.6 +
    jumpingSpiders * 2.5 +
    birds * 2.2 +
    fasterBirds * 3.4 +
    fish * 1.8 +
    fasterFish * 2.8 +
    saws * 3.2 +
    spikeRows * 2.2 +
    spikePlatforms * 3.6 +
    spikeBlocks * 4.4 +
    blueFlames * 2.8 +
    fireFlames * 3.3 +
    axePendulum * 4.0 +
    axeSpin * 5.2 +
    interiorGaps * 1.8 +
    crumbleFloats * 1.9 +
    railFloats * 1.6 +
    waveFloats * 1.1 +
    tracks * 1.8 +
    windZones * 1.2 +
    keys * 2.6 +
    pSwitches * 2.2;

  const biome = level.biome || 'sunpetal_meadow';
  const surfaceFactor = SURFACE_FACTORS[biome] ?? 1.0;
  const iceBonus = Math.min(4.0, iceTerraces * 1.0);
  const enduranceBonus = (Math.max(1, screenCount(level)) - 5) * 1.4;
  return Math.round((rawLoad * surfaceFactor + iceBonus + enduranceBonus) * 10) / 10;
}

function bounceHeightPx(launchVy) {
  const v = Math.abs(Number(launchVy) || 0);
  return (v * v) / (2 * 800);
}

function climbableBottomPx(y, tileCount, stepPx, tileHPx) {
  const n = Math.max(1, Math.floor(Number(tileCount) || 1));
  return Math.min(FLOOR_Y, y + (n - 1) * stepPx + tileHPx);
}

function supportingSurfaceY(level, cx) {
  let best = FLOOR_Y;
  for (const p of level.platforms || []) {
    const px0 = p.x;
    const px1 = p.x + Math.max(1, Math.round(p.tile_width || 1)) * TILE_SIZE;
    if (cx >= px0 && cx <= px1) {
      const top = platformTopY(Math.max(1, Math.round(p.tile_height || 1)));
      if (top < best) best = top;
    }
  }
  return best;
}

function horizGapPx(a, b) {
  if (a.x1 < b.x0) return b.x0 - a.x1;
  if (b.x1 < a.x0) return a.x0 - b.x1;
  return 0;
}

function buildNavigationGraph(level) {
  const worldW = worldWidthPx(level);
  const nodes = [];

  // 1. Floor segments split by floor_gaps
  const mergedGaps = [];
  for (const g of [...(level.floor_gaps || [])].filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b)) {
    const gx0 = g;
    const gx1 = g + FLOOR_GAP_W;
    const prev = mergedGaps[mergedGaps.length - 1];
    if (prev && gx0 <= prev[1]) {
      prev[1] = Math.max(prev[1], gx1);
    } else {
      mergedGaps.push([gx0, gx1]);
    }
  }
  let cursor = 0;
  for (const [gx0, gx1] of mergedGaps) {
    if (gx0 > cursor + 8) {
      nodes.push({ id: `floor_${cursor}`, kind: 'floor', x0: cursor, x1: gx0, y: FLOOR_Y, yLow: FLOOR_Y, ch: 0, hidesOnCh: 0 });
    }
    cursor = Math.max(cursor, gx1);
  }
  if (worldW > cursor + 8) {
    nodes.push({ id: `floor_${cursor}`, kind: 'floor', x0: cursor, x1: worldW, y: FLOOR_Y, yLow: FLOOR_Y, ch: 0, hidesOnCh: 0 });
  }

  // 2. Platforms
  (level.platforms || []).forEach((p, idx) => {
    const w = Math.max(1, Math.round(p.tile_width || 1)) * TILE_SIZE;
    const topY = platformTopY(Math.max(1, Math.round(p.tile_height || 1)));
    nodes.push({
      id: `plat_${idx}`,
      kind: 'platform',
      x0: p.x,
      x1: p.x + w,
      y: topY,
      yLow: topY,
      ch: 0,
      hidesOnCh: 0,
      surface: p.surface || 'terrace',
      tileHeight: Math.max(1, Math.round(p.tile_height || 1)),
    });
  });

  // 3. Bridges
  (level.bridges || []).forEach((b, idx) => {
    const w = Math.max(1, Math.round(b.brick_count || 1)) * BRIDGE_TILE_W;
    nodes.push({ id: `bridge_${idx}`, kind: 'bridge', x0: b.x, x1: b.x + w, y: b.y, yLow: b.y, ch: 0, hidesOnCh: 0 });
  });

  // 4. Float platforms (with rail & track envelopes)
  const trackMap = new Map((level.tracks || []).map((t) => [t.uid, t]));
  (level.float_platforms || []).forEach((fp, idx) => {
    const w = Math.max(1, Math.round(fp.tile_count || 1)) * FLOAT_PLATFORM_PIECE_W;
    let x0 = fp.x;
    let x1 = fp.x + w;
    let yTop = fp.y;
    let yLow = fp.y;
    if (fp.mode === 'WONDER_WAVE') {
      yTop -= 24;
      yLow += 24;
    }
    if (fp.mode === 'RAIL' && level.rails?.[fp.rail_index]) {
      const r = level.rails[fp.rail_index];
      const rx1 = r.x + Math.max(1, r.w || 1) * 16;
      const ry1 = r.y + Math.max(1, r.h || 1) * 16;
      x0 = Math.min(x0, r.x - w * 0.5);
      x1 = Math.max(x1, rx1 + w * 0.5);
      yTop = Math.min(yTop, r.y);
      yLow = Math.max(yLow, ry1);
    }
    if (fp.trackId && trackMap.has(fp.trackId)) {
      const tr = trackMap.get(fp.trackId);
      for (const n of tr.nodes || []) {
        x0 = Math.min(x0, n.x - w * 0.5);
        x1 = Math.max(x1, n.x + w * 0.5);
        yTop = Math.min(yTop, n.y);
        yLow = Math.max(yLow, n.y);
      }
    }
    const chVal = Number(fp.channel ?? 0);
    nodes.push({
      id: `fp_${idx}`,
      kind: 'float',
      x0,
      x1,
      y: yTop,
      yLow,
      ch: chVal === 1 || chVal === 3 || chVal === 4 ? chVal : 0,
      hidesOnCh: chVal === 2 ? 1 : 0,
    });
  });

  // 5. Climbables (vines, ladders, ropes)
  const addClimb = (arr, kind, step, h) => {
    (arr || []).forEach((cl, idx) => {
      const bot = climbableBottomPx(cl.y, cl.tile_count, step, h);
      nodes.push({ id: `${kind}_${idx}`, kind: 'climb', x0: cl.x - 8, x1: cl.x + 24, y: cl.y, yLow: bot, ch: 0, hidesOnCh: 0 });
    });
  };
  addClimb(level.vines, 'vine', VINE_STEP, VINE_H);
  addClimb(level.ladders, 'ladder', LADDER_STEP, LADDER_H);
  addClimb(level.ropes, 'rope', ROPE_STEP, ROPE_H);

  // 6. Bouncepads & bounce Wonder Buds
  const allPads = [
    ...(level.bouncepads_small || []),
    ...(level.bouncepads_medium || []),
    ...(level.bouncepads_high || []),
  ];
  const bounceSources = [
    ...allPads.map((bp, i) => ({
      id: `pad_${i}`,
      x: bp.x + 24,
      baseY: supportingSurfaceY(level, bp.x + 24),
      launchPx: bounceHeightPx(bp.launch_vy) * 1.12,
      reachX: 165,
    })),
    ...(level.wonder_buds || [])
      .filter((b) => b.reward === 'bounce')
      .map((b, i) => ({
        id: `bud_${i}`,
        x: b.x + 11,
        baseY: supportingSurfaceY(level, b.x + 11),
        launchPx: 170,
        reachX: 145,
      })),
  ];

  // 7. Wind zones
  const windZones = (level.zones || []).filter((z) => z.kind === 'wind');

  // 8. Twin-wall chimney tops (solid terraces h >= 2 within 20..196px)
  const tallWalls = nodes.filter((n) => n.kind === 'platform' && n.surface === 'terrace' && (n.tileHeight ?? 1) >= 2);

  function canReach(a, b) {
    if (a === b) return true;
    const dx = horizGapPx(a, b);
    const dyUp = a.y - b.yLow; // positive when b's bottom is higher than a's top
    const dyDown = b.y - a.yLow; // positive when b's top is lower than a's bottom

    // Climb node transitions
    if (a.kind === 'climb' || b.kind === 'climb') {
      const climbSpanOverlap = a.y <= b.yLow + 76 && b.y <= a.yLow + 76;
      if (climbSpanOverlap && dx <= 120) return true;
    }

    // Standard jump/drop
    if (dyUp <= 76) {
      const dropBonus = dyDown > 0 ? Math.min(95, dyDown * 0.42) : 0;
      const horizBudget = (dyUp <= 38 ? 225 : 195) + dropBonus;
      if (dx <= horizBudget) return true;
    }

    // Bouncepad / bounce bud launched from node a
    for (const src of bounceSources) {
      if (src.x >= a.x0 - 16 && src.x <= a.x1 + 16 && Math.abs(src.baseY - a.y) <= 22) {
        const apexY = src.baseY - src.launchPx;
        const bdx = b.x0 > src.x ? b.x0 - src.x : b.x1 < src.x ? src.x - b.x1 : 0;
        if (b.y >= apexY - 24 && bdx <= src.reachX) return true;
      }
    }

    // Wind zone lift / tailwind
    for (const z of windZones) {
      const aIn = a.x1 >= z.x - 24 && a.x0 <= z.x + z.w + 24 && a.y <= z.y + z.h + 48 && a.yLow >= z.y - 24;
      if (!aIn) continue;
      if ((z.force_y ?? 0) <= -200) {
        if (b.x1 >= z.x - 150 && b.x0 <= z.x + z.w + 150 && b.y >= z.y - 90) return true;
      }
      if ((z.force_x ?? 0) >= 80) {
        if (b.x0 >= a.x0 && b.x0 - a.x1 <= 310 && a.y - b.y <= 92) return true;
      }
      if ((z.force_x ?? 0) <= -80) {
        if (b.x1 <= a.x1 && a.x0 - b.x1 <= 310 && a.y - b.y <= 92) return true;
      }
    }

    // Twin-wall chimney wall-jump
    if (tallWalls.includes(b)) {
      const idx = tallWalls.indexOf(b);
      for (let j = 0; j < tallWalls.length; j++) {
        if (j === idx) continue;
        const other = tallWalls[j];
        const wallGap = horizGapPx(b, other);
        if (wallGap >= 20 && wallGap <= 196) {
          const minX = Math.min(b.x0, other.x0) - 24;
          const maxX = Math.max(b.x1, other.x1) + 24;
          if (a.x1 >= minX && a.x0 <= maxX && a.y >= Math.min(b.y, other.y) - 20) return true;
        }
      }
    }

    return false;
  }

  function findSupportNodes(pt, padX = 40, maxLift = 155) {
    return nodes.filter(
      (n) => pt.x >= n.x0 - padX && pt.x <= n.x1 + padX && pt.y <= n.yLow + 20 && n.y - pt.y <= maxLift,
    );
  }

  function runBfs(startNodes, activeChannels) {
    const visited = new Set(startNodes.map((n) => n.id));
    const queue = [...startNodes];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const nxt of nodes) {
        if (visited.has(nxt.id)) continue;
        if (nxt.ch > 0 && !activeChannels.has(nxt.ch)) continue;
        if (canReach(cur, nxt)) {
          visited.add(nxt.id);
          queue.push(nxt);
        }
      }
    }
    return visited;
  }

  return { nodes, findSupportNodes, runBfs };
}

export function auditStageCraft(level) {
  const errors = [];
  const warnings = [];
  const label = level.phaseCode || level.id;
  const worldW = worldWidthPx(level);
  const screens = screenCount(level);
  const cdi = computeCompositeDifficultyIndex(level);
  const maxAllowedJump = MAX_JUMP_BY_WORLD[level.world ?? 1] ?? 180;

  // Gate 1: Physics Volume Validator
  const phys = PhysicsWorld.createSync(level);
  try {
    const res = validateAndResolveWorldVolumes(level, phys);
    if (res.overlaps.length > 0) errors.push(`G1 overlap: ${res.overlaps.join(' | ')}`);
    if (res.reachabilityIssues.length > 0) errors.push(`G1 reachability: ${res.reachabilityIssues.join(' | ')}`);
    if (res.adjustments.length > 0) errors.push(`G1 auto-adjustments needed (${res.adjustments.length}): ${res.adjustments[0]}`);
  } finally {
    phys.dispose();
  }

  // Gate 2: Studio Validation, Balance & Reachability
  const store = new EditorStore(level);
  if (store.validation.issues.length > 0) {
    errors.push(`G2 studio validation: ${store.validation.issues.map((i) => i.message).join(' | ')}`);
  }
  const balance = store.computeBalanceReport();
  for (const b of balance) {
    if (b.status !== 'ok') {
      const msg = `G2 balance [${b.category}:${b.status}]: ${b.message}`;
      if (b.status === 'warn') errors.push(msg);
      else warnings.push(msg);
    }
  }
  const reachFlags = auditLevelReachability(level);
  if (reachFlags.length > 0) {
    errors.push(`G2 reachability audit: ${reachFlags.map((f) => f.message).join(' | ')}`);
  }

  // Gate 3: Directed Physics Finishability Solver
  const nav = buildNavigationGraph(level);
  const spawnPt = { x: level.player_start_x || 64, y: level.player_start_y || FLOOR_Y };
  const spawnNodes = nav.findSupportNodes(spawnPt, 16, 48);
  if (spawnNodes.length === 0) {
    errors.push(`G3 spawn (${spawnPt.x},${spawnPt.y}) is not on solid ground`);
  }

  const activeChannels = new Set();
  let reachable = nav.runBfs(spawnNodes, activeChannels);
  // Fixed-point activate any reachable P-Switch channels
  for (let pass = 0; pass < 4; pass++) {
    let added = false;
    for (const sw of level.p_switches || []) {
      const ch = Number(sw.channel ?? 1) || 1;
      const onReachable = nav.findSupportNodes({ x: sw.x + PSWITCH_W * 0.5, y: sw.y + PSWITCH_H }, 20, 48).some((n) => reachable.has(n.id));
      if (onReachable && !activeChannels.has(ch)) {
        activeChannels.add(ch);
        added = true;
      }
    }
    if (!added) break;
    reachable = nav.runBfs(spawnNodes, activeChannels);
  }

  const isPointReachable = (pt, padX = 48, maxLift = 165) =>
    nav.findSupportNodes(pt, padX, maxLift).some((n) => reachable.has(n.id));

  if (!level.last_star) {
    errors.push('G3 missing last_star Goal');
  } else if (!isPointReachable(level.last_star, 40, 150)) {
    errors.push(`G3 last_star (${level.last_star.x},${level.last_star.y}) unreachable from spawn`);
  }

  (level.keys || []).forEach((k, idx) => {
    const keyNodes = nav.findSupportNodes(k, 48, 175).filter((n) => reachable.has(n.id));
    if (keyNodes.length === 0) {
      errors.push(`G3 keys[${idx}] (${k.x},${k.y}) unreachable from spawn`);
    } else if (level.last_star) {
      const fromKey = nav.runBfs(keyNodes, activeChannels);
      const canFinish = nav.findSupportNodes(level.last_star, 40, 150).some((n) => fromKey.has(n.id));
      if (!canFinish) {
        errors.push(`G3 one-way key trap: keys[${idx}] (${k.x},${k.y}) cannot reach last_star`);
      }
    }
  });

  if (level.wonder_flower && !isPointReachable(level.wonder_flower, 40, 120)) {
    errors.push(`G3 wonder_flower (${level.wonder_flower.x},${level.wonder_flower.y}) unreachable`);
  }
  if (level.wonder_seed && !isPointReachable(level.wonder_seed, 48, 165)) {
    errors.push(`G3 wonder_seed (${level.wonder_seed.x},${level.wonder_seed.y}) unreachable`);
  }
  (level.wonder_coins || []).forEach((wc, idx) => {
    if (!isPointReachable(wc, 64, 195)) {
      errors.push(`G3 wonder_coins[${idx}] (${wc.x},${wc.y}) unreachable`);
    }
  });

  // Bridge flanking support & P-Switch flush grounding
  (level.bridges || []).forEach((br, idx) => {
    const bx0 = br.x;
    const bx1 = br.x + Math.max(1, br.brick_count || 1) * BRIDGE_TILE_W;
    const hasSupport = (edgeX) => {
      if (Math.abs(br.y - FLOOR_Y) <= 44) return true;
      return (level.platforms || []).some((p) => {
        const px0 = p.x;
        const px1 = p.x + Math.max(1, p.tile_width || 1) * TILE_SIZE;
        const top = platformTopY(Math.max(1, p.tile_height || 1));
        return edgeX >= px0 - 28 && edgeX <= px1 + 28 && Math.abs(top - br.y) <= 28;
      });
    };
    if (!hasSupport(bx0) || !hasSupport(bx1)) {
      errors.push(`G3 bridges[${idx}] (${bx0}..${bx1}, y=${br.y}) lacks flanking pier/ground support`);
    }
  });

  (level.p_switches || []).forEach((sw, idx) => {
    const cx = sw.x + PSWITCH_W * 0.5;
    const expected = supportingSurfaceY(level, cx);
    const actualBot = Number(sw.y ?? FLOOR_Y - PSWITCH_H) + PSWITCH_H;
    if (actualBot !== expected) {
      errors.push(`G3 p_switches[${idx}] bottom=${actualBot} != supporting surface ${expected}`);
    }
  });

  // Gate 4: Causal Mechanics
  if (!level.wonder_flower || !level.wonder_seed) {
    errors.push('G4 missing wonder_flower or wonder_seed');
  } else {
    if (level.wonder_flower.x >= level.wonder_seed.x) {
      errors.push(`G4 wonder_flower.x (${level.wonder_flower.x}) must be < wonder_seed.x (${level.wonder_seed.x})`);
    }
    const waves = (level.float_platforms || []).filter((f) => f.mode === 'WONDER_WAVE');
    for (const w of waves) {
      if (w.x <= level.wonder_flower.x || w.x >= level.wonder_seed.x) {
        errors.push(`G4 WONDER_WAVE at x=${w.x} falls outside (wonder_flower=${level.wonder_flower.x}, wonder_seed=${level.wonder_seed.x})`);
      }
    }
  }

  (level.p_switches || []).forEach((sw, idx) => {
    const ch = Number(sw.channel ?? 1) || 1;
    const chPlats = (level.float_platforms || []).filter((f) => {
      const fc = Number(f.channel ?? 0);
      return fc === ch || (ch === 1 && fc === 2);
    });
    const chCoins = (level.coins || []).filter((c) => Number(c.channel ?? 0) === ch || (ch === 1 && Number(c.channel ?? 0) === 2));
    if (chPlats.length === 0) {
      errors.push(`G4 p_switches[${idx}] (ch=${ch}) has 0 channeled float_platforms`);
    }
    if (chCoins.length === 0) {
      errors.push(`G4 p_switches[${idx}] (ch=${ch}) has 0 channeled bonus coins`);
    }
  });

  const usedRails = new Set();
  for (const fp of level.float_platforms || []) {
    if (fp.mode === 'RAIL') usedRails.add(fp.rail_index);
  }
  for (const sb of level.spike_blocks || []) usedRails.add(sb.rail_index);
  (level.rails || []).forEach((_, idx) => {
    if (!usedRails.has(idx)) errors.push(`G4 unused rail[${idx}]`);
  });

  const usedTracks = new Set();
  for (const arr of [level.float_platforms, level.coins, level.spiders, level.jumping_spiders, level.birds, level.faster_birds, level.circular_saws, level.spike_blocks]) {
    for (const e of arr || []) {
      if (e.trackId) usedTracks.add(e.trackId);
    }
  }
  for (const tr of level.tracks || []) {
    if (!usedTracks.has(tr.uid)) errors.push(`G4 unused track '${tr.uid}'`);
  }

  if ((level.wires || []).length > 0) {
    const uids = new Set();
    for (const val of Object.values(level)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item && typeof item === 'object' && item.uid) uids.add(item.uid);
        }
      } else if (val && typeof val === 'object' && val.uid) {
        uids.add(val.uid);
      }
    }
    for (const w of level.wires) {
      if (!uids.has(w.fromUid) || !uids.has(w.toUid)) {
        errors.push(`G4 dangling wire ${w.fromUid} -> ${w.toUid}`);
      }
    }
  }

  // Gate 5: Biome-Cohesive Entity Grammar
  const biome = level.biome || 'sunpetal_meadow';
  const grammar = BIOME_GRAMMAR[biome];
  if (grammar) {
    for (const p of level.platforms || []) {
      if (p.material && !grammar.allowedMaterials.has(p.material)) {
        errors.push(`G5 biome '${biome}' forbids platform material '${p.material}'`);
      }
    }
    for (const key of grammar.forbiddenKeys) {
      if (key === 'wind_zones') {
        const count = (level.zones || []).filter((z) => z.kind === 'wind').length;
        if (count > 0) errors.push(`G5 biome '${biome}' forbids wind zones (found ${count})`);
      } else {
        const count = level[key]?.length ?? 0;
        if (count > 0) errors.push(`G5 biome '${biome}' forbids '${key}' (found ${count})`);
      }
    }
  }

  // Gate 6: Internal Kishōtenketsu Pacing
  for (const s of [...(level.spiders || []), ...(level.jumping_spiders || [])]) {
    if (s.x >= 16 && s.x <= 136) errors.push(`G6 spawn hazard: spider at x=${s.x}`);
  }
  for (const sr of level.spike_rows || []) {
    if (sr.x >= 16 && sr.x <= 136) errors.push(`G6 spawn hazard: spike_row at x=${sr.x}`);
  }
  for (const sw of level.circular_saws || []) {
    if (sw.x >= 16 && sw.x <= 136) errors.push(`G6 spawn hazard: saw at x=${sw.x}`);
  }
  for (const ax of level.axe_traps || []) {
    if (ax.pillar_x >= 16 && ax.pillar_x <= 136) errors.push(`G6 spawn hazard: axe_trap at x=${ax.pillar_x}`);
  }
  for (const g of level.floor_gaps || []) {
    if (g >= 16 && g <= 136) errors.push(`G6 spawn hazard: interior floor_gap at x=${g}`);
  }

  const pts = analyzePacingByScreen(level);
  const maxHaz = Math.max(...pts.map((p) => p.hazard));
  const peakIdx = pts.findIndex((p) => p.hazard === maxHaz);
  if (pts[0].hazard >= maxHaz && maxHaz > 0) {
    errors.push(`G6 front-loaded S1 hazard (${pts[0].hazard.toFixed(1)} >= peak ${maxHaz.toFixed(1)})`);
  }
  if (peakIdx === 0 || (screens >= 4 && peakIdx === screens - 1)) {
    errors.push(`G6 peak hazard sits on S${peakIdx + 1}; expected Act 2–3 (S2..S${screens - 1})`);
  }
  const midPts = pts.slice(1, Math.max(2, screens - 1));
  const midAvgHaz = midPts.reduce((a, p) => a + p.hazard, 0) / midPts.length;
  if (midAvgHaz < pts[0].hazard) {
    errors.push(`G6 mid-stage avg hazard (${midAvgHaz.toFixed(1)}) < S1 (${pts[0].hazard.toFixed(1)})`);
  }
  for (let i = 0; i < screens - 1; i++) {
    const p = pts[i];
    const total = p.action + p.hazard + p.reward;
    if (p.action < 1.5 || total < 3.0) {
      errors.push(`G6 dead screen S${p.screen} (action=${p.action.toFixed(1)}, total=${total.toFixed(1)})`);
    }
  }
  if (level.last_star) {
    const goalMin = (screens - 1) * GAME_W + 64;
    const goalMax = worldW - 56;
    if (level.last_star.x < goalMin || level.last_star.x > goalMax) {
      errors.push(`G6 last_star.x=${level.last_star.x} outside final screen [${goalMin}..${goalMax}]`);
    }
  }

  // Gate 10: Visual De-Overlap Polish
  for (const saw of level.circular_saws || []) {
    if (saw.y > FLOOR_Y - SAW_DISPLAY_H) {
      errors.push(`G10 circular_saw y=${saw.y} buries below floor max ${FLOOR_Y - SAW_DISPLAY_H}`);
    }
  }
  for (const sp of level.spike_platforms || []) {
    const tc = Math.max(1, Math.round(sp.tile_count ?? 3));
    const cx = sp.x + tc * 8;
    const leftLeg = cx - 0.58 * TILE_SIZE;
    const rightLeg = cx + 0.58 * TILE_SIZE;
    for (const c of level.coins || []) {
      if (Math.abs(c.y - 124) <= 20) {
        const ccx = c.x + 8;
        if (Math.min(Math.abs(ccx - leftLeg), Math.abs(ccx - rightLeg)) < 20) {
          errors.push(`G10 coin (${c.x},${c.y}) overlaps spike_platform leg at x=${cx}`);
        }
      }
    }
  }
  for (const trap of level.axe_traps || []) {
    const cx = trap.pillar_x + 24;
    for (const item of [...(level.coins || []), ...(level.wonder_coins || [])]) {
      if (Math.abs(item.x - cx) < 36 && Math.abs(item.y - trap.y) < 36) {
        errors.push(`G10 collectible (${item.x},${item.y}) overlaps axe hub (${cx},${trap.y})`);
      }
    }
    for (const z of level.zones || []) {
      if (z.kind !== 'wind') continue;
      if (z.x < trap.pillar_x + 48 && z.x + z.w > trap.pillar_x - 48) {
        errors.push(`G10 wind zone [${z.x}..${z.x + z.w}] overlaps axe arch at x=${trap.pillar_x}`);
      }
    }
  }
  for (const k of level.keys || []) {
    for (const z of level.zones || []) {
      if (z.kind !== 'wind') continue;
      if (z.x < k.x + 22 && z.x + z.w > k.x) {
        errors.push(`G10 wind zone [${z.x}..${z.x + z.w}] overlaps key at x=${k.x}`);
      }
    }
  }
  if (level.wonder_flower) {
    const wf = level.wonder_flower;
    for (const p of level.platforms || []) {
      if (p.x >= wf.x && p.x - (wf.x + 13) < 42 && p.tile_height >= 1) {
        errors.push(`G10 wonder_flower (x=${wf.x}) too close to terrace cliff x=${p.x} (${p.x - (wf.x + 13)}px < 42px)`);
      }
    }
  }

  // Soft hint for jump envelope guideline
  const sortedFloors = nav.nodes.filter((n) => n.kind === 'floor');
  for (let i = 0; i < sortedFloors.length - 1; i++) {
    const span = sortedFloors[i + 1].x0 - sortedFloors[i].x1;
    if (span > maxAllowedJump) {
      const hasBridgeOrFloat = nav.nodes.some(
        (n) => (n.kind === 'float' || n.kind === 'bridge' || n.kind === 'platform') && n.x0 <= sortedFloors[i + 1].x0 && n.x1 >= sortedFloors[i].x1,
      );
      if (!hasBridgeOrFloat) {
        warnings.push(`Jump gap ${span}px exceeds recommended W${level.world ?? 1} guideline ${maxAllowedJump}px`);
      }
    }
  }

  return {
    phaseCode: label,
    world: level.world ?? 1,
    difficulty: level.difficulty ?? 1,
    screens,
    parTime: level.par_time,
    cdi,
    errors,
    warnings,
    hazByScreen: pts.map((p) => Number(p.hazard.toFixed(1))),
  };
}

function platformTileBins(level) {
  const worldW = worldWidthPx(level);
  const cutoff = worldW - 240; // exclude standard goal podium tail
  const bins = new Set();
  for (const p of level.platforms || []) {
    if (p.x >= cutoff) continue;
    bins.add(`${Math.round(p.x / TILE_SIZE)}:${p.tile_height}`);
  }
  return bins;
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const v of a) if (b.has(v)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export function auditCampaignProgression(stages) {
  const errors = [];
  const byWorld = new Map();
  for (const s of stages) {
    const w = s.world ?? 1;
    if (!byWorld.has(w)) byWorld.set(w, []);
    byWorld.get(w).push(s);
  }
  const worlds = [...byWorld.keys()].sort((a, b) => a - b);

  const worldStats = [];
  for (const w of worlds) {
    const list = byWorld.get(w);
    const cdis = list.map((s) => computeCompositeDifficultyIndex(s));
    const pars = list.map((s) => s.par_time);
    const stars = list.map((s) => s.difficulty ?? 1);
    const scs = list.map((s) => screenCount(s));

    // Gate 7: Anti-Clone Distinctness (Jaccard < 0.45)
    for (let i = 0; i < list.length; i++) {
      const a = platformTileBins(list[i]);
      for (let j = i + 1; j < list.length; j++) {
        const b = platformTileBins(list[j]);
        const sim = jaccard(a, b);
        if (sim >= 0.45) {
          errors.push(`G7 clone similarity ${list[i].phaseCode} vs ${list[j].phaseCode}: Jaccard=${sim.toFixed(2)} >= 0.45`);
        }
      }
    }

    // Gate 8: Intra-World Progression
    for (let i = 1; i < list.length; i++) {
      const delta = Math.round((cdis[i] - cdis[i - 1]) * 10) / 10;
      if (delta < 3.0) {
        errors.push(`G8 W${w} CDI step ${list[i - 1].phaseCode}(${cdis[i - 1]}) -> ${list[i].phaseCode}(${cdis[i]}) delta=${delta} < 3.0`);
      }
      if (pars[i] <= pars[i - 1]) {
        errors.push(`G8 W${w} par_time not strictly rising: ${list[i - 1].phaseCode}(${pars[i - 1]}s) -> ${list[i].phaseCode}(${pars[i]}s)`);
      }
      if (stars[i] < stars[i - 1]) {
        errors.push(`G8 W${w} difficulty stars dropped: ${list[i - 1].phaseCode}(${stars[i - 1]}) -> ${list[i].phaseCode}(${stars[i]})`);
      }
      if (scs[i] < scs[i - 1]) {
        errors.push(`G8 W${w} screen_count dropped: ${list[i - 1].phaseCode}(${scs[i - 1]}) -> ${list[i].phaseCode}(${scs[i]})`);
      }
    }

    worldStats.push({
      world: w,
      openCdi: cdis[0],
      closeCdi: cdis[cdis.length - 1],
      meanCdi: Math.round((cdis.reduce((a, b) => a + b, 0) / cdis.length) * 10) / 10,
      cdis,
    });
  }

  // Gate 9: Inter-World Progression (only when multiple worlds are checked)
  for (let i = 1; i < worldStats.length; i++) {
    const prev = worldStats[i - 1];
    const cur = worldStats[i];
    if (cur.openCdi <= prev.openCdi) {
      errors.push(`G9 opener CDI not rising: W${prev.world}-1(${prev.openCdi}) -> W${cur.world}-1(${cur.openCdi})`);
    }
    if (cur.closeCdi <= prev.closeCdi) {
      errors.push(`G9 finale CDI not rising: W${prev.world}-5(${prev.closeCdi}) -> W${cur.world}-5(${cur.closeCdi})`);
    }
    if (cur.meanCdi <= prev.meanCdi) {
      errors.push(`G9 mean CDI not rising: W${prev.world}(${prev.meanCdi}) -> W${cur.world}(${cur.meanCdi})`);
    }
  }

  return { errors, worldStats };
}

function main() {
  const args = process.argv.slice(2);
  const strict = args.includes('--strict');
  const jsonOut = args.includes('--json');
  const worldIdx = args.indexOf('--world');
  const stageIdx = args.indexOf('--stage');
  const filterWorld = worldIdx >= 0 ? Number(args[worldIdx + 1]) : null;
  const filterStage = stageIdx >= 0 ? String(args[stageIdx + 1]).trim() : null;

  let stages = [...ALL_CAMPAIGN_STAGES];
  if (filterWorld !== null && Number.isFinite(filterWorld)) {
    stages = stages.filter((s) => (s.world ?? 1) === filterWorld);
  }
  if (filterStage) {
    stages = stages.filter((s) => s.phaseCode === filterStage || s.id === filterStage);
  }

  const results = stages.map((s) => auditStageCraft(s));
  const prog = filterStage ? { errors: [], worldStats: [] } : auditCampaignProgression(stages);
  const totalStageErrors = results.reduce((a, r) => a + r.errors.length, 0);
  const totalErrors = totalStageErrors + prog.errors.length;

  if (jsonOut) {
    console.log(JSON.stringify({ stages: results, progression: prog, totalErrors }, null, 2));
  } else {
    console.log('CODE  W  STARS  SC  PAR   CDI    ERR  WARN  H[S1..SN]');
    for (const r of results) {
      console.log(
        [
          r.phaseCode.padEnd(5),
          String(r.world).padEnd(2),
          `${r.difficulty}/5`.padEnd(6),
          String(r.screens).padEnd(3),
          `${r.parTime}s`.padEnd(5),
          r.cdi.toFixed(1).padEnd(6),
          String(r.errors.length).padEnd(4),
          String(r.warnings.length).padEnd(5),
          `[${r.hazByScreen.join(',')}]`,
        ].join(' '),
      );
      for (const e of r.errors) console.log(`  ERR: ${e}`);
      if (!strict) {
        for (const w of r.warnings) console.log(`  WRN: ${w}`);
      }
    }
    if (prog.worldStats.length > 0) {
      console.log('\nWORLD PROGRESSION:');
      for (const ws of prog.worldStats) {
        console.log(`  W${ws.world}: open=${ws.openCdi} close=${ws.closeCdi} mean=${ws.meanCdi} [${ws.cdis.join(' -> ')}]`);
      }
    }
    for (const e of prog.errors) console.log(`  PROG ERR: ${e}`);
    console.log(`\nSUMMARY: ${results.length} stage(s), ${totalErrors} error(s)`);
  }

  if (strict && totalErrors > 0) {
    process.exit(1);
  }
}

if (import.meta.main) {
  main();
}
