/**
 * Procedural Sculpted-Clay Biome Kit: World 5 — Obsidian Keep
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` / built-in `MeshBasicMaterial` with baked vertex AO +
 * seamless 512x512 WebP PBR textures (`castle_brick_*`, `castle_cap_*`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial } from '../dioramaScene';

export interface ObsidianTextureSet {
  castleBrickAlbedo?: THREE.Texture | null;
  castleBrickNormal?: THREE.Texture | null;
  castleBrickRough?: THREE.Texture | null;
  castleCapAlbedo?: THREE.Texture | null;
  castleCapNormal?: THREE.Texture | null;
}

export interface ObsidianBatcherLike {
  add: (
    key: string,
    matrix: THREE.Matrix4,
    opts?: { color?: THREE.Color | null; castShadow?: boolean; receiveShadow?: boolean },
  ) => void;
}

export interface ObsidianProtoPair {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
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
    const ao = 0.80 + 0.24 * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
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
    throw new Error('[obsidianKeep] mergeGeometries failed');
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function makeCastleClayMat(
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
    normalScale: opts.normalScale ?? 0.52,
    wrap: opts.wrap ?? 0.44,
    shadowTint: opts.shadowTint ?? '#242848',
    shadowTintStrength: 0.28,
    rimColor: opts.rimColor ?? '#8CA8E8',
    rimStrength: 0.28,
    bottomBounceColor: opts.bottomBounceColor ?? '#FF7A24',
    bottomBounceStrength: opts.bottomBounceStrength ?? 0.20,
    envFill: opts.envFill ?? 0.34,
  });
}

/**
 * 1. Soaring 3D Gothic vaulted fluted indigo-purple colonnade bay (encloses interior dungeon hall!).
 */
export function buildCastleColonnadeArchProto(textures: ObsidianTextureSet): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const bayHalfW = 4.0;

  // Recessed dark ashlar back wall blocking outdoor sky dome cleanly (tall enough for /editor/ Split view!)
  const backWall = new THREE.BoxGeometry(bayHalfW * 2 + 0.4, 15.0, 0.55);
  backWall.translate(0, 5.3, -2.0);
  parts.push(paintVertexGradient(backWall, 0x3a4468, 0x5d6c96));
  backWall.dispose();

  // Mullion stone cross-bars over lancet window (sits proud of separate glowing lancet pane!)
  const mulV = new THREE.BoxGeometry(0.14, 2.95, 0.24);
  mulV.translate(0, 2.15, -1.56);
  parts.push(paintSolidColor(mulV, 0x242b42));
  mulV.dispose();
  for (const my of [1.45, 2.35]) {
    const mulH = new THREE.BoxGeometry(2.05, 0.14, 0.24);
    mulH.translate(0, my, -1.56);
    parts.push(paintSolidColor(mulH, 0x242b42));
    mulH.dispose();
  }

  // Stone window arch surround frame
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const ang = Math.PI - t * Math.PI;
    const vx = Math.cos(ang) * 1.06;
    const vy = 2.85 + Math.sin(ang) * 1.06;
    const voussoir = new THREE.BoxGeometry(0.42, 0.34, 0.42);
    voussoir.rotateZ(ang - Math.PI * 0.5);
    voussoir.translate(vx, vy, -1.50);
    parts.push(paintVertexGradient(voussoir, 0x465178, 0x7382aa));
    voussoir.dispose();
  }

  // Twin thick fluted purple-indigo colonnade piers with plinth & capital
  for (const side of [-1, 1]) {
    const px = side * bayHalfW;
    const plinth = new THREE.BoxGeometry(1.65, 1.35, 1.55);
    plinth.translate(px, -1.2, -0.2);
    parts.push(paintVertexGradient(plinth, 0x2c324e, 0x5d688e));
    plinth.dispose();

    const baseRing = new THREE.TorusGeometry(0.68, 0.16, 8, 12);
    baseRing.rotateX(Math.PI * 0.5);
    baseRing.translate(px, -0.46, -0.2);
    parts.push(paintVertexGradient(baseRing, 0x3b4468, 0x7280a8));
    baseRing.dispose();

    const shaft = new THREE.CylinderGeometry(0.56, 0.62, 4.2, 12, 3);
    const sp = shaft.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const lx = sp.getX(i);
      const lz = sp.getZ(i);
      const flute = 1 + 0.06 * Math.cos(Math.atan2(lz, lx) * 6.0);
      sp.setXYZ(i, lx * flute + px, sp.getY(i) + 1.68, lz * flute - 0.2);
    }
    parts.push(paintVertexGradient(shaft, 0x343d5e, 0x67739a));
    shaft.dispose();

    const capRing = new THREE.TorusGeometry(0.66, 0.15, 8, 12);
    capRing.rotateX(Math.PI * 0.5);
    capRing.translate(px, 3.78, -0.2);
    parts.push(paintVertexGradient(capRing, 0x485478, 0x7e8cb2));
    capRing.dispose();

    const capBlock = new THREE.BoxGeometry(1.58, 0.44, 1.52);
    capBlock.translate(px, 4.08, -0.2);
    parts.push(paintVertexGradient(capBlock, 0x4e5a80, 0x8694ba));
    capBlock.dispose();
  }

  // Pointed Gothic cross-ribbed arch spanning overhead between piers (framed inside 16:9 top band!)
  const archSteps = 13;
  for (let i = 0; i < archSteps; i++) {
    const t = i / (archSteps - 1);
    const ang = Math.PI - t * Math.PI;
    const ax = Math.cos(ang) * bayHalfW;
    const pointLift = (1 - Math.abs(t - 0.5) * 2) * 0.44;
    const ay = 4.08 + Math.sin(ang) * 1.85 + pointLift;
    const rib = new THREE.BoxGeometry(0.84, 0.68, 1.28);
    rib.rotateZ((ang - Math.PI * 0.5) * 0.85);
    rib.translate(ax, ay, -0.22);
    parts.push(paintVertexGradient(rib, 0x384264, 0x7280a8));
    rib.dispose();
  }

  // Dark upper vault ceiling cornice sealing top frame (including tall /editor/ straight-on viewport!)
  const vault = new THREE.BoxGeometry(bayHalfW * 2 + 1.2, 6.2, 2.8);
  vault.translate(0, 9.05, -1.0);
  parts.push(paintVertexGradient(vault, 0x222842, 0x3a4466));
  vault.dispose();

  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    map: textures.castleBrickAlbedo || null,
    normalMap: textures.castleBrickNormal || null,
    normalScale: 0.50,
    shadowTint: '#2E3658',
    rimColor: '#98B6F0',
    bottomBounceColor: '#FF8628',
    bottomBounceStrength: 0.34,
    envFill: 0.64,
  });
  return { geometry, material };
}

/**
 * 1b. Frosty moonlit Gothic lancet window glow pane (shares unlit MeshBasicMaterial with torch flames -> 0 new programs!).
 */
export function buildCastleLancetGlowProto(): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const winGlow = new THREE.CylinderGeometry(0.95, 0.95, 0.08, 12, 1, false, 0, Math.PI);
  winGlow.rotateX(Math.PI * 0.5);
  winGlow.translate(0, 2.85, -1.66);
  parts.push(paintSolidColor(winGlow, 0xbcd6fb));
  winGlow.dispose();

  const winPane = new THREE.BoxGeometry(1.90, 2.15, 0.08);
  winPane.translate(0, 1.78, -1.66);
  parts.push(paintVertexGradient(winPane, 0x739ee4, 0xd4e8ff));
  winPane.dispose();

  const geometry = mergeSafe(parts);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  });
  return { geometry, material };
}

/**
 * 2. Wall-mounted forged iron & bronze brazier torch (separate flame mesh for warm flicker animation!).
 */
export function buildWallBrazierTorchProto(textures: ObsidianTextureSet): {
  sconce: ObsidianProtoPair;
  flame: ObsidianProtoPair;
} {
  const sParts: THREE.BufferGeometry[] = [];
  const plate = new THREE.BoxGeometry(0.24, 0.56, 0.08);
  plate.translate(0, 0.0, 0);
  sParts.push(paintVertexGradient(plate, 0x2a2e3a, 0x5c6478));
  plate.dispose();

  const arm = new THREE.CylinderGeometry(0.045, 0.055, 0.34, 8);
  arm.rotateX(Math.PI * 0.34);
  arm.translate(0, 0.16, 0.16);
  sParts.push(paintVertexGradient(arm, 0x343a48, 0x6a7286));
  arm.dispose();

  const bowl = new THREE.CylinderGeometry(0.22, 0.10, 0.22, 10);
  bowl.translate(0, 0.34, 0.28);
  sParts.push(paintVertexGradient(bowl, 0x423a32, 0xa87e48));
  bowl.dispose();

  const rim = new THREE.TorusGeometry(0.22, 0.036, 6, 12);
  rim.rotateX(Math.PI * 0.5);
  rim.translate(0, 0.45, 0.28);
  sParts.push(paintSolidColor(rim, 0xc89a56));
  rim.dispose();

  const sconceMat = makeCastleClayMat({
    normalMap: textures.castleCapNormal || null,
    normalScale: 0.32,
    shadowTint: '#262436',
    rimColor: '#FFC070',
    bottomBounceColor: '#FF7D24',
    bottomBounceStrength: 0.28,
    envFill: 0.38,
  });

  // Sculpted stylized clay teardrop flame (smooth LatheGeometry silhouette with glowing amber-gold core)
  const fParts: THREE.BufferGeometry[] = [];
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.14, 0.04),
    new THREE.Vector2(0.18, 0.14),
    new THREE.Vector2(0.14, 0.26),
    new THREE.Vector2(0.075, 0.37),
    new THREE.Vector2(0.018, 0.46),
    new THREE.Vector2(0.0, 0.49),
  ];
  const outer = new THREE.LatheGeometry(profile, 10);
  fParts.push(paintVertexGradient(outer, 0xff5a18, 0xffc83e));
  outer.dispose();

  const core = new THREE.SphereGeometry(0.105, 8, 6);
  core.scale(0.95, 1.35, 0.95);
  core.translate(0, 0.13, 0.01);
  fParts.push(paintSolidColor(core, 0xfff6a6));
  core.dispose();

  const flameMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  });

  return {
    sconce: { geometry: mergeSafe(sParts), material: sconceMat },
    flame: { geometry: mergeSafe(fParts), material: flameMat },
  };
}

/**
 * 3. Draped crimson velvet castle banner with brass crossbar & gold swallowtail border.
 */
export function buildCastleBannerProto(): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const bar = new THREE.CylinderGeometry(0.036, 0.036, 0.92, 8);
  bar.rotateZ(Math.PI * 0.5);
  bar.translate(0, 0, 0);
  parts.push(paintVertexGradient(bar, 0x9e7430, 0xe8bc58));
  bar.dispose();

  for (const sx of [-0.48, 0.48]) {
    const fin = new THREE.SphereGeometry(0.068, 8, 6);
    fin.translate(sx, 0, 0);
    parts.push(paintSolidColor(fin, 0xf2ca68));
    fin.dispose();
  }

  const shape = new THREE.Shape();
  shape.moveTo(-0.36, -0.02);
  shape.lineTo(0.36, -0.02);
  shape.lineTo(0.36, -1.52);
  shape.lineTo(0.0, -1.24);
  shape.lineTo(-0.36, -1.52);
  shape.closePath();

  const cloth = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.014, bevelSegments: 1 });
  cloth.translate(0, 0, -0.02);
  parts.push(paintVertexGradient(cloth, 0x7e161c, 0xc82c32));
  cloth.dispose();

  // Gold embroidered center chevron emblem & trim proudly raised in front of beveled cloth
  const emblem = new THREE.BoxGeometry(0.16, 0.56, 0.032);
  emblem.translate(0, -0.52, 0.040);
  parts.push(paintVertexGradient(emblem, 0xd8a238, 0xffde7a));
  emblem.dispose();

  const diamond = new THREE.BoxGeometry(0.24, 0.24, 0.034);
  diamond.rotateZ(Math.PI * 0.25);
  diamond.translate(0, -0.52, 0.042);
  parts.push(paintSolidColor(diamond, 0xfce082));
  diamond.dispose();

  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    wrap: 0.54,
    shadowTint: '#3B182E',
    rimColor: '#FFC468',
    bottomBounceColor: '#FF6A1E',
    bottomBounceStrength: 0.16,
    envFill: 0.36,
  });
  return { geometry, material };
}

/**
 * 4. Forged iron hanging catenary chain swag draped between vaulted dungeon piers.
 */
export function buildCastleChainHangProto(): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.54, 0.0, 0),
    new THREE.Vector3(-1.80, -0.78, 0.04),
    new THREE.Vector3(0.0, -1.04, 0.06),
    new THREE.Vector3(1.80, -0.78, 0.04),
    new THREE.Vector3(3.54, 0.0, 0),
  ]);
  const linkCount = 23;
  for (let i = 0; i < linkCount; i++) {
    const t = i / (linkCount - 1);
    const pos = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const link = new THREE.TorusGeometry(0.125, 0.036, 6, 10);
    link.scale(1.38, 0.85, 1.0);
    link.rotateZ(Math.atan2(tan.y, tan.x));
    if (i % 2 === 1) link.rotateX(Math.PI * 0.42);
    link.translate(pos.x, pos.y, pos.z);
    parts.push(paintVertexGradient(link, 0x262b38, 0x6c758a));
    link.dispose();
  }
  // Forged iron wall anchor rings bolted directly into fluted pier faces
  for (const ax of [-3.52, 3.52]) {
    const anchor = new THREE.TorusGeometry(0.11, 0.04, 6, 8);
    anchor.translate(ax, 0.0, 0.0);
    parts.push(paintSolidColor(anchor, 0x383f52));
    anchor.dispose();
  }
  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    wrap: 0.42,
    shadowTint: '#1E2236',
    rimColor: '#98B2E6',
    bottomBounceColor: '#FF7D24',
    bottomBounceStrength: 0.18,
    envFill: 0.40,
  });
  return { geometry, material };
}

/**
 * 5. Grand beveled silver-slate gatehouse archway with forged iron portcullis grille (finale!).
 */
export function buildIronPortcullisArchProto(textures: ObsidianTextureSet): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Dark vaulted passage backing
  const back = new THREE.BoxGeometry(1.92, 2.38, 0.34);
  back.translate(0, 1.19, -0.22);
  parts.push(paintVertexGradient(back, 0x0c0e18, 0x1a2034));
  back.dispose();

  // Heavy beveled ashlar piers
  for (const side of [-1, 1]) {
    const pier = new THREE.BoxGeometry(0.62, 2.15, 0.88);
    pier.translate(side * 1.18, 1.075, 0);
    parts.push(paintVertexGradient(pier, 0x566284, 0x9ca8c4));
    pier.dispose();

    const plinth = new THREE.BoxGeometry(0.76, 0.28, 1.00);
    plinth.translate(side * 1.18, 0.14, 0);
    parts.push(paintVertexGradient(plinth, 0x626e92, 0xb4bed6));
    plinth.dispose();

    // Forged-iron cantilevered banner hanger brackets bolted to upper outer pier shoulders
    const arm = new THREE.BoxGeometry(0.68, 0.08, 0.08);
    arm.translate(side * 1.66, 2.46, 0.08);
    parts.push(paintSolidColor(arm, 0x343b4d));
    arm.dispose();

    const brace = new THREE.BoxGeometry(0.48, 0.06, 0.06);
    brace.rotateZ(side * 0.65);
    brace.translate(side * 1.54, 2.26, 0.08);
    parts.push(paintSolidColor(brace, 0x343b4d));
    brace.dispose();
  }

  // Semicircular beveled silver-slate arch voussoirs crowning doorway
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const ang = Math.PI - t * Math.PI;
    const vx = Math.cos(ang) * 1.12;
    const vy = 1.98 + Math.sin(ang) * 1.06;
    const isKey = i === 5;
    const vBlock = new THREE.BoxGeometry(isKey ? 0.56 : 0.44, isKey ? 0.62 : 0.48, isKey ? 0.98 : 0.86);
    vBlock.rotateZ(ang - Math.PI * 0.5);
    vBlock.translate(vx, vy, 0);
    parts.push(paintVertexGradient(vBlock, 0x687498, 0xc4cee2));
    vBlock.dispose();
  }

  // Cross-riveted forged iron portcullis grille bars
  for (const bx of [-0.72, -0.36, 0.0, 0.36, 0.72]) {
    const bar = new THREE.CylinderGeometry(0.044, 0.044, 2.55, 6);
    bar.translate(bx, 1.28, -0.02);
    parts.push(paintSolidColor(bar, 0x2c3240));
    bar.dispose();
  }
  for (const by of [0.58, 1.18, 1.78, 2.34]) {
    const barH = new THREE.BoxGeometry(1.90, 0.075, 0.085);
    barH.translate(0, by, -0.02);
    parts.push(paintSolidColor(barH, 0x3b4254));
    barH.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    map: textures.castleCapAlbedo || null,
    normalMap: textures.castleCapNormal || null,
    normalScale: 0.52,
    shadowTint: '#20263E',
    rimColor: '#98B4EA',
    bottomBounceColor: '#FF8428',
    bottomBounceStrength: 0.24,
    envFill: 0.64,
  });
  return { geometry, material };
}

/**
 * 6. Faithful upstream Juho `Stone_Oneway` ledge: flat silver-rimmed slate slab + iron brackets!
 */
export function buildCastleOnewaySlabGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const topY = h3 * 0.5;
  const slab = new THREE.BoxGeometry(w3, 0.16, 1.24);
  slab.translate(0, topY - 0.08, 0);
  parts.push(paintVertexGradient(slab, 0x626e88, 0xbec8dc));
  slab.dispose();

  // Sleek riveted dark steel underside rim & corner end-caps (zero dangling legs on freestanding platforms!)
  const trim = new THREE.BoxGeometry(w3 + 0.06, 0.065, 1.28);
  trim.translate(0, topY - 0.185, 0);
  parts.push(paintSolidColor(trim, 0x303648));
  trim.dispose();

  for (const sx of [-w3 * 0.5 + 0.06, w3 * 0.5 - 0.06]) {
    const cap = new THREE.BoxGeometry(0.14, 0.14, 1.32);
    cap.translate(sx, topY - 0.14, 0);
    parts.push(paintSolidColor(cap, 0x465068));
    cap.dispose();
  }

  return mergeSafe(parts);
}

/**
 * 7. Enqueues continuous vaulted Gothic colonnade hall bays & hanging iron catenary chains.
 */
export function enqueueObsidianKeepBackdrop(
  batcher: ObsidianBatcherLike,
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
): { pierXs: number[] } {
  const bayW = 8.0;
  const pierXs: number[] = [];
  for (let bx = -4.0; bx <= worldW3d + 10.0; bx += bayW) {
    batcher.add(
      'castle_colonnade_arch',
      composeMatrix(bx, -0.35, -5.85, 0, 0, 0, 1.0, 1.0, 1.0),
      { castShadow: false, receiveShadow: false },
    );
    batcher.add(
      'castle_lancet_glow',
      composeMatrix(bx, -0.35, -5.85, 0, 0, 0, 1.0, 1.0, 1.0),
      { castShadow: false, receiveShadow: false },
    );
    pierXs.push(bx - 4.0);
    // Hanging forged-iron chain swags bolted pier-to-pier right under the fluted pier capitals
    batcher.add(
      'castle_chain_hang',
      composeMatrix(bx, 3.35, -5.98, 0, 0, 0, 1.0, 0.96, 1.0),
      { castShadow: false, receiveShadow: false },
    );
  }
  return { pierXs };
}
