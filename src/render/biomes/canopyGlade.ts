/**
 * Procedural Sculpted-Clay Biome Kit: World 2 — Canopy Glade
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` shader materials with baked vertex AO + seamless 512x512
 * Canopy Glade PBR WebP textures (`canopy_leaf_*`, `canopy_bark_*`).
 */
import * as THREE from 'three';
import { createBackdropClayMaterial } from '../dioramaScene';
import {
  hashU,
  mergeSafe as mergeSafeBase,
  paintVertexGradient as paintVertexGradientBase,
} from './clayKitUtils';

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

function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  accentMossHex?: number,
  mossStrength = 0,
): THREE.BufferGeometry {
  return paintVertexGradientBase(src, cBottom, cTop, {
    gamma: 0.78,
    aoMin: 0.80,
    aoSpan: 0.24,
    uvScale: 0.45,
    accentMossHex,
    mossStrength,
  });
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeSafeBase(parts, 'canopyGlade');
}

function buildFlutedCurvedLimb(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  fluteAmp: number,
  fluteFreq: number,
  rootFlare = true,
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
    const flare = rootFlare && u < 0.2 ? Math.pow(1 - u / 0.2, 2.0) * 0.48 : 0.0;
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
  bottomScale = 0.68,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 9, 6);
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
    y *= (y < 0 ? bottomScale : 1.04) * scaleY * lobe;
    z *= scaleZ * lobe;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildLeafPadBlade(w: number, len: number, droop: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.5, 5, 3);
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

function makeBarkMat(
  textures: CanopyTextureSet,
  windUniform: { value: number },
  useNormal = true,
): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    map: textures.canopyBarkAlbedo || null,
    normalMap: useNormal ? textures.canopyBarkNormal || null : null,
    normalScale: useNormal ? 0.78 : 0,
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

function makeLeafCrownMat(
  textures: CanopyTextureSet,
  windUniform: { value: number },
  useNormal = true,
): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    map: textures.canopyLeafAlbedo || null,
    normalMap: useNormal ? textures.canopyLeafNormal || null : null,
    normalScale: useNormal ? 0.72 : 0,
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

  const barkMesh = new THREE.Mesh(mergeSafe(barkParts), makeBarkMat(textures, windUniform, false));
  barkMesh.name = 'CanopyArchBark';
  barkMesh.castShadow = false;
  barkMesh.receiveShadow = false;
  group.add(barkMesh);

  // Multi-tiered sculpted clay leaf-crown canopies + shingle leaf-rosette rims + braided vine swags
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
    const puff = buildSculptedLeafCluster(rad, sx, sy, sz, seed, 0.76);
    puff.translate(cx, cy, cz);
    const colBot = i % 2 === 0 ? 0x2f7e29 : 0x368b2f;
    const colTop = i >= 5 ? 0xa3ee5d : 0x89dc4b;
    leafParts.push(paintVertexGradient(puff, colBot, colTop));
    puff.dispose();
  }

  // Two subtle mossy bark cushions tucked into the trunk fork and lower flare
  const barkMossSpecs: Array<[number, number, number, number, number, number, number]> = [
    [0.02, 3.68, 0.34, 0.34, 0.14, 0.22, 0.18],
    [-0.46, 0.42, 0.46, 0.28, 0.11, 0.18, -0.22],
  ];
  for (let mi = 0; mi < barkMossSpecs.length; mi++) {
    const [mx, my, mz, sx, sy, sz, rz] = barkMossSpecs[mi];
    const cushion = buildSculptedLeafCluster(0.75, sx, sy, sz, 31.2 + mi * 4.3, 0.85);
    cushion.rotateZ(rz);
    cushion.translate(mx, my, mz);
    leafParts.push(paintVertexGradient(cushion, 0x3f8f30, 0x8de052));
    cushion.dispose();
  }

  // 2 overlapping shingle tiers of chunky teardrop clay leaf rosettes nested tightly around crown undersides
  const crownPetal = buildCanopyRimLeafPetalGeo();
  const cBase = new THREE.Color(0x3e8c2e);
  const cTop = new THREE.Color(0x9be858);
  const cTmp = new THREE.Color();
  const tintCrownPetal = (geo: THREE.BufferGeometry, shade: number) => {
    const posA = geo.attributes.position as THREE.BufferAttribute;
    const colA = geo.attributes.color as THREE.BufferAttribute;
    for (let k = 0; k < posA.count; k++) {
      const py = posA.getY(k);
      const t = Math.max(0, Math.min(1, (0.04 - py) / 0.30));
      cTmp.copy(cBase).lerp(cTop, Math.pow(t, 0.82)).multiplyScalar(shade);
      colA.setXYZ(k, cTmp.r, cTmp.g, cTmp.b);
    }
  };

  for (let i = 0; i < 5; i++) {
    const [cx, cy, cz, rad, sx, sy, sz] = crownSpecs[i];
    const rx = rad * sx * 0.94;
    const rz = rad * sz * 0.90;
    const rimY = cy - rad * sy * 0.28;
    const upperN = i === 0 ? 5 : i <= 2 ? 4 : 3;
    for (let k = 0; k < upperN; k++) {
      const f = k / (upperN - 1);
      const ang = -1.18 + f * 2.36 + (hashU(701, i, k) - 0.5) * 0.14;
      const px = cx + Math.sin(ang) * rx;
      const pz = cz + Math.cos(ang) * rz;
      const sc = (i === 0 ? 1.72 : i <= 2 ? 1.52 : 1.32) * (0.88 + hashU(703, i, k) * 0.22);
      const pUp = crownPetal.clone();
      tintCrownPetal(pUp, 0.96 + hashU(709, i, k) * 0.10);
      pUp.scale(sc, sc * 0.92, sc);
      pUp.rotateX(-0.12 - hashU(711, i, k) * 0.10);
      pUp.rotateY(ang * 0.85);
      pUp.rotateZ((hashU(719, i, k) - 0.5) * 0.18);
      pUp.translate(px, rimY + 0.36 + (hashU(727, i, k) - 0.5) * 0.06, pz);
      leafParts.push(pUp);

      if (k < upperN - 1) {
        const angL = ang + (2.36 / Math.max(1, upperN - 1)) * 0.5;
        const pxL = cx + Math.sin(angL) * (rx * 0.92);
        const pzL = cz + Math.cos(angL) * (rz * 0.88);
        const scL = sc * 0.88;
        const pLow = crownPetal.clone();
        tintCrownPetal(pLow, 0.80 + hashU(733, i, k) * 0.08);
        pLow.scale(scL, scL * 0.94, scL);
        pLow.rotateX(-0.08 - hashU(739, i, k) * 0.08);
        pLow.rotateY(angL * 0.85);
        pLow.rotateZ((hashU(743, i, k) - 0.5) * 0.18);
        pLow.translate(pxL, rimY + 0.14, pzL);
        leafParts.push(pLow);
      }
    }
  }
  crownPetal.dispose();

  // 2 braided leafy vine swags draping gracefully between trunk and overarching boughs
  const swagCurves: THREE.Vector3[][] = [
    [
      new THREE.Vector3(-0.14, 3.65, 0.24),
      new THREE.Vector3(-0.78, 3.38, 0.34),
      new THREE.Vector3(-1.42, 3.74, 0.32),
      new THREE.Vector3(-1.95, 4.70, 0.24),
    ],
    [
      new THREE.Vector3(0.14, 3.88, 0.22),
      new THREE.Vector3(0.76, 3.62, 0.32),
      new THREE.Vector3(1.38, 4.02, 0.30),
      new THREE.Vector3(1.88, 4.92, 0.24),
    ],
  ];
  for (let si = 0; si < swagCurves.length; si++) {
    const pts = swagCurves[si];
    const vineCurve = new THREE.CatmullRomCurve3(pts);
    const stem = buildFlutedCurvedLimb(pts, 0.044, 0.030, 10, 6, 0.14, 3);
    leafParts.push(paintVertexGradient(stem, 0x2c6e26, 0x5ab83e));
    stem.dispose();

    const leafCount = 7;
    const ptTmp = new THREE.Vector3();
    for (let li = 0; li < leafCount; li++) {
      const u = (li + 0.5) / leafCount;
      vineCurve.getPointAt(u, ptTmp);
      const side = li % 2 === 0 ? 1 : -1;
      const b = buildLeafPadBlade(0.20, 0.36, 0.11);
      b.rotateZ(side * 0.48);
      b.rotateY(side * 1.12 + (si === 0 ? -0.25 : 0.25));
      b.translate(ptTmp.x + side * 0.04, ptTmp.y - 0.02, ptTmp.z + 0.04);
      leafParts.push(paintVertexGradient(b, 0x3b8e2e, 0x96e654));
      b.dispose();

      // Delicate ivory-gold woodland blossom tucked along alternating vine garland nodes
      if (li % 2 === 1) {
        const bl = new THREE.SphereGeometry(0.088, 7, 5);
        bl.scale(1.15, 0.72, 1.0);
        bl.translate(ptTmp.x + side * 0.08, ptTmp.y + 0.02, ptTmp.z + 0.14);
        leafParts.push(paintVertexGradient(bl, 0xf2c868, 0xfff8dc));
        bl.dispose();
      }
    }
  }

  const leafMesh = new THREE.Mesh(mergeSafe(leafParts), makeLeafCrownMat(textures, windUniform, false));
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

  const barkMesh = new THREE.Mesh(mergeSafe(barkParts), makeBarkMat(textures, windUniform, false));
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

  const leafMesh = new THREE.Mesh(mergeSafe(leafParts), makeLeafCrownMat(textures, windUniform, false));
  leafMesh.name = 'OverstoryLeaves';
  group.add(leafMesh);
  return group;
}

/**
 * Chunky, hand-sculpted teardrop clay leaf-scale petal (~0.30m x 0.30m) draping
 * down over floor & terrace lips in 3D relief. Smooth normals baked before un-indexing.
 */
export function buildCanopyRimLeafPetalGeo(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.5, 6, 5);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Map v in [0..1] top shoulder -> hanging rounded tip (-Y)
    const v = 0.5 - y;
    const widthProfile = Math.sin(Math.pow(Math.max(0, Math.min(1, v)), 0.72) * Math.PI);
    const px = x * 0.30 * (0.42 + 0.88 * widthProfile);
    const py = -v * 0.30 + 0.04;
    // Fuller outward pillow dome + slight midrib crease + soft downward-curling tip
    const midrib = Math.exp(-Math.pow(px / 0.030, 2)) * 0.028 * (1.0 - v * 0.45);
    const domeZ = (z > 0 ? z * 0.16 : z * 0.06) + Math.sin(v * Math.PI) * 0.044 + midrib;
    const tipCurl = -0.024 * v * v;
    pos.setXYZ(i, px, py, domeZ + tipCurl);
  }
  const painted = paintVertexGradient(geo, 0xdcf788, 0x6ba642);
  // Flip vertex colors to match hanging orientation (top tucked base warm mossy -> bottom sunlit tip bright chartreuse!)
  const pAttr = painted.attributes.position as THREE.BufferAttribute;
  const cAttr = painted.attributes.color as THREE.BufferAttribute;
  const cBase = new THREE.Color(0x6ba642);
  const cMid = new THREE.Color(0xa8e05c);
  const cTip = new THREE.Color(0xdcf788);
  const tmp = new THREE.Color();
  for (let i = 0; i < pAttr.count; i++) {
    const py = pAttr.getY(i);
    const pz = pAttr.getZ(i);
    const v = Math.max(0, Math.min(1, (0.04 - py) / 0.30));
    if (v < 0.52) tmp.copy(cBase).lerp(cMid, v / 0.52);
    else tmp.copy(cMid).lerp(cTip, (v - 0.52) / 0.48);
    // Warm sunlit front pillow lift vs softly tucked underside
    const frontLift = pz > 0 ? 1.08 : 0.78;
    tmp.multiplyScalar(frontLift);
    cAttr.setXYZ(i, tmp.r, tmp.g, tmp.b);
  }
  geo.dispose();
  return painted;
}

/**
 * Asymmetric sinuous gnarled forest root knot alternating with the curled root fan
 * so Canopy Glade cliffs never look stamped with identical repeating roots.
 */
export function buildCanopyGnarledRootGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rootA = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(-0.08, -0.04, 0.04),
      new THREE.Vector3(0.06, -0.22, 0.11),
      new THREE.Vector3(0.28, -0.46, 0.09),
      new THREE.Vector3(0.46, -0.78, 0.03),
    ],
    0.072,
    0.018,
    10,
    7,
    0.10,
    4,
    false,
  );
  parts.push(paintVertexGradient(rootA, 0x5a361d, 0x9c6d44, 0x6ab846, 0.30));
  rootA.dispose();

  const rootB = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(-0.02, -0.05, 0.05),
      new THREE.Vector3(-0.18, -0.26, 0.12),
      new THREE.Vector3(-0.32, -0.50, 0.08),
      new THREE.Vector3(-0.42, -0.74, 0.02),
    ],
    0.058,
    0.015,
    9,
    6,
    0.09,
    3,
    false,
  );
  parts.push(paintVertexGradient(rootB, 0x5a361d, 0x9c6d44, 0x6ab846, 0.28));
  rootB.dispose();

  const knuckle = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(0.04, -0.14, 0.08),
      new THREE.Vector3(-0.04, -0.34, 0.14),
      new THREE.Vector3(0.08, -0.54, 0.06),
    ],
    0.040,
    0.012,
    7,
    6,
    0.08,
    3,
    false,
  );
  parts.push(paintVertexGradient(knuckle, 0x5a361d, 0x9c6d44, 0x6ab846, 0.34));
  knuckle.dispose();

  return mergeSafe(parts);
}

/**
 * Organic asymmetric moss-draped strata rock shelf embedded flush into cliff faces
 * (replaces flat floating lime cushions with weathered clay stone + draping moss apron).
 */
export function buildCliffMossLedgeGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // 3 chunky overlapping weathered woodland-slate outcrop rocks protruding clearly & tapering back into -Z
  const stoneSpecs: Array<[number, number, number, number, number, number, number, number]> = [
    [0.0, -0.065, 0.025, 0.44, 0.155, 0.22, 0.04, -0.04],
    [-0.31, -0.095, 0.010, 0.29, 0.128, 0.19, -0.10, 0.06],
    [0.32, -0.085, 0.005, 0.25, 0.120, 0.18, 0.12, 0.04],
  ];
  for (let i = 0; i < stoneSpecs.length; i++) {
    const [sx, sy, sz, rx, ry, rz, rotZ, rotX] = stoneSpecs[i];
    const g = new THREE.DodecahedronGeometry(1.0, 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      let x = pos.getX(k);
      let y = pos.getY(k);
      let z = pos.getZ(k);
      const rough = 1.0 + 0.11 * Math.sin(x * 3.8 + i * 2.1) * Math.cos(y * 4.4 - z * 3.2);
      const backPinch = z < 0 ? 1.0 - 0.16 * (-z) : 1.0;
      x *= rx * rough * backPinch;
      y *= (y > 0.15 ? ry * 0.68 : ry * 1.06) * rough;
      z *= (z < 0 ? rz * 1.25 : rz * 0.92) * rough;
      pos.setXYZ(k, x, y, z);
    }
    g.rotateZ(rotZ);
    g.rotateX(rotX);
    g.translate(sx, sy, sz);
    parts.push(paintVertexGradient(g, 0x5a625c, 0x989c90));
    g.dispose();
  }

  // Single continuous organically undulating velvet moss carpet draped snugly across the stone crowns
  const carpet = new THREE.SphereGeometry(1.0, 16, 10);
  const cPos = carpet.attributes.position as THREE.BufferAttribute;
  for (let k = 0; k < cPos.count; k++) {
    let x = cPos.getX(k);
    let y = cPos.getY(k);
    let z = cPos.getZ(k);
    const lipWave = 0.028 * Math.sin(x * 5.2 + 0.4) + 0.016 * Math.cos(x * 8.5 - 0.6);
    const frontBias = z > 0 ? 1.0 : 0.35;
    x *= 0.56;
    y = (y > 0 ? y * 0.088 : y * 0.072 - Math.max(0, lipWave) * frontBias) + 0.062 + lipWave * 0.45 * frontBias;
    z = (z < 0 ? z * 0.14 : z * 0.17) + 0.028;
    cPos.setXYZ(k, x, y, z);
  }
  parts.push(paintVertexGradient(carpet, 0x3c842a, 0x80ce48));
  carpet.dispose();

  return mergeSafe(parts);
}

/**
 * Wide undulating mossy woodland bank topped with soft shrub/fern cushions
 * replacing World 1's smooth striped meadow dome hills behind Canopy Glade.
 */
export function buildCanopyUnderstoryRidgeProto(textures: CanopyTextureSet): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyUnderstoryRidgeProto';

  const parts: THREE.BufferGeometry[] = [];
  // Multi-humped rolling bank (~3.6m wide x ~1.55m tall)
  const humps: Array<[number, number, number, number, number, number, number]> = [
    [0.0, 0.15, 0.0, 1.38, 0.92, 0.82, 1.4],
    [-1.12, -0.05, 0.10, 1.05, 0.76, 0.72, 3.1],
    [1.14, 0.02, -0.08, 1.08, 0.80, 0.74, 4.9],
    [-0.48, 0.36, -0.14, 0.76, 0.62, 0.64, 6.2],
    [0.54, 0.28, 0.12, 0.72, 0.58, 0.62, 7.8],
  ];
  for (let i = 0; i < humps.length; i++) {
    const [hx, hy, hz, sx, sy, sz, seed] = humps[i];
    const mound = buildSculptedLeafCluster(1.0, sx, sy, sz, seed, 0.86);
    mound.translate(hx, hy, hz);
    parts.push(paintVertexGradient(mound, 0x447c3c, 0x7eb85a));
    mound.dispose();
  }

  // Soft sculpted shrub & fern-tuft cushions crowning the ridge crest
  const tufts: Array<[number, number, number, number, number, number]> = [
    [-1.38, 0.58, 0.18, 0.42, 0.30, 0.34],
    [-0.64, 0.92, 0.08, 0.46, 0.32, 0.36],
    [0.10, 1.02, 0.12, 0.50, 0.34, 0.38],
    [0.82, 0.86, 0.06, 0.44, 0.30, 0.34],
    [1.46, 0.56, 0.12, 0.38, 0.26, 0.30],
  ];
  for (let i = 0; i < tufts.length; i++) {
    const [tx, ty, tz, sx, sy, sz] = tufts[i];
    const shrub = buildSculptedLeafCluster(0.92, sx, sy, sz, 15.2 + i * 2.7, 0.80);
    shrub.translate(tx, ty, tz);
    parts.push(paintVertexGradient(shrub, 0x4c8a40, 0x8ec864));
    shrub.dispose();
  }

  // Subtle arching fern blades flanking crest shoulders
  for (const [fx, fy, yaw] of [
    [-0.98, 0.72, -0.55],
    [0.44, 0.92, 0.42],
    [1.18, 0.68, 0.72],
  ] as const) {
    for (const spread of [-0.45, 0.0, 0.45]) {
      const frond = buildLeafPadBlade(0.24, 0.54, 0.16);
      frond.rotateX(-0.32);
      frond.rotateY(yaw + spread);
      frond.translate(fx, fy, 0.24);
      parts.push(paintVertexGradient(frond, 0x48883e, 0x98d268));
      frond.dispose();
    }
  }

  const mat = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    map: textures.feltWoolAlbedo || null,
    normalMap: null,
    normalScale: 0,
    wrap: 0.48,
    shadowTint: '#5E8E5A',
    shadowTintStrength: 0.24,
    rimColor: '#E6F8B4',
    coolRimColor: '#A2D492',
    rimStrength: 0.28,
    rimPower: 2.0,
    envFill: 0.36,
  });
  const mesh = new THREE.Mesh(mergeSafe(parts), mat);
  mesh.name = 'CanopyUnderstoryRidge';
  group.add(mesh);
  return group;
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
  parts.push(paintVertexGradient(trunk, 0x826d4b, 0xa0b97a, 0x79ae62, 0.32));
  trunk.dispose();

  // 4 sweeping buttress roots anchored smoothly INSIDE the trunk (eliminating sharp shoulder notches)
  for (let r = 0; r < 4; r++) {
    const ang = (r / 4) * Math.PI * 2 + 0.42;
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const root = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(dx * 0.14, 2.20, dz * 0.14),
        new THREE.Vector3(dx * 0.95, -0.05, dz * 0.85),
        new THREE.Vector3(dx * 1.95, -2.40, dz * 1.55),
      ],
      0.56,
      0.20,
      9,
      7,
      0.09,
      4,
      false,
    );
    parts.push(paintVertexGradient(root, 0x745f40, 0x98b272, 0x79ae62, 0.38));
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
      false,
    );
    parts.push(paintVertexGradient(limb, 0x826d4b, 0xa0b97a, 0x79ae62, 0.26));
    limb.dispose();
  }

  // 7 softer overlapping leaf-cluster lobes (rounded bottoms, warm sun-drenched sage haze)
  const canopySpecs: Array<[number, number, number, number, number, number, number]> = [
    [0.0, 5.85, 0.0, 2.35, 1.65, 0.88, 1.12],
    [-2.25, 5.15, 0.18, 1.80, 1.48, 0.78, 0.96],
    [2.30, 5.30, -0.10, 1.85, 1.46, 0.78, 0.96],
    [-1.10, 6.45, -0.18, 1.55, 1.32, 0.72, 0.90],
    [1.15, 6.50, -0.14, 1.58, 1.35, 0.74, 0.92],
    [-1.55, 4.78, 0.28, 1.25, 1.24, 0.70, 0.86],
    [1.62, 4.92, 0.22, 1.28, 1.22, 0.70, 0.86],
  ];
  for (let i = 0; i < canopySpecs.length; i++) {
    const [cx, cy, cz, r, sx, sy, sz] = canopySpecs[i];
    const puff = buildSculptedLeafCluster(r, sx, sy, sz, 21.7 + i * 3.1, 0.80);
    puff.translate(cx, cy, cz);
    parts.push(paintVertexGradient(puff, 0x79ae62, 0xd2ec9c));
    puff.dispose();
  }

  // 4 lush misty hanging moss/epiphyte garlands beneath distant boughs
  for (const [vx, topY, len] of [
    [-1.45, 4.75, 2.25],
    [1.55, 4.88, 1.95],
    [-0.78, 5.15, 1.55],
    [0.86, 5.10, 1.65],
  ] as const) {
    const vine = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(vx, topY, 0.22),
        new THREE.Vector3(vx * 0.94, topY - len * 0.5, 0.26),
        new THREE.Vector3(vx * 1.02, topY - len, 0.20),
      ],
      0.095,
      0.038,
      7,
      5,
      0.0,
      2,
    );
    parts.push(paintVertexGradient(vine, 0x6ea858, 0xb8e088));
    vine.dispose();
  }

  const mat = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    map: textures.feltWoolAlbedo || null,
    normalMap: null,
    normalScale: 0,
    wrap: 0.48,
    shadowTint: '#84B07A',
    shadowTintStrength: 0.24,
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

  // Braided warm chocolate bark root bowl tucked cleanly under the leaf crown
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
  parts.push(paintVertexGradient(barkSlab, 0x4d2e18, 0x865634, 0x58a83c, 0.24));
  barkSlab.dispose();

  // Pillowy rounded mossy cushion top with explicit world-scale planar UVs & mottled leaf-scale tint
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
    py = py + topY - 0.05 - edgeDrop + (py > 0 ? 0.022 * Math.cos(nx * 1.4) + 0.008 * Math.sin(px * 4.8) : 0);
    pPos.setXYZ(i, px, py, pz);
  }
  const padPainted = paintVertexGradient(pad, 0x3a8c28, 0x9ae856);
  const pp = padPainted.attributes.position as THREE.BufferAttribute;
  const pn = padPainted.attributes.normal as THREE.BufferAttribute;
  const pc = padPainted.attributes.color as THREE.BufferAttribute;
  const puv = new Float32Array(pp.count * 2);
  for (let i = 0; i < pp.count; i++) {
    const px = pp.getX(i);
    const py = pp.getY(i);
    const pz = pp.getZ(i);
    const ny = pn.getY(i);
    if (Math.abs(ny) > 0.5) {
      puv[i * 2] = (px + w3 * 0.5) * 0.48;
      puv[i * 2 + 1] = (pz + 0.45) * 0.72;
    } else {
      puv[i * 2] = (px + pz) * 0.48;
      puv[i * 2 + 1] = (py - (topY - 0.05)) * 0.72;
    }
    const mottle = 0.88 + 0.14 * Math.sin(px * 5.2) * Math.cos(pz * 4.8);
    pc.setXYZ(
      i,
      Math.min(1, pc.getX(i) * mottle),
      Math.min(1, pc.getY(i) * (0.92 + (mottle - 0.88) * 1.1)),
      Math.min(1, pc.getZ(i) * mottle * 0.96),
    );
  }
  padPainted.setAttribute('uv', new THREE.BufferAttribute(puv, 2));
  parts.push(padPainted);
  pad.dispose();

  // Subtle low pillowy moss-clump accents tucked flush along top edges (handcrafted crown breakup, zero lip bumps)
  const clumpCount = Math.max(2, Math.min(4, Math.round(w3 * 1.15)));
  for (let ci = 0; ci < clumpCount; ci++) {
    const f = clumpCount === 1 ? 0.5 : ci / (clumpCount - 1);
    const cx = -halfW * 0.64 + f * halfW * 1.28 + (hashU(883, ci, 1) - 0.5) * 0.12;
    const cz = (ci % 2 === 0 ? 1 : -1) * (0.24 + hashU(883, ci, 2) * 0.06);
    const sx = 0.22 + hashU(883, ci, 3) * 0.12;
    const sz = 0.14 + hashU(883, ci, 4) * 0.06;
    const clump = buildSculptedLeafCluster(0.75, sx, 0.030, sz, 41.2 + ci * 3.7, 0.55);
    clump.translate(cx, topY - 0.012, cz);
    const clPainted = paintVertexGradient(clump, 0x3b8e29, 0x9ce85c);
    const cp = clPainted.attributes.position as THREE.BufferAttribute;
    const cuv = new Float32Array(cp.count * 2);
    for (let k = 0; k < cp.count; k++) {
      cuv[k * 2] = (cp.getX(k) + w3 * 0.5) * 0.48;
      cuv[k * 2 + 1] = (cp.getZ(k) + 0.45) * 0.72;
    }
    clPainted.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
    parts.push(clPainted);
    clump.dispose();
  }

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
 * 3 rounded woodland slate boulders topped with plush velvet moss blankets (0 new WebGLPrograms).
 */
export function buildCanopyMossBoulderProto(textures: CanopyTextureSet): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyMossBoulderProto';

  const parts: THREE.BufferGeometry[] = [];
  const specs: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.26, 0.0, 0.58, 0.48, 0.50],
    [-0.42, 0.17, 0.14, 0.40, 0.33, 0.36],
    [0.40, 0.15, -0.09, 0.36, 0.30, 0.34],
  ];
  for (let i = 0; i < specs.length; i++) {
    const [cx, cy, cz, rx, ry, rz] = specs[i];
    const rock = new THREE.DodecahedronGeometry(1.0, 1);
    const rp = rock.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < rp.count; k++) {
      let x = rp.getX(k);
      let y = rp.getY(k);
      let z = rp.getZ(k);
      const ridge = 1.0 + 0.09 * Math.sin(x * 3.6 + i * 2.0) * Math.cos(z * 3.2 - i * 1.1);
      const yFlat = y < -0.22 ? y * 0.68 : y;
      x *= rx * ridge;
      y = yFlat * ry * (0.95 + 0.06 * Math.sin(x * 2.4));
      z *= rz * ridge;
      rp.setXYZ(k, x + cx, y + cy, z + cz);
    }
    parts.push(paintVertexGradient(rock, 0x4e5650, 0x868f84));
    rock.dispose();

    // Draped plush velvet moss blanket seated cleanly across each boulder crown
    const moss = new THREE.SphereGeometry(1.0, 12, 8);
    const mp = moss.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < mp.count; k++) {
      let x = mp.getX(k);
      let y = mp.getY(k);
      let z = mp.getZ(k);
      const ang = Math.atan2(z, x);
      const skirtDrop = 0.045 * Math.sin(ang * 4.0 + i * 1.7) + 0.025 * Math.cos(ang * 7.0);
      x *= rx * 0.94;
      z *= rz * 0.94;
      y = (y > 0 ? y * ry * 0.42 : y * ry * 0.16 - skirtDrop) + ry * 0.56;
      mp.setXYZ(k, x + cx, y + cy, z + cz);
    }
    parts.push(paintVertexGradient(moss, 0x3e8f2c, 0x96e854));
    moss.dispose();
  }

  const mat = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    normalMap: textures.canopyBarkNormal || textures.feltWoolNormal || null,
    normalScale: 0.48,
    wrap: 0.46,
    shadowTint: '#36583E',
    shadowTintStrength: 0.22,
    rimColor: '#EAFA9E',
    rimStrength: 0.36,
    bottomBounceColor: '#58A842',
    bottomBounceStrength: 0.22,
    envFill: 0.34,
  });
  const mesh = new THREE.Mesh(mergeSafe(parts), mat);
  mesh.name = 'CanopyMossBoulder';
  group.add(mesh);
  return group;
}

/**
 * Iconic sweeping diagonal gnarled braided bark root wrapped in emerald moss cushions
 * (matches Concept Sheet 1 hero diagonal cliff root!). Zero new WebGLPrograms.
 */
export function buildCanopyCreepingRootProto(textures: CanopyTextureSet): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyCreepingRootProto';

  const parts: THREE.BufferGeometry[] = [];
  // Graceful sinuous S-curve root strictly inside y in [-0.46, +0.20] so it never breaches a terrace leaf rim
  const mainCurvePts = [
    new THREE.Vector3(-0.68, 0.16, 0.02),
    new THREE.Vector3(-0.24, 0.08, 0.11),
    new THREE.Vector3(0.14, -0.14, 0.12),
    new THREE.Vector3(0.58, -0.32, 0.08),
    new THREE.Vector3(0.86, -0.44, 0.01),
  ];
  const mainRoot = buildFlutedCurvedLimb(mainCurvePts, 0.092, 0.024, 16, 8, 0.13, 4, false);
  parts.push(paintVertexGradient(mainRoot, 0x4c2e19, 0x8e5d38, 0x52aa36, 0.30));
  mainRoot.dispose();

  // Secondary root sweeping smoothly downward along the natural flow
  const branchA = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(-0.18, 0.06, 0.10),
      new THREE.Vector3(-0.34, -0.12, 0.11),
      new THREE.Vector3(-0.46, -0.34, 0.04),
    ],
    0.052,
    0.016,
    9,
    6,
    0.10,
    3,
    false,
  );
  parts.push(paintVertexGradient(branchA, 0x4c2e19, 0x845735, 0x52aa36, 0.28));
  branchA.dispose();

  // Trailing rootlet curving gently right-down
  const branchB = buildFlutedCurvedLimb(
    [
      new THREE.Vector3(0.24, -0.16, 0.11),
      new THREE.Vector3(0.48, -0.10, 0.10),
      new THREE.Vector3(0.68, -0.22, 0.03),
    ],
    0.042,
    0.014,
    8,
    6,
    0.10,
    3,
    false,
  );
  parts.push(paintVertexGradient(branchB, 0x4c2e19, 0x845735, 0x52aa36, 0.28));
  branchB.dispose();

  // 3 flatter, softer moss cushions nestled flush along the upper curves of the root
  const cushions: Array<[number, number, number, number, number, number, number]> = [
    [-0.28, 0.12, 0.12, 0.22, 0.058, 0.10, -0.22],
    [0.12, -0.09, 0.13, 0.20, 0.056, 0.10, -0.44],
    [0.52, -0.28, 0.09, 0.16, 0.052, 0.09, -0.36],
  ];
  for (let i = 0; i < cushions.length; i++) {
    const [mx, my, mz, sx, sy, sz, rz] = cushions[i];
    const c = buildSculptedLeafCluster(0.75, sx, sy, sz, 51.4 + i * 3.1, 0.60);
    c.rotateZ(rz);
    c.translate(mx, my, mz);
    parts.push(paintVertexGradient(c, 0x449830, 0x92e452));
    c.dispose();
  }

  const mesh = new THREE.Mesh(mergeSafe(parts), makeBarkMat(textures, { value: 0 }));
  mesh.name = 'CanopyCreepingRoot';
  group.add(mesh);
  return group;
}

/**
 * Upright fan of 5 tall, gracefully arching botanical clay fern fronds growing upward (+Y)
 * framing lower diorama corners & stream banks strictly below playable lane.
 */
export function buildCanopyForegroundFernProto(windUniform: { value: number }): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyForegroundFernProto';

  const parts: THREE.BufferGeometry[] = [];
  // Compact mossy root crown anchored at y=0
  const crown = buildSculptedLeafCluster(0.18, 1.0, 0.48, 0.85, 63.1, 0.6);
  crown.translate(0, 0.03, 0);
  parts.push(paintVertexGradient(crown, 0x246a22, 0x56b43c));
  crown.dispose();

  const buildUprightFernFrondGeo = (len: number, width: number, archX: number, archZ: number, segs = 5): THREE.BufferGeometry => {
    const frondParts: THREE.BufferGeometry[] = [];
    // Tapered central rachis growing upward along +Y
    const spine = new THREE.BoxGeometry(width * 0.11, len, 0.022, 1, segs, 1);
    spine.translate(0, len * 0.5, 0);
    const sp = spine.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const y = sp.getY(i);
      const t = Math.max(0, Math.min(1, y / len));
      sp.setXYZ(i, sp.getX(i) * (1.0 - t * 0.68) + archX * t * t, y, sp.getZ(i) + archZ * t * t);
    }
    frondParts.push(paintVertexGradient(spine, 0x226a22, 0x72ca3c));
    spine.dispose();

    // 6 paired sculpted pinnae leaflets angled upward along the stem
    const pairs = 6;
    for (let pi = 0; pi < pairs; pi++) {
      const t = 0.18 + (pi / pairs) * 0.74;
      const env = Math.sin(Math.pow(t, 0.68) * Math.PI);
      const leafL = width * (0.42 + 0.62 * env) * (1.0 - t * 0.22);
      const leafW = (len / pairs) * (0.72 - t * 0.14);
      const stemX = archX * t * t;
      const stemY = t * len;
      const stemZ = archZ * t * t;
      for (const side of [-1, 1]) {
        const pinna = buildLeafPadBlade(leafW * 0.88, leafL * 0.62, 0.03);
        // Orient blade outward along +/-X and angled gracefully upward along +Y
        pinna.rotateX(-Math.PI * 0.5);
        pinna.rotateZ(side * -(Math.PI * 0.36 + t * 0.14));
        pinna.rotateY(side * -0.18);
        pinna.translate(stemX + side * 0.02, stemY, stemZ);
        frondParts.push(paintVertexGradient(pinna, 0x226a22, 0x8ee84e));
        pinna.dispose();
      }
    }
    return mergeSafe(frondParts);
  };

  const fanSpecs: Array<[number, number, number, number]> = [
    [-0.62, -0.18, 0.90, -0.09],
    [-0.32, -0.10, 1.08, -0.05],
    [0.02, 0.04, 1.18, 0.02],
    [0.34, 0.12, 1.06, 0.06],
    [0.64, 0.22, 0.88, 0.10],
  ];
  for (let i = 0; i < fanSpecs.length; i++) {
    const [rz, ry, len, archX] = fanSpecs[i];
    const rx = 0.14 + (i === 2 ? 0.02 : 0.06 + Math.abs(i - 2) * 0.02);
    const frond = buildUprightFernFrondGeo(len, 0.38, archX, 0.12 + Math.abs(i - 2) * 0.03);
    frond.rotateZ(rz);
    frond.rotateY(ry);
    frond.rotateX(rx);
    frond.translate(0, 0.04, 0);
    parts.push(frond);
  }

  const mat = createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    wrap: 0.48,
    shadowTint: '#265E32',
    shadowTintStrength: 0.18,
    rimColor: '#F4FFB2',
    coolRimColor: '#8AE476',
    rimStrength: 0.32,
    rimPower: 2.0,
    bottomBounceColor: '#54B438',
    bottomBounceStrength: 0.14,
    envFill: 0.36,
    foliageSss: 0.75,
    wind: { timeUniform: windUniform, height: 1.05, amp: 0.036, freq: 1.45 },
  });
  const mesh = new THREE.Mesh(mergeSafe(parts), mat);
  mesh.name = 'CanopyForegroundFern';
  group.add(mesh);
  return group;
}

/**
 * Bespoke Living Root & Moss-Stone Woodland Archway for World 2 (Canopy Glade) Goal Star!
 * Reuses existing `makeBarkMat` / `makeLeafCrownMat` (`backdrop-clay-v1`, 0 extra WebGLPrograms).
 */
export function buildCanopyWoodlandArchProto(
  textures: CanopyTextureSet,
  windUniform: { value: number } = { value: 0 },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CanopyWoodlandArchProto';

  const stoneParts: THREE.BufferGeometry[] = [];
  const pillarX = 0.78;

  // Mossy limestone stepped plinths & tapered stone arch piers + 9 carved voussoirs (sized for tw=2 terrace)
  for (const side of [-1, 1]) {
    const px = side * pillarX;
    const base = new THREE.BoxGeometry(0.46, 0.16, 0.56);
    base.translate(px, 0.08, 0);
    stoneParts.push(paintVertexGradient(base, 0x606658, 0xa2b288, 0x5ca83c, 0.42));
    base.dispose();

    const shaft = new THREE.BoxGeometry(0.32, 1.24, 0.38);
    shaft.translate(px, 0.78, 0);
    stoneParts.push(paintVertexGradient(shaft, 0x7a7866, 0xb8b89e, 0x62ae3e, 0.36));
    shaft.dispose();

    const cap = new THREE.BoxGeometry(0.44, 0.16, 0.48);
    cap.translate(px, 1.48, 0);
    stoneParts.push(paintVertexGradient(cap, 0x747c64, 0xbec8a4, 0x64b640, 0.44));
    cap.dispose();
  }

  const archCy = 1.56;
  for (let i = 0; i < 9; i++) {
    const ang = (i / 8) * Math.PI;
    const vx = Math.cos(ang) * pillarX;
    const vy = archCy + Math.sin(ang) * 0.78;
    const isKey = i === 4;
    const stone = new THREE.BoxGeometry(isKey ? 0.38 : 0.32, isKey ? 0.34 : 0.28, isKey ? 0.44 : 0.38);
    stone.rotateZ(ang - Math.PI * 0.5);
    stone.translate(vx, vy, 0);
    stoneParts.push(paintVertexGradient(stone, 0x747664, isKey ? 0xd0cca8 : 0xb8ba9e, 0x64b440, 0.42));
    stone.dispose();
  }

  // Twisting gnarled living woodland roots entwining up both piers & across arch crown
  for (const side of [-1, 1]) {
    const vine = buildFlutedCurvedLimb(
      [
        new THREE.Vector3(side * 0.96, -0.02, 0.14),
        new THREE.Vector3(side * 0.90, 0.48, 0.20),
        new THREE.Vector3(side * 0.72, 1.02, 0.18),
        new THREE.Vector3(side * 0.84, 1.56, 0.18),
        new THREE.Vector3(side * 0.44, 2.18, 0.14),
        new THREE.Vector3(0.0, 2.38, 0.12),
      ],
      0.115,
      0.048,
      14,
      7,
      0.08,
      4,
    );
    stoneParts.push(paintVertexGradient(vine, 0x5c3c24, 0x90643e, 0x62b440, 0.34));
    vine.dispose();
  }

  const stoneMesh = new THREE.Mesh(mergeSafe(stoneParts), makeBarkMat(textures, windUniform));
  stoneMesh.name = 'CanopyWoodlandArchStone';
  stoneMesh.castShadow = false;
  stoneMesh.receiveShadow = true;
  group.add(stoneMesh);

  // Lush overhanging emerald leaf-scale crown
  const canopyParts: THREE.BufferGeometry[] = [];
  for (const [lx, ly, lz, rad, sx, sy, sz, seed] of [
    [0.0, 2.44, 0.04, 0.40, 1.32, 0.56, 0.86, 1.1],
    [-0.58, 2.22, 0.06, 0.32, 1.18, 0.54, 0.80, 2.4],
    [0.58, 2.22, 0.06, 0.32, 1.18, 0.54, 0.80, 3.7],
    [-0.86, 1.72, 0.10, 0.26, 1.12, 0.50, 0.76, 4.9],
    [0.86, 1.72, 0.10, 0.26, 1.12, 0.50, 0.76, 6.2],
  ] as const) {
    const puff = buildSculptedLeafCluster(rad, sx, sy, sz, seed, 0.72);
    puff.translate(lx, ly, lz);
    canopyParts.push(paintVertexGradient(puff, 0x2f7d28, 0x92e452));
    puff.dispose();
  }

  const crownMesh = new THREE.Mesh(mergeSafe(canopyParts), makeLeafCrownMat(textures, windUniform));
  crownMesh.name = 'CanopyWoodlandArchCrown';
  crownMesh.castShadow = false;
  crownMesh.receiveShadow = true;
  group.add(crownMesh);

  // Untextured vertex-colored ivory-gold blossoms & warm firefly-amber hanging lanterns (zero green leaf multiply, 0 new programs!)
  const accentParts: THREE.BufferGeometry[] = [];
  for (const [fx, fy, fz] of [
    [-0.34, 2.54, 0.30],
    [0.08, 2.60, 0.34],
    [0.42, 2.40, 0.30],
    [-0.74, 1.98, 0.28],
    [0.74, 1.96, 0.28],
  ] as const) {
    const blossom = new THREE.SphereGeometry(0.092, 7, 5);
    blossom.scale(1.18, 0.74, 0.88);
    blossom.translate(fx, fy, fz);
    accentParts.push(paintVertexGradient(blossom, 0xf2c85c, 0xfff8df));
    blossom.dispose();
  }

  for (const side of [-1, 1]) {
    const lx = side * 0.48;
    const cord = new THREE.CylinderGeometry(0.014, 0.014, 0.32, 5);
    cord.translate(lx, 1.94, 0.06);
    accentParts.push(paintVertexGradient(cord, 0x423020, 0x6c4c30));
    cord.dispose();

    const capTop = new THREE.ConeGeometry(0.115, 0.075, 6);
    capTop.translate(lx, 1.77, 0.06);
    accentParts.push(paintVertexGradient(capTop, 0x563820, 0x8a5e34));
    capTop.dispose();

    const bulb = new THREE.OctahedronGeometry(0.105, 1);
    bulb.scale(0.95, 1.18, 0.95);
    bulb.translate(lx, 1.65, 0.06);
    accentParts.push(paintVertexGradient(bulb, 0xffaa28, 0xfff8b2));
    bulb.dispose();
  }

  const accentMat = createBackdropClayMaterial({
    mode: 'tree',
    color: '#FFFFFF',
    wrap: 0.62,
    shadowTint: '#D49838',
    shadowTintStrength: 0.14,
    rimColor: '#FFF6D0',
    coolRimColor: '#FFE8A8',
    rimStrength: 0.35,
    rimPower: 1.8,
    bottomBounceColor: '#FFC858',
    bottomBounceStrength: 0.24,
    envFill: 0.45,
  });
  const accentMesh = new THREE.Mesh(mergeSafe(accentParts), accentMat);
  accentMesh.name = 'CanopyWoodlandArchAccents';
  accentMesh.castShadow = false;
  accentMesh.receiveShadow = false;
  accentMesh.userData.excludeFromAO = true;
  group.add(accentMesh);

  return group;
}

/**
 * Populates World 2 Canopy Glade panoramic forest depth (replaces snowy alpine peaks & waterwheels).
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

  // 2. Mossy forest understory ridges & fern banks (replaces World 1 smooth striped meadow dome hills!)
  if (models.canopy_understory_ridge) {
    let hx = minX;
    let hi = 0;
    while (hx <= maxX + 2.0) {
      const hz = -6.8 - (hi % 2) * 3.2 - hashU(419, hi, 3) * 1.8;
      const hsX = 1.45 + hashU(419, hi, 7) * 0.55;
      const hsY = 1.15 + hashU(419, hi, 11) * 0.42;
      const hsZ = 1.25 + hashU(419, hi, 15) * 0.40;
      const hy = -2.20 + (hi % 2) * 0.28 + hashU(419, hi, 17) * 0.22;
      const tint = new THREE.Color(hi % 2 === 0 ? '#98C482' : '#82B274');
      batcher.add(
        'canopy_understory_ridge',
        compose(hx, hy, hz, (hashU(419, hi, 13) - 0.5) * 0.42, hsX, hsY, hsZ),
        { color: tint, castShadow: false, receiveShadow: false },
      );
      hx += 4.3 + hashU(419, hi, 19) * 1.9;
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
