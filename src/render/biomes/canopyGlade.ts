/**
 * Procedural Sculpted-Clay Biome Kit: World 1B — Canopy Glade
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` shader materials with baked vertex AO + seamless 512x512
 * Canopy Glade PBR WebP textures (`canopy_leaf_*`, `canopy_bark_*`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial } from '../dioramaScene';

export interface CanopyTextureSet {
  canopyLeafAlbedo?: THREE.Texture | null;
  canopyLeafNormal?: THREE.Texture | null;
  canopyBarkAlbedo?: THREE.Texture | null;
  canopyBarkNormal?: THREE.Texture | null;
  feltWoolAlbedo?: THREE.Texture | null;
  feltWoolNormal?: THREE.Texture | null;
}

export interface CanopyBatcherLike {
  add: (
    key: string,
    matrix: THREE.Matrix4,
    opts?: { color?: THREE.Color | null; castShadow?: boolean; receiveShadow?: boolean },
  ) => void;
}

// Deterministic hash -> [0, 1)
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
  accentMossHex?: number,
  mossStrength = 0,
): THREE.BufferGeometry {
  // Compute smooth normals on the indexed mesh BEFORE un-indexing so clay puffs stay silky, not faceted!
  src.computeVertexNormals();
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const yMin = bb.min.y;
  const ySpan = Math.max(0.001, bb.max.y - yMin);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const colA = new THREE.Color(cBottom);
  const colB = new THREE.Color(cTop);
  const colMoss = new THREE.Color(accentMossHex ?? 0x58a83c);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nrm.getY(i);
    const t = Math.max(0, Math.min(1, (y - yMin) / ySpan));
    tmp.copy(colA).lerp(colB, Math.pow(t, 0.78));
    // Soft ambient darkening under crowns/overhangs
    const ao = 0.80 + 0.24 * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
    tmp.multiplyScalar(ao);
    if (mossStrength > 0) {
      const flute = Math.sin(x * 5.2 + y * 1.9) * Math.cos(z * 5.4 - y * 1.4);
      const mossMask = Math.max(0, Math.min(1, (ny * 0.55 + 0.25) + flute * 0.35 - 0.15));
      tmp.lerp(colMoss, mossMask * mossStrength);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Ensure uv attribute always exists for mergeGeometries compatibility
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
    // Strip extra mismatched attributes (e.g. tangent) if present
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
    throw new Error('[canopyGlade] mergeGeometries failed');
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function buildFlutedCurvedLimb(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  fluteAmp: number,
  fluteFreq: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const ringStride = radialSegs + 1;
  const tmpPt = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let s = 0; s <= tubularSegs; s++) {
    const u = s / tubularSegs;
    curve.getPointAt(u, tmpPt);
    const flare = u < 0.2 ? Math.pow(1 - u / 0.2, 2.0) * 0.48 : 0.0;
    const rad = (rStart * (1 - u) + rEnd * u) * (1 + flare);
    for (let k = 0; k <= radialSegs; k++) {
      const idx = s * ringStride + k;
      v.set(pos.getX(idx) - tmpPt.x, pos.getY(idx) - tmpPt.y, pos.getZ(idx) - tmpPt.z);
      const ang = (k / radialSegs) * Math.PI * 2;
      const flute = 1 + fluteAmp * Math.sin(ang * fluteFreq + u * 3.1) * (1 - u * 0.45);
      v.multiplyScalar(rad * flute);
      pos.setXYZ(idx, tmpPt.x + v.x, tmpPt.y + v.y, tmpPt.z + v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function buildSculptedLeafCluster(
  radius: number,
  scaleX: number,
  scaleY: number,
  scaleZ: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 12, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const lobe =
      1.0 +
      0.11 * Math.sin(x * 6.0 + seed) * Math.cos(z * 6.0 - seed * 0.6) +
      0.07 * Math.cos(y * 7.5 + x * 4.0);
    x *= scaleX * lobe;
    // Slightly flatten bottom so clay leaf clusters sit puffy & layered
    y *= (y < 0 ? 0.68 : 1.04) * scaleY * lobe;
    z *= scaleZ * lobe;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildLeafPadBlade(w: number, len: number, droop: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.5, 8, 6);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Point leaf tip outward along +Z
    const t = z + 0.5;
    const taper = 1.0 - 0.52 * Math.pow(t, 1.4);
    x *= w * taper;
    y *= 0.22;
    z = (t - 0.15) * len;
    y -= droop * t * t;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeBarkMat(textures: CanopyTextureSet, windUniform: { value: number }): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    map: textures.canopyBarkAlbedo || null,
    normalMap: textures.canopyBarkNormal || null,
    normalScale: 0.78,
    wrap: 0.44,
    shadowTint: '#4A6E4E',
    shadowTintStrength: 0.16,
    rimColor: '#FFF0A8',
    coolRimColor: '#98DE88',
    rimStrength: 0.28,
    rimPower: 2.2,
    bottomBounceColor: '#72C24C',
    bottomBounceStrength: 0.16,
    envFill: 0.36,
    wind: { timeUniform: windUniform, height: 4.5, amp: 0.012, freq: 1.0 },
  });
}

function makeLeafCrownMat(textures: CanopyTextureSet, windUniform: { value: number }): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    map: textures.canopyLeafAlbedo || null,
    normalMap: textures.canopyLeafNormal || null,
    normalScale: 0.72,
    wrap: 0.46,
    shadowTint: '#367A44',
    shadowTintStrength: 0.16,
    rimColor: '#FFF4AE',
    coolRimColor: '#A4EE78',
    rimStrength: 0.30,
    rimPower: 2.0,
    bottomBounceColor: '#78CC4E',
    bottomBounceStrength: 0.16,
    envFill: 0.32,
    foliageSss: 0.90,
    wind: { timeUniform: windUniform, height: 4.8, amp: 0.032, freq: 1.25 },
  });
}

/**
 * Hero gnarled ancient canopy tree with flared buttress roots, cathedral arch boughs,
 * and layered scalloped leaf-crown pads.
 */
export function buildCanopyArchTreeProto(
  textures: CanopyTextureSet,
  windUniform: { value: number } = { value: 0 },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyArchTreeProto';

  const barkParts: THREE.BufferGeometry[] = [];
  // Main sinuous trunk
  const trunk = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(0.0, -0.35, 0.0),
      new THREE.Vector3(-0.14, 1.35, 0.05),
      new THREE.Vector3(0.08, 3.05, -0.06),
      new THREE.Vector3(-0.08, 4.75, 0.02),
    ],
    0.58,
    0.30,
    14,
    10,
    0.13,
    6,
  );
  barkParts.push(paintVertexGradient(trunk, 0x6e4a2e, 0xa2744a, 0x64b842, 0.44));
  trunk.dispose();

  // 4 flared gnarled buttress roots hugging the forest floor
  for (let r = 0; r < 4; r++) {
    const a = (r / 4) * Math.PI * 2 + 0.35;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const root = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(dx * 0.28, 1.15, dz * 0.28),
        new THREE.Vector3(dx * 0.72, 0.38, dz * 0.62),
        new THREE.Vector3(dx * 1.18, -0.18, dz * 0.96),
      ],
      0.24,
      0.08,
      7,
      7,
      0.08,
      4,
    );
    barkParts.push(paintVertexGradient(root, 0x5c3c24, 0x90643f, 0x62b840, 0.52));
    root.dispose();
  }

  // Two sweeping overarching boughs forming natural glade arches
  const boughConfigs: Array<[THREE.Vector3[], number, number]> = [
    [
      [
        new THREE.Vector3(-0.04, 3.75, 0.0),
        new THREE.Vector3(-1.15, 4.55, 0.14),
        new THREE.Vector3(-2.35, 4.88, 0.18),
      ],
      0.24,
      0.10,
    ],
    [
      [
        new THREE.Vector3(0.05, 4.05, -0.02),
        new THREE.Vector3(1.18, 4.82, 0.10),
        new THREE.Vector3(2.25, 5.10, 0.22),
      ],
      0.22,
      0.09,
    ],
  ];
  for (const [pts, r0, r1] of boughConfigs) {
    const b = buildFlutedCurvedLimb(pts, r0, r1, 9, 7, 0.07, 4);
    barkParts.push(paintVertexGradient(b, 0x6e4a2e, 0xa67950, 0x66b844, 0.26));
    b.dispose();
  }

  const barkMesh = new THREE.Mesh(mergeSafe(barkParts), makeBarkMat(textures, windUniform));
  barkMesh.name = 'CanopyArchBark';
  barkMesh.castShadow = false;
  barkMesh.receiveShadow = false;
  group.add(barkMesh);

  // Multi-tiered sculpted clay leaf-crown canopies + scalloped overhang pads
  const leafParts: THREE.BufferGeometry[] = [];
  const crownSpecs: Array<[number, number, number, number, number, number, number, number]> = [
    // [x, y, z, radius, sx, sy, sz, seed]
    [0.0, 5.65, 0.10, 1.32, 1.48, 0.72, 1.05, 1.2],
    [-1.45, 5.20, 0.18, 1.05, 1.35, 0.66, 0.92, 2.7],
    [1.45, 5.38, 0.22, 1.02, 1.32, 0.64, 0.92, 4.1],
    [-2.42, 5.02, 0.22, 0.78, 1.18, 0.58, 0.85, 5.4],
    [2.32, 5.18, 0.28, 0.74, 1.15, 0.56, 0.82, 6.8],
    [-0.75, 6.08, -0.18, 0.94, 1.22, 0.68, 0.88, 7.9],
    [0.82, 6.18, -0.15, 0.92, 1.18, 0.66, 0.86, 9.1],
  ];
  for (let i = 0; i < crownSpecs.length; i++) {
    const [cx, cy, cz, rad, sx, sy, sz, seed] = crownSpecs[i];
    const puff = buildSculptedLeafCluster(rad, sx, sy, sz, seed);
    puff.translate(cx, cy, cz);
    const colBot = i % 2 === 0 ? 0x266b24 : 0x2d7829;
    const colTop = i >= 5 ? 0x9be858 : 0x82d646;
    leafParts.push(paintVertexGradient(puff, colBot, colTop));
    puff.dispose();
  }

  // Ring of individual sculpted leaf blades along outer arch rim for crisp concept-art silhouette
  const padPositions: Array<[number, number, number, number, number]> = [
    [-2.55, 4.78, 0.45, -0.45, 0.88],
    [-1.78, 4.82, 0.72, -0.15, 0.94],
    [-0.85, 5.12, 0.88, 0.08, 0.96],
    [0.25, 5.18, 0.92, 0.16, 0.98],
    [1.30, 5.00, 0.84, 0.30, 0.92],
    [2.18, 4.92, 0.62, 0.46, 0.86],
  ];
  for (const [px, py, pz, yaw, sc] of padPositions) {
    const blade = buildLeafPadBlade(0.68 * sc, 0.95 * sc, 0.24 * sc);
    blade.rotateY(yaw);
    blade.translate(px, py, pz);
    leafParts.push(paintVertexGradient(blade, 0x3b8e2e, 0x95e452));
    blade.dispose();
  }

  const leafMesh = new THREE.Mesh(mergeSafe(leafParts), makeLeafCrownMat(textures, windUniform));
  leafMesh.name = 'CanopyArchLeaves';
  leafMesh.castShadow = false;
  leafMesh.receiveShadow = false;
  group.add(leafMesh);
  return group;
}

/**
 * Compact overhead framing bough with sculpted leaf drape & 3 hanging vine garlands.
 * Kept high (`y >= 5.0` world) and recessed behind actor lane (`z <= -1.75`).
 */
export function buildCanopyOverstoryBoughProto(
  textures: CanopyTextureSet,
  windUniform: { value: number } = { value: 0 },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyOverstoryBoughProto';

  const barkParts: THREE.BufferGeometry[] = [];
  const limb = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(-2.6, 0.85, -0.20),
      new THREE.Vector3(-0.8, 0.32, 0.05),
      new THREE.Vector3(0.9, 0.18, 0.12),
      new THREE.Vector3(2.3, 0.45, -0.05),
    ],
    0.20,
    0.09,
    10,
    7,
    0.08,
    4,
  );
  barkParts.push(paintVertexGradient(limb, 0x4b3220, 0x7c5636, 0x58a83c, 0.30));
  limb.dispose();

  const barkMesh = new THREE.Mesh(mergeSafe(barkParts), makeBarkMat(textures, windUniform));
  barkMesh.name = 'OverstoryLimb';
  group.add(barkMesh);

  const leafParts: THREE.BufferGeometry[] = [];
  const clusterSpecs: Array<[number, number, number, number, number, number]> = [
    [-1.8, 0.92, 0.1, 0.95, 0.56, 0.72],
    [-0.5, 0.72, 0.25, 1.05, 0.52, 0.76],
    [0.9, 0.62, 0.22, 0.92, 0.50, 0.72],
    [1.9, 0.78, 0.08, 0.78, 0.46, 0.64],
  ];
  for (let i = 0; i < clusterSpecs.length; i++) {
    const [cx, cy, cz, sx, sy, sz] = clusterSpecs[i];
    const puff = buildSculptedLeafCluster(0.75, sx, sy, sz, 11.3 + i * 2.1);
    puff.translate(cx, cy, cz);
    leafParts.push(paintVertexGradient(puff, 0x266b24, 0x8be04c));
    puff.dispose();
  }

  // 3 graceful hanging leafy vine drapes tucked behind gameplay plane
  const vineSpecs: Array<[number, number, number]> = [
    [-1.15, 0.22, 1.55],
    [0.32, 0.14, 1.95],
    [1.45, 0.28, 1.35],
  ];
  for (let vi = 0; vi < vineSpecs.length; vi++) {
    const [vx, topY, len] = vineSpecs[vi];
    const strand = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(vx, topY, 0.15),
        new THREE.Vector3(vx + (vi % 2 === 0 ? 0.09 : -0.09), topY - len * 0.45, 0.22),
        new THREE.Vector3(vx + (vi % 2 === 0 ? -0.05 : 0.06), topY - len, 0.18),
      ],
      0.032,
      0.018,
      7,
      5,
      0.0,
      2,
    );
    leafParts.push(paintVertexGradient(strand, 0x2c6e26, 0x5ab83e));
    strand.dispose();

    const leafCount = Math.max(4, Math.floor(len * 3.5));
    for (let li = 0; li < leafCount; li++) {
      const f = (li + 0.5) / leafCount;
      const side = li % 2 === 0 ? 1 : -1;
      const b = buildLeafPadBlade(0.16, 0.28, 0.08);
      b.rotateZ(side * 0.42);
      b.rotateY(side * 1.15);
      b.translate(vx + side * 0.06, topY - len * f, 0.20);
      leafParts.push(paintVertexGradient(b, 0x3a8c2d, 0x90e052));
      b.dispose();
    }
  }

  const leafMesh = new THREE.Mesh(mergeSafe(leafParts), makeLeafCrownMat(textures, windUniform));
  leafMesh.name = 'OverstoryLeaves';
  group.add(leafMesh);
  return group;
}

/**
 * Chunky, hand-sculpted teardrop clay leaf-scale petal (~0.24m x 0.26m) draping
 * down over floor & terrace lips in 3D relief. Smooth normals baked before un-indexing.
 */
export function buildCanopyRimLeafPetalGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.5, 10, 8);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Map v in [0..1] top shoulder -> hanging rounded tip (-Y)
    const v = 0.5 - y;
    const widthProfile = Math.sin(Math.pow(Math.max(0, Math.min(1, v)), 0.72) * Math.PI);
    const px = x * 0.26 * (0.42 + 0.88 * widthProfile);
    const py = -v * 0.28 + 0.04;
    // Gentle outward pillow dome + slight midrib crease + soft downward-curling tip
    const midrib = Math.exp(-Math.pow(px / 0.028, 2)) * 0.026 * (1.0 - v * 0.45);
    const domeZ = (z > 0 ? z * 0.14 : z * 0.06) + Math.sin(v * Math.PI) * 0.038 + midrib;
    const tipCurl = -0.022 * v * v;
    pos.setXYZ(i, px, py, domeZ + tipCurl);
  }
  const painted = paintVertexGradient(geo, 0xa4f25e, 0x2f7d27);
  // Flip vertex colors to match hanging orientation (top tucked base darker -> bottom sunlit tip brighter!)
  const pAttr = painted.attributes.position as THREE.BufferAttribute;
  const cAttr = painted.attributes.color as THREE.BufferAttribute;
  const cBase = new THREE.Color(0x2f7d27);
  const cMid = new THREE.Color(0x5ec63c);
  const cTip = new THREE.Color(0xa4f25e);
  const tmp = new THREE.Color();
  for (let i = 0; i < pAttr.count; i++) {
    const py = pAttr.getY(i);
    const pz = pAttr.getZ(i);
    const v = Math.max(0, Math.min(1, (0.04 - py) / 0.28));
    if (v < 0.52) tmp.copy(cBase).lerp(cMid, v / 0.52);
    else tmp.copy(cMid).lerp(cTip, (v - 0.52) / 0.48);
    // Warm sunlit front pillow lift vs cool tucked underside
    const frontLift = pz > 0 ? 1.06 : 0.72;
    tmp.multiplyScalar(frontLift);
    cAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  geo.dispose();
  return painted;
}

/**
 * Pillowy sculpted mossy cliff-shelf cushion tucked midway down clay soil faces.
 */
export function buildCliffMossLedgeGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.0, 0.04, 0.20, 0.085, 0.14],
    [-0.17, -0.015, 0.025, 0.14, 0.072, 0.12],
    [0.18, -0.018, 0.02, 0.15, 0.075, 0.11],
    [-0.08, -0.04, 0.075, 0.11, 0.062, 0.09],
    [0.09, -0.045, 0.07, 0.11, 0.060, 0.09],
  ];
  for (let i = 0; i < lobes.length; i++) {
    const [lx, ly, lz, sx, sy, sz] = lobes[i];
    const g = new THREE.SphereGeometry(1.0, 9, 7);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      let x = pos.getX(k);
      let y = pos.getY(k);
      let z = pos.getZ(k);
      const lump = 1.0 + 0.09 * Math.sin(x * 3.8 + i * 1.9) * Math.cos(z * 4.1 - y * 2.4);
      x *= sx * lump;
      y *= (y < 0 ? sy * 1.15 : sy * 0.85) * lump;
      z *= sz * lump;
      pos.setXYZ(k, x + lx, y + ly, z + lz);
    }
    parts.push(paintVertexGradient(g, 0x378529, 0x8ee654));
    g.dispose();
  }
  return mergeSafe(parts);
}

/**
 * Richly silhouetted ancient forest giant replacing simple poles in distant mist.
 */
export function buildCanopyDistantGroveProto(textures: CanopyTextureSet): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyDistantGroveProto';

  const parts: THREE.BufferGeometry[] = [];
  const trunk = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(0, -2.45, 0),
      new THREE.Vector3(0.24, 0.45, 0.06),
      new THREE.Vector3(-0.20, 3.25, -0.04),
      new THREE.Vector3(0.06, 5.25, 0.02),
    ],
    1.32,
    0.44,
    12,
    10,
    0.14,
    6,
  );
  parts.push(paintVertexGradient(trunk, 0x765e40, 0x8fa66a, 0x6ea35c, 0.34));
  trunk.dispose();

  // 4 sweeping flared buttress roots anchoring deeply behind horizon hills
  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + 0.42;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const root = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(dx * 0.48, 1.55, dz * 0.48),
        new THREE.Vector3(dx * 1.35, -0.15, dz * 1.05),
        new THREE.Vector3(dx * 2.15, -2.35, dz * 1.65),
      ],
      0.52,
      0.20,
      8,
      7,
      0.10,
      4,
    );
    parts.push(paintVertexGradient(root, 0x685236, 0x889e64, 0x6ea35c, 0.42));
    root.dispose();
  }

  // 2 upward-forking cathedral limbs into the canopy dome
  for (const side of [-1, 1]) {
    const limb = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(side * 0.14, 3.35, 0.0),
        new THREE.Vector3(side * 1.15, 4.35, side * 0.14),
        new THREE.Vector3(side * 2.25, 5.15, side * 0.08),
      ],
      0.34,
      0.16,
      8,
      7,
      0.08,
      4,
    );
    parts.push(paintVertexGradient(limb, 0x765e40, 0x8fa66a, 0x6ea35c, 0.28));
    limb.dispose();
  }

  const canopySpecs: Array<[number, number, number, number, number, number, number]> = [
    [0.0, 5.85, 0.0, 2.35, 1.65, 0.88, 1.12],
    [-2.25, 5.15, 0.18, 1.80, 1.48, 0.78, 0.96],
    [2.30, 5.30, -0.10, 1.85, 1.46, 0.78, 0.96],
    [-1.10, 6.45, -0.18, 1.55, 1.32, 0.72, 0.90],
    [1.15, 6.50, -0.14, 1.58, 1.35, 0.74, 0.92],
  ];
  for (let i = 0; i < canopySpecs.length; i++) {
    const [cx, cy, cz, r, sx, sy, sz] = canopySpecs[i];
    const puff = buildSculptedLeafCluster(r, sx, sy, sz, 21.7 + i * 3.1);
    puff.translate(cx, cy, cz);
    parts.push(paintVertexGradient(puff, 0x6ea35c, 0xbadf8e));
    puff.dispose();
  }

  const mat = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    map: textures.feltWoolAlbedo || null,
    normalMap: textures.feltWoolNormal || null,
    normalScale: 0.42,
    wrap: 0.48,
    shadowTint: '#84B07A',
    shadowTintStrength: 0.26,
    rimColor: '#F4FAC8',
    coolRimColor: '#B8DEAA',
    rimStrength: 0.30,
    rimPower: 1.9,
    envFill: 0.34,
  });
  const mesh = new THREE.Mesh(mergeSafe(parts), mat);
  mesh.name = 'DistantGroveSilhouette';
  group.add(mesh);
  return group;
}

/**
 * Sculpted floating `leaf_platform` cap & braided bark-root underside overlay.
 * Uses vertex colors on existing `skirtClayMat` (`MeshLambertMaterial`, 0 new WebGLPrograms).
 */
export function buildCanopyLeafPlatformGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const halfW = Math.max(0.45, w3 * 0.5);
  const topY = h3 * 0.5;

  // Braided warm bark root bowl tucked cleanly under the leaf crown
  const barkSlab = new THREE.BoxGeometry(w3 * 0.90, h3 * 0.56, 0.72, 6, 3, 2);
  barkSlab.translate(0, -h3 * 0.16, 0);
  const bPos = barkSlab.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const px = bPos.getX(i);
    const py = bPos.getY(i);
    const pz = bPos.getZ(i);
    const uX = Math.abs(px) / Math.max(0.01, w3 * 0.45);
    const bowl = py < -h3 * 0.14 ? 0.86 - 0.10 * uX * uX : 1.0 - 0.04 * uX * uX;
    const roundEnd = uX > 0.82 ? -0.05 * Math.pow((uX - 0.82) / 0.18, 2) : 0;
    bPos.setXYZ(i, px * bowl, py + Math.sin(px * 4.2) * 0.020 + roundEnd, pz * bowl);
  }
  parts.push(paintVertexGradient(barkSlab, 0x452b18, 0x744d2e, 0x58a83c, 0.24));
  barkSlab.dispose();

  // Pillowy rounded mossy cushion top (beveled corners, zero harsh box edge!)
  const pad = new THREE.BoxGeometry(w3 * 1.02, 0.18, 0.90, 10, 3, 4);
  const pPos = pad.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    let px = pPos.getX(i);
    let py = pPos.getY(i);
    let pz = pPos.getZ(i);
    const nx = Math.abs(px) / Math.max(0.01, w3 * 0.51);
    const nz = Math.abs(pz) / 0.45;
    const edgeDrop = Math.pow(Math.max(0, Math.max(nx, nz) - 0.65) / 0.35, 2) * 0.055;
    const roundPinch = 1.0 - 0.08 * Math.pow(Math.abs(py) / 0.09, 2);
    px *= roundPinch;
    pz *= roundPinch;
    py = py + topY - 0.05 - edgeDrop + (py > 0 ? 0.02 * Math.cos(nx * 1.4) : 0);
    pPos.setXYZ(i, px, py, pz);
  }
  parts.push(paintVertexGradient(pad, 0x357f26, 0x7ad948));
  pad.dispose();

  // 2 staggered rows of chunky rounded overlapping teardrop clay leaf-scales draping around the rim
  const petalBase = buildCanopyRimLeafPetalGeo();
  const step = 0.22;
  const nCols = Math.max(4, Math.floor((w3 - 0.16) / step) + 1);
  for (const zSign of [1, -1]) {
    for (let i = 0; i < nCols; i++) {
      const lx = -halfW + 0.14 + (i / Math.max(1, nCols - 1)) * (halfW * 2 - 0.28);
      const upper = petalBase.clone();
      upper.scale(0.95, 0.86, 0.88);
      upper.rotateX(-0.14);
      if (zSign < 0) upper.rotateY(Math.PI);
      upper.translate(lx, topY - 0.03, zSign * 0.42);
      parts.push(upper);

      if (i < nCols - 1) {
        const lower = petalBase.clone();
        lower.scale(0.90, 0.82, 0.84);
        lower.rotateX(-0.10);
        if (zSign < 0) lower.rotateY(Math.PI);
        lower.translate(lx + step * 0.48, topY - 0.11, zSign * 0.39);
        // Slightly richer deep emerald shade on staggered lower leaf tier
        const cAttr = lower.attributes.color as THREE.BufferAttribute;
        for (let k = 0; k < cAttr.count; k++) {
          cAttr.setXYZ(k, cAttr.getX(k) * 0.78, cAttr.getY(k) * 0.84, cAttr.getZ(k) * 0.76);
        }
        parts.push(lower);
      }
    }
  }
  petalBase.dispose();

  return mergeSafe(parts);
}

/**
 * Populates World 1B Canopy Glade panoramic forest depth (replaces snowy alpine peaks & waterwheels).
 */
export function enqueueCanopyGladeBackdrop(
  worldW3d: number,
  batcher: CanopyBatcherLike,
  models: Record<string, THREE.Group | null>,
): void {
  const compose = (
    x: number,
    y: number,
    z: number,
    ry: number,
    sx: number,
    sy: number,
    sz: number,
  ): THREE.Matrix4 => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0));
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
    return m;
  };

  const minX = -10.0;
  const maxX = worldW3d + 10.0;

  // 1. Far misty ancient forest trunks replacing alpine peaks (z = -14..-23)
  if (models.canopy_distant_grove) {
    let gx = minX - 2.0;
    let gi = 0;
    while (gx <= maxX + 4.0) {
      const gz = -14.8 - (gi % 2) * 5.2 - hashU(307, gi, 3) * 2.8;
      const gs = 1.05 + hashU(307, gi, 7) * 0.58;
      const gy = -3.8 + hashU(307, gi, 11) * 0.6;
      const tint = new THREE.Color(gi % 2 === 0 ? '#CCE0B0' : '#B2CFA2');
      const tilt = new THREE.Matrix4().makeRotationZ(gi % 2 === 0 ? 0.04 : -0.04);
      const gm = compose(gx, gy, gz, (hashU(307, gi, 13) - 0.5) * 0.95, gs * 1.18, gs * 1.14, gs);
      gm.multiply(tilt);
      batcher.add(
        'canopy_distant_grove',
        gm,
        { color: tint, castShadow: false, receiveShadow: false },
      );
      gx += 6.2 + hashU(307, gi, 17) * 3.0;
      gi++;
    }
  }

  // 2. Mossy forest floor rolling hills (deep emerald ridges framing lower horizon)
  if (models.hill_mound_striped) {
    let hx = minX;
    let hi = 0;
    while (hx <= maxX + 2.0) {
      const hz = -7.2 - (hi % 2) * 3.2 - hashU(419, hi, 3) * 1.8;
      const hsX = 3.4 + hashU(419, hi, 7) * 1.4;
      const hsY = 1.35 + hashU(419, hi, 11) * 0.45;
      batcher.add(
        'hill_mound_striped',
        compose(hx, -2.65 + (hi % 2) * 0.35, hz, (hashU(419, hi, 13) - 0.5) * 0.5, hsX, hsY, hsX * 0.9),
        { color: new THREE.Color('#479440'), castShadow: false, receiveShadow: false },
      );
      hx += 4.8 + hashU(419, hi, 19) * 2.2;
      hi++;
    }
  }

  // 3. Mid-depth hero gnarled cathedral canopy trees framing sunlit glade openings
  if (models.canopy_arch_tree) {
    let tx = -1.6;
    let ti = 0;
    while (tx <= worldW3d + 2.5) {
      const tz = -4.2 - (ti % 2) * 2.4 - hashU(521, ti, 3) * 1.1;
      const ts = 0.90 + hashU(521, ti, 7) * 0.26;
      const ty = -0.82 + (ti % 2) * 0.20;
      const ry = (ti % 2 === 0 ? 0.16 : -0.20) + (hashU(521, ti, 11) - 0.5) * 0.20;
      const m = compose(tx, ty, tz, ry, ts, ts, ts);
      const tilt = new THREE.Matrix4().makeRotationZ(ti % 2 === 0 ? -0.05 : 0.05);
      m.multiply(tilt);
      batcher.add('canopy_arch_tree', m, { color: new THREE.Color('#FFFFFF'), castShadow: false, receiveShadow: false });
      // Companion red spotted toadstool framing trunk root base
      if (models.mushroom_red && hashU(521, ti, 19) > 0.35) {
        const ms = 0.95 + hashU(521, ti, 23) * 0.32;
        batcher.add(
          'mushroom_red',
          compose(tx + (ti % 2 === 0 ? 0.92 : -0.92), ty + 0.08, tz + 0.62, hashU(521, ti, 29) * Math.PI, ms, ms, ms),
          { color: new THREE.Color('#FFFFFF'), castShadow: false, receiveShadow: false },
        );
      }
      tx += 7.8 + hashU(521, ti, 31) * 2.8;
      ti++;
    }
  }

  // 4. Upper recessed overstory boughs + hanging leafy vines framing golden sunbeam corridors
  if (models.canopy_overstory_bough) {
    let bx = 2.6;
    let bi = 0;
    while (bx <= worldW3d + 1.0) {
      const by = 5.35 + (bi % 2) * 0.55;
      const bz = -1.95 - (bi % 2) * 0.85;
      const bs = 0.92 + hashU(617, bi, 5) * 0.22;
      batcher.add(
        'canopy_overstory_bough',
        compose(bx, by, bz, (bi % 2 === 0 ? 0.08 : -0.10), bs * (bi % 2 === 0 ? 1 : -1), bs, bs),
        { color: new THREE.Color('#FFFFFF'), castShadow: false, receiveShadow: false },
      );
      bx += 7.2 + hashU(617, bi, 11) * 2.6;
      bi++;
    }
  }
}
