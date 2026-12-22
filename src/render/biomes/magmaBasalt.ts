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

function hashU(seed: number, a: number, b: number): number {
  let h =
    (Math.imul(seed | 0, 374761393) +
      Math.imul(a | 0, 668265263) +
      Math.imul(b | 0, 2147483647)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  flatNormals = false,
): THREE.BufferGeometry {
  if (!flatNormals) {
    src.computeVertexNormals();
  }
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (flatNormals) {
    g.computeVertexNormals();
  }
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const yMin = bb.min.y;
  const ySpan = Math.max(0.001, bb.max.y - yMin);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const colA = new THREE.Color(cBottom);
  const colB = new THREE.Color(cTop);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ny = nrm.getY(i);
    const t = Math.max(0, Math.min(1, (y - yMin) / ySpan));
    tmp.copy(colA).lerp(colB, Math.pow(t, 0.78));
    const ao = 0.78 + 0.26 * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
    tmp.multiplyScalar(ao);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.42;
      uvs[i * 2 + 1] = pos.getY(i) * 0.42;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  return g;
}

function paintSolidColor(src: THREE.BufferGeometry, hex: number, flatNormals = false): THREE.BufferGeometry {
  if (!flatNormals) src.computeVertexNormals();
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (flatNormals) g.computeVertexNormals();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new THREE.Color(hex);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.45;
      uvs[i * 2 + 1] = pos.getY(i) * 0.45;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  return g;
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!g.attributes.color) {
      const count = g.attributes.position.count;
      const arr = new Float32Array(count * 3);
      arr.fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        g.deleteAttribute(key);
      }
    }
    return g;
  });
  const merged = mergeGeometries(clean, false);
  for (const p of clean) p.dispose();
  if (!merged) {
    throw new Error('[magmaBasalt] mergeGeometries failed');
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function makeBasaltClayMat(
  textures: MagmaTextureSet,
  _windUniform: { value: number },
  useCap = false,
  rimColor = '#FFB36B',
): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    map: (useCap ? textures.basaltCapAlbedo : textures.basaltCliffAlbedo) || null,
    normalMap: (useCap ? textures.basaltCapNormal : textures.basaltCliffNormal) || null,
    normalScale: 0.72,
    wrap: 0.46,
    shadowTint: '#5E2E28',
    shadowTintStrength: 0.24,
    rimColor,
    rimStrength: 0.34,
    bottomBounceColor: '#FF6B14',
    bottomBounceStrength: 0.14,
    envFill: 0.28,
  });
}

/**
 * 1. Sculpted Smoking Caldera Volcano Peak (far skyline anchor matching Concept Sheet 2).
 */
export function buildVolcanicCalderaPeakProto(
  textures: MagmaTextureSet,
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
      Math.max(0, Math.sin(ang * 3.0 + Math.sin(t * 4.5) * 0.38)) ** 10 +
      Math.max(0, Math.sin(ang * 5.0 - 1.2 + Math.cos(t * 5.2) * 0.32)) ** 14;
    if (stream > 0.08 && t > 0.14 && t < 0.98) {
      const hot = Math.min(1, stream * 1.35);
      tmp.lerp(cMagma, hot * 0.9);
      tmp.lerp(cGold, hot * hot * 0.55);
    }
    // Bright glow along very top crater rim
    if (t > 0.93) {
      tmp.lerp(cMagma, 0.88);
    }
    col.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  coneGeo.setAttribute('color', col);
  coneGeo.computeVertexNormals();
  parts.push(coneGeo.toNonIndexed());
  coneGeo.dispose();

  // Glowing molten crater core cap inside the caldera lip
  const crater = new THREE.SphereGeometry(1.02, 14, 8);
  crater.scale(1.0, 0.26, 1.0);
  crater.translate(0, 5.18, 0);
  parts.push(paintSolidColor(crater, 0xffaa28));
  crater.dispose();

  // Sculpted curling puffy ash smoke plume backlit warm orange-amber below into cooling smoky ash crest
  const plumeStops: Array<[number, number, number, number, number, number]> = [
    [0.12, 5.75, 0.0, 0.82, 0xff9a38, 0x8e6b6e],
    [0.52, 6.45, -0.15, 1.05, 0xf27e30, 0x83646b],
    [1.18, 7.20, -0.25, 1.28, 0xd86b2e, 0x7b5f69],
    [2.05, 7.85, -0.35, 1.48, 0xb85a32, 0x745c67],
    [3.15, 8.25, -0.45, 1.62, 0x924e38, 0x6c5964],
    [4.15, 8.45, -0.5, 1.34, 0x82554a, 0x74656c],
    [1.62, 7.62, 0.45, 0.98, 0xe87b34, 0x86656c],
    [2.65, 8.05, 0.4, 1.15, 0xb25634, 0x725e68],
  ];
  for (let i = 0; i < plumeStops.length; i++) {
    const [px, py, pz, r, botHex, topHex] = plumeStops[i];
    const p = new THREE.SphereGeometry(r, 12, 9);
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
    normalMap: textures.basaltCliffNormal || null,
    normalScale: 0.35,
    wrap: 0.56,
    shadowTint: '#6B3424',
    shadowTintStrength: 0.24,
    rimColor: '#FFBA75',
    rimStrength: 0.36,
    bottomBounceColor: '#FF6B14',
    bottomBounceStrength: 0.12,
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
    const g = new THREE.DodecahedronGeometry(1.0, 1);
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
    parts.push(paintVertexGradient(g, 0x3b3640, 0x9b6446));
    g.dispose();
  }
  return {
    geometry: mergeSafe(parts),
    material: makeBasaltClayMat(textures, windUniform, false, '#FF9E58'),
  };
}

/**
 * 3. Vivid Amethyst-Violet Obsidian Crystal Cluster (iconic chromatic pop from Concept Sheet 2!).
 */
export function buildObsidianCrystalProto(_windUniform: { value: number }): MagmaProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Dark scorched basalt socket collar grounded flat at y=0
  const base = new THREE.DodecahedronGeometry(0.52, 0);
  base.scale(1.28, 0.36, 1.06);
  base.translate(0, 0.06, 0);
  parts.push(paintVertexGradient(base, 0x2c2832, 0x524658, true));
  base.dispose();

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
    const shard = mergeGeometries([body.toNonIndexed(), tip.toNonIndexed()], false)!;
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
  const pillarX = 1.02;
  const pillarH = 1.65;

  // Left & right carved basalt pillars with bright stone value so they read crisply against sunset sky
  for (const side of [-1, 1]) {
    const px = side * pillarX;
    // Stepped beveled plinth base blocks for deep sculpted grounding
    const plinthFoot = new THREE.BoxGeometry(0.80, 0.14, 0.80);
    plinthFoot.translate(px, 0.07, 0);
    parts.push(paintVertexGradient(plinthFoot, 0x4c4656, 0x7c7488));
    plinthFoot.dispose();

    const plinth = new THREE.BoxGeometry(0.66, 0.20, 0.66);
    plinth.translate(px, 0.24, 0);
    parts.push(paintVertexGradient(plinth, 0x625c6c, 0x9c94a6));
    plinth.dispose();

    const shaft = new THREE.BoxGeometry(0.46, pillarH, 0.50);
    shaft.translate(px, 0.34 + pillarH * 0.5, 0);
    parts.push(paintVertexGradient(shaft, 0x6e6878, 0xa89eaa));
    shaft.dispose();

    const cap = new THREE.BoxGeometry(0.62, 0.22, 0.62);
    cap.translate(px, 0.34 + pillarH + 0.11, 0);
    parts.push(paintVertexGradient(cap, 0x925e46, 0xc8825e));
    cap.dispose();

    // Glowing etched vertical rune bars framed by dark recessed stone collars on front face (+Z)
    for (let r = 0; r < 3; r++) {
      const rz = r === 1 ? 0.35 * side : 0;
      const ry = 0.72 + r * 0.42;
      const collar = new THREE.BoxGeometry(0.30, 0.145, 0.055);
      collar.rotateZ(rz);
      collar.translate(px, ry, 0.252);
      parts.push(paintSolidColor(collar, 0x3b3544));
      collar.dispose();

      const rune = new THREE.BoxGeometry(0.22, 0.075, 0.065);
      rune.rotateZ(rz);
      rune.translate(px, ry, 0.278);
      parts.push(paintSolidColor(rune, 0xffd24d));
      rune.dispose();
    }
  }

  // Semicircular stacked voussoir arch stones spanning across both pillars
  const archCy = 0.34 + pillarH + 0.18;
  const archR = pillarX;
  const segCount = 9;
  for (let i = 0; i < segCount; i++) {
    const ang = (i / (segCount - 1)) * Math.PI;
    const ax = Math.cos(ang) * archR;
    const ay = archCy + Math.sin(ang) * (archR * 0.96);
    const isKeystone = i === Math.floor(segCount / 2);
    const gRot = ang - Math.PI * 0.5;
    const block = new THREE.BoxGeometry(isKeystone ? 0.52 : 0.44, isKeystone ? 0.46 : 0.38, isKeystone ? 0.58 : 0.52);
    block.rotateZ(gRot);
    block.translate(ax, ay, 0);
    parts.push(paintVertexGradient(block, 0x6e6878, isKeystone ? 0xc88864 : 0xa89eaa));
    block.dispose();

    // Recessed dark stone trim collar behind each inlaid arch glyph
    const glyphCollar = new THREE.BoxGeometry(isKeystone ? 0.32 : 0.24, isKeystone ? 0.165 : 0.135, 0.055);
    glyphCollar.rotateZ(gRot + (i % 2 === 0 ? 0.25 : -0.25));
    glyphCollar.translate(ax, ay, isKeystone ? 0.29 : 0.262);
    parts.push(paintSolidColor(glyphCollar, 0x3b3544));
    glyphCollar.dispose();

    // Glowing orange-gold rune glyph inlaid onto the front face of each arch stone
    const glyph = new THREE.BoxGeometry(isKeystone ? 0.24 : 0.17, 0.095, 0.068);
    glyph.rotateZ(gRot + (i % 2 === 0 ? 0.25 : -0.25));
    glyph.translate(ax, ay, isKeystone ? 0.318 : 0.286);
    parts.push(paintSolidColor(glyph, isKeystone ? 0xffe878 : 0xffbe38));
    glyph.dispose();
  }

  const geometry = mergeSafe(parts);
  // No dark albedo texture multiply — vertex-colored stone + warm cliff normal map reads crisp & runes glow vividly!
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

  // Subtle glowing magma seam ribbon inset along front bevel face
  const vein = new THREE.BoxGeometry(w3 * 0.78, 0.05, 0.04);
  vein.translate(0, -h3 * 0.06, depth * 0.44);
  parts.push(paintSolidColor(vein, 0xffb43c));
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
    const g = new THREE.DodecahedronGeometry(1.0, 1);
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
    const g = new THREE.DodecahedronGeometry(1.0, 1);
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

let _cachedUpdraftTex: THREE.CanvasTexture | THREE.DataTexture | null = null;
function getThermalUpdraftTexture(): THREE.CanvasTexture | THREE.DataTexture {
  if (_cachedUpdraftTex) return _cachedUpdraftTex;
  if (typeof document === 'undefined') {
    const dt = new THREE.DataTexture(new Uint8Array([255, 168, 72, 180]), 1, 1);
    dt.needsUpdate = true;
    _cachedUpdraftTex = dt;
    return dt;
  }
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Soft feathered radial-horizontal heat glow (zero boxy side edges!)
  const horizFade = (x: number) => Math.sin((x / 64) * Math.PI);
  for (let x = 0; x < 64; x += 2) {
    const hf = horizFade(x + 1);
    const aScale = hf * hf;
    const grad = ctx.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0.0, `rgba(255, 124, 28, ${(0.34 * aScale).toFixed(3)})`);
    grad.addColorStop(0.42, `rgba(255, 198, 84, ${(0.20 * aScale).toFixed(3)})`);
    grad.addColorStop(1.0, 'rgba(255, 224, 140, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 2, 128);
  }
  // Soft rising heat-shimmer wisps concentrated in center band
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const x0 = 19 + i * 13;
    const sg = ctx.createLinearGradient(0, 128, 0, 0);
    sg.addColorStop(0.0, 'rgba(255, 228, 152, 0.0)');
    sg.addColorStop(0.28, 'rgba(255, 232, 168, 0.42)');
    sg.addColorStop(0.85, 'rgba(255, 212, 130, 0.12)');
    sg.addColorStop(1.0, 'rgba(255, 212, 130, 0.0)');
    ctx.strokeStyle = sg;
    ctx.beginPath();
    ctx.moveTo(x0, 122);
    ctx.bezierCurveTo(x0 - 5, 84, x0 + 5, 44, x0, 8);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  _cachedUpdraftTex = tex;
  return tex;
}

/**
 * 9. Reusable built-in `MeshBasicMaterial` thermal heat-updraft shimmer column (0 new WebGLPrograms!).
 */
export function buildThermalUpdraftMesh(
  w3: number,
  h3: number,
): { mesh: THREE.Mesh; texture: THREE.CanvasTexture } {
  const tex = getThermalUpdraftTexture() as THREE.CanvasTexture;
  const geo = new THREE.PlaneGeometry(Math.max(0.5, w3), Math.max(0.8, h3), 1, 1);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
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
