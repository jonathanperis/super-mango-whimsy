/**
 * Procedural Sculpted-Clay Biome Kit: World 4 — Cloudspire Skyway
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` / built-in `MeshBasicMaterial` with baked vertex AO +
 * seamless 512x512 WebP PBR textures (`cloud_turf_*`, `limestone_cliff_*`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial } from '../dioramaScene';

export interface CloudspireTextureSet {
  cloudTurfAlbedo?: THREE.Texture | null;
  cloudTurfNormal?: THREE.Texture | null;
  cloudTurfRough?: THREE.Texture | null;
  limestoneCliffAlbedo?: THREE.Texture | null;
  limestoneCliffNormal?: THREE.Texture | null;
}

export interface CloudspireBatcherLike {
  add: (
    key: string,
    matrix: THREE.Matrix4,
    opts?: { color?: THREE.Color | null; castShadow?: boolean; receiveShadow?: boolean },
  ) => void;
}

export interface CloudspireProtoPair {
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
    tmp.copy(colA).lerp(colB, Math.pow(t, 0.72));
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
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * 0.45;
      uvs[i * 2 + 1] = pos.getY(i) * 0.45;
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
    throw new Error('[cloudspireSkyway] mergeGeometries failed');
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function makeSkyClayMat(
  opts: {
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    normalScale?: number;
    shadowTint?: string;
    rimColor?: string;
    bottomBounceColor?: string;
    envFill?: number;
    wrap?: number;
  } = {},
): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    map: opts.map || null,
    normalMap: opts.normalMap || null,
    normalScale: opts.normalScale ?? 0.42,
    wrap: opts.wrap ?? 0.62,
    shadowTint: opts.shadowTint ?? '#82B4DE',
    shadowTintStrength: 0.22,
    rimColor: opts.rimColor ?? '#FFF9E2',
    rimStrength: 0.34,
    bottomBounceColor: opts.bottomBounceColor ?? '#A8DCFA',
    bottomBounceStrength: 0.16,
    envFill: opts.envFill ?? 0.38,
  });
}

/**
 * 1. Billowing cumulus cloud bank proto (framing horizon, abyss & upper cerulean sky).
 */
export function buildSkyCloudBankProto(textures: CloudspireTextureSet): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const puffs: Array<[number, number, number, number, number, number]> = [
    [0.0, 0.35, 0.0, 1.35, 0.92, 0.95],
    [-1.15, 0.08, 0.12, 1.05, 0.78, 0.85],
    [1.18, 0.10, -0.08, 1.10, 0.80, 0.86],
    [-0.55, 0.68, -0.15, 0.92, 0.82, 0.78],
    [0.62, 0.60, 0.16, 0.88, 0.78, 0.74],
    [-2.05, -0.18, -0.10, 0.82, 0.62, 0.72],
    [2.05, -0.16, 0.08, 0.86, 0.64, 0.72],
  ];
  for (let i = 0; i < puffs.length; i++) {
    const [px, py, pz, rx, ry, rz] = puffs[i];
    const g = new THREE.SphereGeometry(1, 10, 7);
    g.scale(rx, ry, rz);
    g.translate(px, py, pz);
    parts.push(paintVertexGradient(g, 0xc4e0f4, 0xffffff));
    g.dispose();
  }
  const geometry = mergeSafe(parts);
  const material = makeSkyClayMat({
    map: textures.cloudTurfAlbedo || null,
    normalMap: textures.cloudTurfNormal || null,
    normalScale: 0.34,
    wrap: 0.72,
    shadowTint: '#8EBFE6',
    rimColor: '#FFFDF4',
    bottomBounceColor: '#9CD2F6',
    envFill: 0.44,
  });
  return { geometry, material };
}

/**
 * 2. Distant miniature floating sky island (lush lime-emerald dome over faceted limestone cone + tiny clay tree).
 */
export function buildSkyIsleBgProto(textures: CloudspireTextureSet): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Tapered limestone underside cone
  const rock = new THREE.CylinderGeometry(1.52, 0.34, 1.65, 9, 4);
  const rp = rock.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) {
    const x = rp.getX(i);
    const y = rp.getY(i);
    const z = rp.getZ(i);
    const n = 1 + 0.14 * Math.sin(x * 3.4 + y * 2.2) * Math.cos(z * 3.1 - y * 1.9);
    rp.setXYZ(i, x * n, y - 0.82, z * n);
  }
  parts.push(paintVertexGradient(rock, 0x606c7e, 0xbecad6, true));
  rock.dispose();

  // Cushiony emerald-lime grass cap
  const cap = new THREE.CylinderGeometry(1.66, 1.56, 0.36, 14, 1);
  cap.translate(0, 0.12, 0);
  parts.push(paintVertexGradient(cap, 0x4dae38, 0x9ef066));
  cap.dispose();

  // Tiny storybook tree trunk + twin cloud-puff crown
  const trunk = new THREE.CylinderGeometry(0.11, 0.17, 0.92, 7);
  trunk.translate(0.32, 0.68, -0.10);
  parts.push(paintVertexGradient(trunk, 0x6a442c, 0x966642));
  trunk.dispose();

  for (const [tx, ty, tz, tr, cBot, cTop] of [
    [0.32, 1.32, -0.10, 0.56, 0x3b8e30, 0x86e054],
    [-0.12, 1.18, 0.06, 0.40, 0x36842c, 0x76d44a],
    [0.68, 1.14, 0.12, 0.36, 0x3e9632, 0x8ee85c],
  ] as const) {
    const f = new THREE.SphereGeometry(tr, 10, 8);
    f.translate(tx, ty, tz);
    parts.push(paintVertexGradient(f, cBot, cTop));
    f.dispose();
  }

  // Tiny shrub on left side
  const bush = new THREE.SphereGeometry(0.30, 8, 6);
  bush.scale(1.2, 0.82, 1.0);
  bush.translate(-0.78, 0.42, 0.18);
  parts.push(paintVertexGradient(bush, 0x3a8d2e, 0x8ae258));
  bush.dispose();

  const geometry = mergeSafe(parts);
  const material = makeSkyClayMat({
    normalMap: textures.limestoneCliffNormal || null,
    normalScale: 0.45,
    shadowTint: '#72A2CE',
    rimColor: '#FFFBE0',
    bottomBounceColor: '#98D4F8',
  });
  return { geometry, material };
}

/**
 * 3. Fluted limestone Roman sky ruin pillar (intact column + optional capital & plinth).
 */
export function buildSkyRuinPillarProto(textures: CloudspireTextureSet): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Plinth + base torus
  const plinth = new THREE.BoxGeometry(0.68, 0.14, 0.68);
  plinth.translate(0, 0.07, 0);
  parts.push(paintVertexGradient(plinth, 0xb6b0a2, 0xe8e2d6));
  plinth.dispose();

  const baseRing = new THREE.TorusGeometry(0.24, 0.065, 8, 16);
  baseRing.rotateX(Math.PI * 0.5);
  baseRing.translate(0, 0.17, 0);
  parts.push(paintVertexGradient(baseRing, 0xc0bab0, 0xf2ede2));
  baseRing.dispose();

  // Fluted cylindrical shaft
  const shaft = new THREE.CylinderGeometry(0.19, 0.21, 1.24, 18, 4);
  const sp = shaft.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const x = sp.getX(i);
    const z = sp.getZ(i);
    const ang = Math.atan2(z, x);
    const flute = 1 + 0.055 * Math.cos(ang * 9.0);
    sp.setXYZ(i, x * flute, sp.getY(i) + 0.82, z * flute);
  }
  parts.push(paintVertexGradient(shaft, 0xc4beb0, 0xf4efe4));
  shaft.dispose();

  // Neck ring + ionic beveled capital abacus
  const neck = new THREE.TorusGeometry(0.21, 0.048, 8, 16);
  neck.rotateX(Math.PI * 0.5);
  neck.translate(0, 1.44, 0);
  parts.push(paintVertexGradient(neck, 0xc4beb0, 0xf6f2e8));
  neck.dispose();

  const cap = new THREE.BoxGeometry(0.66, 0.13, 0.66);
  cap.translate(0, 1.54, 0);
  parts.push(paintVertexGradient(cap, 0xc8c2b4, 0xf8f4ec));
  cap.dispose();

  for (const sx of [-0.28, 0.28]) {
    const scroll = new THREE.CylinderGeometry(0.085, 0.085, 0.44, 10);
    scroll.rotateX(Math.PI * 0.5);
    scroll.translate(sx, 1.46, 0);
    parts.push(paintVertexGradient(scroll, 0xbab4a6, 0xf0ebe0));
    scroll.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = makeSkyClayMat({
    map: textures.limestoneCliffAlbedo || null,
    normalMap: textures.limestoneCliffNormal || null,
    normalScale: 0.48,
    shadowTint: '#7C9BB8',
    rimColor: '#FFFDF0',
    bottomBounceColor: '#B8DCF6',
  });
  return { geometry, material };
}

/**
 * 4. Rainbow 4-blade sculpted clay pinwheel on wooden dowel (`{ group, rotor }` for rotation!).
 */
export function buildWindVanePinwheelProto(): { group: THREE.Group; rotor: THREE.Group } {
  const group = new THREE.Group();
  group.name = 'SkyWindVanePinwheel';

  const mat = createBackdropClayMaterial({
    mode: 'mountain',
    color: '#FFFFFF',
    wrap: 0.58,
    shadowTint: '#6C98C8',
    rimColor: '#FFFDF2',
    rimStrength: 0.30,
    bottomBounceColor: '#A8DCFA',
    bottomBounceStrength: 0.14,
    envFill: 0.40,
  });

  const idMat = new THREE.Matrix4();
  const white = new THREE.Color(0xffffff);

  const postGeo = new THREE.CylinderGeometry(0.032, 0.042, 1.18, 8);
  postGeo.translate(0, 0.59, 0);
  const postPainted = paintVertexGradient(postGeo, 0x6b4628, 0xa87648);
  postGeo.dispose();
  const postMesh = new THREE.InstancedMesh(postPainted, mat, 1);
  postMesh.setMatrixAt(0, idMat);
  postMesh.setColorAt(0, white);
  postMesh.instanceMatrix.needsUpdate = true;
  if (postMesh.instanceColor) postMesh.instanceColor.needsUpdate = true;
  postMesh.computeBoundingSphere();
  postMesh.castShadow = true;
  postMesh.receiveShadow = true;
  group.add(postMesh);

  const rotor = new THREE.Group();
  rotor.name = 'PinwheelRotor';
  rotor.position.set(0, 1.14, 0.06);

  const bladeColors = [0xf4504a, 0xffd238, 0x4ac85a, 0x38a8f8];
  const bladeParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.18, 0.06);
    shape.lineTo(0.32, 0.34);
    shape.lineTo(0.04, 0.30);
    shape.closePath();
    const bGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 });
    bGeo.rotateY(-0.22);
    bGeo.rotateZ(a);
    bGeo.translate(0, 0, i % 2 === 0 ? 0.008 : 0.018);
    bladeParts.push(paintSolidColor(bGeo, bladeColors[i]));
    bGeo.dispose();
  }
  const hubGeo = new THREE.SphereGeometry(0.062, 10, 8);
  hubGeo.scale(1, 1, 0.72);
  hubGeo.translate(0, 0, 0.046);
  bladeParts.push(paintSolidColor(hubGeo, 0xffe46c));
  hubGeo.dispose();

  const rotorGeo = mergeSafe(bladeParts);
  const rotorMesh = new THREE.InstancedMesh(rotorGeo, mat, 1);
  rotorMesh.setMatrixAt(0, idMat);
  rotorMesh.setColorAt(0, white);
  rotorMesh.instanceMatrix.needsUpdate = true;
  if (rotorMesh.instanceColor) rotorMesh.instanceColor.needsUpdate = true;
  rotorMesh.computeBoundingSphere();
  rotorMesh.castShadow = false;
  rotor.add(rotorMesh);
  group.add(rotor);

  return { group, rotor };
}

/**
 * 5. Floating warm glowing paper lantern kite with delicate coral-gold trailing ribbons.
 */
export function buildFloatingLanternKiteProto(): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.CylinderGeometry(0.24, 0.16, 0.50, 8, 2);
  const bp = body.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const y = bp.getY(i);
    const bulge = 1 + 0.30 * Math.cos((y / 0.25) * Math.PI * 0.5);
    bp.setXYZ(i, bp.getX(i) * bulge, y + 0.05, bp.getZ(i) * bulge);
  }
  parts.push(paintVertexGradient(body, 0xff9e5e, 0xfffce4));
  body.dispose();

  const topCap = new THREE.CylinderGeometry(0.08, 0.22, 0.12, 8);
  topCap.translate(0, 0.35, 0);
  parts.push(paintVertexGradient(topCap, 0xe87b48, 0xffcca0));
  topCap.dispose();

  const botCap = new THREE.CylinderGeometry(0.14, 0.08, 0.09, 8);
  botCap.translate(0, -0.22, 0);
  parts.push(paintVertexGradient(botCap, 0xd46238, 0xf29a68));
  botCap.dispose();

  // Two gentle trailing silk ribbons
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.05, -0.26, 0),
      new THREE.Vector3(s * 0.14 - 0.05, -0.52, s * 0.05),
      new THREE.Vector3(s * 0.08 - 0.18, -0.82, -s * 0.04),
    ]);
    const rib = new THREE.TubeGeometry(curve, 10, 0.018, 5, false);
    parts.push(paintVertexGradient(rib, 0xff8a65, 0xffe4b8));
    rib.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  });
  return { geometry, material };
}

/**
 * 6. Iconic sculpted alabaster spiral-pillared Cloud Arch crowning the goal podium!
 */
export function buildCloudArchProto(textures: CloudspireTextureSet): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Fluffy cloud bases on left and right piers
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * Math.PI * 2;
      const b = new THREE.SphereGeometry(0.28, 10, 8);
      b.scale(1.15, 0.72, 1.05);
      b.translate(side * 1.18 + Math.cos(a) * 0.18, 0.16, Math.sin(a) * 0.16);
      parts.push(paintVertexGradient(b, 0xc8dcee, 0xffffff));
      b.dispose();
    }
    // Twisted helical fluted alabaster column
    const colCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.18, 0.20, 0),
      new THREE.Vector3(side * 1.18, 1.02, 0),
      new THREE.Vector3(side * 1.18, 1.88, 0),
    ]);
    const shaft = new THREE.TubeGeometry(colCurve, 14, 0.22, 12, false);
    const sp = shaft.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const lx = sp.getX(i) - side * 1.18;
      const ly = sp.getY(i);
      const lz = sp.getZ(i);
      const ang = Math.atan2(lz, lx);
      const spiral = 1 + 0.14 * Math.sin(ang * 3.0 + ly * 7.5 * side);
      sp.setXYZ(i, side * 1.18 + lx * spiral, ly, lz * spiral);
    }
    parts.push(paintVertexGradient(shaft, 0xd4e2f0, 0xffffff));
    shaft.dispose();
  }

  // Billowing sculpted cloud arch voussoirs curving across the top!
  const archCount = 11;
  for (let i = 0; i < archCount; i++) {
    const t = i / (archCount - 1);
    const ang = Math.PI - t * Math.PI;
    const ax = Math.cos(ang) * 1.18;
    const ay = 1.88 + Math.sin(ang) * 1.24;
    const r = i === 5 ? 0.44 : 0.32 + (i % 2) * 0.05;
    const puff = new THREE.SphereGeometry(r, 9, 7);
    puff.scale(1.06, 0.94, 0.92);
    puff.translate(ax, ay, (i % 2 === 0 ? 1 : -1) * 0.04);
    parts.push(paintVertexGradient(puff, 0xcadbf0, 0xffffff));
    puff.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = makeSkyClayMat({
    map: textures.cloudTurfAlbedo || null,
    normalMap: textures.cloudTurfNormal || null,
    normalScale: 0.36,
    wrap: 0.72,
    shadowTint: '#94B8DE',
    rimColor: '#FFFFFF',
    bottomBounceColor: '#C4E4FC',
    envFill: 0.48,
  });
  return { geometry, material };
}

/**
 * 7. Quilted pillowy floating cloud platform (matches exact w3 x h3 solid collider AABB 1:1).
 */
export function buildSkyCloudPlatformGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const topY = h3 * 0.5;
  const puffCount = Math.max(4, Math.round(w3 * 2.1));
  for (let i = 0; i < puffCount; i++) {
    const u = puffCount === 1 ? 0 : i / (puffCount - 1) - 0.5;
    const px = u * (w3 - 0.34) + Math.sin(i * 2.7) * 0.05;
    const rad = 0.34 + 0.065 * Math.sin(i * 2.1 + 0.6);
    const g = new THREE.SphereGeometry(rad, 9, 7);
    g.scale(1.24, 0.62, 1.38);
    g.translate(px, topY - 0.17 + (i % 2 === 0 ? 0.015 : -0.012), (i % 2 === 0 ? 1 : -1) * 0.06);
    parts.push(paintVertexGradient(g, 0xc0dcf4, 0xffffff));
    g.dispose();
  }
  // Underside sculpted pillow lobes for chunky 2.5D volume (no flat box seams!)
  const underCount = Math.max(2, Math.round(w3 * 1.1));
  for (let i = 0; i < underCount; i++) {
    const u = underCount === 1 ? 0 : i / (underCount - 1) - 0.5;
    const px = u * Math.max(0.2, w3 - 0.68);
    const g = new THREE.SphereGeometry(0.37, 9, 7);
    g.scale(1.36, 0.60, 1.08);
    g.translate(px, topY - 0.32, 0);
    parts.push(paintVertexGradient(g, 0xa2cae8, 0xf2f8fe));
    g.dispose();
  }
  return mergeSafe(parts);
}

/**
 * 8. Thick sculpted cumulus cloud deck cap (+ optional puffy vertical cloud-stem pillar beneath!).
 */
export function buildSkyCloudDeckGeo(
  x0: number,
  x1: number,
  topY: number,
  zCenter: number,
  hasStem = false,
  stemBottomY = -1.6,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const w = Math.max(0.6, x1 - x0);
  const cx = (x0 + x1) * 0.5;
  // Organic staggered pillowy cumulus cluster (not a uniform grid!)
  const crownCount = Math.max(5, Math.round(w * 2.8));
  for (let i = 0; i < crownCount; i++) {
    const u = crownCount === 1 ? 0 : i / (crownCount - 1) - 0.5;
    const px = cx + u * Math.max(0.3, w - 0.28) + (hashU(411, i, 1) - 0.5) * 0.16;
    const pz = zCenter + (hashU(411, i, 2) - 0.5) * 0.72;
    const py = topY - 0.19 + (hashU(411, i, 3) - 0.5) * 0.05;
    const r = 0.34 + hashU(411, i, 4) * 0.14;
    const puff = new THREE.SphereGeometry(r, 9, 7);
    puff.scale(1.22, 0.62, 1.15);
    puff.translate(px, py, pz);
    parts.push(paintVertexGradient(puff, 0xbcdaf2, 0xffffff));
    puff.dispose();
  }
  // Flanking rounded front-edge puffs for lush silhouette
  for (let j = 0; j < Math.max(3, Math.round(w * 1.6)); j++) {
    const u = j / Math.max(1, Math.round(w * 1.6) - 1) - 0.5;
    const px = cx + u * Math.max(0.25, w - 0.30);
    const r = 0.30 + hashU(417, j, 1) * 0.11;
    const lobe = new THREE.SphereGeometry(r, 9, 7);
    lobe.scale(1.18, 0.64, 1.05);
    lobe.translate(px, topY - 0.30, zCenter + 0.34 + (hashU(417, j, 2) - 0.5) * 0.12);
    parts.push(paintVertexGradient(lobe, 0xa8cde8, 0xf2f8fe));
    lobe.dispose();
  }
  const under = new THREE.SphereGeometry(0.46, 9, 7);
  under.scale(Math.max(0.95, w * 0.82), 0.56, 1.18);
  under.translate(cx, topY - 0.48, zCenter);
  parts.push(paintVertexGradient(under, 0x9ec6e6, 0xe8f4fc));
  under.dispose();

  if (hasStem) {
    const spanY = Math.max(0.6, topY - 0.46 - stemBottomY);
    const steps = Math.max(3, Math.round(spanY / 0.44));
    for (let s = 0; s < steps; s++) {
      const t = s / Math.max(1, steps - 1);
      const py = topY - 0.60 - t * (spanY - 0.22);
      const rad = 0.54 * (1.0 - t * 0.32);
      const lobe = new THREE.SphereGeometry(rad, 9, 6);
      lobe.scale(1.18, 0.72, 1.06);
      lobe.translate(cx + Math.sin(s * 1.9) * 0.09, py, zCenter);
      parts.push(paintVertexGradient(lobe, 0x9ac4e4, 0xf0f8fe));
      lobe.dispose();
    }
  }
  return mergeSafe(parts);
}

let _cachedWindTex: THREE.CanvasTexture | null = null;

function getWindRibbonTexture(): THREE.CanvasTexture {
  if (_cachedWindTex) return _cachedWindTex;
  const w = 128;
  const h = 64;
  if (typeof document === 'undefined') {
    const data = new Uint8Array(w * h * 4);
    data.fill(255);
    const tex = new THREE.DataTexture(data, w, h) as unknown as THREE.CanvasTexture;
    tex.needsUpdate = true;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Flowing pearlescent ribbon streaks + spiral curls matching Concept Sheet 3
  ctx.lineCap = 'round';
  const drawRibbon = (yBase: number, amp: number, width: number, alpha: number) => {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, `rgba(255,255,255,0)`);
    grad.addColorStop(0.22, `rgba(218,244,255,${alpha})`);
    grad.addColorStop(0.58, `rgba(255,255,255,${alpha * 1.15})`);
    grad.addColorStop(0.86, `rgba(218,244,255,${alpha * 0.75})`);
    grad.addColorStop(1.0, `rgba(255,255,255,0)`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 2) {
      const t = x / w;
      const y = yBase + Math.sin(t * Math.PI * 2.0) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  drawRibbon(18, 6, 4.5, 0.42);
  drawRibbon(34, 8, 6.2, 0.56);
  drawRibbon(50, 5, 3.8, 0.36);

  // Tiny decorative wind curl
  ctx.strokeStyle = 'rgba(255,255,255,0.48)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(88, 22, 6, 0, Math.PI * 1.65);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _cachedWindTex = tex;
  return tex;
}

/**
 * 9. Shimmering translucent pearlescent wind-gust ribbon plane for any non-zero wind zone!
 */
export function buildSkyWindRibbonMesh(
  zw3: number,
  zh3: number,
  forceX: number,
  forceY: number,
): { mesh: THREE.Mesh; texture: THREE.CanvasTexture; scrollX: number; scrollY: number } {
  const baseTex = getWindRibbonTexture();
  const tex = baseTex.clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const isUpward = Math.abs(forceY) > Math.abs(forceX);
  const wPlane = isUpward ? zh3 * 1.15 : zw3 * 1.18;
  const hPlane = isUpward ? Math.max(0.95, zw3 * 0.92) : Math.max(0.95, zh3 * 0.85);
  const geo = new THREE.PlaneGeometry(wPlane, hPlane, 1, 1);
  if (isUpward) {
    geo.rotateZ(forceY < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  } else {
    geo.rotateZ(Math.atan2(-forceY, forceX || 1) * 0.35);
  }
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  return {
    mesh,
    texture: tex,
    scrollX: forceX < 0 ? 0.55 : -0.55,
    scrollY: 0,
  };
}

/**
 * 10. Enqueues billowing cumulus horizon clouds, miniature distant sky islands & upper sky clouds.
 */
export function enqueueCloudspireBackdrop(
  batcher: CloudspireBatcherLike,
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
  // Distant cumulus horizon sea banks kept low so cerulean sky & radiant sun disk breathe cleanly!
  const bankStep = 8.8;
  for (let bx = -10.0, bi = 0; bx <= worldW3d + 12.0; bx += bankStep, bi++) {
    const s = 1.25 + hashU(4301, bi, 1) * 0.45;
    const by = -2.55 + hashU(4301, bi, 2) * 0.62;
    const bz = -7.6 - hashU(4301, bi, 3) * 4.2;
    batcher.add(
      'sky_cloud_bank',
      composeMatrix(bx, by, bz, 0, (hashU(4301, bi, 4) - 0.5) * 0.30, 0, s * 1.32, s * 0.88, s),
      { castShadow: false, receiveShadow: false },
    );
  }
  // Sparse mid-horizon fluffy cloud banks framing edges without blocking central sun disk
  for (let mx = -6.0, mi = 0; mx <= worldW3d + 8.0; mx += 13.0, mi++) {
    const s = 0.88 + hashU(4319, mi, 1) * 0.32;
    const my = -0.35 + hashU(4319, mi, 2) * 1.25;
    const mz = -13.5 - hashU(4319, mi, 3) * 3.5;
    batcher.add(
      'sky_cloud_bank',
      composeMatrix(mx, my, mz, 0, (hashU(4319, mi, 4) - 0.5) * 0.25, 0, s * 1.2, s * 0.82, s * 0.82),
      { castShadow: false, receiveShadow: false },
    );
  }
  // Upper cerulean sky drifting puffs (crisp sparse spacing matching Concept Sheet 3!)
  for (let cx = 2.5, ci = 0; cx <= worldW3d + 4.0; cx += 10.2, ci++) {
    const s = 0.52 + hashU(4339, ci, 1) * 0.28;
    const cy = 5.15 + hashU(4339, ci, 2) * 1.3;
    const cz = -7.0 - hashU(4339, ci, 3) * 3.6;
    batcher.add(
      'sky_cloud_bank',
      composeMatrix(cx, cy, cz, 0, (hashU(4339, ci, 4) - 0.5) * 0.4, 0, s * 1.05, s * 0.82, s * 0.80),
      { castShadow: false, receiveShadow: false },
    );
  }
  // Dreamy miniature distant floating sky islands tucked into horizon haze
  for (let ix = 5.0, ii = 0; ix <= worldW3d + 2.0; ix += 11.0, ii++) {
    const s = 0.48 + hashU(4357, ii, 1) * 0.24;
    const iy = 1.60 + hashU(4357, ii, 2) * 1.15;
    const iz = -11.5 - hashU(4357, ii, 3) * 5.0;
    batcher.add(
      'sky_isle_bg',
      composeMatrix(ix, iy, iz, 0, (hashU(4357, ii, 4) - 0.5) * 0.6, 0, s, s, s),
      { castShadow: false, receiveShadow: false },
    );
  }
}
