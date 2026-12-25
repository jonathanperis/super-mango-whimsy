import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { resolveTrackPositionPx } from './tracks';
import {
  TILE_SIZE,
  GAME_H,
  FLOOR_Y,
  FLOOR_GAP_W,
  RAIL_TILE_W,
  SPIKE_TILE_W,
  SPIKE_TILE_H,
  SAW_DISPLAY_H,
  WATER_ART_H,
  axeTrapY,
  circularSawY,
} from '../../level/coordinates';
import { ACTOR_Z, GRAVITY, SPIKE_PLAT_SRC_H } from '../player';
import { LAYER_PLATFORM_SOLID } from '../../physics/layers';
import {
  WATER_ACTOR_Z,
  HAZARD_Z,
  SAW_Z,
  AXE_Z,
  to3D,
  to3DInto,
  _tmpPos3,
  rectsIntersect,
  posMod,
  cloneMaterialsUnique,
  findAction,
  railWorldPos,
  isNearVisual,
  convertHierarchyToClay,
  CLAY_PRESET_HAZARD,
  mergeSculptedParts,
  makeSculptedBoulderGeometry,
  makeSculptedMossCushionGeometry,
  makeSculptedLogGeometry,
  makeBeveledSlabGeo,
  type SculptPartSpec,
} from './platforms';
import { applyStylizedClayShading } from '../../render/dioramaScene';

function _trackHazardDisposable(ctx: any, item: { dispose?: () => void } | null | undefined) {
  if (!item?.dispose) return;
  if (!ctx._levelDisposables) ctx._levelDisposables = [];
  ctx._levelDisposables.push(item);
}

function _createFlameCoronaTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 244, 188, 255]), 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d')!;
  const grad = c.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 232, 160, 0.72)');
  grad.addColorStop(0.62, 'rgba(255, 150, 40, 0.24)');
  grad.addColorStop(1.0, 'rgba(255, 90, 0, 0.0)');
  c.fillStyle = grad;
  c.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function _makeBeveledSlabGeometry(w: number, h: number, d: number, bevel = 0.028): THREE.BufferGeometry {
  return makeBeveledSlabGeo(w, h, d, 0, 0, 0, bevel);
}

function _buildSpikeRockBedGeometry(rowW3: number, biomeTheme?: any): THREE.BufferGeometry {
  const bedPalette = biomeTheme?.hazardBed;
  const trimKind = bedPalette?.trimKind ?? 'moss';
  const slabColor = bedPalette?.slabColor ?? 0x76808b;
  const pebbleA = bedPalette?.pebbleColors?.[0] ?? 0x89949e;
  const pebbleB = bedPalette?.pebbleColors?.[1] ?? 0x6d7884;
  const trimColor = bedPalette?.accentTrimColor ?? 0x58b842;
  const trimAltA = new THREE.Color(trimColor).offsetHSL(0, 0, 0.04).getHex();
  const trimAltB = new THREE.Color(trimColor).offsetHSL(0, 0, -0.05).getHex();
  const parts: SculptPartSpec[] = [];
  const bedW = rowW3 + 0.14;

  if (trimKind === 'bark') {
    // Upstream JuhoSprite Forest wood-base spikes: row of fluted vertical walnut/bark timber stakes + lashed crossbar + emerald moss
    const stakeH = 0.24;
    const stakeCount = Math.max(3, Math.round(rowW3 * 4.5));
    const logPalette = [0x7a4c2c, 0x643b1f, 0x8c5b36];
    // Recessed grounding cradle under timber stakes
    parts.push({
      geo: makeBeveledSlabGeo(bedW, 0.068, 0.34, 0, -0.014, 0, 0.018),
      color: 0x462814,
      bottomShade: 0.38,
      topLift: 0.06,
    });
    for (let i = 0; i < stakeCount; i++) {
      const u = stakeCount === 1 ? 0 : i / (stakeCount - 1) - 0.5;
      const sx = u * (bedW - 0.20);
      const hJit = stakeH * (0.86 + 0.20 * Math.abs(Math.sin(i * 2.17 + 0.6)));
      const rad = 0.068 + 0.010 * (i % 2);
      const col = logPalette[i % logPalette.length];
      const post = new THREE.CylinderGeometry(rad * 0.92, rad * 1.04, hJit, 9);
      post.translate(sx, hJit * 0.5 - 0.045, (i % 2 === 0 ? 1 : -1) * 0.065);
      parts.push({
        geo: post,
        color: col,
        bottomShade: 0.32,
        topLift: 0.12,
      });
      // Beveled cut-ring cap rim framing the base of the metallic spike
      const cap = new THREE.CylinderGeometry(rad * 0.80, rad * 0.94, 0.032, 9);
      cap.translate(sx, hJit - 0.036, (i % 2 === 0 ? 1 : -1) * 0.065);
      parts.push({
        geo: cap,
        color: 0xa2744a,
        bottomShade: 0.18,
        topLift: 0.14,
      });
    }
    // Dark lashed timber crossbar rails front & back holding the palisade together
    for (const zSign of [-1, 1]) {
      parts.push({
        geo: makeBeveledSlabGeo(bedW - 0.04, 0.042, 0.046, 0, 0.048, zSign * 0.148, 0.012),
        color: 0x462814,
        bottomShade: 0.34,
        topLift: 0.08,
      });
    }
    // Soft emerald moss cushions tucked along the log base
    const mossCount = Math.max(3, Math.round(rowW3 * 2.2));
    for (let m = 0; m < mossCount; m++) {
      const u = mossCount === 1 ? 0 : m / (mossCount - 1) - 0.5;
      const mx = u * (bedW - 0.16);
      const zSign = m % 2 === 0 ? 1 : -1;
      parts.push({
        geo: makeSculptedMossCushionGeometry(0.105, 0.042, 0.072, mx, 0.008, zSign * 0.172, m * 2.7 + zSign),
        color: m % 2 === 0 ? trimAltA : trimAltB,
        bottomShade: 0.24,
        topLift: 0.16,
      });
    }
    return mergeSculptedParts(parts);
  }

  if (trimKind === 'basalt') {
    // World 2 Forged-iron riveted spike base + angular dark basalt wedges + subtle glowing slag seam
    parts.push({
      geo: makeBeveledSlabGeo(bedW, 0.082, 0.36, 0, -0.008, 0, 0.016),
      color: 0x3b3e48,
      bottomShade: 0.34,
      topLift: 0.12,
    });
    // Glowing recessed ember seam ribbon tucked along front & back edges
    for (const zSign of [-1, 1]) {
      parts.push({
        geo: makeBeveledSlabGeo(bedW - 0.12, 0.024, 0.028, 0, 0.018, zSign * 0.168, 0.006),
        color: 0xff7b20,
        bottomShade: 0.04,
        topLift: 0.18,
      });
    }
    // Forged steel rivet studs + angular dark basalt anchor wedges
    const studCount = Math.max(3, Math.round(rowW3 * 3.0));
    for (let i = 0; i < studCount; i++) {
      const u = studCount === 1 ? 0 : i / (studCount - 1) - 0.5;
      const sx = u * (bedW - 0.18);
      for (const zSign of [-1, 1]) {
        const rivet = new THREE.CylinderGeometry(0.026, 0.032, 0.034, 6);
        rivet.translate(sx, 0.032, zSign * 0.132);
        parts.push({
          geo: rivet,
          color: 0x6e7482,
          bottomShade: 0.20,
          topLift: 0.22,
        });
        const wedge = new THREE.DodecahedronGeometry(0.068, 0);
        wedge.scale(1.2, 0.72, 0.92);
        wedge.translate(sx + (zSign > 0 ? 0.05 : -0.05), 0.02, zSign * 0.165);
        parts.push({
          geo: wedge,
          color: i % 2 === 0 ? 0x46424c : 0x644032,
          bottomShade: 0.30,
          topLift: 0.14,
        });
      }
    }
    return mergeSculptedParts(parts);
  }

  if (trimKind === 'iron') {
    // World 5 Obsidian Keep forged steel girder bridge bed with crimson-iron hazard trim & brass rivets
    parts.push({
      geo: makeBeveledSlabGeo(bedW, 0.088, 0.36, 0, -0.010, 0, 0.016),
      color: 0x3b445e,
      bottomShade: 0.32,
      topLift: 0.14,
    });
    parts.push({
      geo: makeBeveledSlabGeo(bedW + 0.04, 0.028, 0.38, 0, 0.028, 0, 0.010),
      color: 0xc83438,
      bottomShade: 0.24,
      topLift: 0.18,
    });
    const rCount = Math.max(3, Math.round(rowW3 * 2.6));
    for (let i = 0; i < rCount; i++) {
      const u = rCount === 1 ? 0 : i / (rCount - 1) - 0.5;
      const rx = u * (bedW - 0.18);
      for (const zSign of [-1, 1]) {
        const rivet = new THREE.CylinderGeometry(0.022, 0.026, 0.028, 8);
        rivet.rotateX(Math.PI * 0.5);
        rivet.translate(rx, -0.008, zSign * 0.186);
        parts.push({ geo: rivet, color: 0xb0b9cc, bottomShade: 0.22, topLift: 0.20 });
      }
    }
    return mergeSculptedParts(parts);
  }

  if (trimKind === 'ice') {
    // World 6 Frostbite Glacier beveled translucent cyan-ice cradle + frosted slate steel strip + snow tufts
    parts.push({
      geo: makeBeveledSlabGeo(bedW, 0.095, 0.38, 0, -0.012, 0, 0.018),
      color: 0x62c6e8,
      bottomShade: 0.24,
      topLift: 0.16,
    });
    parts.push({
      geo: makeBeveledSlabGeo(bedW + 0.02, 0.026, 0.39, 0, 0.032, 0, 0.010),
      color: 0x7692b0,
      bottomShade: 0.20,
      topLift: 0.18,
    });
    const cCount = Math.max(3, Math.round(rowW3 * 2.4));
    for (let i = 0; i < cCount; i++) {
      const u = cCount === 1 ? 0 : i / (cCount - 1) - 0.5;
      const cx = u * (bedW - 0.16);
      for (const zSign of [-1, 1]) {
        const crystal = new THREE.OctahedronGeometry(0.056, 0);
        crystal.scale(1.15, 0.72, 0.85);
        crystal.translate(cx, 0.018, zSign * 0.175);
        parts.push({ geo: crystal, color: i % 2 === 0 ? 0x9ceeff : 0x74dcf8, bottomShade: 0.14, topLift: 0.24 });
      }
    }
    for (const xSign of [-1, 1]) {
      parts.push({
        geo: makeSculptedMossCushionGeometry(0.092, 0.040, 0.115, xSign * (bedW * 0.5 + 0.01), 0.012, 0.01, xSign * 2.9),
        color: 0xeef8ff,
        bottomShade: 0.16,
        topLift: 0.18,
      });
    }
    return mergeSculptedParts(parts);
  }

  if (trimKind === 'limestone') {
    // World 4 Weathered limestone block bridge base with emerald grass tufts hugging the top rim
    parts.push({
      geo: makeBeveledSlabGeo(bedW, 0.088, 0.36, 0, -0.010, 0, 0.018),
      color: 0x9aa6b4,
      bottomShade: 0.28,
      topLift: 0.14,
    });
    const blockCount = Math.max(3, Math.round(rowW3 * 2.2));
    for (let i = 0; i < blockCount; i++) {
      const u = blockCount === 1 ? 0 : i / (blockCount - 1) - 0.5;
      const bx = u * (bedW - 0.20);
      parts.push({
        geo: makeBeveledSlabGeo(0.26, 0.115, 0.38, bx, -0.012, 0, 0.022),
        color: i % 2 === 0 ? 0xc2ccd6 : 0xa0acb9,
        bottomShade: 0.26,
        topLift: 0.16,
      });
      for (const zSign of [-1, 1]) {
        parts.push({
          geo: makeSculptedMossCushionGeometry(0.095, 0.044, 0.068, bx + (zSign > 0 ? 0.04 : -0.04), 0.036, zSign * 0.166, i * 1.9 + zSign),
          color: i % 2 === 0 ? 0x74d44e : 0x5ab840,
          bottomShade: 0.18,
          topLift: 0.20,
        });
      }
    }
    return mergeSculptedParts(parts);
  }

  // Grounded carved stone/timber cradle tucked -0.04m beneath SpikeBase plates
  parts.push({
    geo: makeBeveledSlabGeo(bedW, 0.072, 0.34, 0, -0.008, 0, 0.022),
    color: slabColor,
    bottomShade: 0.34,
    topLift: 0.08,
  });

  // Ring of organic rounded pebbles framing front, back & ends of the spike strip
  const cols = Math.max(3, Math.round(rowW3 * 3.0));
  for (let i = 0; i < cols; i++) {
    const u = cols === 1 ? 0 : i / (cols - 1) - 0.5;
    const px = u * (bedW - 0.14);
    for (const zSign of [-1, 1]) {
      const pebble = makeSculptedBoulderGeometry(
        0.075 + 0.018 * ((i + (zSign > 0 ? 1 : 0)) % 2),
        0.046,
        0.068,
        px,
        0.016,
        zSign * 0.148,
        i * 1.9 + zSign,
        1
      );
      parts.push({
        geo: pebble,
        color: (i + (zSign > 0 ? 1 : 0)) % 2 === 0 ? pebbleA : pebbleB,
        bottomShade: 0.30,
        topLift: 0.10,
      });
    }
  }
  for (const xSign of [-1, 1]) {
    parts.push({
      geo: makeSculptedBoulderGeometry(0.074, 0.052, 0.105, xSign * (bedW * 0.5 - 0.03), 0.016, 0, xSign * 2.3, 1),
      color: pebbleA,
      bottomShade: 0.30,
      topLift: 0.10,
    });
    parts.push({
      geo: makeSculptedMossCushionGeometry(0.085, 0.038, 0.115, xSign * (bedW * 0.5 + 0.01), 0.008, 0.02, xSign * 3.1),
      color: trimColor,
      bottomShade: 0.24,
      topLift: 0.14,
    });
  }
  const mossCount = Math.max(2, Math.round(rowW3 * 1.8));
  for (let m = 0; m < mossCount; m++) {
    const u = mossCount === 1 ? 0 : m / (mossCount - 1) - 0.5;
    const mx = u * (bedW - 0.18);
    const zSign = m % 2 === 0 ? 1 : -1;
    parts.push({
      geo: makeSculptedMossCushionGeometry(0.095, 0.034, 0.065, mx, 0.012, zSign * 0.165, m * 2.4 + zSign),
      color: m % 2 === 0 ? trimAltA : trimAltB,
      bottomShade: 0.24,
      topLift: 0.14,
    });
  }

  return mergeSculptedParts(parts);
}

function _buildAxeCrestBracketGeometry(isBasalt = false, isIron = false, isIce = false, isWhimsy = false): THREE.BufferGeometry {
  const parts: SculptPartSpec[] = [];
  const isCompactArch = isIron || isIce || isWhimsy;

  // 1. Carved arched stone crest plaque (tucked cleanly beneath curved axe arch crown for Iron, Ice & Whimsy!)
  const bevel = 0.020;
  const shieldTop = isCompactArch ? 0.16 : 0.36;
  const shieldShoulder = isCompactArch ? 0.14 : 0.34;
  const shieldShape = new THREE.Shape();
  shieldShape.moveTo(-0.14, -0.14);
  shieldShape.lineTo(0.14, -0.14);
  shieldShape.quadraticCurveTo(0.22, -0.04, 0.21, isCompactArch ? 0.10 : 0.22);
  shieldShape.quadraticCurveTo(0.20, shieldShoulder, 0.0, shieldTop);
  shieldShape.quadraticCurveTo(-0.20, shieldShoulder, -0.21, isCompactArch ? 0.10 : 0.22);
  shieldShape.quadraticCurveTo(-0.22, -0.04, -0.14, -0.14);
  shieldShape.closePath();
  const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.095,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  shieldGeo.translate(0, 0, -0.165);
  parts.push({ geo: shieldGeo, color: isWhimsy ? 0x3e326e : isIce ? 0x547292 : isIron ? 0x4c5878 : 0x9b9282, bottomShade: 0.28, topLift: 0.10 });

  // 2. Stepped carved stone cornice brow + 5 decorative stone studs across the crest top
  const browY = isCompactArch ? 0.13 : 0.33;
  parts.push({
    geo: makeBeveledSlabGeo(0.46, 0.085, 0.15, 0, browY, -0.105, 0.018),
    color: isWhimsy ? 0xf8ca4d : isIce ? 0x7898b8 : isIron ? 0x667498 : 0xb0a694,
    bottomShade: 0.24,
    topLift: 0.12,
  });
  for (let i = -2; i <= 2; i++) {
    const stud = new THREE.CylinderGeometry(0.024, 0.028, 0.042, 10);
    stud.rotateX(Math.PI * 0.5);
    stud.translate(i * 0.084, browY, -0.025);
    parts.push({ geo: stud, color: isWhimsy ? 0xfff4be : isIce ? 0xd8f2ff : isIron ? 0xaec0dc : 0xc9bfa8, bottomShade: 0.20, topLift: 0.14 });
  }

  // 3. Cross-beam behind plaque (tall vertical crest post omitted on compact curved Iron/Ice/Whimsy axe arches!)
  parts.push({
    geo: makeBeveledSlabGeo(0.52, 0.095, 0.115, 0, isCompactArch ? 0.08 : 0.18, -0.14, 0.016),
    color: isWhimsy ? 0x2c2254 : isIce ? 0x3e5874 : isIron ? 0x30384e : 0x8b5532,
    bottomShade: 0.28,
    topLift: 0.08,
  });
  if (!isCompactArch) {
    parts.push({
      geo: makeBeveledSlabGeo(0.14, 0.64, 0.115, 0, 0.27, -0.165, 0.016),
      color: 0x764526,
      bottomShade: 0.30,
      topLift: 0.08,
    });
  }

  // 4. Stepped hub collar cradling the axe axle (crimson-steel in Keep, cyan-crystal in Glacier, gold-magenta in Whimsy!)
  const stoneRing = new THREE.CylinderGeometry(0.150, 0.162, 0.085, 16);
  stoneRing.rotateX(Math.PI * 0.5);
  stoneRing.translate(0, 0, -0.068);
  parts.push({ geo: stoneRing, color: isWhimsy ? 0x3e326e : isIce ? 0x466280 : isIron ? 0x3c4660 : 0x7b7468, bottomShade: 0.26, topLift: 0.10 });

  const brassCollar = new THREE.CylinderGeometry(0.112, 0.130, 0.125, 16);
  brassCollar.rotateX(Math.PI * 0.5);
  brassCollar.translate(0, 0, -0.042);
  parts.push({ geo: brassCollar, color: isWhimsy ? 0xff7ce2 : isIce ? 0x70e8ff : isIron ? 0xc83438 : 0xc99642, bottomShade: 0.22, topLift: 0.16 });

  // 5. Corner shoulder caps atop crest corners (omitted above arch crown on Iron/Ice curved axe arches)
  if (!isCompactArch) {
    for (const xSign of [-1, 1]) {
      parts.push({
        geo: makeSculptedMossCushionGeometry(0.085, 0.036, 0.072, xSign * 0.19, 0.39, -0.105, xSign * 1.7),
        color: isBasalt ? 0x48424c : 0x5bb842,
        bottomShade: 0.24,
        topLift: 0.14,
      });
    }
  }

  return mergeSculptedParts(parts);
}

function _buildSawTimberBedGeometry(spanW: number, isBasalt = false, isIron = false, isIce = false, isWhimsy = false): THREE.BufferGeometry {
  const parts: SculptPartSpec[] = [];
  const halfSpan = spanW * 0.5;
  const pierX = Math.max(0.16, halfSpan - 0.10);
  const logLen = Math.max(0.28, spanW - 0.04);

  // 1. Foundation piers anchoring left & right ends onto the terrace top
  for (const xSign of [-1, 1]) {
    const px = xSign * pierX;
    parts.push({
      geo: makeBeveledSlabGeo(0.22, 0.23, 0.30, px, 0.09, -0.045, 0.020),
      color: isWhimsy ? 0x3e326e : isIce ? 0x506c8a : isIron ? 0x4c5878 : 0x858d94,
      bottomShade: 0.32,
      topLift: 0.08,
    });
    // Rounded cobbles / corner bolsters around pier base
    parts.push({
      geo: makeSculptedBoulderGeometry(0.085, 0.062, 0.095, px + xSign * 0.06, 0.018, 0.065, xSign * 1.4, 1),
      color: isWhimsy ? 0x624ea4 : isIce ? 0x7292b2 : isIron ? 0x3d4864 : 0x747e88,
      bottomShade: 0.30,
      topLift: 0.10,
    });
    parts.push({
      geo: makeSculptedMossCushionGeometry(0.092, 0.040, 0.095, px + xSign * 0.04, 0.025, -0.135, xSign * 2.2),
      color: isWhimsy ? 0xf8ca4d : isIce ? 0xeaf6ff : isIron ? 0x323b54 : isBasalt ? 0x48424c : 0x58b842,
      bottomShade: 0.24,
      topLift: 0.14,
    });
    // Track end stopper & axle bumper bolt atop each pier
    const stopBolt = new THREE.CylinderGeometry(0.056, 0.064, 0.115, 12);
    stopBolt.rotateX(Math.PI * 0.5);
    stopBolt.translate(px, 0.235, -0.055);
    parts.push({ geo: stopBolt, color: isWhimsy ? 0x68eeff : isIce ? 0x70e4ff : isIron ? 0xc83438 : 0xd09e48, bottomShade: 0.20, topLift: 0.16 });
  }

  // 2. Twin girder rails (forged steel-slate in Keep/Glacier, indigo-porcelain & gold in Whimsy; warm cedar logs elsewhere)
  if (isIron || isIce || isWhimsy) {
    parts.push({
      geo: makeBeveledSlabGeo(logLen, 0.13, 0.12, 0, 0.105, -0.105, 0.016),
      color: isWhimsy ? 0x3e326e : isIce ? 0x4a6684 : 0x36405a,
      bottomShade: 0.28,
      topLift: 0.12,
    });
    parts.push({
      geo: makeBeveledSlabGeo(Math.max(0.24, spanW - 0.12), 0.075, 0.085, 0, 0.042, 0.078, 0.012),
      color: isWhimsy ? 0xf8ca4d : isIce ? 0x6282a2 : 0x465270,
      bottomShade: 0.26,
      topLift: 0.12,
    });
  } else {
    parts.push({
      geo: makeSculptedLogGeometry(0.078, logLen, 0, 0.105, -0.105, 0, 0, Math.PI * 0.5, 0.6),
      color: 0x8e5732,
      bottomShade: 0.28,
      topLift: 0.10,
    });
    parts.push({
      geo: makeSculptedLogGeometry(0.048, Math.max(0.24, spanW - 0.12), 0, 0.036, 0.075, 0, 0, Math.PI * 0.5, 1.9),
      color: 0x99603a,
      bottomShade: 0.26,
      topLift: 0.10,
    });
  }
  // End-caps poking crisply out of pier cheeks
  for (const xSign of [-1, 1]) {
    const endGrain = new THREE.CylinderGeometry(0.068, 0.068, 0.024, 10);
    endGrain.rotateZ(Math.PI * 0.5);
    endGrain.translate(xSign * (logLen * 0.5 + 0.006), 0.105, -0.105);
    parts.push({ geo: endGrain, color: isWhimsy ? 0xffe896 : isIce ? 0xd8f2ff : isIron ? 0x9aa8c4 : 0xcfa068, bottomShade: 0.18, topLift: 0.10 });
  }

  // 3. Rear backing rail supporting saw blade center height + dark recessed iron saw slot
  if (isIron || isIce || isWhimsy) {
    parts.push({
      geo: makeBeveledSlabGeo(Math.max(0.26, spanW - 0.10), 0.088, 0.095, 0, 0.222, -0.135, 0.014),
      color: isWhimsy ? 0x362a64 : isIce ? 0x425c78 : 0x2d354a,
      bottomShade: 0.28,
      topLift: 0.10,
    });
    parts.push({
      geo: makeBeveledSlabGeo(Math.max(0.26, spanW - 0.10), 0.030, 0.105, 0, 0.278, -0.135, 0.008),
      color: isWhimsy ? 0xf8ca4d : isIce ? 0xd8f2ff : 0xb82d34,
      bottomShade: 0.18,
      topLift: 0.18,
    });
  } else {
    parts.push({
      geo: makeBeveledSlabGeo(Math.max(0.26, spanW - 0.10), 0.105, 0.095, 0, 0.235, -0.135, 0.016),
      color: 0x7b4929,
      bottomShade: 0.28,
      topLift: 0.08,
    });
  }
  const slotGeo = new THREE.BoxGeometry(Math.max(0.24, spanW - 0.22), 0.056, 0.058);
  slotGeo.translate(0, 0.056, -0.018);
  parts.push({
    geo: slotGeo,
    color: 0x161b22,
    bottomShade: 0.15,
    topLift: 0.05,
  });

  return mergeSculptedParts(parts);
}

export const AXE_DISPLAY_H = 64;
export const AXE_SWING_AMPLITUDE = 60;
export const AXE_SWING_PERIOD = 2.0;
export const AXE_SPIN_SPEED = 180;

export const SAW_DISPLAY_W = 32;
export const SAW_SPIN_DEG_PER_SEC = 720;
export const SAW_PATROL_SPEED = 180;

export const SPIKE_PLAT_PIECE_W = 16;
export const SPIKE_DISPLAY_W = 24;
export const SPIKE_DISPLAY_H = 24;
export const SPIKE_SPIN_DEG_PER_SEC = 360;

export const FLAME_DISPLAY_W = 48;
export const FLAME_DISPLAY_H = 48;
export const FLAME_LAUNCH_VY = -627;
export const FLAME_RISE_DECEL = 800;
export const FLAME_APEX_Y = 60;
export const FLAME_FLIP_DURATION = 0.12;
export const FLAME_WAIT_DURATION = 1.5;

function _appendInstancedSpikeTiles(
  ctx: any,
  group: THREE.Group,
  count: number,
  xStartPx: number,
  yPx: number,
  stepPx: number,
  clayEnhance: boolean,
  namePrefix: string,
): void {
  const { node: proto, isFallback } = ctx._instantiateAsset('spike', () => makeFallbackSpike());
  if (clayEnhance) {
    convertHierarchyToClay(proto, { ...CLAY_PRESET_HAZARD, specStrength: 0.44 });
  }
  proto.updateMatrixWorld(true);
  const subs: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    localMat: THREE.Matrix4;
    castShadow: boolean;
    receiveShadow: boolean;
  }> = [];
  proto.traverse((obj: any) => {
    if (!obj.isMesh || !obj.geometry || !obj.material) return;
    const idxCount = obj.geometry.index ? obj.geometry.index.count : obj.geometry.attributes.position?.count ?? 0;
    subs.push({
      geometry: obj.geometry,
      material: obj.material,
      localMat: obj.matrixWorld.clone(),
      // Tiny base rim/collar sub-meshes (<=500 indices) add redundant CSM shadow draws with zero visible shadow silhouette
      castShadow: idxCount > 500,
      receiveShadow: obj.receiveShadow !== false,
    });
    if (isFallback) _trackHazardDisposable(ctx, obj.geometry);
    if (clayEnhance || isFallback) {
      const ms = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of ms) _trackHazardDisposable(ctx, m);
    }
  });
  const tileMat = new THREE.Matrix4();
  const instMat = new THREE.Matrix4();
  for (let s = 0; s < subs.length; s++) {
    const sub = subs[s];
    const inst = new THREE.InstancedMesh(sub.geometry, sub.material, count);
    inst.name = `${namePrefix}_${s}`;
    inst.castShadow = sub.castShadow;
    inst.receiveShadow = sub.receiveShadow;
    for (let t = 0; t < count; t++) {
      tileMat.makeTranslation(
        (xStartPx + (t + 0.5) * stepPx) / TILE_SIZE,
        (GAME_H - yPx) / TILE_SIZE,
        ACTOR_Z,
      );
      instMat.multiplyMatrices(tileMat, sub.localMat);
      inst.setMatrixAt(t, instMat);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    if (inst.boundingSphere) inst.boundingSphere.radius += 0.35;
    group.add(inst);
    _trackHazardDisposable(ctx, inst);
  }
}

export function spawnSpikeRows(ctx, rowsRaw) {
  if (!Array.isArray(rowsRaw) || rowsRaw.length === 0) return;
  const spikeBedMat = new THREE.MeshLambertMaterial({
    name: 'SpikeRockBedClay',
    color: 0xffffff,
    vertexColors: true,
  });
  applyStylizedClayShading(spikeBedMat, {
    ...CLAY_PRESET_HAZARD,
    wrap: 0.40,
    specStrength: 0.08,
    bottomBounceColor: ctx._biomeTheme?.hazardBed?.bounceColor ?? 0x74ce52,
    bottomBounceStrength: 0.14,
  });
  _trackHazardDisposable(ctx, spikeBedMat);

  const staticBedGeos: THREE.BufferGeometry[] = [];
  for (const rItem of rowsRaw) {
    const rx = Number(rItem.x ?? 0);
    const rcount = Math.max(1, Math.floor(Number(rItem.tile_count ?? rItem.count ?? 1)));
    const ry = FLOOR_Y - SPIKE_TILE_H;
    const rowGroup = new THREE.Group();
    rowGroup.name = 'SpikeRow';
    ctx.group.add(rowGroup);

    // Biome-adapted pebble & trim pad beneath ground spike strip
    const rowW3 = (rcount * SPIKE_TILE_W) / TILE_SIZE;
    const bedGeo = _buildSpikeRockBedGeometry(rowW3, ctx._biomeTheme);
    const bedPos = to3D(rx + rcount * SPIKE_TILE_W * 0.5, FLOOR_Y, ACTOR_Z);
    if (rItem.parentUid) {
      _trackHazardDisposable(ctx, bedGeo);
      const bedMesh = new THREE.Mesh(bedGeo, spikeBedMat);
      bedMesh.name = 'SpikeRockBed';
      bedMesh.position.copy(bedPos);
      bedMesh.castShadow = false;
      bedMesh.receiveShadow = true;
      rowGroup.add(bedMesh);
    } else {
      bedGeo.translate(bedPos.x, bedPos.y, bedPos.z);
      staticBedGeos.push(bedGeo);
    }

    _appendInstancedSpikeTiles(
      ctx,
      rowGroup,
      rcount,
      rx,
      FLOOR_Y,
      SPIKE_TILE_W,
      false,
      `Inst_SpikeRow_${ctx._spikeRows.length}`,
    );
    ctx._spikeRows.push({
      uid: rItem.uid,
      parentUid: rItem.parentUid,
      initX: rx,
      initY: ry,
      initPos3: rowGroup.position.clone(),
      x: rx,
      y: ry,
      count: rcount,
      active: true,
      node: rowGroup,
    });
  }
  if (staticBedGeos.length > 0) {
    const mergedBedsGeo = _mergeStaticTrimParts(staticBedGeos);
    for (const g of staticBedGeos) g.dispose();
    if (mergedBedsGeo) {
      _trackHazardDisposable(ctx, mergedBedsGeo);
      const bedsMesh = new THREE.Mesh(mergedBedsGeo, spikeBedMat);
      bedsMesh.name = 'SpikeRowBeds_Merged';
      bedsMesh.castShadow = false;
      bedsMesh.receiveShadow = true;
      ctx.group.add(bedsMesh);
    }
  }
}

function _mergeStaticTrimParts(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geos.length === 0) return null;
  const allHaveUv = geos.every((g) => Boolean(g.getAttribute('uv')));
  const allHaveColor = geos.every((g) => Boolean(g.getAttribute('color')));
  const norm = geos.map((src) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    for (const attr of Object.keys(g.attributes)) {
      if (attr === 'position' || attr === 'normal') continue;
      if (attr === 'uv' && allHaveUv) continue;
      if (attr === 'color' && allHaveColor) continue;
      g.deleteAttribute(attr);
    }
    return g;
  });
  const merged = norm.length === 1 ? norm[0] : mergeGeometries(norm, false);
  if (norm.length > 1) {
    for (const g of norm) g.dispose();
  }
  return merged;
}

export function spawnSpikePlatforms(ctx, spsRaw) {
  if (!Array.isArray(spsRaw) || spsRaw.length === 0) return;
  const girderMat = new THREE.MeshLambertMaterial({
    name: 'SpikeGirderClay',
    color: 0x525d6c,
  });
  const trimMat = new THREE.MeshLambertMaterial({
    name: 'SpikeGirderTrimClay',
    color: 0x303742,
  });
  const rivetMat = new THREE.MeshLambertMaterial({
    name: 'SpikeRivetsClay',
    color: 0xd4a45c,
  });
  const chainMat = new THREE.MeshLambertMaterial({
    name: 'SpikeChainClay',
    color: 0x3b434f,
  });
  applyStylizedClayShading(girderMat, CLAY_PRESET_HAZARD);
  applyStylizedClayShading(trimMat, CLAY_PRESET_HAZARD);
  applyStylizedClayShading(rivetMat, { ...CLAY_PRESET_HAZARD, specStrength: 0.45 });
  applyStylizedClayShading(chainMat, CLAY_PRESET_HAZARD);

  const rivetGeo = new THREE.SphereGeometry(0.026, 8, 6);
  const chainLinkGeo = new THREE.TorusGeometry(0.044, 0.014, 6, 12);
  chainLinkGeo.scale(0.74, 1.32, 1.0);
  const collarGeo = new THREE.CylinderGeometry(0.068, 0.082, 0.06, 10);
  _trackHazardDisposable(ctx, girderMat);
  _trackHazardDisposable(ctx, trimMat);
  _trackHazardDisposable(ctx, rivetMat);
  _trackHazardDisposable(ctx, chainMat);
  _trackHazardDisposable(ctx, rivetGeo);
  _trackHazardDisposable(ctx, chainLinkGeo);
  _trackHazardDisposable(ctx, collarGeo);

  const dummy = new THREE.Object3D();
  const chainHeight3 = 4.6;
  const linkStep = 0.095;
  const linksPerChain = Math.ceil(chainHeight3 / linkStep);

  for (const spItem of spsRaw) {
    const sx = Number(spItem.x ?? 0);
    const sy = Number(spItem.y ?? 180);
    const tc = Math.max(2, Math.floor(Number(spItem.tile_count ?? 3)));
    const sw = tc * SPIKE_PLAT_PIECE_W;
    const w3 = sw / TILE_SIZE;
    const h3 = SPIKE_PLAT_SRC_H / TILE_SIZE;

    const spGroup = new THREE.Group();
    spGroup.name = 'SpikePlatform';
    ctx.group.add(spGroup);

    const centerPos = to3D(sx + sw * 0.5, sy + SPIKE_PLAT_SRC_H * 0.5, ACTOR_Z);

    // Beveled iron-stone girder web + top/bottom flanged iron girder plates
    const webGeo = _makeBeveledSlabGeometry(w3 - 0.03, h3 * 0.64, 0.80, 0.020);
    const flangeGeo = _makeBeveledSlabGeometry(w3 + 0.02, h3 * 0.24, 0.89, 0.018);
    _trackHazardDisposable(ctx, webGeo);
    _trackHazardDisposable(ctx, flangeGeo);

    const webMesh = new THREE.Mesh(webGeo, girderMat);
    webMesh.position.copy(centerPos);
    webMesh.castShadow = true;
    webMesh.receiveShadow = true;
    spGroup.add(webMesh);

    const trimParts: THREE.BufferGeometry[] = [];
    const topFlangeGeo = flangeGeo.clone();
    topFlangeGeo.translate(0, h3 * 0.36, 0);
    trimParts.push(topFlangeGeo);
    const botFlangeGeo = flangeGeo.clone();
    botFlangeGeo.translate(0, -h3 * 0.36, 0);
    trimParts.push(botFlangeGeo);

    // Front & back brass-iron rivets along girder span
    const rivetCount = tc * 2;
    const rivetInst = new THREE.InstancedMesh(rivetGeo, rivetMat, rivetCount);
    _trackHazardDisposable(ctx, rivetInst);
    rivetInst.castShadow = false;
    rivetInst.receiveShadow = true;
    let rIdx = 0;
    for (let t = 0; t < tc; t++) {
      const rx = centerPos.x - w3 * 0.5 + (t + 0.5) * (w3 / tc);
      for (const zOff of [0.405, -0.405]) {
        dummy.position.set(rx, centerPos.y, centerPos.z + zOff);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 0.72);
        dummy.updateMatrix();
        rivetInst.setMatrixAt(rIdx++, dummy.matrix);
      }
    }
    rivetInst.instanceMatrix.needsUpdate = true;
    rivetInst.computeBoundingSphere();
    if (rivetInst.boundingSphere) rivetInst.boundingSphere.radius += 0.5;
    spGroup.add(rivetInst);

    // Twin vertical iron support chains extending cleanly upward into overhead rafters
    const chainSpanX = Math.max(0.18, w3 * 0.36);
    const totalChainLinks = linksPerChain * 2;
    const chainInst = new THREE.InstancedMesh(chainLinkGeo, chainMat, totalChainLinks);
    _trackHazardDisposable(ctx, chainInst);
    chainInst.castShadow = true;
    chainInst.receiveShadow = true;
    let cIdx = 0;
    const topY = centerPos.y + h3 * 0.46;
    for (const sideSign of [-1, 1]) {
      const cx = centerPos.x + sideSign * chainSpanX;
      const collarPart = collarGeo.clone();
      collarPart.translate(sideSign * chainSpanX, h3 * 0.46 + 0.025, 0);
      trimParts.push(collarPart);
      for (let l = 0; l < linksPerChain; l++) {
        dummy.position.set(cx, topY + 0.07 + l * linkStep, centerPos.z);
        dummy.rotation.set(0, l % 2 === 0 ? 0 : Math.PI * 0.5, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chainInst.setMatrixAt(cIdx++, dummy.matrix);
      }
    }
    const mergedTrimGeo = _mergeStaticTrimParts(trimParts);
    for (const tp of trimParts) tp.dispose();
    if (mergedTrimGeo) {
      _trackHazardDisposable(ctx, mergedTrimGeo);
      const trimMesh = new THREE.Mesh(mergedTrimGeo, trimMat);
      trimMesh.name = 'SpikePlatformTrim';
      trimMesh.position.copy(centerPos);
      trimMesh.castShadow = false;
      trimMesh.receiveShadow = true;
      spGroup.add(trimMesh);
    }
    chainInst.instanceMatrix.needsUpdate = true;
    chainInst.computeBoundingSphere();
    if (chainInst.boundingSphere) chainInst.boundingSphere.radius += 0.5;
    spGroup.add(chainInst);

    _appendInstancedSpikeTiles(
      ctx,
      spGroup,
      tc,
      sx,
      sy,
      SPIKE_PLAT_PIECE_W,
      true,
      `Inst_SpikePlat_${ctx._spikePlatforms.length}`,
    );

    ctx._spikePlatforms.push({ x: sx, y: sy, w: sw, active: true, node: spGroup });
  }
}

export function spawnSpikeBlocks(ctx, sbsRaw) {
  for (const sbItem of sbsRaw) {
    const ridx = Math.floor(Number(sbItem.rail_index ?? 0));
    const rail = ctx._rails[ridx];
    if (!rail && !sbItem.trackId) continue;

    const t0 = Number(sbItem.t_offset ?? 0);
    const speed = Number(sbItem.speed ?? 2);
    const waiting = rail ? !rail.closed && rail.endCap === 0 : false;
    const trackPt = sbItem.trackId ? resolveTrackPositionPx(ctx, sbItem.trackId, sbItem.trackOffset ?? 0) : null;
    const cpos = trackPt ?? (rail ? railWorldPos(rail, t0) : { x: 200, y: 160 });
    const bx = cpos.x - SPIKE_DISPLAY_W * 0.5;
    const by = cpos.y - SPIKE_DISPLAY_H * 0.5;

    const inst = ctx._instantiateAsset('spike_block', () => makeFallbackSpikeBlock());
    const node = inst.node;
    const pos3 = to3D(cpos.x, cpos.y, HAZARD_Z);
    node.position.copy(pos3);
    ctx.group.add(node);

    const spinAct = findAction(inst.actions, 'spin');
    if (spinAct) {
      spinAct.setLoop(THREE.LoopRepeat, Infinity);
      spinAct.play();
    }

    ctx._spikeBlocks.push({
      uid: sbItem.uid,
      trackId: sbItem.trackId,
      trackOffset: sbItem.trackOffset,
      railIndex: ridx,
      initT: t0,
      initWaiting: waiting,
      t: t0,
      speed,
      direction: 1,
      waiting,
      detached: false,
      fallVx: 0,
      fallVy: 0,
      x: bx,
      y: by,
      w: SPIKE_DISPLAY_W,
      h: SPIKE_DISPLAY_H,
      spinAngle: 0,
      active: true,
      prevPos3: pos3.clone(),
      currPos3: pos3.clone(),
      node,
      hasSpinClip: Boolean(spinAct),
    });
  }
}

export function updateSpikeBlocks(ctx, dt, revealX) {
  for (let i = 0; i < ctx._spikeBlocks.length; i++) {
    const sb = ctx._spikeBlocks[i];
    if (!sb.active) continue;

    sb.prevPos3.copy(sb.currPos3);
    sb.spinAngle = (sb.spinAngle + SPIKE_SPIN_DEG_PER_SEC * dt) % 360;

    if (sb.waiting) {
      if (sb.x < revealX) {
        sb.waiting = false;
      } else {
        if (!sb.hasSpinClip) sb.node.rotation.z = -THREE.MathUtils.degToRad(sb.spinAngle);
        continue;
      }
    }

    if (sb.detached) {
      sb.fallVy += GRAVITY * dt;
      sb.x += sb.fallVx * dt;
      sb.y += sb.fallVy * dt;
      if (sb.y > GAME_H + 128) {
        sb.active = false;
        sb.node.visible = false;
        continue;
      }
    } else if (sb.trackId) {
      const tp = resolveTrackPositionPx(ctx, sb.trackId, sb.trackOffset ?? 0);
      if (tp) {
        sb.x = tp.x - SPIKE_DISPLAY_W * 0.5;
        sb.y = tp.y - SPIKE_DISPLAY_H * 0.5;
        if (tp.dropped && sb.y > GAME_H + 128) {
          sb.active = false;
          sb.node.visible = false;
          continue;
        }
      }
    } else {
      const rail = ctx._rails[sb.railIndex];
      if (rail) {
        if (rail.closed) {
          sb.t = posMod(sb.t + sb.speed * dt, rail.count);
        } else {
          sb.t += sb.speed * sb.direction * dt;
          if (sb.t >= rail.count - 1) {
            if (rail.endCap !== 0) {
              sb.t = rail.count - 1;
              sb.direction = -1;
            } else {
              sb.detached = true;
              sb.fallVx = sb.speed * RAIL_TILE_W * sb.direction;
              sb.fallVy = 0;
              if (!sb.hasSpinClip) sb.node.rotation.z = -THREE.MathUtils.degToRad(sb.spinAngle);
              continue;
            }
          } else if (sb.t <= 0) {
            sb.t = 0;
            sb.direction = 1;
          }
        }
        const tSafe = !rail.closed && sb.t >= rail.count - 1 ? rail.count - 1 - 0.0001 : sb.t;
        const cpos = railWorldPos(rail, tSafe);
        sb.x = cpos.x - SPIKE_DISPLAY_W * 0.5;
        sb.y = cpos.y - SPIKE_DISPLAY_H * 0.5;
      }
    }

    to3DInto(sb.x + SPIKE_DISPLAY_W * 0.5, sb.y + SPIKE_DISPLAY_H * 0.5, HAZARD_Z, sb.currPos3);
    sb.node.position.copy(sb.currPos3);
    if (!sb.hasSpinClip) {
      sb.node.rotation.z = -THREE.MathUtils.degToRad(sb.spinAngle);
    }
  }
}

export function spawnAxeTraps(ctx, axesRaw) {
  if (!Array.isArray(axesRaw) || axesRaw.length === 0) return;
  const crestMat = new THREE.MeshLambertMaterial({
    name: 'AxeCrestMountClay',
    color: 0xffffff,
    vertexColors: true,
  });
  applyStylizedClayShading(crestMat, {
    ...CLAY_PRESET_HAZARD,
    wrap: 0.40,
    specStrength: 0.24,
    bevelSpec: 0.12,
    bottomBounceColor: ctx._biomeTheme?.hazardBed?.bounceColor ?? 0x74ce52,
    bottomBounceStrength: 0.12,
  });
  const trimKind = ctx._biomeTheme?.hazardBed?.trimKind;
  const isIron = trimKind === 'iron';
  const isIce = trimKind === 'ice';
  const isWhimsy = trimKind === 'whimsy';
  const crestGeo = _buildAxeCrestBracketGeometry(trimKind === 'basalt', isIron, isIce, isWhimsy);
  const smearGeo = new THREE.RingGeometry(0.74, 1.18, 22, 1, -Math.PI * 0.5 - 0.55, 0.55);
  _trackHazardDisposable(ctx, crestMat);
  _trackHazardDisposable(ctx, crestGeo);
  _trackHazardDisposable(ctx, smearGeo);

  const axeBracketPositions: THREE.Vector3[] = [];
  for (const aItem of axesRaw) {
    const pillarX = Number(aItem.pillar_x ?? 256);
    const ay = axeTrapY(aItem);
    const ax = pillarX + TILE_SIZE * 0.5;
    const mode = String(aItem.mode || 'PENDULUM').toUpperCase();

    const { node } = ctx._instantiateAsset('axe_trap', () => makeFallbackAxe());
    cloneMaterialsUnique(node);
    convertHierarchyToClay(
      node,
      CLAY_PRESET_HAZARD,
      (mat) => {
        const mn = String(mat.name || '').toLowerCase();
        if (mn.includes('shaft')) {
          if (isWhimsy) {
            (mat as THREE.MeshStandardMaterial).color?.setHex(0xf8ca4d);
            return { ...CLAY_PRESET_HAZARD, shadowTint: 0x5c3e16, rimColor: 0xfff6cc, specStrength: 0.44 };
          }
          if (isIce) {
            (mat as THREE.MeshStandardMaterial).color?.setHex(0x5a7898);
            return { ...CLAY_PRESET_HAZARD, shadowTint: 0x243b54, rimColor: 0xd0f2ff, specStrength: 0.36 };
          }
          if (isIron) {
            (mat as THREE.MeshStandardMaterial).color?.setHex(0x46526e);
            return { ...CLAY_PRESET_HAZARD, shadowTint: 0x1e2438, rimColor: 0xb4ccf8, specStrength: 0.34 };
          }
          (mat as THREE.MeshStandardMaterial).color?.setHex(0x825132);
          return { ...CLAY_PRESET_HAZARD, shadowTint: 0x3a1d0d, rimColor: 0xffd59e, specStrength: 0.26 };
        }
        if (mn.includes('rivet') || mn.includes('pivot')) {
          (mat as THREE.MeshStandardMaterial).color?.setHex(isWhimsy ? 0xff7ce2 : isIce ? 0x7aeaff : isIron ? 0xd43b40 : 0xd4a24a);
          return { ...CLAY_PRESET_HAZARD, specStrength: 0.48 };
        }
        return { ...CLAY_PRESET_HAZARD, specStrength: 0.48, bevelSpec: 0.18 };
      },
      true
    );
    node.traverse((obj: any) => {
      if (obj.isMesh && obj.material) _trackHazardDisposable(ctx, obj.material);
    });

    const pivotPos = to3D(ax, ay + 4, AXE_Z);
    node.position.copy(pivotPos);
    ctx.group.add(node);

    // Collect mounting crest positions for single batched InstancedMesh across all axes
    axeBracketPositions.push(pivotPos.clone());

    // Additive velocity-scaled crescent swing smear attached to blade pivot
    const smearMat = new THREE.MeshBasicMaterial({
      color: 0xffe8a8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    _trackHazardDisposable(ctx, smearMat);
    const smear = new THREE.Mesh(smearGeo, smearMat);
    smear.name = 'AxeSwingSmear';
    smear.position.set(0, 0, -0.02);
    smear.visible = false;
    smear.userData.excludeFromAO = true;
    node.add(smear);

    ctx._axeTraps.push({
      x: ax,
      y: ay,
      mode,
      angle: 0,
      prevAngle: 0,
      time: 0,
      active: true,
      node,
      smear,
      smearMat,
    });
  }

  if (axeBracketPositions.length > 0) {
    const bracketInst = new THREE.InstancedMesh(crestGeo, crestMat, axeBracketPositions.length);
    bracketInst.name = 'Inst_AxeMountingBrackets';
    bracketInst.castShadow = false;
    bracketInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < axeBracketPositions.length; i++) {
      dummy.position.copy(axeBracketPositions[i]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bracketInst.setMatrixAt(i, dummy.matrix);
    }
    bracketInst.instanceMatrix.needsUpdate = true;
    bracketInst.computeBoundingSphere();
    if (bracketInst.boundingSphere) bracketInst.boundingSphere.radius += 1.0;
    _trackHazardDisposable(ctx, bracketInst);
    ctx.group.add(bracketInst);
  }
}

export function updateAxeTraps(ctx, dt) {
  for (let i = 0; i < ctx._axeTraps.length; i++) {
    const a = ctx._axeTraps[i];
    if (!a.active) continue;
    a.prevAngle = a.angle;
    if (a.mode === 'PENDULUM') {
      a.time = (a.time + dt) % AXE_SWING_PERIOD;
      a.angle = AXE_SWING_AMPLITUDE * Math.sin(((Math.PI * 2) / AXE_SWING_PERIOD) * a.time);
      if ((a.prevAngle < 0 && a.angle >= 0) || (a.prevAngle > 0 && a.angle <= 0)) {
        const ax3 = a.x / TILE_SIZE;
        if (ctx._isNearCamera(ax3, 6.2)) {
          ctx.audio?.playAxeWhoosh(ctx._audioPan(ax3));
        }
      }
    } else {
      a.angle = (a.angle + AXE_SPIN_SPEED * dt) % 360;
      if (a.prevAngle > a.angle) {
        const ax3 = a.x / TILE_SIZE;
        if (ctx._isNearCamera(ax3, 6.2)) {
          ctx.audio?.playAxeWhoosh(ctx._audioPan(ax3));
        }
      }
    }
    a.node.rotation.z = -THREE.MathUtils.degToRad(a.angle);

    if (a.smear && a.smearMat) {
      let dAng = a.angle - a.prevAngle;
      if (dAng > 180) dAng -= 360;
      if (dAng < -180) dAng += 360;
      const angVel = dt > 1e-5 ? Math.abs(dAng) / dt : 0;
      const speedNorm = Math.min(1, angVel / 185);
      if (speedNorm > 0.14) {
        a.smear.visible = true;
        a.smear.scale.x = dAng >= 0 ? 1 : -1;
        a.smearMat.opacity = 0.44 * (speedNorm - 0.14) / 0.86;
      } else {
        a.smear.visible = false;
      }
    }
  }
}

export function spawnCircularSaws(ctx, sawsRaw) {
  if (!Array.isArray(sawsRaw) || sawsRaw.length === 0) return;
  const sawBedMat = new THREE.MeshLambertMaterial({
    name: 'SawTimberBedClay',
    color: 0xffffff,
    vertexColors: true,
  });
  const sawHaloGeo = new THREE.RingGeometry(0.24, 0.41, 24);
  applyStylizedClayShading(sawBedMat, {
    ...CLAY_PRESET_HAZARD,
    wrap: 0.40,
    specStrength: 0.20,
    bevelSpec: 0.08,
    bottomBounceColor: ctx._biomeTheme?.hazardBed?.bounceColor ?? 0x74ce52,
    bottomBounceStrength: 0.14,
  });
  _trackHazardDisposable(ctx, sawBedMat);
  _trackHazardDisposable(ctx, sawHaloGeo);

  const sawBedGeos: THREE.BufferGeometry[] = [];
  for (const sItem of sawsRaw) {
    const sx = Number(sItem.x ?? 0);
    const sy = circularSawY(sItem);
    const p0 = Number(sItem.patrol_x0 ?? sx);
    const p1 = Number(sItem.patrol_x1 ?? sx + 96);
    const inst = ctx._instantiateAsset('circular_saw', () => makeFallbackSaw());
    const node = inst.node;
    cloneMaterialsUnique(node);
    convertHierarchyToClay(node, { ...CLAY_PRESET_HAZARD, specStrength: 0.46 }, undefined, true);
    node.traverse((obj: any) => {
      if (obj.isMesh && obj.material) _trackHazardDisposable(ctx, obj.material);
    });

    const spinAct = findAction(inst.actions, 'spin');
    if (spinAct) {
      spinAct.setLoop(THREE.LoopRepeat, Infinity);
      spinAct.play();
    }

    const pos3 = to3D(sx + SAW_DISPLAY_W * 0.5, sy + SAW_DISPLAY_H * 0.5, SAW_Z);
    node.position.copy(pos3);
    ctx.group.add(node);

    // Warm timber-and-stone saw bed housing grounded on terrace top beneath saw patrol span
    const trackMinX = (Math.min(p0, p1) + SAW_DISPLAY_W * 0.5) / TILE_SIZE - 0.18;
    const trackMaxX = (Math.max(p0, p1) + SAW_DISPLAY_W * 0.5) / TILE_SIZE + 0.18;
    const trackSpanW = Math.max(0.46, trackMaxX - trackMinX);
    const trackMidX = (trackMinX + trackMaxX) * 0.5;
    const groundY = pos3.y - (SAW_DISPLAY_H * 0.5) / TILE_SIZE;
    const sawTrimKind = ctx._biomeTheme?.hazardBed?.trimKind;
    const bedGeo = _buildSawTimberBedGeometry(
      trackSpanW,
      sawTrimKind === 'basalt',
      sawTrimKind === 'iron',
      sawTrimKind === 'ice',
      sawTrimKind === 'whimsy',
    );
    bedGeo.translate(trackMidX, groundY, SAW_Z);
    sawBedGeos.push(bedGeo);

    // Additive radial speed-blur halo
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffd078,
      transparent: true,
      opacity: 0.30,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    _trackHazardDisposable(ctx, haloMat);
    const blurHalo = new THREE.Mesh(sawHaloGeo, haloMat);
    blurHalo.name = 'SawSpeedBlurHalo';
    blurHalo.position.set(0, 0, -0.025);
    blurHalo.userData.excludeFromAO = true;
    node.add(blurHalo);

    ctx._circularSaws.push({
      uid: sItem.uid,
      trackId: sItem.trackId,
      trackOffset: sItem.trackOffset,
      initX: sx,
      initY: sy,
      initDir: Math.floor(Number(sItem.direction ?? 1)) || 1,
      x: sx,
      y: sy,
      w: SAW_DISPLAY_W,
      h: SAW_DISPLAY_H,
      patrolX0: p0,
      patrolX1: p1,
      direction: Math.floor(Number(sItem.direction ?? 1)) || 1,
      spinAngle: 0,
      sparkTimer: (ctx._circularSaws.length % 3) * 0.03,
      active: true,
      prevPos3: pos3.clone(),
      currPos3: pos3.clone(),
      node,
      blurHalo,
      haloMat,
      hasSpinClip: Boolean(spinAct),
    });
  }

  if (sawBedGeos.length > 0) {
    const mergedBedGeo =
      sawBedGeos.length === 1 ? sawBedGeos[0] : _mergeStaticTrimParts(sawBedGeos);
    if (sawBedGeos.length > 1) {
      for (const g of sawBedGeos) g.dispose();
    }
    if (mergedBedGeo) {
      _trackHazardDisposable(ctx, mergedBedGeo);
      const sawBedsMesh = new THREE.Mesh(mergedBedGeo, sawBedMat);
      sawBedsMesh.name = 'SawTrackSlots_Merged';
      sawBedsMesh.castShadow = false;
      sawBedsMesh.receiveShadow = true;
      ctx.group.add(sawBedsMesh);
    }
  }
}

export function updateCircularSaws(ctx, dt) {
  let bestIntensity = 0;
  let bestPan = 0;
  for (let i = 0; i < ctx._circularSaws.length; i++) {
    const s = ctx._circularSaws[i];
    if (!s.active) continue;
    s.prevPos3.copy(s.currPos3);
    s.spinAngle = (s.spinAngle + SAW_SPIN_DEG_PER_SEC * dt) % 360;
    const tp = s.trackId ? resolveTrackPositionPx(ctx, s.trackId, s.trackOffset ?? 0) : null;
    if (tp) {
      s.x = tp.x - SAW_DISPLAY_W * 0.5;
      s.y = tp.y - SAW_DISPLAY_H * 0.5;
      if (tp.dropped && s.y > GAME_H + 128) {
        s.active = false;
        s.node.visible = false;
        continue;
      }
    } else {
      s.x += SAW_PATROL_SPEED * s.direction * dt;
      if (s.x >= s.patrolX1) {
        s.x = s.patrolX1;
        s.direction = -1;
      } else if (s.x <= s.patrolX0) {
        s.x = s.patrolX0;
        s.direction = 1;
      }
    }
    to3DInto(s.x + SAW_DISPLAY_W * 0.5, s.y + SAW_DISPLAY_H * 0.5, SAW_Z, s.currPos3);
    s.node.position.copy(s.currPos3);
    if (!s.hasSpinClip) {
      s.node.rotation.z = -THREE.MathUtils.degToRad(s.spinAngle);
    }
    if (s.haloMat) {
      s.haloMat.opacity = 0.26 + 0.08 * Math.sin((ctx._time || 0) * 26 + i);
    }
    s.sparkTimer = (s.sparkTimer ?? 0.09) - dt;
    if (s.sparkTimer <= 0) {
      s.sparkTimer = 0.095;
      if (isNearVisual(ctx, s.currPos3.x, 12.0)) {
        const sx3 = s.currPos3.x - s.direction * 0.14;
        const sy3 = s.currPos3.y - 0.10;
        ctx.particles?.emitSparkle?.(sx3, sy3, SAW_Z + 0.05, 2, 0xffaa38);
        ctx.particles?.emitGlint?.(sx3, sy3, SAW_Z + 0.06, 0xffde70, 0.14);
      }
    }
    const dist = Math.abs(s.currPos3.x - ctx._camFocusX);
    if (dist < 6.4) {
      const intensity = Math.pow(1 - dist / 6.4, 1.5);
      if (intensity > bestIntensity) {
        bestIntensity = intensity;
        bestPan = ctx._audioPan(s.currPos3.x);
      }
    }
  }
  ctx.audio?.setSawProximity?.(bestIntensity, bestPan);
}

function _styleFlameNode(node, isFire) {
  node.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const nm = String(obj.name || '').toLowerCase();
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      const mn = String(m.name || '').toLowerCase();
      const isCore = nm.includes('core') || nm.includes('inner') || mn.includes('core') || mn.includes('inner');
      if (isFire) {
        m.color.setHex(isCore ? 0xfff8dc : 0xff5a12);
        if (m.emissive) {
          m.emissive.setHex(isCore ? 0xffe488 : 0xff7016);
          m.emissiveIntensity = isCore ? 2.35 : 1.45;
        }
      } else {
        m.color.setHex(isCore ? 0xeaffff : 0x0ea4f0);
        if (m.emissive) {
          m.emissive.setHex(isCore ? 0x9cf4ff : 0x1ac8ff);
          m.emissiveIntensity = isCore ? 2.25 : 1.35;
        }
      }
      if (!isCore) {
        m.transparent = true;
        m.opacity = 0.56;
        m.depthWrite = false;
        m.blending = THREE.NormalBlending;
        obj.userData.excludeFromAO = true;
      } else {
        m.transparent = false;
        m.opacity = 1.0;
        m.depthWrite = true;
      }
      m.roughness = isCore ? 0.12 : 0.22;
    }
  });
}

export function spawnFlames(ctx, flamesRaw, isFire) {
  if (flamesRaw.length > 0 && !ctx._flameCoronaTex) {
    ctx._flameCoronaTex = _createFlameCoronaTexture();
    _trackHazardDisposable(ctx, ctx._flameCoronaTex);
  }
  for (let i = 0; i < flamesRaw.length; i++) {
    const fItem = flamesRaw[i];
    const gapX = Number(fItem.x ?? 0);
    const fx = gapX + (FLOOR_GAP_W - FLAME_DISPLAY_W) * 0.5;
    const startY = FLOOR_Y + TILE_SIZE;

    const inst = ctx._instantiateAsset('flame', () => makeFallbackFlame());
    const node = inst.node;
    cloneMaterialsUnique(node);
    _styleFlameNode(node, isFire);

    // Additive glowing corona sprite around white-hot FlameInnerCore (ZERO PointLight!)
    const coronaMat = new THREE.SpriteMaterial({
      map: ctx._flameCoronaTex,
      color: isFire ? 0xffae3a : 0x4ae8ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    _trackHazardDisposable(ctx, coronaMat);
    const coronaSprite = new THREE.Sprite(coronaMat);
    coronaSprite.name = 'FlameCoronaGlint';
    coronaSprite.position.set(0, 0, 0.04);
    coronaSprite.scale.set(0.95, 1.15, 1.0);
    coronaSprite.userData.excludeFromAO = true;
    node.add(coronaSprite);

    const flickerAct = findAction(inst.actions, 'flicker') || Object.values(inst.actions)[0];
    if (flickerAct) {
      flickerAct.setLoop(THREE.LoopRepeat, Infinity);
      flickerAct.play();
    }

    const pos3 = to3D(fx + FLAME_DISPLAY_W * 0.5, startY + FLAME_DISPLAY_H * 0.5, WATER_ACTOR_Z);
    node.position.copy(pos3);
    node.visible = false;
    ctx.group.add(node);

    ctx._flames.push({
      gapX,
      startY,
      initTimer: i * 0.5,
      x: fx,
      y: startY,
      vy: 0,
      angle: 0,
      state: 0,
      timer: i * 0.5,
      telegraphTick: 0,
      isFire,
      active: true,
      prevPos3: pos3.clone(),
      currPos3: pos3.clone(),
      node,
      coronaSprite,
      coronaMat,
      hasFlickerClip: Boolean(flickerAct),
    });
  }
}

export function updateFlames(ctx, dt) {
  for (let i = 0; i < ctx._flames.length; i++) {
    const f = ctx._flames[i];
    if (!f.active) continue;
    f.prevPos3.copy(f.currPos3);

    if (f.state === 0) {
      f.timer -= dt;
      // 0.45s glowing cyan/ember vortex warning on the gap surface before eruption!
      if (f.timer <= 0.45 && f.timer > 0) {
        f.telegraphTick -= dt;
        if (f.telegraphTick <= 0) {
          f.telegraphTick = 0.14;
          const surfPos = to3DInto(f.x + FLAME_DISPLAY_W * 0.5, GAME_H - WATER_ART_H, WATER_ACTOR_Z, _tmpPos3);
          if (isNearVisual(ctx, surfPos.x, 12.0)) {
            ctx.particles?.emitFlameVortex?.(surfPos.x, surfPos.y, surfPos.z, f.isFire);
          }
        }
      }
      if (f.timer <= 0) {
        f.state = 1;
        f.y = f.startY;
        f.vy = FLAME_LAUNCH_VY;
        // Rising flame: 180° puts round fireball head UP and wispy flame tips trailing DOWN!
        f.angle = 180;
        f.timer = 0;
        f.telegraphTick = 0;
        const fx3 = (f.x + FLAME_DISPLAY_W * 0.5) / TILE_SIZE;
        if (ctx._isNearCamera(fx3, 6.2)) {
          ctx.audio?.playFlameErupt(ctx._audioPan(fx3));
        }
      }
    } else if (f.state === 1) {
      f.vy += FLAME_RISE_DECEL * dt;
      f.y += f.vy * dt;
      f.angle = 180;

      // Solid platform ceiling deflection via PhysicsWorld raycast (never phases through float platforms!)
      let hitCeiling = false;
      if (ctx.physics && f.vy < 0) {
        const fx3 = (f.x + FLAME_DISPLAY_W * 0.5) / TILE_SIZE;
        const fy3 = (GAME_H - (f.y + FLAME_DISPLAY_H * 0.5)) / TILE_SIZE;
        const ray = ctx.physics.raycastSolid(fx3, fy3, WATER_ACTOR_Z, 0, 1, 0, 0.52, LAYER_PLATFORM_SOLID);
        if (ray.hit) {
          const capY = GAME_H - (ray.y - 0.36) * TILE_SIZE - FLAME_DISPLAY_H * 0.5;
          f.y = Math.max(f.y, capY);
          hitCeiling = true;
          ctx.particles?.emitFlameSpark?.(ray.x, ray.y - 0.06, WATER_ACTOR_Z, f.isFire);
          ctx.particles?.emitGlint?.(ray.x, ray.y - 0.06, WATER_ACTOR_Z, f.isFire ? 0xffae34 : 0x5aefff, 0.24);
        }
      }

      if (hitCeiling || f.y <= FLAME_APEX_Y || f.vy >= 0) {
        f.y = Math.max(f.y, FLAME_APEX_Y);
        f.vy = 0;
        f.state = 2;
        f.timer = 0;
      }
    } else if (f.state === 2) {
      f.timer += dt;
      // Smooth 180° -> 0° apex flip so head rotates downward before plunging!
      f.angle = 180 * (1 - Math.min(1, f.timer / FLAME_FLIP_DURATION));
      if (f.timer >= FLAME_FLIP_DURATION) {
        f.angle = 0;
        f.vy = 0;
        f.state = 3;
      }
    } else {
      f.vy += GRAVITY * dt;
      f.y += f.vy * dt;
      f.angle = 0;
      if (f.y >= f.startY) {
        f.y = f.startY;
        f.vy = 0;
        f.angle = 180;
        f.state = 0;
        f.timer = FLAME_WAIT_DURATION;
      }
    }

    const visible = f.state !== 0 && (!ctx._cullingEnabled || Math.abs((f.x + FLAME_DISPLAY_W * 0.5) / TILE_SIZE - ctx._camFocusX) <= Math.max(18.0, (ctx._cullHalfWidth ?? 14.0) + 4.0));
    f.node.visible = visible;
    if (visible) {
      to3DInto(f.x + FLAME_DISPLAY_W * 0.5, f.y + FLAME_DISPLAY_H * 0.5, WATER_ACTOR_Z, f.currPos3);
      f.node.position.copy(f.currPos3);
      f.node.rotation.z = -THREE.MathUtils.degToRad(f.angle);
      if (!f.hasFlickerClip) {
        const flick = 1 + Math.sin(ctx._time * 28 + f.gapX) * 0.08;
        const inv = 1 / Math.sqrt(flick);
        f.node.scale.set(inv, flick, inv);
      }
      if (f.coronaSprite) {
        const pulse = 0.88 + Math.sin((ctx._time || 0) * 18 + f.gapX) * 0.16;
        f.coronaSprite.scale.set(0.95 * pulse, 1.15 * pulse, 1.0);
        if (f.coronaMat) f.coronaMat.opacity = 0.62 + 0.16 * Math.sin((ctx._time || 0) * 24 + f.gapX);
      }
      f.sparkTimer = (f.sparkTimer ?? 0.025) - dt;
      if (f.sparkTimer <= 0) {
        f.sparkTimer = 0.038;
        ctx.particles?.emitFlameSpark?.(f.currPos3.x, f.currPos3.y, f.currPos3.z, f.isFire);
        ctx.particles?.emitFlameSpark?.(
          f.currPos3.x + ((Math.sin((ctx._time || 0) * 31) > 0 ? 1 : -1) * 0.06),
          f.currPos3.y - 0.05,
          f.currPos3.z,
          f.isFire
        );
      }
    }
  }
}

export function resetHazardsInPlace(ctx) {
  for (const sb of ctx._spikeBlocks) {
    const rail = ctx._rails[sb.railIndex];
    sb.t = sb.initT;
    sb.direction = 1;
    sb.waiting = sb.initWaiting;
    sb.detached = false;
    sb.fallVx = 0;
    sb.fallVy = 0;
    sb.active = true;
    sb.node.visible = true;
    const cpos = sb.trackId
      ? resolveTrackPositionPx(ctx, sb.trackId, sb.trackOffset ?? 0)
      : rail
        ? railWorldPos(rail, sb.t)
        : null;
    if (cpos) {
      sb.x = cpos.x - SPIKE_DISPLAY_W * 0.5;
      sb.y = cpos.y - SPIKE_DISPLAY_H * 0.5;
      const pos3 = to3D(cpos.x, cpos.y, HAZARD_Z);
      sb.prevPos3.copy(pos3);
      sb.currPos3.copy(pos3);
      sb.node.position.copy(pos3);
    }
  }
  for (const s of ctx._circularSaws) {
    s.x = s.initX;
    if (s.initY !== undefined) s.y = s.initY;
    s.direction = s.initDir;
    s.active = true;
    s.node.visible = true;
    const pos3 = to3D(s.x + SAW_DISPLAY_W * 0.5, s.y + SAW_DISPLAY_H * 0.5, SAW_Z);
    s.prevPos3.copy(pos3);
    s.currPos3.copy(pos3);
    s.node.position.copy(pos3);
  }
  for (const sr of ctx._spikeRows || []) {
    if (sr.initX !== undefined) sr.x = sr.initX;
    if (sr.initY !== undefined) sr.y = sr.initY;
    if (sr.initPos3) sr.node.position.copy(sr.initPos3);
  }
  for (const a of ctx._axeTraps || []) {
    a.angle = 0;
    a.prevAngle = 0;
    a.time = 0;
    a.node.rotation.z = 0;
    if (a.smear) a.smear.visible = false;
  }
  for (const f of ctx._flames) {
    f.y = f.startY;
    f.vy = 0;
    f.angle = 0;
    f.state = 0;
    f.timer = f.initTimer;
    f.node.visible = false;
  }
}

const _tmpHazBox = { x: 0, y: 0, w: 0, h: 0 };

export function testHazardDamage(ctx, phit) {
  for (let i = 0; i < ctx._axeTraps.length; i++) {
    const a = ctx._axeTraps[i];
    if (!a.active) continue;
    const arm = (AXE_DISPLAY_H - 4) * 0.7;
    const rad = THREE.MathUtils.degToRad(a.angle);
    const bladeCx = a.x - arm * Math.sin(rad);
    const bladeCy = a.y + 4 + arm * Math.cos(rad);
    _tmpHazBox.x = bladeCx - 14;
    _tmpHazBox.y = bladeCy - 14;
    _tmpHazBox.w = 28;
    _tmpHazBox.h = 28;
    if (rectsIntersect(phit, _tmpHazBox)) {
      ctx.callbacks.onPlayerDamaged?.(bladeCx, bladeCy, 'axe');
      return true;
    }
  }

  for (let i = 0; i < ctx._circularSaws.length; i++) {
    const s = ctx._circularSaws[i];
    if (!s.active) continue;
    _tmpHazBox.x = s.x + 4;
    _tmpHazBox.y = s.y + 4;
    _tmpHazBox.w = SAW_DISPLAY_W - 8;
    _tmpHazBox.h = SAW_DISPLAY_H - 8;
    if (rectsIntersect(phit, _tmpHazBox)) {
      ctx.callbacks.onPlayerDamaged?.(_tmpHazBox.x + _tmpHazBox.w * 0.5, _tmpHazBox.y + _tmpHazBox.h * 0.5, 'saw');
      return true;
    }
  }

  for (let i = 0; i < ctx._spikeBlocks.length; i++) {
    const sb = ctx._spikeBlocks[i];
    if (!sb.active) continue;
    _tmpHazBox.x = sb.x;
    _tmpHazBox.y = sb.y;
    _tmpHazBox.w = sb.w;
    _tmpHazBox.h = sb.h;
    if (rectsIntersect(phit, _tmpHazBox)) {
      ctx.callbacks.onPlayerDamaged?.(_tmpHazBox.x + _tmpHazBox.w * 0.5, _tmpHazBox.y + _tmpHazBox.h * 0.5, 'spike_block');
      return true;
    }
  }

  for (let i = 0; i < ctx._spikeRows.length; i++) {
    const sr = ctx._spikeRows[i];
    if (!sr.active) continue;
    for (let t = 0; t < sr.count; t++) {
      _tmpHazBox.x = sr.x + t * SPIKE_TILE_W;
      _tmpHazBox.y = sr.y;
      _tmpHazBox.w = SPIKE_TILE_W;
      _tmpHazBox.h = SPIKE_TILE_H;
      if (rectsIntersect(phit, _tmpHazBox)) {
        ctx.callbacks.onPlayerDamaged?.(_tmpHazBox.x + _tmpHazBox.w * 0.5, _tmpHazBox.y + _tmpHazBox.h * 0.5, 'spike');
        return true;
      }
    }
  }

  for (let i = 0; i < ctx._spikePlatforms.length; i++) {
    const sp = ctx._spikePlatforms[i];
    if (!sp.active) continue;
    _tmpHazBox.x = sp.x;
    _tmpHazBox.y = sp.y - 2;
    _tmpHazBox.w = sp.w;
    _tmpHazBox.h = SPIKE_PLAT_SRC_H + 2;
    if (rectsIntersect(phit, _tmpHazBox)) {
      ctx.callbacks.onPlayerDamaged?.(_tmpHazBox.x + _tmpHazBox.w * 0.5, _tmpHazBox.y + _tmpHazBox.h * 0.5, 'spike_platform');
      return true;
    }
  }

  for (let i = 0; i < ctx._flames.length; i++) {
    const f = ctx._flames[i];
    if (!f.active || f.state === 0) continue;
    _tmpHazBox.x = f.x + 17;
    _tmpHazBox.y = f.y + 17;
    _tmpHazBox.w = 14;
    _tmpHazBox.h = 15;
    if (rectsIntersect(phit, _tmpHazBox)) {
      ctx.callbacks.onPlayerDamaged?.(_tmpHazBox.x + _tmpHazBox.w * 0.5, _tmpHazBox.y + _tmpHazBox.h * 0.5, 'flame');
      return true;
    }
  }

  return false;
}

export function interpolateHazards(ctx, alpha) {
  for (let i = 0; i < ctx._spikeBlocks.length; i++) {
    const sb = ctx._spikeBlocks[i];
    if (sb.active && sb.prevPos3 && sb.currPos3) sb.node.position.lerpVectors(sb.prevPos3, sb.currPos3, alpha);
  }
  for (let i = 0; i < ctx._circularSaws.length; i++) {
    const s = ctx._circularSaws[i];
    if (s.active && s.prevPos3 && s.currPos3) s.node.position.lerpVectors(s.prevPos3, s.currPos3, alpha);
  }
  for (let i = 0; i < ctx._flames.length; i++) {
    const f = ctx._flames[i];
    if (f.active && f.state !== 0 && f.prevPos3 && f.currPos3) {
      f.node.position.lerpVectors(f.prevPos3, f.currPos3, alpha);
    }
  }
}

export function makeFallbackSpike() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.32, 10),
    new THREE.MeshStandardMaterial({ color: 0xc8d6e4, metalness: 0.84, roughness: 0.25 })
  );
  m.position.y = 0.16;
  g.add(m);
  return g;
}

export function makeFallbackSpikeBlock() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.48, 0.48),
    new THREE.MeshStandardMaterial({ color: 0x566270, metalness: 0.72, roughness: 0.32 })
  );
  g.add(m);
  return g;
}

export function makeFallbackAxe() {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.045, 1.15, 8),
    new THREE.MeshStandardMaterial({ color: 0x454e59, metalness: 0.7, roughness: 0.35 })
  );
  shaft.position.y = -0.57;
  g.add(shaft);
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.34, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xcad6e2, metalness: 0.85, roughness: 0.22 })
  );
  blade.position.y = -1.06;
  g.add(blade);
  return g;
}

export function makeFallbackSaw() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.35, 0.08, 16),
    new THREE.MeshStandardMaterial({ color: 0xc2d0de, metalness: 0.86, roughness: 0.22 })
  );
  m.rotation.x = Math.PI / 2;
  g.add(m);
  return g;
}

export function makeFallbackFlame() {
  const g = new THREE.Group();
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 12, 10),
    new THREE.MeshStandardMaterial({
      color: 0x099ee8,
      emissive: 0x12c2ff,
      emissiveIntensity: 1.2,
      roughness: 0.2,
    })
  );
  m.scale.set(0.85, 1.4, 0.85);
  g.add(m);
  return g;
}
