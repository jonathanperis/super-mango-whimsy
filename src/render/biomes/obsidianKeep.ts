/**
 * Procedural Sculpted-Clay Biome Kit: World 5 — Obsidian Keep
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` / built-in `MeshBasicMaterial` with baked vertex AO +
 * seamless 512x512 WebP PBR textures (`castle_brick_*`, `castle_cap_*`).
 */
import * as THREE from 'three';
import {
  createBiomeClayMaterial,
  mergeSafe as mergeSafeBase,
  paintSolidColor as paintSolidColorBase,
  paintVertexGradient as paintVertexGradientBase,
  scaleExtrudeUVs,
} from './clayKitUtils';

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
  return paintVertexGradientBase(src, cBottom, cTop, {
    flatNormals,
    gamma: 0.78,
    aoMin: 0.80,
    aoSpan: 0.24,
    uvScale: 0.36,
  });
}

function paintSolidColor(src: THREE.BufferGeometry, hex: number, flatNormals = false): THREE.BufferGeometry {
  return paintSolidColorBase(src, hex, flatNormals, 0.45);
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeSafeBase(parts, 'obsidianKeep');
}

function makeCastleClayMat(
  opts: {
    mode?: 'mountain' | 'hill' | 'cloud' | 'tree';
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
  return createBiomeClayMaterial({
    mode: opts.mode ?? 'mountain',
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

  // Recessed dark ashlar back wall plane (side-cap-free so adjacent 8m bays never catch grazing rim hairlines)
  const backWall = new THREE.PlaneGeometry(bayHalfW * 2, 9.0, 1, 1);
  backWall.translate(0, 2.30, -1.725);
  parts.push(paintVertexGradient(backWall, 0x364262, 0x5c6d94));
  backWall.dispose();

  // Mullion stone cross-bars over lancet window (sits proud of separate glowing lancet pane!)
  const mulV = new THREE.BoxGeometry(0.14, 3.14, 0.24);
  mulV.translate(0, 2.26, -1.56);
  parts.push(paintSolidColor(mulV, 0x242b42));
  mulV.dispose();
  for (const my of [1.45, 2.35]) {
    const mulH = new THREE.BoxGeometry(2.05, 0.14, 0.24);
    mulH.translate(0, my, -1.56);
    parts.push(paintSolidColor(mulH, 0x242b42));
    mulH.dispose();
  }

  // Sculpted Gothic rose-window tracery ring + 4 diagonal spokes crowning the twilight lancet arch
  const roseRing = new THREE.TorusGeometry(0.46, 0.055, 5, 12);
  roseRing.translate(0, 2.98, -1.56);
  parts.push(paintVertexGradient(roseRing, 0x364264, 0x6e80aa));
  roseRing.dispose();
  for (let ri = 0; ri < 2; ri++) {
    const spoke = new THREE.BoxGeometry(0.88, 0.058, 0.14);
    spoke.rotateZ(Math.PI * 0.25 + ri * Math.PI * 0.5);
    spoke.translate(0, 2.98, -1.56);
    parts.push(paintSolidColor(spoke, 0x303b58));
    spoke.dispose();
  }

  // Smooth beveled pointed Gothic window arch surround + vertical jamb trims + keystone boss
  const winFrameShape = new THREE.Shape();
  winFrameShape.moveTo(-1.26, 2.82);
  winFrameShape.quadraticCurveTo(-0.98, 3.86, 0, 4.22);
  winFrameShape.quadraticCurveTo(0.98, 3.86, 1.26, 2.82);
  winFrameShape.lineTo(0.94, 2.82);
  winFrameShape.quadraticCurveTo(0.72, 3.60, 0, 3.88);
  winFrameShape.quadraticCurveTo(-0.72, 3.60, -0.94, 2.82);
  winFrameShape.closePath();
  const winFrame = new THREE.ExtrudeGeometry(winFrameShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.045,
    bevelSize: 0.045,
    bevelSegments: 1,
    curveSegments: 10,
  });
  winFrame.translate(0, 0, -1.68);
  scaleExtrudeUVs(winFrame, 0.34);
  parts.push(paintVertexGradient(winFrame, 0x425074, 0x7688b2));
  winFrame.dispose();

  const winKey = new THREE.BoxGeometry(0.32, 0.42, 0.46);
  winKey.translate(0, 4.10, -1.50);
  parts.push(paintVertexGradient(winKey, 0x4c5c84, 0x90a2cc));
  winKey.dispose();

  for (const side of [-1, 1]) {
    const jamb = new THREE.BoxGeometry(0.32, 2.12, 0.38);
    jamb.translate(side * 1.10, 1.78, -1.51);
    parts.push(paintVertexGradient(jamb, 0x425074, 0x7688b2));
    jamb.dispose();
  }

  // Single left fluted purple-indigo colonnade pier with plinth & capital
  // (adjacent bays supply the right pier; enqueueObsidianKeepBackdrop adds one closing pier at the far right)
  for (const side of [-1]) {
    const px = side * bayHalfW;
    const plinth = new THREE.BoxGeometry(1.65, 1.35, 1.55);
    plinth.translate(px, -1.2, -0.2);
    parts.push(paintVertexGradient(plinth, 0x2a3450, 0x5e6e96));
    plinth.dispose();

    const baseRing = new THREE.TorusGeometry(0.68, 0.16, 6, 10);
    baseRing.rotateX(Math.PI * 0.5);
    baseRing.translate(px, -0.46, -0.2);
    parts.push(paintVertexGradient(baseRing, 0x3b4468, 0x7280a8));
    baseRing.dispose();

    const shaft = new THREE.CylinderGeometry(0.56, 0.62, 4.2, 12, 1);
    const sp = shaft.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const lx = sp.getX(i);
      const lz = sp.getZ(i);
      const flute = 1 + 0.06 * Math.cos(Math.atan2(lz, lx) * 6.0);
      sp.setXYZ(i, lx * flute + px, sp.getY(i) + 1.68, lz * flute - 0.2);
    }
    parts.push(paintVertexGradient(shaft, 0x323e60, 0x697aa4));
    shaft.dispose();

    const capRing = new THREE.TorusGeometry(0.66, 0.15, 6, 10);
    capRing.rotateX(Math.PI * 0.5);
    capRing.translate(px, 3.78, -0.2);
    parts.push(paintVertexGradient(capRing, 0x485478, 0x7e8cb2));
    capRing.dispose();

    const capBlock = new THREE.BoxGeometry(1.58, 0.44, 1.52);
    capBlock.translate(px, 4.08, -0.2);
    parts.push(paintVertexGradient(capBlock, 0x4c5a82, 0x8899c2));
    capBlock.dispose();
  }

  // Smooth beveled pointed Gothic vault arch rib spanning overhead between piers (clamped to ±4.0 bay half-width)
  const ribShape = new THREE.Shape();
  ribShape.moveTo(-4.0, 4.02);
  ribShape.quadraticCurveTo(-2.4, 6.28, 0.0, 6.82);
  ribShape.quadraticCurveTo(2.4, 6.28, 4.0, 4.02);
  ribShape.lineTo(3.40, 4.02);
  ribShape.quadraticCurveTo(1.95, 5.66, 0.0, 6.08);
  ribShape.quadraticCurveTo(-1.95, 5.66, -3.40, 4.02);
  ribShape.closePath();
  const ribArch = new THREE.ExtrudeGeometry(ribShape, {
    depth: 1.12,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 1,
    curveSegments: 10,
  });
  ribArch.translate(0, 0, -0.78);
  scaleExtrudeUVs(ribArch, 0.30);
  parts.push(paintVertexGradient(ribArch, 0x364468, 0x788ab4));
  ribArch.dispose();

  const keystoneBoss = new THREE.BoxGeometry(0.56, 0.74, 1.38);
  keystoneBoss.translate(0, 6.46, -0.22);
  parts.push(paintVertexGradient(keystoneBoss, 0x4c5c84, 0x92a4cc));
  keystoneBoss.dispose();

  // Dark upper vault ceiling cornice front & soffit planes (side-cap-free to prevent portrait rim seams)
  const vaultFront = new THREE.PlaneGeometry(bayHalfW * 2, 5.8, 1, 1);
  vaultFront.translate(0, 9.45, 0.25);
  parts.push(paintVertexGradient(vaultFront, 0x222842, 0x3a4466));
  vaultFront.dispose();
  const vaultSoffit = new THREE.PlaneGeometry(bayHalfW * 2, 2.8, 1, 1);
  vaultSoffit.rotateX(Math.PI * 0.5);
  vaultSoffit.translate(0, 6.55, -1.15);
  parts.push(paintSolidColor(vaultSoffit, 0x222842));
  vaultSoffit.dispose();

  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    mode: 'tree',
    map: textures.castleBrickAlbedo || null,
    normalMap: null,
    normalScale: 0,
    shadowTint: '#283254',
    rimColor: '#AAC6F8',
    bottomBounceColor: '#FF8628',
    bottomBounceStrength: 0.40,
    envFill: 0.66,
  });
  return { geometry, material };
}

/**
 * 1c. Standalone single fluted closing pier placed once at the far-right end of the vaulted hall
 * so adjacent bays never share coplanar duplicate piers while the rightmost bay stays closed.
 */
export function buildCastleColonnadeClosingPierProto(textures: ObsidianTextureSet = {}): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  const plinth = new THREE.BoxGeometry(1.65, 1.35, 1.55);
  plinth.translate(0, -1.2, -0.2);
  parts.push(paintVertexGradient(plinth, 0x2a3450, 0x5e6e96));
  plinth.dispose();

  const baseRing = new THREE.TorusGeometry(0.68, 0.16, 6, 10);
  baseRing.rotateX(Math.PI * 0.5);
  baseRing.translate(0, -0.46, -0.2);
  parts.push(paintVertexGradient(baseRing, 0x3b4468, 0x7280a8));
  baseRing.dispose();

  const shaft = new THREE.CylinderGeometry(0.56, 0.62, 4.2, 12, 1);
  const sp = shaft.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) {
    const lx = sp.getX(i);
    const lz = sp.getZ(i);
    const flute = 1 + 0.06 * Math.cos(Math.atan2(lz, lx) * 6.0);
    sp.setXYZ(i, lx * flute, sp.getY(i) + 1.68, lz * flute - 0.2);
  }
  parts.push(paintVertexGradient(shaft, 0x323e60, 0x697aa4));
  shaft.dispose();

  const capRing = new THREE.TorusGeometry(0.66, 0.15, 6, 10);
  capRing.rotateX(Math.PI * 0.5);
  capRing.translate(0, 3.78, -0.2);
  parts.push(paintVertexGradient(capRing, 0x485478, 0x7e8cb2));
  capRing.dispose();

  const capBlock = new THREE.BoxGeometry(1.58, 0.44, 1.52);
  capBlock.translate(0, 4.08, -0.2);
  parts.push(paintVertexGradient(capBlock, 0x4c5a82, 0x8899c2));
  capBlock.dispose();

  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    mode: 'tree',
    map: textures.castleBrickAlbedo || null,
    normalMap: null,
    normalScale: 0,
    shadowTint: '#283254',
    rimColor: '#AAC6F8',
    bottomBounceColor: '#FF8628',
    bottomBounceStrength: 0.40,
    envFill: 0.66,
  });
  return { geometry, material };
}

/**
 * 1b. Luminous stained-glass Gothic lancet window pane (rich twilight rose-amethyst -> sapphire-indigo glow!).
 */
export function buildCastleLancetGlowProto(): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const winShape = new THREE.Shape();
  winShape.moveTo(-0.96, 0.72);
  winShape.lineTo(0.96, 0.72);
  winShape.lineTo(0.96, 2.82);
  winShape.quadraticCurveTo(0.74, 3.62, 0.0, 3.90);
  winShape.quadraticCurveTo(-0.74, 3.62, -0.96, 2.82);
  winShape.closePath();
  const winPane = new THREE.ExtrudeGeometry(winShape, {
    depth: 0.08,
    bevelEnabled: false,
    curveSegments: 14,
  });
  winPane.translate(0, 0, -1.70);
  // Multi-stop stained glass gradient: deep twilight sapphire -> luminous orchid-amethyst -> rose-cyan upper rose
  const g = winPane.index ? winPane.toNonIndexed() : winPane.clone();
  winPane.dispose();
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const ySpan = Math.max(0.001, bb.max.y - bb.min.y);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const cBot = new THREE.Color(0x526cc8);
  const cMid = new THREE.Color(0xb47cee);
  const cTop = new THREE.Color(0xb0ecff);
  const cRose = new THREE.Color(0xf7a2d6);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) - bb.min.y) / ySpan));
    const cx = Math.abs(pos.getX(i)) / 0.96;
    if (t < 0.48) tmp.copy(cBot).lerp(cMid, t / 0.48);
    else tmp.copy(cMid).lerp(cTop, (t - 0.48) / 0.52);
    tmp.lerp(cRose, (1.0 - cx) * Math.max(0, Math.sin(t * Math.PI)) * 0.42);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  parts.push(g);

  // Subtle glowing trefoil rose diamond near lancet crown
  const rose = new THREE.OctahedronGeometry(0.24, 0);
  rose.scale(1.0, 1.0, 0.25);
  rose.translate(0, 3.16, -1.58);
  parts.push(paintSolidColor(rose, 0xffe4a0, true));
  rose.dispose();

  const geometry = mergeSafe(parts);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  });
  return { geometry, material };
}

let _cachedTorchHaloTex: THREE.CanvasTexture | null = null;

export function disposeObsidianKeepCaches(): void {
  _cachedTorchHaloTex?.dispose();
  _cachedTorchHaloTex = null;
}

/**
 * 2b. Zero-light soft radial amber torchlight glow halo behind wall-brazier flames (0 PointLights, 0 new programs!).
 */
export function buildCastleTorchHaloProto(): {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
  texture: THREE.CanvasTexture;
} {
  if (!_cachedTorchHaloTex) {
    if (typeof document === 'undefined') {
      _cachedTorchHaloTex = new THREE.CanvasTexture({ width: 1, height: 1 } as unknown as HTMLCanvasElement);
    } else {
      const sz = 128;
      const cv = document.createElement('canvas');
      cv.width = sz;
      cv.height = sz;
      const ctx = cv.getContext('2d')!;
      const g = ctx.createRadialGradient(sz * 0.5, sz * 0.5, 2, sz * 0.5, sz * 0.5, sz * 0.5);
      g.addColorStop(0.0, 'rgba(255, 240, 178, 0.94)');
      g.addColorStop(0.18, 'rgba(255, 188, 86, 0.68)');
      g.addColorStop(0.48, 'rgba(246, 114, 34, 0.30)');
      g.addColorStop(0.78, 'rgba(204, 58, 18, 0.09)');
      g.addColorStop(1.0, 'rgba(170, 34, 10, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, sz, sz);
      const tex = new THREE.CanvasTexture(cv);
      tex.needsUpdate = true;
      _cachedTorchHaloTex = tex;
    }
  }
  const geometry = new THREE.PlaneGeometry(1.9, 1.9);
  const material = new THREE.MeshBasicMaterial({
    map: _cachedTorchHaloTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  return { geometry, material, texture: _cachedTorchHaloTex };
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
  const linkCount = 15;
  for (let i = 0; i < linkCount; i++) {
    const t = i / (linkCount - 1);
    const pos = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const link = new THREE.TorusGeometry(0.145, 0.038, 5, 8);
    link.scale(1.55, 0.88, 1.0);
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
    rimColor: '#B8D0FF',
    bottomBounceColor: '#FF7D24',
    bottomBounceStrength: 0.34,
    envFill: 0.44,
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

  // Carved stone battlement parapet + crenellations framing the gatehouse crown
  const lintel = new THREE.BoxGeometry(3.26, 0.24, 0.96);
  lintel.translate(0, 3.24, 0);
  parts.push(paintVertexGradient(lintel, 0x586486, 0xa8b4ce));
  lintel.dispose();
  for (const mx of [-1.32, -0.66, 0.0, 0.66, 1.32]) {
    const merlon = new THREE.BoxGeometry(0.42, 0.28, 0.92);
    merlon.translate(mx, 3.48, 0);
    parts.push(paintVertexGradient(merlon, 0x687496, 0xc4cee4));
    merlon.dispose();
  }

  // Faceted glowing crimson-ruby keystone crest & iron bezel above portcullis
  const bezel = new THREE.BoxGeometry(0.40, 0.44, 0.14);
  bezel.translate(0, 3.04, 0.48);
  parts.push(paintSolidColor(bezel, 0x2c3348));
  bezel.dispose();
  const ruby = new THREE.OctahedronGeometry(0.16, 0);
  ruby.scale(0.84, 1.24, 0.55);
  ruby.translate(0, 3.04, 0.54);
  parts.push(paintSolidColor(ruby, 0xff3b52, true));
  ruby.dispose();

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
 * 6. Beveled silver-slate Gothic parapet slab with stepped stone corbel brackets & riveted iron straps.
 */
export function buildCastleOnewaySlabGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const topY = h3 * 0.5;
  const slab = new THREE.BoxGeometry(w3, 0.16, 1.26);
  slab.translate(0, topY - 0.08, 0);
  parts.push(paintVertexGradient(slab, 0x4e5c82, 0x98aad4));
  slab.dispose();

  // Molded cornice underside lip + subtle cool indigo-silver rim
  const trim = new THREE.BoxGeometry(w3 + 0.06, 0.075, 1.32);
  trim.translate(0, topY - 0.19, 0);
  parts.push(paintVertexGradient(trim, 0x28324c, 0x46547a));
  trim.dispose();

  // Forged-iron end straps with crisp bronze-gold rivet studs
  for (const sx of [-w3 * 0.5 + 0.06, w3 * 0.5 - 0.06]) {
    const cap = new THREE.BoxGeometry(0.14, 0.22, 1.36);
    cap.translate(sx, topY - 0.13, 0);
    parts.push(paintSolidColor(cap, 0x2e3750));
    cap.dispose();

    const rivet = new THREE.SphereGeometry(0.040, 6, 5);
    rivet.translate(sx, topY - 0.12, 0.69);
    parts.push(paintSolidColor(rivet, 0xf6c254));
    rivet.dispose();
  }

  // Carved stepped Gothic stone corbel console brackets tucked neatly underneath
  const corbelCount = Math.max(2, Math.round(w3 * 0.95));
  for (let i = 0; i < corbelCount; i++) {
    const u = corbelCount === 1 ? 0 : i / (corbelCount - 1) - 0.5;
    const cx = u * Math.max(0.24, w3 - 0.64);
    const stepA = new THREE.BoxGeometry(0.32, 0.14, 1.06);
    stepA.translate(cx, topY - 0.28, 0);
    parts.push(paintVertexGradient(stepA, 0x3c4868, 0x6c7ea8));
    stepA.dispose();

    const stepB = new THREE.BoxGeometry(0.20, 0.12, 0.78);
    stepB.translate(cx, topY - 0.39, 0);
    parts.push(paintVertexGradient(stepB, 0x2a334e, 0x4e5e84));
    stepB.dispose();
  }

  return mergeSafe(parts);
}

/**
 * 6b. Forged Steel-Slate Gothic Axe Arch (replaces wooden axe_gantry in World 5).
 * Origin matches buildVolcanicAxeArchProto(): local (0,0,0) at pivot height (world z=-0.44),
 * piers descend to y=-2.65 at x=+-1.02, forged steel axle projects along +Z centered at (0,0,0.30).
 */
export function buildCastleAxeArchProto(textures: ObsidianTextureSet): ObsidianProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const pierX = 1.02;

  for (const side of [-1, 1]) {
    const px = side * pierX;
    // Stepped cool-slate ashlar plinth footing resting cleanly down at y=-2.65
    const footBase = new THREE.BoxGeometry(0.56, 0.20, 0.52);
    footBase.translate(px, -2.55, 0);
    parts.push(paintVertexGradient(footBase, 0x445070, 0x7686ab));
    footBase.dispose();

    const footCap = new THREE.BoxGeometry(0.46, 0.18, 0.44);
    footCap.translate(px, -2.36, 0);
    parts.push(paintVertexGradient(footCap, 0x4c587a, 0x8496bc));
    footCap.dispose();

    // Slightly battered forged-slate pier descending from arch spring (y=-0.40) to footing (y=-2.27)
    const pier = new THREE.BoxGeometry(0.36, 1.92, 0.38);
    pier.rotateZ(side * 0.04);
    pier.translate(px * 0.985, -1.34, 0);
    parts.push(paintVertexGradient(pier, 0x404c6c, 0x7888b0));
    pier.dispose();

    // Three forged-iron collar bands + silver rivet studs along pier
    for (const bandY of [-2.0, -1.28, -0.58]) {
      const bx = px * (bandY > -0.9 ? 0.97 : 0.99);
      const band = new THREE.BoxGeometry(0.42, 0.10, 0.44);
      band.translate(bx, bandY, 0);
      parts.push(paintVertexGradient(band, 0x2e364c, 0x566280));
      band.dispose();

      for (const rx of [-0.12, 0.12]) {
        const rivet = new THREE.SphereGeometry(0.036, 7, 6);
        rivet.translate(bx + rx, bandY, 0.225);
        parts.push(paintSolidColor(rivet, 0xa8b4cc));
        rivet.dispose();
      }
    }

    // Subtle crimson-iron shield inlays on pier front faces
    for (const inlayY of [-1.64, -0.92]) {
      const ix = px * (inlayY > -1.0 ? 0.975 : 0.985);
      const collar = new THREE.BoxGeometry(0.22, 0.14, 0.05);
      collar.translate(ix, inlayY, 0.185);
      parts.push(paintSolidColor(collar, 0x2b3248));
      collar.dispose();

      const shield = new THREE.BoxGeometry(0.14, 0.08, 0.06);
      shield.translate(ix, inlayY, 0.206);
      parts.push(paintSolidColor(shield, 0xb82d34));
      shield.dispose();
    }
  }

  // Smooth beveled pointed Gothic steel-slate arch crowning around y=+0.44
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
  parts.push(paintVertexGradient(archGeo, 0x465476, 0x8698be));
  archGeo.dispose();

  // Heavy forged-iron keystone housing + crimson-iron top trim plate
  const housing = new THREE.BoxGeometry(0.44, 0.44, 0.56);
  housing.translate(0, 0.04, 0.02);
  parts.push(paintVertexGradient(housing, 0x323b54, 0x627092));
  housing.dispose();

  const housingTrim = new THREE.BoxGeometry(0.50, 0.10, 0.58);
  housingTrim.translate(0, 0.26, 0.02);
  parts.push(paintSolidColor(housingTrim, 0xc83438));
  housingTrim.dispose();

  // Cylindrical forged-steel axle projecting forward to AXE_Z (centered at z=0.30, length 0.64)
  const axle = new THREE.CylinderGeometry(0.09, 0.12, 0.64, 12);
  axle.rotateX(Math.PI * 0.5);
  axle.translate(0, 0, 0.30);
  parts.push(paintVertexGradient(axle, 0x38425c, 0x7484a6));
  axle.dispose();

  // Crimson pivot collar ring & steel hub cap wrapping axle tip
  const crimsonRing = new THREE.TorusGeometry(0.115, 0.026, 8, 16);
  crimsonRing.translate(0, 0, 0.56);
  parts.push(paintSolidColor(crimsonRing, 0xd43b40));
  crimsonRing.dispose();

  const hubCap = new THREE.CylinderGeometry(0.068, 0.082, 0.07, 10);
  hubCap.rotateX(Math.PI * 0.5);
  hubCap.translate(0, 0, 0.61);
  parts.push(paintSolidColor(hubCap, 0x9aa8c4));
  hubCap.dispose();

  const geometry = mergeSafe(parts);
  const material = makeCastleClayMat({
    map: textures.castleCapAlbedo || null,
    normalMap: textures.castleCapNormal || null,
    normalScale: 0.44,
    shadowTint: '#222a44',
    rimColor: '#b8d0f8',
    bottomBounceColor: '#FF8628',
    bottomBounceStrength: 0.28,
    envFill: 0.60,
  });
  return { geometry, material };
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
  let lastBx = -4.0;
  for (let bx = -4.0; bx <= worldW3d + 10.0; bx += bayW) {
    lastBx = bx;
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
  batcher.add(
    'castle_colonnade_end_pier',
    composeMatrix(lastBx + 4.0, -0.35, -5.85, 0, 0, 0, 1.0, 1.0, 1.0),
    { castShadow: false, receiveShadow: false },
  );
  pierXs.push(lastBx + 4.0);
  return { pierXs };
}
