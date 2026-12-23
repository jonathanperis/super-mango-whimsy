/**
 * Procedural Sculpted-Clay Biome Kit: World 6 — Frostbite Glacier
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` / built-in `MeshBasicMaterial` with baked vertex AO +
 * seamless 512x512 WebP PBR textures (`glacier_snow_*`, `glacier_cliff_*`).
 * Honors `glacial_mountains.png` & `glacial_mountains_lightened.png` heritage
 * in tactile 3D sculpted-clay alpine relief.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial } from '../dioramaScene';

export interface GlacierTextureSet {
  glacierSnowAlbedo?: THREE.Texture | null;
  glacierSnowNormal?: THREE.Texture | null;
  glacierSnowRough?: THREE.Texture | null;
  glacierCliffAlbedo?: THREE.Texture | null;
  glacierCliffNormal?: THREE.Texture | null;
}

export interface GlacierBatcherLike {
  add: (
    key: string,
    matrix: THREE.Matrix4,
    opts?: { color?: THREE.Color | null; castShadow?: boolean; receiveShadow?: boolean },
  ) => void;
}

export interface GlacierProtoPair {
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

function scaleExtrudeUVs(geo: THREE.BufferGeometry, scale = 0.34): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  flatNormals = false,
): THREE.BufferGeometry {
  if (!flatNormals) src.computeVertexNormals();
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (flatNormals) g.computeVertexNormals();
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
    const ao = 0.84 + 0.20 * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
    tmp.multiplyScalar(ao);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.36;
      uvs[i * 2 + 1] = pos.getY(i) * 0.36;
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
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.44;
      uvs[i * 2 + 1] = pos.getY(i) * 0.44;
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
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    if (!g.attributes.color) {
      const arr = new Float32Array(g.attributes.position.count * 3);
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
    throw new Error('[frostbiteGlacier] mergeGeometries failed');
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function makeGlacierClayMat(
  opts: {
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    normalScale?: number;
    shadowTint?: string;
    rimColor?: string;
    bottomBounceColor?: string;
    bottomBounceStrength?: number;
    envFill?: number;
    wrap?: number;
  } = {},
): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    map: opts.map || null,
    normalMap: opts.normalMap || null,
    normalScale: opts.normalScale ?? 0.46,
    wrap: opts.wrap ?? 0.54,
    shadowTint: opts.shadowTint ?? '#4D739B',
    shadowTintStrength: 0.22,
    rimColor: opts.rimColor ?? '#FFFFFF',
    rimStrength: 0.34,
    bottomBounceColor: opts.bottomBounceColor ?? '#74E8FF',
    bottomBounceStrength: opts.bottomBounceStrength ?? 0.20,
    envFill: opts.envFill ?? 0.50,
  });
}

/**
 * 1. Iconic jagged multi-faceted alpine glacial peak massif (honoring glacial_mountains*.png heritage).
 */
export function buildGlacierPeakProto(textures: GlacierTextureSet): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const makePeak = (
    cx: number,
    cz: number,
    rx: number,
    rz: number,
    h: number,
    seed: number,
  ) => {
    const cone = new THREE.ConeGeometry(1.0, h, 8, 5);
    const pos = cone.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const cBase = new THREE.Color(0x4c6b8e);
    const cMid = new THREE.Color(0x7ec0e4);
    const cSnow = new THREE.Color(0xf4fbff);
    const cIce = new THREE.Color(0x9ce2f8);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i) + h * 0.5;
      const lz = pos.getZ(i);
      const t = Math.max(0, Math.min(1, ly / h));
      const ang = Math.atan2(lz, lx);
      const ridge = 1.0 + 0.19 * Math.cos(ang * 4.0 + seed) + 0.11 * Math.sin(ang * 3.0 - t * 2.2 + seed * 1.7);
      const flare = 1.0 + 0.28 * Math.pow(1.0 - t, 1.5);
      const wx = cx + lx * rx * ridge * flare;
      const wz = cz + lz * rz * ridge * flare;
      const wy = ly + (t > 0.85 ? 0.08 * h * Math.sin(ang * 2.0 + seed) : 0);
      pos.setXYZ(i, wx, wy, wz);

      // Snow couloirs running down sun-catching ridges + high snow cap
      const couloir = Math.max(0, Math.cos(ang * 4.0 + seed));
      const snowLine = 0.48 - 0.22 * couloir;
      if (t > snowLine + 0.12) {
        tmp.copy(cSnow);
      } else if (t > snowLine - 0.06) {
        const k = (t - (snowLine - 0.06)) / 0.18;
        tmp.copy(cMid).lerp(cSnow, Math.max(0, Math.min(1, k)));
      } else {
        tmp.copy(cBase).lerp(cMid, t / Math.max(0.15, snowLine));
        if (couloir > 0.65 && t > 0.18) {
          tmp.lerp(cIce, 0.35);
        }
      }
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    cone.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const flat = cone.toNonIndexed();
    flat.computeVertexNormals();
    cone.dispose();
    parts.push(flat);
  };

  // Dramatic lower & broader 3-spire alpine range leaving the upper 35% open for aurora ribbons
  makePeak(0.0, 0.0, 3.8, 2.5, 6.0, 0.4);
  makePeak(-3.2, -0.5, 3.1, 2.2, 4.4, 1.9);
  makePeak(3.3, -0.4, 3.0, 2.1, 4.1, 3.1);

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      normalMap: textures.glacierCliffNormal || null,
      normalScale: 0.44,
      wrap: 0.58,
      shadowTint: '#426896',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#8ED8FA',
      bottomBounceStrength: 0.26,
      envFill: 0.52,
    }),
  };
}

/**
 * 2. Sculpted 3-tier matte clay snow-dusted alpine spruce pine with rounded pillowy snow drapes.
 */
export function buildFrostedPineProto(textures: GlacierTextureSet): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.11, 0.16, 0.85, 8);
  trunk.translate(0, 0.42, 0);
  parts.push(paintVertexGradient(trunk, 0x3b2b24, 0x5c463a));
  trunk.dispose();

  const tiers: Array<[number, number, number, number]> = [
    [0.92, 0.92, 1.02, 7],
    [0.72, 1.50, 0.94, 6],
    [0.48, 2.02, 0.84, 5],
  ];
  for (let i = 0; i < tiers.length; i++) {
    const [rad, yBase, height, puffN] = tiers[i];
    const bough = new THREE.ConeGeometry(rad, height, 10, 2);
    const bp = bough.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < bp.count; v++) {
      const lx = bp.getX(v);
      const ly = bp.getY(v);
      const lz = bp.getZ(v);
      const ang = Math.atan2(lz, lx);
      const scallop = 1.0 + 0.11 * Math.sin(ang * 5.0 + i * 1.4);
      bp.setXYZ(v, lx * scallop, ly + yBase + height * 0.22, lz * scallop);
    }
    parts.push(paintVertexGradient(bough, 0x28584f, 0x457b6f));
    bough.dispose();

    // Overlapping rounded pillowy snow cushions draping gracefully along each tier's outer rim
    for (let p = 0; p < puffN; p++) {
      const a = (p / puffN) * Math.PI * 2 + i * 0.55;
      const pr = rad * 0.46;
      const puff = new THREE.SphereGeometry(rad * 0.25, 8, 6);
      puff.scale(1.24, 0.50, 1.15);
      puff.rotateZ(Math.sin(a) * -0.32);
      puff.rotateX(Math.cos(a) * 0.32);
      puff.translate(Math.cos(a) * pr, yBase + height * 0.26 + (p % 2) * 0.04, Math.sin(a) * pr);
      parts.push(paintVertexGradient(puff, 0xcce8fa, 0xffffff));
      puff.dispose();
    }
  }
  // Snug scalloped snow-cone cap crowning the pine tip
  const topSnow = new THREE.ConeGeometry(0.28, 0.46, 10);
  topSnow.translate(0, 2.43, 0);
  parts.push(paintVertexGradient(topSnow, 0xd4ecfc, 0xffffff));
  topSnow.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      normalMap: textures.glacierSnowNormal || null,
      normalScale: 0.28,
      wrap: 0.60,
      shadowTint: '#486E92',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#7CE8FF',
      bottomBounceStrength: 0.20,
      envFill: 0.50,
    }),
  };
}

/**
 * 3. Faceted hexagonal glowing translucent cyan-sapphire crystal cluster.
 */
export function buildGlacierCrystalClusterProto(): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const mound = new THREE.SphereGeometry(0.32, 8, 6);
  mound.scale(1.18, 0.36, 0.96);
  mound.translate(0, 0.04, 0);
  parts.push(paintVertexGradient(mound, 0xb6d8ee, 0xf2faff));
  mound.dispose();

  const spires: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.0, 0.14, 0.86, 0.06, -0.04],
    [-0.18, 0.04, 0.10, 0.56, 0.08, 0.34],
    [0.18, 0.03, 0.11, 0.64, -0.06, -0.30],
    [-0.08, -0.14, 0.085, 0.42, -0.26, 0.18],
    [0.09, 0.14, 0.075, 0.38, 0.24, -0.18],
  ];
  for (const [sx, sz, rad, h, rx, rz] of spires) {
    const shaft = new THREE.CylinderGeometry(rad * 0.72, rad, h * 0.74, 6);
    shaft.translate(0, h * 0.37, 0);
    shaft.rotateX(rx);
    shaft.rotateZ(rz);
    shaft.translate(sx, 0.02, sz);
    parts.push(paintVertexGradient(shaft, 0x1e8ec4, 0x72e6ff, true));
    shaft.dispose();

    const tip = new THREE.ConeGeometry(rad * 0.74, h * 0.34, 6);
    tip.translate(0, h * 0.74 + h * 0.17, 0);
    tip.rotateX(rx);
    tip.rotateZ(rz);
    tip.translate(sx, 0.02, sz);
    parts.push(paintVertexGradient(tip, 0x7ae8ff, 0xe8fbff, true));
    tip.dispose();
  }

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      wrap: 0.74,
      shadowTint: '#1E6EA4',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#76F0FF',
      bottomBounceStrength: 0.32,
      envFill: 0.64,
    }),
  };
}

/**
 * 4. Tapered hexagonal hanging icicle cluster anchored at y = 0 descending downward.
 */
export function buildGlacierIcicleClusterProto(): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const specs: Array<[number, number, number, number]> = [
    [-0.22, 0.02, 0.056, 0.38],
    [-0.06, -0.02, 0.072, 0.62],
    [0.09, 0.03, 0.052, 0.32],
    [0.24, -0.01, 0.064, 0.48],
  ];
  for (const [ix, iz, rad, len] of specs) {
    const spike = new THREE.ConeGeometry(rad, len, 6);
    spike.rotateX(Math.PI);
    spike.translate(ix, -len * 0.5, iz);
    parts.push(paintVertexGradient(spike, 0x6cd2f4, 0xf0fbff, true));
    spike.dispose();
  }
  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      wrap: 0.72,
      shadowTint: '#3680B0',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#7CEEFF',
      bottomBounceStrength: 0.28,
      envFill: 0.62,
    }),
  };
}

/**
 * 5. Beveled floating turquoise-and-snow glacier ice floe resting on the frozen mirror lake.
 */
export function buildGlacierIceFloeProto(): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const rim = new THREE.CylinderGeometry(0.92, 0.78, 0.16, 7);
  rim.scale(1.22, 1.0, 0.88);
  rim.translate(0, 0.02, 0);
  parts.push(paintVertexGradient(rim, 0x2e9cc4, 0x76e0f8, true));
  rim.dispose();

  const snowTop = new THREE.CylinderGeometry(0.84, 0.88, 0.10, 7);
  snowTop.scale(1.18, 1.0, 0.84);
  snowTop.translate(0, 0.13, 0);
  parts.push(paintVertexGradient(snowTop, 0xd8eefc, 0xffffff));
  snowTop.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      wrap: 0.66,
      shadowTint: '#3A7CA6',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#6EE6FF',
      bottomBounceStrength: 0.26,
      envFill: 0.56,
    }),
  };
}

/**
 * 6. Grand carved frosty slate-blue rune archway framing the Goal Star (Concept Sheet 6!).
 */
export function buildGlacierRuneArchProto(textures: GlacierTextureSet): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const pillarX = 1.06;

  // Stepped frosted plinth base
  const stepBase = new THREE.BoxGeometry(2.96, 0.18, 1.04);
  stepBase.translate(0, 0.09, 0);
  parts.push(paintVertexGradient(stepBase, 0x5c7c9e, 0x9ec0dc));
  stepBase.dispose();

  for (const side of [-1, 1]) {
    const px = side * pillarX;
    const plinth = new THREE.BoxGeometry(0.68, 0.34, 0.76);
    plinth.translate(px, 0.34, 0);
    parts.push(paintVertexGradient(plinth, 0x6080a2, 0xa8c8e2));
    plinth.dispose();

    const shaft = new THREE.BoxGeometry(0.48, 1.72, 0.56);
    shaft.translate(px, 1.36, 0);
    parts.push(paintVertexGradient(shaft, 0x6684a4, 0xc2dcef));
    shaft.dispose();

    const cap = new THREE.BoxGeometry(0.68, 0.24, 0.72);
    cap.translate(px, 2.28, 0);
    parts.push(paintVertexGradient(cap, 0x7292b2, 0xd8ecfa));
    cap.dispose();

    // Glowing cyan rune inlay bars along front face
    for (let r = 0; r < 2; r++) {
      const rune = new THREE.BoxGeometry(0.16, 0.26, 0.06);
      rune.translate(px, 0.92 + r * 0.62, 0.29);
      parts.push(paintSolidColor(rune, 0x78eaff, true));
      rune.dispose();
    }

    // Little hanging icicles under pier capitals
    const ic = new THREE.ConeGeometry(0.055, 0.32, 6);
    ic.rotateX(Math.PI);
    ic.translate(px + side * 0.26, 2.02, 0.24);
    parts.push(paintVertexGradient(ic, 0x6ed4f6, 0xeefbff, true));
    ic.dispose();
  }

  // Smooth beveled semicircular frosty stone arch + carved keystone boss
  const archShape = new THREE.Shape();
  archShape.moveTo(-1.32, 2.24);
  archShape.absarc(0, 2.24, 1.32, Math.PI, 0, true);
  archShape.lineTo(0.86, 2.24);
  archShape.absarc(0, 2.24, 0.86, 0, Math.PI, false);
  archShape.closePath();
  const archGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.56,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.055,
    bevelSegments: 2,
    curveSegments: 18,
  });
  archGeo.translate(0, 0, -0.28);
  scaleExtrudeUVs(archGeo, 0.36);
  parts.push(paintVertexGradient(archGeo, 0x6482a2, 0xd4eaf8));
  archGeo.dispose();

  const keystone = new THREE.BoxGeometry(0.46, 0.54, 0.72);
  keystone.translate(0, 3.36, 0);
  parts.push(paintVertexGradient(keystone, 0x7898b8, 0xe8f6ff));
  keystone.dispose();

  const keyGem = new THREE.OctahedronGeometry(0.14, 0);
  keyGem.scale(0.85, 1.25, 0.55);
  keyGem.translate(0, 3.36, 0.36);
  parts.push(paintSolidColor(keyGem, 0x7ceeff, true));
  keyGem.dispose();

  // Snowdrift cushion crowning the arch apex
  const snowCrown = new THREE.SphereGeometry(0.44, 10, 7);
  snowCrown.scale(1.65, 0.34, 0.82);
  snowCrown.translate(0, 3.64, 0);
  parts.push(paintVertexGradient(snowCrown, 0xdaf0fc, 0xffffff));
  snowCrown.dispose();

  // Intrados icicles beneath the inner arch curve
  for (const ang of [Math.PI * 0.30, Math.PI * 0.50, Math.PI * 0.70]) {
    const ic = new THREE.ConeGeometry(0.048, 0.28, 6);
    ic.rotateX(Math.PI);
    ic.translate(Math.cos(ang) * 0.84, 2.24 + Math.sin(ang) * 0.84 - 0.14, 0.18);
    parts.push(paintVertexGradient(ic, 0x6ed4f6, 0xeefbff, true));
    ic.dispose();
  }

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      map: textures.glacierSnowAlbedo || null,
      normalMap: textures.glacierCliffNormal || null,
      normalScale: 0.42,
      wrap: 0.58,
      shadowTint: '#486C92',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#78ECFF',
      bottomBounceStrength: 0.24,
      envFill: 0.56,
    }),
  };
}

/**
 * 7. Frosted-slate & glacier-crystal curved axe arch (origin matches volcanic/castle axe arch 1:1).
 */
export function buildGlacierAxeArchProto(textures: GlacierTextureSet): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const pierX = 1.02;

  for (const side of [-1, 1]) {
    const px = side * pierX;
    const footBase = new THREE.BoxGeometry(0.56, 0.20, 0.52);
    footBase.translate(px, -2.55, 0);
    parts.push(paintVertexGradient(footBase, 0x4c6888, 0x86a8c6));
    footBase.dispose();

    const footCap = new THREE.BoxGeometry(0.46, 0.18, 0.44);
    footCap.translate(px, -2.36, 0);
    parts.push(paintVertexGradient(footCap, 0x5c7a9a, 0x9ec0dc));
    footCap.dispose();

    const pier = new THREE.BoxGeometry(0.36, 1.92, 0.38);
    pier.rotateZ(side * 0.04);
    pier.translate(px * 0.985, -1.34, 0);
    parts.push(paintVertexGradient(pier, 0x547292, 0x98b8d6));
    pier.dispose();

    for (const bandY of [-2.0, -1.28, -0.58]) {
      const bx = px * (bandY > -0.9 ? 0.97 : 0.99);
      const band = new THREE.BoxGeometry(0.42, 0.10, 0.44);
      band.translate(bx, bandY, 0);
      parts.push(paintVertexGradient(band, 0x3b536e, 0x6c8dae));
      band.dispose();

      for (const rx of [-0.12, 0.12]) {
        const rivet = new THREE.SphereGeometry(0.036, 7, 6);
        rivet.translate(bx + rx, bandY, 0.225);
        parts.push(paintSolidColor(rivet, 0xd4eefc));
        rivet.dispose();
      }
    }

    for (const inlayY of [-1.64, -0.92]) {
      const ix = px * (inlayY > -1.0 ? 0.975 : 0.985);
      const gem = new THREE.BoxGeometry(0.14, 0.10, 0.06);
      gem.translate(ix, inlayY, 0.20);
      parts.push(paintSolidColor(gem, 0x72e6ff, true));
      gem.dispose();
    }
  }

  const archShape = new THREE.Shape();
  archShape.moveTo(-1.16, -0.46);
  archShape.quadraticCurveTo(-0.78, 0.34, 0.0, 0.48);
  archShape.quadraticCurveTo(0.78, 0.34, 1.16, -0.46);
  archShape.lineTo(0.84, -0.46);
  archShape.quadraticCurveTo(0.56, 0.08, 0.0, 0.20);
  archShape.quadraticCurveTo(-0.56, 0.08, -0.84, -0.46);
  archShape.closePath();
  const archGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 12,
  });
  archGeo.translate(0, 0, -0.18);
  scaleExtrudeUVs(archGeo, 0.40);
  parts.push(paintVertexGradient(archGeo, 0x567494, 0xa8cae4));
  archGeo.dispose();

  const housing = new THREE.BoxGeometry(0.44, 0.44, 0.56);
  housing.translate(0, 0.04, 0.02);
  parts.push(paintVertexGradient(housing, 0x425c78, 0x7a9cbe));
  housing.dispose();

  const snowCap = new THREE.BoxGeometry(0.50, 0.10, 0.58);
  snowCap.translate(0, 0.26, 0.02);
  parts.push(paintSolidColor(snowCap, 0xe8f6ff));
  snowCap.dispose();

  const axle = new THREE.CylinderGeometry(0.09, 0.12, 0.64, 12);
  axle.rotateX(Math.PI * 0.5);
  axle.translate(0, 0, 0.30);
  parts.push(paintVertexGradient(axle, 0x486480, 0x8eaec9));
  axle.dispose();

  const iceRing = new THREE.TorusGeometry(0.115, 0.026, 8, 16);
  iceRing.translate(0, 0, 0.56);
  parts.push(paintSolidColor(iceRing, 0x70e8ff));
  iceRing.dispose();

  const hubCap = new THREE.CylinderGeometry(0.068, 0.082, 0.07, 10);
  hubCap.rotateX(Math.PI * 0.5);
  hubCap.translate(0, 0, 0.61);
  parts.push(paintSolidColor(hubCap, 0xd0eefc));
  hubCap.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      map: textures.glacierSnowAlbedo || null,
      normalMap: textures.glacierCliffNormal || null,
      normalScale: 0.40,
      wrap: 0.58,
      shadowTint: '#406084',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#76ECFF',
      bottomBounceStrength: 0.26,
      envFill: 0.54,
    }),
  };
}

/**
 * 8. Floating snow-topped glacier ice shelf matching exact `w3 x h3` solid collider AABB 1:1.
 */
export function buildGlacierIcePlatformGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const topY = h3 * 0.5;

  // Recessed rounded snow core tucked strictly inside overhanging pillowy snowdrift puffs (zero sharp box corners!)
  const coreW = Math.max(0.4, w3 - 0.54);
  const deck = new THREE.CylinderGeometry(0.50, 0.44, 0.18, 12);
  deck.scale(coreW, 1.0, 1.12);
  deck.translate(0, topY - 0.10, 0);
  parts.push(paintVertexGradient(deck, 0xd2ecfc, 0xffffff));
  deck.dispose();

  const puffCount = Math.max(5, Math.round(w3 * 2.5));
  for (let i = 0; i < puffCount; i++) {
    const u = puffCount === 1 ? 0 : i / (puffCount - 1) - 0.5;
    const px = u * (w3 - 0.28);
    const lip = new THREE.SphereGeometry(0.28 + 0.04 * (i % 2), 9, 7);
    lip.scale(1.18, 0.52, 1.56);
    lip.translate(px, topY - 0.125 + (i % 2 === 0 ? 0.01 : -0.01), (i % 2 === 0 ? 1 : -1) * 0.06);
    parts.push(paintVertexGradient(lip, 0xcbe8fa, 0xffffff));
    lip.dispose();
  }

  // Faceted inverted turquoise-sapphire crystal keel beneath snow deck
  const keelCount = Math.max(2, Math.round(w3 * 1.1));
  for (let i = 0; i < keelCount; i++) {
    const u = keelCount === 1 ? 0 : i / (keelCount - 1) - 0.5;
    const kx = u * Math.max(0.2, w3 - 0.52);
    const depth = i === Math.floor(keelCount * 0.5) ? 0.56 : 0.42;
    const prism = new THREE.ConeGeometry(0.36, depth, 6);
    prism.rotateX(Math.PI);
    prism.scale(1.35, 1.0, 0.92);
    prism.translate(kx, topY - 0.18 - depth * 0.5, 0);
    parts.push(paintVertexGradient(prism, 0x268ec0, 0x82eaff, true));
    prism.dispose();
  }

  // Sculpted hanging icicles along front edge
  const icCount = Math.max(3, Math.round(w3 * 2.4));
  for (let i = 0; i < icCount; i++) {
    const u = icCount === 1 ? 0 : i / (icCount - 1) - 0.5;
    const ix = u * (w3 - 0.22);
    const len = 0.22 + 0.18 * Math.abs(Math.sin(i * 2.3 + 0.5));
    const ic = new THREE.ConeGeometry(0.048, len, 6);
    ic.rotateX(Math.PI);
    ic.translate(ix, topY - 0.18 - len * 0.5, 0.44 - (i % 2) * 0.08);
    parts.push(paintVertexGradient(ic, 0x6cd4f6, 0xf2fcff, true));
    ic.dispose();
  }

  return mergeSafe(parts);
}

let _cachedAuroraTex: THREE.CanvasTexture | null = null;

function getAuroraTexture(): THREE.CanvasTexture {
  if (_cachedAuroraTex) return _cachedAuroraTex;
  if (typeof document === 'undefined') {
    const cv = { width: 1, height: 1 } as unknown as HTMLCanvasElement;
    return new THREE.CanvasTexture(cv);
  }
  const w = 512;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft pastel mint-cyan & violet-ice aurora curtains with vertical feathering
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const waveA = Math.sin(u * Math.PI * 4.0) * 0.5 + 0.5;
    const waveB = Math.cos(u * Math.PI * 6.0 + 1.1) * 0.5 + 0.5;
    const edgeFade = Math.sin(u * Math.PI);
    const intensity = Math.pow(edgeFade, 0.65) * (0.35 + 0.65 * Math.pow(waveA * 0.65 + waveB * 0.35, 1.15));
    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0.0, 'rgba(38, 224, 192, 0.0)');
    grad.addColorStop(0.22, `rgba(38, 224, 192, ${(0.88 * intensity).toFixed(3)})`);
    grad.addColorStop(0.52, `rgba(74, 188, 255, ${(0.72 * intensity).toFixed(3)})`);
    grad.addColorStop(0.80, `rgba(148, 108, 255, ${(0.52 * intensity).toFixed(3)})`);
    grad.addColorStop(1.0, 'rgba(148, 108, 255, 0.0)');
    ctx.fillStyle = grad;
    const topOff = Math.sin(u * Math.PI * 3.0 + 0.6) * 16;
    ctx.fillRect(x, Math.max(0, topOff), 1, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _cachedAuroraTex = tex;
  return tex;
}

/**
 * 9. Soft pastel mint-cyan & violet-ice aurora curtain high above the glacial peaks.
 * Shares MeshBasicMaterial signature with wind ribbons -> 0 new WebGLPrograms!
 */
export function buildGlacierAuroraRibbonMesh(worldW3d: number): {
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
} {
  const tex = getAuroraTexture().clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const width = Math.max(36, worldW3d + 24);
  const geo = new THREE.PlaneGeometry(width, 5.0, 24, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    pos.setZ(i, Math.sin(lx * 0.14) * 1.45);
    pos.setY(i, pos.getY(i) + Math.cos(lx * 0.11) * 0.42);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(worldW3d * 0.5, 6.9, -16.6);
  mesh.renderOrder = -2;
  mesh.userData.excludeFromAO = true;
  return { mesh, texture: tex };
}

/**
 * 10. Enqueues dual parallax rows of snow-capped glacial peaks, mirror-lake ice floes & distant frosted pines.
 */
export function enqueueFrostbiteGlacierBackdrop(
  batcher: GlacierBatcherLike,
  worldW3d: number,
  composeMatrix: (
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
  ) => THREE.Matrix4,
): void {
  // Distant soaring glacial range (leaving open valleys for aurora sky)
  for (let gx = -10.0, gi = 0; gx <= worldW3d + 14.0; gx += 14.2, gi++) {
    const sx = 1.42 + hashU(6101, gi, 1) * 0.34;
    const sy = 1.04 + hashU(6101, gi, 2) * 0.30;
    const gz = -22.8 - hashU(6101, gi, 3) * 3.8;
    batcher.add(
      'glacier_peak',
      composeMatrix(gx, -5.2 + hashU(6101, gi, 4) * 0.5, gz, 0, (hashU(6101, gi, 5) - 0.5) * 0.34, 0, sx, sy, sx * 0.85),
      { castShadow: false, receiveShadow: false },
    );
  }
  // Closer sculpted hero glacial peaks framing key sightlines
  for (let mx = -4.0, mi = 0; mx <= worldW3d + 10.0; mx += 13.4, mi++) {
    const sx = 1.04 + hashU(6133, mi, 1) * 0.28;
    const sy = 0.76 + hashU(6133, mi, 2) * 0.26;
    const mz = -15.2 - hashU(6133, mi, 3) * 2.6;
    batcher.add(
      'glacier_peak',
      composeMatrix(mx, -4.9 + hashU(6133, mi, 4) * 0.35, mz, 0, (hashU(6133, mi, 5) - 0.5) * 0.42, 0, sx, sy, sx * 0.82),
      { castShadow: false, receiveShadow: false },
    );
  }
  // Drifting translucent ice floes across the frozen mirror lake floor
  for (let fx = -2.0, fi = 0; fx <= worldW3d + 4.0; fx += 4.6, fi++) {
    const s = 0.72 + hashU(6173, fi, 1) * 0.58;
    const fz = -2.4 - hashU(6173, fi, 2) * 6.2;
    batcher.add(
      'glacier_ice_floe',
      composeMatrix(fx + (hashU(6173, fi, 3) - 0.5) * 1.4, -2.14, fz, 0, hashU(6173, fi, 4) * Math.PI * 2, 0, s, 1.0, s * 0.88),
      { castShadow: false, receiveShadow: false },
    );
  }
}
