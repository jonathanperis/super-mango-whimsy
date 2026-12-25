/**
 * Procedural Sculpted-Clay Biome Kit: World 3 — Magma Basalt Depths
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` / built-in `MeshBasicMaterial` with baked vertex AO +
 * seamless 512x512 basalt PBR WebP textures (`basalt_cap_*`, `basalt_cliff_*`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial } from '../dioramaScene';
import {
  createBiomeClayMaterial,
  hashU,
  mergeSafe as mergeSafeBase,
  paintSolidColor as paintSolidColorBase,
  paintVertexGradient as paintVertexGradientBase,
} from './clayKitUtils';

export interface MagmaTextureSet {
  basaltCapAlbedo?: THREE.Texture | null;
  basaltCapNormal?: THREE.Texture | null;
  basaltCliffAlbedo?: THREE.Texture | null;
  basaltCliffNormal?: THREE.Texture | null;
}

export interface MagmaBatcherLike {
  add: (
    key: string,
    matrix: THREE.Matrix4,
    opts?: { color?: THREE.Color | null; castShadow?: boolean; receiveShadow?: boolean },
  ) => void;
}

export interface MagmaProtoPair {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  flatNormals = false,
): THREE.BufferGeometry {
  return paintVertexGradientBase(src, cBottom, cTop, {
    flatNormals,
    gamma: 0.78,
    aoMin: 0.78,
    aoSpan: 0.26,
    uvScale: 0.42,
  });
}

function paintSolidColor(src: THREE.BufferGeometry, hex: number, flatNormals = false): THREE.BufferGeometry {
  return paintSolidColorBase(src, hex, flatNormals, 0.45);
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeSafeBase(parts, 'magmaBasalt');
}

function makeBasaltClayMat(
  textures: MagmaTextureSet,
  _windUniform: { value: number },
  useCap = false,
  rimColor = '#FFB36B',
  useNormal = true,
  bottomBounceStrength = 0.14,
): THREE.ShaderMaterial {
  return createBiomeClayMaterial({
    mode: 'mountain',
    map: (useCap ? textures.basaltCapAlbedo : textures.basaltCliffAlbedo) || null,
    normalMap: useNormal ? (useCap ? textures.basaltCapNormal : textures.basaltCliffNormal) || null : null,
    normalScale: useNormal ? 0.72 : 0,
    wrap: 0.46,
    shadowTint: '#5E2E28',
    shadowTintStrength: 0.24,
    rimColor,
    rimStrength: 0.34,
    bottomBounceColor: '#FF6B14',
    bottomBounceStrength,
    envFill: 0.28,
  });
}

/**
 * 1. Sculpted Smoking Caldera Volcano Peak (far skyline anchor matching Concept Sheet 2).
 */
export function buildVolcanicCalderaPeakProto(
  _textures: MagmaTextureSet,
  _windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const coneGeo = new THREE.CylinderGeometry(1.08, 4.9, 5.2, 22, 12, false);
  const pos = coneGeo.attributes.position as THREE.BufferAttribute;
  const col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
  const cBase = new THREE.Color('#3D3842');
  const cMid = new THREE.Color('#5A4644');
  const cRim = new THREE.Color('#8E4A30');
  const cMagma = new THREE.Color('#FF781C');
  const cGold = new THREE.Color('#FFD24D');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i) + 2.6;
    let z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / 5.2));
    const ang = Math.atan2(z, x);
    // Concave sweeping volcano profile + sculpted vertical basalt ridges
    const flare = Math.pow(1 - t, 1.55) * 1.38;
    const ridge = 1 + 0.08 * Math.sin(ang * 7.0 + t * 1.4) + 0.05 * Math.cos(ang * 13.0 - t * 2.1);
    const rimJagged = t > 0.92 ? 0.22 * Math.sin(ang * 5.0 + 0.4) : 0;
    const scaleR = (0.82 + 0.26 * flare) * ridge;
    x *= scaleR;
    z *= scaleR;
    y += rimJagged;
    pos.setXYZ(i, x, y, z);

    // Paint basalt flank -> terracotta rim + 3 glowing lava fissures flowing straight down the cone!
    tmp.copy(cBase).lerp(cMid, Math.pow(t, 0.72));
    if (t > 0.72) {
      tmp.lerp(cRim, ((t - 0.72) / 0.28) * 0.75);
    }
    const stream =
      Math.max(0, Math.sin(ang * 3.0 + Math.sin(t * 4.5) * 0.38)) ** 8 +
      Math.max(0, Math.sin(ang * 5.0 - 1.2 + Math.cos(t * 5.2) * 0.32)) ** 12;
    if (stream > 0.06 && t > 0.08 && t < 0.98) {
      const hot = Math.min(1, stream * 1.48);
      tmp.lerp(cMagma, hot * 0.96);
      tmp.lerp(cGold, hot * hot * 0.68);
    }
    // Bright glow along very top crater rim
    if (t > 0.92) {
      tmp.lerp(cMagma, 0.94);
    }
    col.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  coneGeo.setAttribute('color', col);
  coneGeo.computeVertexNormals();
  parts.push(coneGeo.toNonIndexed());
  coneGeo.dispose();

  // Glowing molten crater core cap inside the caldera lip
  const crater = new THREE.SphereGeometry(1.06, 14, 8);
  crater.scale(1.0, 0.28, 1.0);
  crater.translate(0, 5.18, 0);
  parts.push(paintSolidColor(crater, 0xffb832));
  crater.dispose();

  // Billowing multi-puff caldera ash plume lit fiery crimson-amber underneath rising into cool charcoal-violet crests!
  const plumeStops: Array<[number, number, number, number, number, number]> = [
    [0.08, 5.68, 0.0, 0.92, 0xff9a28, 0x5c4248],
    [0.48, 6.38, -0.14, 1.18, 0xff7618, 0x50404c],
    [1.12, 7.12, -0.22, 1.42, 0xe85a1c, 0x4b3f4e],
    [2.02, 7.76, -0.32, 1.62, 0xc24822, 0x483f50],
    [3.12, 8.18, -0.44, 1.72, 0x94402b, 0x474152],
    [4.18, 8.40, -0.52, 1.44, 0x76423c, 0x524c5c],
    [-0.48, 6.08, 0.22, 0.78, 0xffa438, 0x644850],
    [1.56, 7.46, 0.48, 1.08, 0xf26c22, 0x544452],
    [2.64, 7.98, 0.42, 1.24, 0xb84c28, 0x4a4252],
  ];
  for (let i = 0; i < plumeStops.length; i++) {
    const [px, py, pz, r, botHex, topHex] = plumeStops[i];
    const p = new THREE.SphereGeometry(r, 12, 8);
    const pp = p.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pp.count; k++) {
      const vx = pp.getX(k);
      const vy = pp.getY(k);
      const vz = pp.getZ(k);
      const puff = 1 + 0.1 * Math.sin(vx * 3.1 + i * 1.9) * Math.cos(vz * 3.3 - i * 1.3);
      pp.setXYZ(k, vx * puff * 1.08, vy * puff * 0.88, vz * puff * 0.92);
    }
    p.translate(px, py, pz);
    parts.push(paintVertexGradient(p, botHex, topHex));
    p.dispose();
  }

  const geometry = mergeSafe(parts);
  // Use vertex-colored clay shader (no stone texture on plume puffs — reads crisp & warm!)
  const material = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    normalMap: null,
    normalScale: 0,
    wrap: 0.56,
    shadowTint: '#6B3424',
    shadowTintStrength: 0.24,
    rimColor: '#FFD088',
    rimStrength: 0.44,
    bottomBounceColor: '#FF7B1C',
    bottomBounceStrength: 0.24,
    envFill: 0.28,
  });
  return { geometry, material };
}

/**
 * 2. Jagged Midground Volcanic Basalt Ridge (replaces World 1 smooth dome hills).
 */
export function buildVolcanicBasaltRidgeProto(
  textures: MagmaTextureSet,
  windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const specs: Array<[number, number, number, number, number, number]> = [
    [-2.4, 2.2, -0.3, 2.3, 2.6, 1.8],
    [0.0, 3.0, 0.0, 2.8, 3.5, 2.1],
    [2.5, 2.1, 0.2, 2.2, 2.4, 1.7],
  ];
  for (let i = 0; i < specs.length; i++) {
    const [cx, cy, cz, rx, ry, rz] = specs[i];
    const g = new THREE.SphereGeometry(1.0, 14, 10);
    const gp = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < gp.count; k++) {
      let x = gp.getX(k);
      let y = gp.getY(k);
      let z = gp.getZ(k);
      // Taper upward into chiseled volcanic crag peaks while keeping flat stable base
      const topPinch = y > 0 ? 1 - y * 0.42 : 1.0 + Math.abs(y) * 0.14;
      const n = 1 + 0.12 * Math.sin(x * 4.1 + i * 2.1) * Math.cos(z * 3.7 + i);
      x *= rx * topPinch * n;
      y = (y + 0.65) * ry * 0.78;
      z *= rz * topPinch * n;
      gp.setXYZ(k, x + cx, y + (cy - ry * 0.65), z + cz);
    }
    parts.push(paintVertexGradient(g, 0x5e281e, 0xa66a48));
    g.dispose();
  }
  return {
    geometry: mergeSafe(parts),
    material: makeBasaltClayMat(textures, windUniform, false, '#FFC06A', false, 0.28),
  };
}

/**
 * 3. Vivid Amethyst-Violet Obsidian Crystal Cluster (iconic chromatic pop from Concept Sheet 2!).
 */
export function buildObsidianCrystalProto(_windUniform: { value: number }): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Dark scorched basalt socket collar grounded flat at y=0 + glowing magma rim fissure
  const base = new THREE.DodecahedronGeometry(0.52, 0);
  base.scale(1.28, 0.36, 1.06);
  base.translate(0, 0.06, 0);
  parts.push(paintVertexGradient(base, 0x2c2832, 0x524658, true));
  base.dispose();
  const crackGlow = new THREE.TorusGeometry(0.46, 0.036, 6, 14);
  crackGlow.rotateX(Math.PI * 0.5);
  crackGlow.scale(1.22, 1.0, 1.0);
  crackGlow.translate(0, 0.08, 0);
  parts.push(paintSolidColor(crackGlow, 0xff8a24));
  crackGlow.dispose();

  const shards: Array<[number, number, number, number, number, number, number]> = [
    [0.0, 0.56, 0.0, 0.17, 1.08, 0.05, 0.04],
    [-0.24, 0.40, 0.08, 0.13, 0.78, -0.34, 0.18],
    [0.24, 0.36, -0.05, 0.12, 0.72, 0.38, -0.14],
    [-0.10, 0.30, -0.16, 0.10, 0.58, -0.18, -0.30],
    [0.14, 0.28, 0.18, 0.095, 0.52, 0.22, 0.32],
    [0.02, 0.26, -0.22, 0.085, 0.46, 0.08, -0.38],
  ];
  for (let i = 0; i < shards.length; i++) {
    const [sx, sy, sz, rad, h, rotZ, rotX] = shards[i];
    // Hexagonal crystal prism body + crisp pointed pyramid cap
    const body = new THREE.CylinderGeometry(rad * 0.72, rad, h * 0.72, 6, 1);
    const tip = new THREE.ConeGeometry(rad * 0.72, h * 0.38, 6, 1);
    tip.translate(0, h * 0.55, 0);
    const bodyNI = body.toNonIndexed();
    const tipNI = tip.toNonIndexed();
    const shard = mergeGeometries([bodyNI, tipNI], false)!;
    bodyNI.dispose();
    tipNI.dispose();
    body.dispose();
    tip.dispose();
    shard.rotateZ(rotZ);
    shard.rotateX(rotX);
    shard.translate(sx, sy - h * 0.14, sz);
    parts.push(paintVertexGradient(shard, 0x541e94, 0xf2b8ff, true));
    shard.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    emissive: '#6E22B8',
    emissiveIntensity: 0.24,
    wrap: 0.58,
    shadowTint: '#3A1468',
    shadowTintStrength: 0.22,
    rimColor: '#F5CEFF',
    rimStrength: 0.78,
    envFill: 0.34,
    clearcoat: 0.92,
    refraction: 0.82,
    refractionTint: '#D882FF',
  });
  return { geometry, material };
}

/**
 * 4. Mini Smoking Lava Vent Chimney Cone (midground storytelling landmark).
 */
export function buildLavaVentChimneyProto(
  textures: MagmaTextureSet,
  windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const cone = new THREE.CylinderGeometry(0.46, 1.38, 2.35, 14, 6);
  const cp = cone.attributes.position as THREE.BufferAttribute;
  const col = new THREE.BufferAttribute(new Float32Array(cp.count * 3), 3);
  const cLo = new THREE.Color('#423C46');
  const cHi = new THREE.Color('#8E4C32');
  const cGlow = new THREE.Color('#FF8C24');
  const tmp = new THREE.Color();
  for (let i = 0; i < cp.count; i++) {
    let x = cp.getX(i);
    const y = cp.getY(i) + 1.175;
    let z = cp.getZ(i);
    const t = Math.max(0, Math.min(1, y / 2.35));
    const ang = Math.atan2(z, x);
    const rMod = (1 + 0.11 * Math.sin(ang * 5.0 + t * 2.2)) * (0.9 + 0.18 * (1 - t));
    x *= rMod;
    z *= rMod;
    cp.setXYZ(i, x, y, z);
    tmp.copy(cLo).lerp(cHi, t * 0.85);
    const drip = Math.max(0, Math.sin(ang * 3.0 + t * 1.4)) ** 8;
    if (drip > 0.2 && t > 0.25) tmp.lerp(cGlow, Math.min(1, drip));
    if (t > 0.9) tmp.lerp(cGlow, 0.85);
    col.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  cone.setAttribute('color', col);
  cone.computeVertexNormals();
  parts.push(cone.toNonIndexed());
  cone.dispose();

  const pool = new THREE.SphereGeometry(0.42, 10, 6);
  pool.scale(1.0, 0.25, 1.0);
  pool.translate(0, 2.34, 0);
  parts.push(paintSolidColor(pool, 0xffbe38));
  pool.dispose();

  // Soft rising wispy steam puffs
  const wisps: Array<[number, number, number, number]> = [
    [0.05, 2.95, 0, 0.36],
    [0.24, 3.65, -0.05, 0.48],
    [0.48, 4.45, -0.08, 0.56],
  ];
  for (const [wx, wy, wz, wr] of wisps) {
    const w = new THREE.SphereGeometry(wr, 9, 7);
    w.translate(wx, wy, wz);
    parts.push(paintVertexGradient(w, 0x9b867a, 0xd8c2b4));
    w.dispose();
  }
  return {
    geometry: mergeSafe(parts),
    material: makeBasaltClayMat(textures, windUniform, false, '#FFC06A'),
  };
}

/**
 * 5. Gnarled Hollow Charred Tree Stump with flared roots.
 */
export function buildCharredStumpProto(
  textures: MagmaTextureSet,
  windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.32, 0.52, 0.96, 12, 5);
  const tp = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    let x = tp.getX(i);
    const y = tp.getY(i) + 0.48;
    let z = tp.getZ(i);
    const t = y / 0.96;
    const ang = Math.atan2(z, x);
    const flute = 1 + 0.14 * Math.sin(ang * 6.0 + t * 1.1) + (t < 0.25 ? (0.25 - t) * 1.6 : 0);
    x *= flute;
    z *= flute;
    const jaggedTop = t > 0.92 ? 0.08 * Math.sin(ang * 4.0) : 0;
    tp.setXYZ(i, x, y + jaggedTop, z);
  }
  parts.push(paintVertexGradient(trunk, 0x3b2822, 0x76503c));
  trunk.dispose();

  // Warm cut heartwood ring inside the stump rim
  const inner = new THREE.CylinderGeometry(0.24, 0.26, 0.06, 10);
  inner.translate(0, 0.96, 0);
  parts.push(paintSolidColor(inner, 0x9b6e4c));
  inner.dispose();

  // Flared crooked root spurs (pure radial rotation — NO negative scale!)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    const pts = [
      new THREE.Vector3(Math.cos(a) * 0.28, 0.34, Math.sin(a) * 0.28),
      new THREE.Vector3(Math.cos(a) * 0.56, 0.14, Math.sin(a) * 0.56),
      new THREE.Vector3(Math.cos(a) * 0.78, -0.02, Math.sin(a) * 0.78),
    ];
    const root = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.11, 6, false);
    parts.push(paintVertexGradient(root, 0x38251e, 0x6a4734));
    root.dispose();
  }
  return {
    geometry: mergeSafe(parts),
    material: makeBasaltClayMat(textures, windUniform, true, '#FFA45B'),
  };
}

/**
 * 6. Grand Carved Basalt Rune Archway (checkpoints & Goal arch matching Concept Sheet 2!).
 */
export function buildBasaltRuneArchProto(
  textures: MagmaTextureSet,
  _windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const pillarX = 1.08;
  const pillarH = 1.54;

  // Tapered hexagonal obsidian-basalt piers with riveted forged-iron collars & glowing rune inlays
  for (const side of [-1, 1]) {
    const px = side * pillarX;
    const plinthFoot = new THREE.CylinderGeometry(0.46, 0.56, 0.18, 6);
    plinthFoot.translate(px, 0.09, 0);
    parts.push(paintVertexGradient(plinthFoot, 0x3b3544, 0x6e667a, true));
    plinthFoot.dispose();

    const shaft = new THREE.CylinderGeometry(0.24, 0.31, pillarH, 6);
    shaft.translate(px, 0.18 + pillarH * 0.5, 0);
    parts.push(paintVertexGradient(shaft, 0x4b4456, 0x8e8498, true));
    shaft.dispose();

    // Forged-iron collar bands + bronze rivet studs
    for (const bandY of [0.56, 1.18, 1.66]) {
      const band = new THREE.CylinderGeometry(0.31, 0.33, 0.11, 6);
      band.translate(px, bandY, 0);
      parts.push(paintVertexGradient(band, 0x2c2834, 0x565060, true));
      band.dispose();
      for (const rx of [-0.14, 0.14]) {
        const stud = new THREE.SphereGeometry(0.036, 7, 6);
        stud.translate(px + rx, bandY, 0.27);
        parts.push(paintSolidColor(stud, 0xd89c52));
        stud.dispose();
      }
    }

    // Deeply recessed glowing vertical magma-rune channel between iron collars
    const channel = new THREE.BoxGeometry(0.14, 0.86, 0.06);
    channel.translate(px, 0.90, 0.25);
    parts.push(paintSolidColor(channel, 0x241e2a));
    channel.dispose();
    const runeGlow = new THREE.BoxGeometry(0.075, 0.72, 0.07);
    runeGlow.translate(px, 0.90, 0.27);
    parts.push(paintSolidColor(runeGlow, 0xffbe38));
    runeGlow.dispose();

    // Forged bronze-obsidian capital abacus
    const cap = new THREE.CylinderGeometry(0.38, 0.28, 0.22, 6);
    cap.translate(px, 0.18 + pillarH + 0.11, 0);
    parts.push(paintVertexGradient(cap, 0x764834, 0xb87654, true));
    cap.dispose();
  }

  // Smooth beveled hexagonal-rimmed basalt forge arch span
  const archCy = 1.92;
  const archShape = new THREE.Shape();
  archShape.moveTo(-1.32, archCy);
  archShape.absarc(0, archCy, 1.32, Math.PI, 0, true);
  archShape.lineTo(0.86, archCy);
  archShape.absarc(0, archCy, 0.86, 0, Math.PI, false);
  archShape.closePath();
  const archGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.50,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 16,
  });
  archGeo.translate(0, 0, -0.25);
  parts.push(paintVertexGradient(archGeo, 0x4c4658, 0x94889e));
  archGeo.dispose();

  // Glowing molten magma-rune inlay arc hugging the arch face
  const runeArc = new THREE.TorusGeometry(1.09, 0.042, 6, 22, Math.PI);
  runeArc.translate(0, archCy, 0.28);
  parts.push(paintSolidColor(runeArc, 0xffb838));
  runeArc.dispose();

  // Horned forge-anvil keystone crown & glowing molten magma gem core
  const anvil = new THREE.BoxGeometry(0.62, 0.44, 0.68);
  anvil.translate(0, 3.06, 0);
  parts.push(paintVertexGradient(anvil, 0x3b3444, 0x786e82));
  anvil.dispose();
  for (const s of [-1, 1]) {
    const horn = new THREE.ConeGeometry(0.14, 0.42, 5);
    horn.rotateZ(s * -1.08);
    horn.translate(s * 0.44, 3.24, 0);
    parts.push(paintVertexGradient(horn, 0x443c4c, 0x946244, true));
    horn.dispose();
  }
  const coreGem = new THREE.OctahedronGeometry(0.16, 0);
  coreGem.scale(0.92, 1.24, 0.58);
  coreGem.translate(0, 3.06, 0.36);
  parts.push(paintSolidColor(coreGem, 0xffdc5e, true));
  coreGem.dispose();

  const geometry = mergeSafe(parts);
  const material = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    normalMap: textures.basaltCliffNormal || null,
    normalScale: 0.45,
    emissive: '#3C1B08',
    emissiveIntensity: 0.24,
    wrap: 0.54,
    shadowTint: '#4B282A',
    shadowTintStrength: 0.20,
    rimColor: '#FFC05C',
    rimStrength: 0.50,
    bottomBounceColor: '#FF7D24',
    bottomBounceStrength: 0.20,
    envFill: 0.38,
  });
  return { geometry, material };
}

/**
 * 6B. Forged Basalt & Iron Curved Axe Arch (replaces wooden axe_gantry/axe_cantilever in World 3).
 * Origin matches buildAxeGantryProto(): local (0,0,0) at pivot height (world z=-0.44),
 * piers descend to y=-2.65 at x=+-1.02, forged iron axle projects along +Z centered at (0,0,0.30).
 */
export function buildVolcanicAxeArchProto(
  textures: MagmaTextureSet,
  _windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const pierX = 1.02;

  for (const side of [-1, 1]) {
    const px = side * pierX;
    // Stepped basalt plinth footing resting cleanly down at y=-2.65
    const footBase = new THREE.BoxGeometry(0.56, 0.20, 0.52);
    footBase.translate(px, -2.55, 0);
    parts.push(paintVertexGradient(footBase, 0x484252, 0x766e80));
    footBase.dispose();

    const footCap = new THREE.BoxGeometry(0.46, 0.18, 0.44);
    footCap.translate(px, -2.36, 0);
    parts.push(paintVertexGradient(footCap, 0x585264, 0x8a8294));
    footCap.dispose();

    // Slightly battered tapered stone pier descending from arch spring (y=-0.46) to footing (y=-2.27)
    const pier = new THREE.BoxGeometry(0.36, 1.88, 0.38);
    pier.rotateZ(side * 0.045);
    pier.translate(px * 0.985, -1.36, 0);
    parts.push(paintVertexGradient(pier, 0x5e5868, 0x9c92a4));
    pier.dispose();

    // Forged-iron banding collars + raised rivet studs along pier
    for (const bandY of [-2.0, -1.28, -0.58]) {
      const band = new THREE.BoxGeometry(0.42, 0.10, 0.44);
      band.translate(px * (bandY > -0.9 ? 0.97 : 0.99), bandY, 0);
      parts.push(paintVertexGradient(band, 0x3e3b46, 0x6c6876));
      band.dispose();

      for (const rx of [-0.12, 0.12]) {
        const rivet = new THREE.SphereGeometry(0.036, 7, 6);
        rivet.translate(px * (bandY > -0.9 ? 0.97 : 0.99) + rx, bandY, 0.225);
        parts.push(paintSolidColor(rivet, 0x847e8e));
        rivet.dispose();
      }
    }

    // Recessed glowing ember rune bar mounted between bands
    const runeCollar = new THREE.BoxGeometry(0.24, 0.12, 0.05);
    runeCollar.translate(px * 0.985, -1.64, 0.185);
    parts.push(paintSolidColor(runeCollar, 0x38323e));
    runeCollar.dispose();

    const runeBar = new THREE.BoxGeometry(0.16, 0.06, 0.06);
    runeBar.translate(px * 0.985, -1.64, 0.206);
    parts.push(paintSolidColor(runeBar, 0xffb236));
    runeBar.dispose();

    // Upper glowing rune accent
    const runeCollarHi = new THREE.BoxGeometry(0.24, 0.12, 0.05);
    runeCollarHi.translate(px * 0.975, -0.92, 0.185);
    parts.push(paintSolidColor(runeCollarHi, 0x38323e));
    runeCollarHi.dispose();

    const runeBarHi = new THREE.BoxGeometry(0.16, 0.06, 0.06);
    runeBarHi.translate(px * 0.975, -0.92, 0.206);
    parts.push(paintSolidColor(runeBarHi, 0xffb236));
    runeBarHi.dispose();
  }

  // Curved 9-voussoir sculpted basalt stone arch crowning around y=+0.26 (exact ellipse tangent alignment!)
  const archCy = -0.46;
  const archRx = pierX * 0.975;
  const archRy = 0.68;
  const segCount = 9;
  for (let i = 0; i < segCount; i++) {
    const ang = (i / (segCount - 1)) * Math.PI;
    const ax = Math.cos(ang) * archRx;
    const ay = archCy + Math.sin(ang) * archRy;
    const isKeystone = i === 4;
    // Exact ellipse tangent vector: dx/dt = -rx*sin(t), dy/dt = ry*cos(t)
    const rot = Math.atan2(Math.cos(ang) * archRy, -Math.sin(ang) * archRx);
    const voussoir = new THREE.BoxGeometry(
      isKeystone ? 0.56 : 0.48,
      isKeystone ? 0.42 : 0.34,
      isKeystone ? 0.54 : 0.44,
    );
    voussoir.rotateZ(rot);
    voussoir.translate(ax, ay, 0);
    parts.push(paintVertexGradient(voussoir, 0x5e5868, isKeystone ? 0xb49682 : 0x9c92a4));
    voussoir.dispose();

    if (!isKeystone && (i === 2 || i === 6)) {
      const stud = new THREE.SphereGeometry(0.038, 7, 6);
      stud.translate(ax, ay, 0.23);
      parts.push(paintSolidColor(stud, 0x767080));
      stud.dispose();
    }
  }

  // Heavy forged-iron keystone housing descending to pivot (0, 0, 0)
  const housing = new THREE.BoxGeometry(0.42, 0.40, 0.56);
  housing.translate(0, 0.04, 0.02);
  parts.push(paintVertexGradient(housing, 0x3e3b46, 0x6c6876));
  housing.dispose();

  const housingTrim = new THREE.BoxGeometry(0.48, 0.10, 0.58);
  housingTrim.translate(0, 0.22, 0.02);
  parts.push(paintVertexGradient(housingTrim, 0x484452, 0x787282));
  housingTrim.dispose();

  // Cylindrical forged-iron axle bracket projecting forward to AXE_Z (centered at z=0.30, length 0.64)
  const axle = new THREE.CylinderGeometry(0.09, 0.12, 0.64, 12);
  axle.rotateX(Math.PI * 0.5);
  axle.translate(0, 0, 0.30);
  parts.push(paintVertexGradient(axle, 0x3e3b46, 0x767080));
  axle.dispose();

  // Glowing forge collar ring wrapping axle tip
  const forgeRing = new THREE.TorusGeometry(0.115, 0.026, 8, 16);
  forgeRing.translate(0, 0, 0.56);
  parts.push(paintSolidColor(forgeRing, 0xff9a2e));
  forgeRing.dispose();

  const hubCap = new THREE.CylinderGeometry(0.068, 0.082, 0.07, 10);
  hubCap.rotateX(Math.PI * 0.5);
  hubCap.translate(0, 0, 0.61);
  parts.push(paintSolidColor(hubCap, 0x5c5666));
  hubCap.dispose();

  const geometry = mergeSafe(parts);
  const material = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    normalMap: textures.basaltCliffNormal || null,
    normalScale: 0.45,
    emissive: '#3C1B08',
    emissiveIntensity: 0.22,
    wrap: 0.54,
    shadowTint: '#4B282A',
    shadowTintStrength: 0.20,
    rimColor: '#FFC05C',
    rimStrength: 0.48,
    bottomBounceColor: '#FF7D24',
    bottomBounceStrength: 0.18,
    envFill: 0.36,
  });
  return { geometry, material };
}

/**
 * 7. Dry Rust-Orange Scorched Grass Tuft (sparse accent clusters in rock cracks).
 */
export function buildScorchedTuftProto(windUniform: { value: number }): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.25;
    const h = 0.28 + (i % 3) * 0.09;
    const blade = new THREE.ConeGeometry(0.055, h, 5);
    blade.translate(0, h * 0.5, 0);
    blade.rotateZ((i % 2 === 0 ? 1 : -1) * (0.28 + (i % 3) * 0.1));
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.06, 0, Math.sin(ang) * 0.06);
    parts.push(paintVertexGradient(blade, 0x5c2e1c, 0xc86a32));
    blade.dispose();
  }
  const geometry = mergeSafe(parts);
  const material = createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    wrap: 0.52,
    shadowTint: '#4A1F14',
    shadowTintStrength: 0.22,
    rimColor: '#FFAC5C',
    rimStrength: 0.42,
    wind: {
      timeUniform: windUniform,
      height: 0.35,
      amp: 0.03,
      freq: 2.2,
    },
  });
  return { geometry, material };
}

/**
 * 8. Chiseled Floating Basalt Platform Slab (replaces wood plank for volcanic floating platforms).
 */
export function buildMagmaBasaltPlatformGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const depth = 1.04;
  const assignWorldPlanarUv = (g: THREE.BufferGeometry, offY: number) => {
    const p = g.attributes.position as THREE.BufferAttribute;
    const n = g.attributes.normal as THREE.BufferAttribute;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i);
      const vy = p.getY(i) - offY;
      const vz = p.getZ(i);
      const ny = n.getY(i);
      if (Math.abs(ny) > 0.5) {
        uv[i * 2] = (vx + w3 * 0.5) * 0.36;
        uv[i * 2 + 1] = (vz + depth * 0.5) * 0.65;
      } else {
        uv[i * 2] = (vx + vz) * 0.36;
        uv[i * 2 + 1] = vy * 0.65;
      }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  };

  // Upper chiseled basalt tabletop slab with warm terracotta crust bevel
  const topSlab = new THREE.BoxGeometry(
    w3 + 0.08,
    Math.max(0.24, h3 * 0.52),
    depth,
    Math.max(4, Math.round(w3 * 3)),
    1,
    4,
  );
  const tp = topSlab.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const vx = tp.getX(i);
    const vy = tp.getY(i);
    const vz = tp.getZ(i);
    const chiseled = vy > 0
      ? 0.008 * Math.sin(vx * 6.0 + vz * 5.0)
      : 0.024 * Math.sin(vx * 5.2 + vz * 4.1);
    const bottomPinch = vy < 0 ? 0.96 : 1.0;
    tp.setXYZ(i, vx * bottomPinch, vy + chiseled, vz * bottomPinch);
  }
  const topOffY = h3 * 0.22;
  topSlab.translate(0, topOffY, 0);
  const topPainted = paintVertexGradient(topSlab, 0xbec4d4, 0xeef2fa);
  assignWorldPlanarUv(topPainted, topOffY);
  parts.push(topPainted);
  topSlab.dispose();

  // Warm terracotta-rust under-lip collar tucked right beneath top slate slab (matches hero terrain!)
  const collar = new THREE.BoxGeometry(w3 * 0.96, Math.max(0.08, h3 * 0.18), depth * 0.94);
  collar.translate(0, h3 * 0.02, 0);
  parts.push(paintVertexGradient(collar, 0x8f4628, 0xb85e36));
  collar.dispose();

  // Tapered craggy volcanic rock underside hanging beneath the slab
  const under = new THREE.BoxGeometry(w3 * 0.88, Math.max(0.32, h3 * 0.88), depth * 0.84, Math.max(2, Math.round(w3 * 2)), 2, 2);
  const up = under.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < up.count; i++) {
    let vx = up.getX(i);
    let vy = up.getY(i);
    let vz = up.getZ(i);
    const taper = vy < 0 ? 0.72 + 0.14 * Math.sin(vx * 3.8 + 0.7) : 1.0;
    const bump = 0.05 * Math.cos(vx * 4.6 - vz * 3.2);
    vx *= taper;
    vz *= taper;
    vy += vy < 0 ? bump : 0;
    up.setXYZ(i, vx, vy, vz);
  }
  const underOffY = -h3 * 0.28;
  under.translate(0, underOffY, 0);
  const underPainted = paintVertexGradient(under, 0x747888, 0x9ea4b6);
  assignWorldPlanarUv(underPainted, underOffY);
  parts.push(underPainted);
  under.dispose();

  // Riveted dark forged-iron corner brackets with bronze studs framing the slab
  for (const sx of [-w3 * 0.5 + 0.04, w3 * 0.5 - 0.04]) {
    const bracket = new THREE.BoxGeometry(0.14, Math.max(0.28, h3 * 0.62), depth * 1.04);
    bracket.translate(sx, h3 * 0.18, 0);
    parts.push(paintSolidColor(bracket, 0x2e2a36));
    bracket.dispose();
    const rivet = new THREE.SphereGeometry(0.036, 6, 5);
    rivet.translate(sx, h3 * 0.22, depth * 0.53);
    parts.push(paintSolidColor(rivet, 0xe8a448));
    rivet.dispose();
  }

  // Glowing magma seam ribbon inset along front bevel face
  const vein = new THREE.BoxGeometry(w3 * 0.80, 0.06, 0.045);
  vein.translate(0, -h3 * 0.05, depth * 0.44);
  parts.push(paintSolidColor(vein, 0xffa62e));
  vein.dispose();

  return mergeSafe(parts);
}

/**
 * 8B. Chunky Faceted Dark Charcoal Volcanic Boulder Cluster (lava-rim & foreground framing!).
 */
export function buildVolcanicBoulderProto(
  textures: MagmaTextureSet,
  _windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const specs: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.28, 0.0, 0.62, 0.52, 0.54],
    [-0.44, 0.19, 0.16, 0.42, 0.36, 0.38],
    [0.42, 0.17, -0.10, 0.38, 0.32, 0.36],
  ];
  for (let i = 0; i < specs.length; i++) {
    const [cx, cy, cz, rx, ry, rz] = specs[i];
    const g = new THREE.SphereGeometry(1.0, 12, 9);
    const gp = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < gp.count; k++) {
      let x = gp.getX(k);
      let y = gp.getY(k);
      let z = gp.getZ(k);
      const ridge = 1 + 0.12 * Math.sin(x * 3.8 + i * 1.9) * Math.cos(z * 3.4 - i * 1.1);
      // Slight flat lower seat so boulders sit solidly in molten lava
      const yFlat = y < -0.25 ? y * 0.72 : y;
      x *= rx * ridge;
      y = yFlat * ry * (0.94 + 0.08 * Math.sin(x * 2.5));
      z *= rz * ridge;
      gp.setXYZ(k, x + cx, y + cy, z + cz);
    }
    parts.push(paintVertexGradient(g, 0x363844, 0x6e7386, false));
    g.dispose();
  }
  const geometry = mergeSafe(parts);
  const material = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    normalMap: textures.basaltCliffNormal || null,
    normalScale: 0.55,
    wrap: 0.46,
    shadowTint: '#2E1E24',
    shadowTintStrength: 0.24,
    rimColor: '#FFBC72',
    rimStrength: 0.44,
    bottomBounceColor: '#FF6B14',
    bottomBounceStrength: 0.34,
    envFill: 0.28,
  });
  return { geometry, material };
}

/**
 * 8C. Organic Multi-Chunk Sculpted Basalt Cliff Outcrop (zero rectangular "mailbox" shelves!).
 */
export function buildVolcanicCliffOutcropProto(
  textures: MagmaTextureSet,
  _windUniform: { value: number },
): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const chunks: Array<[number, number, number, number, number, number, number, number]> = [
    [0.0, 0.04, 0.04, 0.52, 0.30, 0.34, 0.12, -0.08],
    [-0.36, -0.08, 0.06, 0.34, 0.24, 0.26, -0.18, 0.16],
    [0.34, -0.05, 0.02, 0.30, 0.21, 0.24, 0.22, 0.14],
    [0.04, -0.18, 0.10, 0.24, 0.18, 0.20, -0.08, -0.14],
  ];
  for (let i = 0; i < chunks.length; i++) {
    const [cx, cy, cz, rx, ry, rz, rotZ, rotX] = chunks[i];
    const g = new THREE.SphereGeometry(1.0, 12, 9);
    const gp = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < gp.count; k++) {
      let x = gp.getX(k);
      let y = gp.getY(k);
      let z = gp.getZ(k);
      const ridge = 1 + 0.16 * Math.sin(x * 3.4 + i * 2.1) * Math.cos(y * 3.8 - z * 2.7);
      x *= rx * ridge;
      y *= ry * (y > 0.2 ? 0.72 : 1.05) * ridge;
      z *= rz * ridge;
      gp.setXYZ(k, x, y, z);
    }
    g.rotateZ(rotZ);
    g.rotateX(rotX);
    g.translate(cx, cy, cz);
    parts.push(paintVertexGradient(g, i === 3 ? 0x723a24 : 0x3e3c4a, i === 3 ? 0x9c4e2e : 0x6c6878, false));
    g.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    normalMap: textures.basaltCliffNormal || null,
    normalScale: 0.55,
    wrap: 0.48,
    shadowTint: '#3A1F20',
    shadowTintStrength: 0.22,
    rimColor: '#FFC076',
    rimStrength: 0.44,
    bottomBounceColor: '#FF6B14',
    bottomBounceStrength: 0.28,
    envFill: 0.30,
  });
  return { geometry, material };
}

let _cachedUpdraftTex: THREE.DataTexture | null = null;

export function disposeMagmaBasaltCaches(): void {
  _cachedUpdraftTex?.dispose();
  _cachedUpdraftTex = null;
}

function getThermalUpdraftTexture(): THREE.DataTexture {
  if (_cachedUpdraftTex) return _cachedUpdraftTex;
  const w = 64;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1); // 0 bottom -> 1 top (periodic across wrap seam)
    const p = v * Math.PI * 2;
    const wWave = 0.5 + 0.5 * Math.sin(p);
    const gr = 255;
    const gg = 148 + 68 * wWave;
    const gb = 44 + 76 * wWave;
    const ga = 0.14 + 0.08 * wWave;
    for (let x = 0; x < w; x++) {
      const hf = Math.sin((x / w) * Math.PI);
      const baseA = ga * hf * hf;
      let wispA = 0;
      for (let i = 0; i < 3; i++) {
        const wispFade = 0.55 + 0.45 * Math.sin(p + i * 2.1);
        const cx = 19 + i * 13 + Math.sin(p + i * 1.4) * 3.5;
        const d = Math.abs(x - cx);
        if (d < 2.2) wispA = Math.max(wispA, (1 - d / 2.2) * 0.42 * wispFade);
      }
      const a = Math.min(1, baseA + wispA);
      const mixW = a > 1e-4 ? Math.min(1, wispA / a) : 0;
      const idx = (y * w + x) * 4;
      data[idx] = Math.round(gr * (1 - mixW) + 255 * mixW);
      data[idx + 1] = Math.round(gg * (1 - mixW) + 230 * mixW);
      data[idx + 2] = Math.round(gb * (1 - mixW) + 160 * mixW);
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _cachedUpdraftTex = tex;
  return tex;
}

/**
 * 9. Reusable built-in `MeshBasicMaterial` thermal heat-updraft shimmer column (0 new WebGLPrograms!).
 */
export function buildThermalUpdraftMesh(
  w3: number,
  h3: number,
): { mesh: THREE.Mesh; texture: THREE.DataTexture } {
  const tex = getThermalUpdraftTexture();
  const safeH = Math.max(0.8, h3);
  const geo = new THREE.PlaneGeometry(Math.max(0.5, w3), safeH, 1, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, pos.getY(i) / safeH + 0.5));
    let fade = 1.0;
    if (t < 0.16) {
      const s = t / 0.16;
      fade = s * s * (3 - 2 * s);
    } else if (t > 0.74) {
      const s = (1.0 - t) / 0.26;
      fade = s * s * (3 - 2 * s);
    }
    cols[i * 3] = fade;
    cols[i * 3 + 1] = fade;
    cols[i * 3 + 2] = fade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 6;
  return { mesh, texture: tex };
}

/**
 * 10. Enqueue 3-plane Volcanic Backdrop across the full level span:
 *     - Far smoking caldera peaks (`Z = -18..-24`)
 *     - Mid jagged volcanic basalt ridges (`Z = -10..-14.5`)
 *     - Mid-near lava vent chimneys & charred stumps flanking cliff edges (`Z = -4.6..-7.0`)
 */
export function enqueueMagmaBasaltBackdrop(
  batcher: MagmaBatcherLike,
  levelW3: number,
  seed: number,
): void {
  const dummy = new THREE.Object3D();
  const pad = 12;

  // Plane 1: Dramatic far smoking caldera volcanoes
  let xFar = -pad * 0.8;
  let iFar = 0;
  while (xFar < levelW3 + pad) {
    const r0 = hashU(seed + 201, iFar, 1);
    const r1 = hashU(seed + 201, iFar, 2);
    const s = 0.78 + r0 * 0.56;
    dummy.position.set(xFar, -2.15 - r1 * 0.45, -18.5 - r0 * 4.2);
    dummy.rotation.set(0, (r1 - 0.5) * 1.1, 0);
    dummy.scale.set(s * 0.92, s * (0.76 + r1 * 0.22), s * 0.92);
    dummy.updateMatrix();
    batcher.add('volcanic_caldera_peak', dummy.matrix.clone(), { castShadow: false, receiveShadow: false });
    xFar += 11.5 + r1 * 7.5;
    iFar++;
  }

  // Plane 2: Jagged basalt crag ridges replacing smooth alpine hills
  let xMid = -pad * 0.9;
  let iMid = 0;
  while (xMid < levelW3 + pad) {
    const r0 = hashU(seed + 207, iMid, 3);
    const r1 = hashU(seed + 207, iMid, 4);
    const s = 0.86 + r0 * 0.64;
    dummy.position.set(xMid, -1.9 - r1 * 0.5, -10.8 - r0 * 3.4);
    dummy.rotation.set(0, (r0 - 0.5) * 0.75, 0);
    dummy.scale.set(s * (0.95 + r1 * 0.3), s * (0.8 + r0 * 0.45), s * 0.9);
    dummy.updateMatrix();
    batcher.add('volcanic_basalt_ridge', dummy.matrix.clone(), { castShadow: false, receiveShadow: false });
    xMid += 7.2 + r1 * 4.4;
    iMid++;
  }

  // Plane 3: Mini smoking lava vent chimneys & charred stumps flanking edges
  let xNear = 2.0;
  let iNear = 0;
  while (xNear < levelW3 - 1.5) {
    const r0 = hashU(seed + 219, iNear, 5);
    const r1 = hashU(seed + 219, iNear, 6);
    if (r0 > 0.32) {
      const s = 0.72 + r1 * 0.45;
      dummy.position.set(xNear, -1.55, -5.0 - r0 * 2.1);
      dummy.rotation.set(0, r1 * Math.PI * 2, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      batcher.add('lava_vent_chimney', dummy.matrix.clone(), { castShadow: false, receiveShadow: false });
    } else {
      const s = 0.82 + r1 * 0.36;
      dummy.position.set(xNear, -0.5, -3.4 - r0 * 1.4);
      dummy.rotation.set(0, r1 * Math.PI * 2, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      batcher.add('charred_stump', dummy.matrix.clone(), { castShadow: false, receiveShadow: false });
    }
    xNear += 8.4 + r1 * 6.2;
    iNear++;
  }
}
