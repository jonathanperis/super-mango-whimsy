/**
 * Procedural Sculpted-Clay Biome Kit: World 4 — Cloudspire Skyway
 *
 * Zero extra WebGLPrograms: all geometry binds existing `backdrop-clay-v1` /
 * `clay-diorama-v1` / built-in `MeshBasicMaterial` with baked vertex AO +
 * seamless 512x512 WebP PBR textures (`cloud_turf_*`, `limestone_cliff_*`).
 */
import * as THREE from 'three';
import { createBackdropClayMaterial } from '../dioramaScene';
import {
  createBiomeClayMaterial,
  hashU,
  mergeSafe as mergeSafeBase,
  paintSolidColor as paintSolidColorBase,
  paintVertexGradient as paintVertexGradientBase,
} from './clayKitUtils';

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

function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  flatNormals = false,
): THREE.BufferGeometry {
  return paintVertexGradientBase(src, cBottom, cTop, {
    flatNormals,
    gamma: 0.72,
    aoMin: 0.84,
    aoSpan: 0.20,
    uvScale: 0.45,
  });
}

function paintSolidColor(src: THREE.BufferGeometry, hex: number, flatNormals = false): THREE.BufferGeometry {
  return paintSolidColorBase(src, hex, flatNormals, 0.45);
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeSafeBase(parts, 'cloudspireSkyway');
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
  return createBiomeClayMaterial({
    mode: 'mountain',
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
    normalMap: null,
    normalScale: 0,
    wrap: 0.78,
    shadowTint: '#94C4EA',
    rimColor: '#FFFDF6',
    bottomBounceColor: '#9CD2F6',
    envFill: 0.52,
  });
  return { geometry, material };
}

/**
 * 2. Miniature storybook sky-kingdom floating island: layered limestone & terracotta rock crags,
 *    multi-puff emerald canopy, tiny ivory temple columns, silver sky-waterfall & cloud cradles!
 */
export function buildSkyIsleBgProto(_textures: CloudspireTextureSet): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Main sculpted rock massif + 2 flanking rocky spurs (warm terracotta strata + cool limestone!)
  const rockSpecs: Array<[number, number, number, number, number, number, number, number]> = [
    [0.0, -0.82, 0.0, 1.56, 0.34, 1.72, 0x5c6880, 0xc8c0b4],
    [-1.08, -0.58, 0.14, 0.82, 0.22, 1.18, 0x725d5e, 0xd4a88a],
    [1.06, -0.62, -0.10, 0.78, 0.20, 1.24, 0x56647c, 0xc4ccd6],
  ];
  for (let ri = 0; ri < rockSpecs.length; ri++) {
    const [rx0, ry0, rz0, topR, botR, h, cBot, cTop] = rockSpecs[ri];
    const rock = new THREE.CylinderGeometry(topR, botR, h, 9, 4);
    const rp = rock.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) {
      const x = rp.getX(i);
      const y = rp.getY(i);
      const z = rp.getZ(i);
      const n = 1 + 0.15 * Math.sin(x * 3.4 + y * 2.2 + ri) * Math.cos(z * 3.1 - y * 1.9);
      rp.setXYZ(i, rx0 + x * n, ry0 + y, rz0 + z * n);
    }
    parts.push(paintVertexGradient(rock, cBot, cTop, true));
    rock.dispose();
  }

  // Soft white cloud-puff cradles tucked beneath the floating crags
  for (const [cx, cy, cz, sx, sy, sz] of [
    [-0.95, -1.04, 0.36, 0.72, 0.34, 0.56],
    [0.86, -1.16, 0.28, 0.68, 0.32, 0.52],
    [0.02, -1.56, 0.12, 0.84, 0.38, 0.58],
  ] as const) {
    const puff = new THREE.SphereGeometry(1.0, 9, 7);
    puff.scale(sx, sy, sz);
    puff.translate(cx, cy, cz);
    parts.push(paintVertexGradient(puff, 0xb6d8f2, 0xfffef8));
    puff.dispose();
  }

  // Scalloped lush emerald-lime grass meadow cap
  const cap = new THREE.CylinderGeometry(1.74, 1.62, 0.34, 16, 1);
  cap.scale(1.16, 1.0, 0.94);
  cap.translate(0, 0.12, 0);
  parts.push(paintVertexGradient(cap, 0x44a636, 0xa8f26a));
  cap.dispose();

  // Miniature silver-cyan sky-waterfall spilling gracefully off front-left lip
  const wf = new THREE.BoxGeometry(0.32, 1.68, 0.08);
  wf.translate(-0.52, -0.78, 1.38);
  parts.push(paintVertexGradient(wf, 0x62d2f8, 0xe8fbff));
  wf.dispose();
  const foam = new THREE.SphereGeometry(0.24, 8, 6);
  foam.scale(1.35, 0.55, 0.88);
  foam.translate(-0.52, -0.02, 1.40);
  parts.push(paintVertexGradient(foam, 0xc8e8fb, 0xffffff));
  foam.dispose();

  // Miniature ivory marble temple ruin (twin columns + golden-trimmed pediment!)
  for (const tx of [-0.94, -0.34]) {
    const col = new THREE.CylinderGeometry(0.08, 0.095, 0.78, 8);
    col.translate(tx, 0.66, -0.14);
    parts.push(paintVertexGradient(col, 0xd4cec2, 0xfffcf2));
    col.dispose();
  }
  const beam = new THREE.BoxGeometry(0.84, 0.10, 0.24);
  beam.translate(-0.64, 1.08, -0.14);
  parts.push(paintVertexGradient(beam, 0xe2cc98, 0xfff6d2));
  beam.dispose();
  const roof = new THREE.ConeGeometry(0.56, 0.30, 4);
  roof.rotateY(Math.PI * 0.25);
  roof.scale(1.18, 1.0, 0.44);
  roof.translate(-0.64, 1.26, -0.14);
  parts.push(paintVertexGradient(roof, 0xd8a846, 0xfff0a2, true));
  roof.dispose();

  // Lush multi-puff storybook tree + accent shrub on right side
  const trunk = new THREE.CylinderGeometry(0.11, 0.18, 0.96, 8);
  trunk.translate(0.62, 0.68, -0.08);
  parts.push(paintVertexGradient(trunk, 0x6a442c, 0x9e6c46));
  trunk.dispose();

  for (const [tx, ty, tz, tr, cBot, cTop] of [
    [0.62, 1.38, -0.08, 0.56, 0x328a2e, 0x8ae456],
    [0.20, 1.18, 0.10, 0.40, 0x2e802b, 0x76d64b],
    [1.00, 1.16, 0.08, 0.38, 0x389432, 0x94ea5e],
    [0.60, 1.68, 0.04, 0.36, 0x4ca634, 0xb8f678],
  ] as const) {
    const f = new THREE.SphereGeometry(tr, 10, 8);
    f.translate(tx, ty, tz);
    parts.push(paintVertexGradient(f, cBot, cTop));
    f.dispose();
  }

  const bush = new THREE.SphereGeometry(0.28, 8, 6);
  bush.scale(1.24, 0.78, 1.0);
  bush.translate(1.28, 0.40, 0.22);
  parts.push(paintVertexGradient(bush, 0x368c2d, 0x8ee45c));
  bush.dispose();

  const geometry = mergeSafe(parts);
  const material = makeSkyClayMat({
    normalMap: null,
    normalScale: 0,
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

  const postGeo = new THREE.CylinderGeometry(0.032, 0.044, 1.18, 8);
  postGeo.translate(0, 0.59, 0);
  const postPainted = paintVertexGradient(postGeo, 0x6b4628, 0xa87648);
  postGeo.dispose();
  const postCollar = new THREE.TorusGeometry(0.046, 0.014, 6, 12);
  postCollar.rotateX(Math.PI * 0.5);
  postCollar.translate(0, 1.06, 0);
  const postBaseCollar = new THREE.CylinderGeometry(0.072, 0.088, 0.08, 10);
  postBaseCollar.translate(0, 0.04, 0);
  // Miniature burnished brass weathervane arrow finial perched atop post
  const vaneStem = new THREE.CylinderGeometry(0.012, 0.014, 0.24, 6);
  vaneStem.translate(0, 1.28, 0);
  const vaneBar = new THREE.CylinderGeometry(0.010, 0.010, 0.34, 6);
  vaneBar.rotateZ(Math.PI * 0.5);
  vaneBar.translate(0, 1.38, 0);
  const vaneTip = new THREE.ConeGeometry(0.038, 0.09, 4);
  vaneTip.rotateZ(-Math.PI * 0.5);
  vaneTip.translate(0.18, 1.38, 0);
  const postMerged = mergeSafe([
    postPainted,
    paintSolidColor(postCollar, 0xe8b848),
    paintSolidColor(postBaseCollar, 0xc89634),
    paintSolidColor(vaneStem, 0xe8bc4e),
    paintSolidColor(vaneBar, 0xf2c858),
    paintSolidColor(vaneTip, 0xffe47c, true),
  ]);
  postCollar.dispose();
  postBaseCollar.dispose();
  vaneStem.dispose();
  vaneBar.dispose();
  vaneTip.dispose();
  const postMesh = new THREE.InstancedMesh(postMerged, mat, 1);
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
  const hubRing = new THREE.TorusGeometry(0.068, 0.015, 7, 14);
  hubRing.translate(0, 0, 0.042);
  bladeParts.push(paintSolidColor(hubRing, 0xc88e28));
  hubRing.dispose();
  const hubGeo = new THREE.SphereGeometry(0.062, 10, 8);
  hubGeo.scale(1, 1, 0.72);
  hubGeo.translate(0, 0, 0.048);
  bladeParts.push(paintSolidColor(hubGeo, 0xffe87a));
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
 * 6. Celestial Cloud & Marble Sky-Gate: fluted alabaster columns, golden laurel capitals,
 *    billowing sunlit cumulus halo & delicate pastel prism rainbow ribbon framing the Goal Star!
 */
export function buildCloudArchProto(textures: CloudspireTextureSet): CloudspireProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  // Stepped ivory-marble plinths + fluted alabaster sky columns + carved golden laurel capitals
  for (const side of [-1, 1]) {
    const cx = side * 1.18;
    const plinthStep = new THREE.BoxGeometry(0.76, 0.14, 0.72);
    plinthStep.translate(cx, 0.07, 0);
    parts.push(paintVertexGradient(plinthStep, 0xc8c2b4, 0xfffdf2));
    plinthStep.dispose();

    const plinthTop = new THREE.BoxGeometry(0.58, 0.14, 0.56);
    plinthTop.translate(cx, 0.21, 0);
    parts.push(paintVertexGradient(plinthTop, 0xd4cebe, 0xfffef6));
    plinthTop.dispose();

    const baseRing = new THREE.TorusGeometry(0.24, 0.058, 8, 18);
    baseRing.rotateX(Math.PI * 0.5);
    baseRing.translate(cx, 0.30, 0);
    parts.push(paintSolidColor(baseRing, 0xf2c852));
    baseRing.dispose();

    // True helical rope-twisted fluted ivory-limestone column with entasis taper
    const colCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx, 0.28, 0),
      new THREE.Vector3(cx, 1.02, 0),
      new THREE.Vector3(cx, 1.76, 0),
    ]);
    const shaft = new THREE.TubeGeometry(colCurve, 22, 0.21, 20, false);
    const sp = shaft.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const lx = sp.getX(i) - cx;
      const ly = sp.getY(i);
      const lz = sp.getZ(i);
      const tH = Math.max(0, Math.min(1, (ly - 0.28) / 1.48));
      const entasis = 1.04 - tH * 0.11 + Math.sin(tH * Math.PI) * 0.04;
      const ang = Math.atan2(lz, lx);
      const spiral = 1 + 0.15 * Math.sin(ang * 4.0 + ly * 11.5 * side);
      sp.setXYZ(i, cx + lx * spiral * entasis, ly, lz * spiral * entasis);
    }
    parts.push(paintVertexGradient(shaft, 0xd2d6e4, 0xfffdf6));
    shaft.dispose();

    // Carved golden laurel capital ring + marble abacus cap
    const neckCollar = new THREE.TorusGeometry(0.215, 0.062, 8, 18);
    neckCollar.rotateX(Math.PI * 0.5);
    neckCollar.translate(cx, 1.72, 0);
    parts.push(paintVertexGradient(neckCollar, 0xd4a238, 0xffe880));
    neckCollar.dispose();

    const abacus = new THREE.BoxGeometry(0.62, 0.12, 0.58);
    abacus.translate(cx, 1.84, 0);
    parts.push(paintVertexGradient(abacus, 0xd8d0be, 0xfffdf0));
    abacus.dispose();
  }

  // Crisp 4-band pastel prism rainbow ribbon arcing cleanly inside the Sky-Gate opening
  const rainbowBands: Array<[number, number, number]> = [
    [0.86, 0.048, 0xff8cb2], // rose
    [0.80, 0.044, 0xffe06e], // sun gold
    [0.74, 0.042, 0x78f0b8], // mint
    [0.68, 0.040, 0x6cd8ff], // sky cyan
  ];
  for (const [rRad, rTube, rHex] of rainbowBands) {
    const rb = new THREE.TorusGeometry(rRad, rTube, 8, 28, Math.PI);
    rb.scale(1.06, 0.94, 0.62);
    rb.translate(0, 1.84, 0.14);
    parts.push(paintSolidColor(rb, rHex));
    rb.dispose();
  }

  // Asymmetric sunlit billowing cumulus cloud halo crowning the marble columns
  const cloudPuffs: Array<[number, number, number, number, number, number]> = [
    [-1.22, 1.98, 0.02, 0.34, 0.28, 0.28],
    [-0.98, 2.40, -0.02, 0.36, 0.31, 0.30],
    [-0.58, 2.74, 0.04, 0.38, 0.32, 0.30],
    [-0.08, 2.94, 0.0, 0.46, 0.38, 0.34],
    [0.44, 2.78, -0.03, 0.40, 0.34, 0.31],
    [0.92, 2.44, 0.03, 0.38, 0.30, 0.30],
    [1.22, 1.98, -0.02, 0.35, 0.28, 0.28],
    [-0.42, 2.98, -0.10, 0.28, 0.24, 0.24],
    [0.32, 3.04, 0.08, 0.26, 0.24, 0.22],
  ];
  for (const [px, py, pz, sx, sy, sz] of cloudPuffs) {
    const puff = new THREE.SphereGeometry(1.0, 10, 8);
    puff.scale(sx, sy, sz);
    puff.translate(px, py, pz);
    parts.push(paintVertexGradient(puff, 0xb8d4f0, 0xfffdf2));
    puff.dispose();
  }

  const geometry = mergeSafe(parts);
  const material = makeSkyClayMat({
    map: textures.cloudTurfAlbedo || null,
    normalMap: textures.cloudTurfNormal || null,
    normalScale: 0.36,
    wrap: 0.66,
    shadowTint: '#84AED8',
    rimColor: '#FFF9DE',
    bottomBounceColor: '#B8DCF8',
    envFill: 0.46,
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
    const g = new THREE.SphereGeometry(rad, 12, 9);
    g.scale(1.24, 0.62, 1.38);
    g.translate(px, topY - 0.17 + (i % 2 === 0 ? 0.015 : -0.012), (i % 2 === 0 ? 1 : -1) * 0.06);
    parts.push(paintVertexGradient(g, 0xc4def8, 0xfffef4));
    g.dispose();
  }
  // Underside sculpted pillow lobes for chunky 2.5D volume (no flat box seams!)
  const underCount = Math.max(2, Math.round(w3 * 1.1));
  for (let i = 0; i < underCount; i++) {
    const u = underCount === 1 ? 0 : i / (underCount - 1) - 0.5;
    const px = u * Math.max(0.2, w3 - 0.68);
    const g = new THREE.SphereGeometry(0.37, 12, 9);
    g.scale(1.36, 0.60, 1.08);
    g.translate(px, topY - 0.32, 0);
    parts.push(paintVertexGradient(g, 0xb4d4f2, 0xfdfcf2));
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
    const puff = new THREE.SphereGeometry(r, 12, 9);
    puff.scale(1.22, 0.62, 1.15);
    puff.translate(px, py, pz);
    parts.push(paintVertexGradient(puff, 0xa8c8ea, 0xfffdf2));
    puff.dispose();
  }
  // Flanking rounded front-edge puffs for lush silhouette
  for (let j = 0; j < Math.max(3, Math.round(w * 1.6)); j++) {
    const u = j / Math.max(1, Math.round(w * 1.6) - 1) - 0.5;
    const px = cx + u * Math.max(0.25, w - 0.30);
    const r = 0.30 + hashU(417, j, 1) * 0.11;
    const lobe = new THREE.SphereGeometry(r, 12, 9);
    lobe.scale(1.18, 0.64, 1.05);
    lobe.translate(px, topY - 0.30, zCenter + 0.34 + (hashU(417, j, 2) - 0.5) * 0.12);
    parts.push(paintVertexGradient(lobe, 0xa8cde8, 0xf2f8fe));
    lobe.dispose();
  }
  const under = new THREE.SphereGeometry(0.46, 12, 9);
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
      const lobe = new THREE.SphereGeometry(rad, 12, 8);
      lobe.scale(1.18, 0.72, 1.06);
      lobe.translate(cx + Math.sin(s * 1.9) * 0.09, py, zCenter);
      parts.push(paintVertexGradient(lobe, 0x9ac4e4, 0xf0f8fe));
      lobe.dispose();
    }
  }
  return mergeSafe(parts);
}

let _cachedWindTex: THREE.CanvasTexture | null = null;

export function disposeCloudspireSkywayCaches(): void {
  _cachedWindTex?.dispose();
  _cachedWindTex = null;
}

function getWindRibbonTexture(): THREE.CanvasTexture {
  if (_cachedWindTex) return _cachedWindTex;
  const w = 256;
  const h = 96;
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

  // Graceful sky-blue rimmed pearlescent S-curve ribbons (high contrast under BOTH daylight cerulean & Whimsy twilight!)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const drawRibbon = (yBase: number, amp: number, phase: number, width: number, alpha: number) => {
    const buildPath = () => {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 3) {
        const t = x / w;
        const arch = -Math.sin(t * Math.PI) * 10;
        const y = yBase + arch + Math.sin(t * Math.PI * 2.0 + phase) * amp;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    };
    const haloGrad = ctx.createLinearGradient(0, 0, w, 0);
    haloGrad.addColorStop(0.0, 'rgba(84,174,244,0)');
    haloGrad.addColorStop(0.18, `rgba(84,174,244,${alpha * 0.62})`);
    haloGrad.addColorStop(0.55, `rgba(128,208,255,${alpha * 0.78})`);
    haloGrad.addColorStop(0.86, `rgba(84,174,244,${alpha * 0.48})`);
    haloGrad.addColorStop(1.0, 'rgba(84,174,244,0)');
    ctx.strokeStyle = haloGrad;
    ctx.lineWidth = width * 2.15;
    buildPath();
    ctx.stroke();

    const coreGrad = ctx.createLinearGradient(0, 0, w, 0);
    coreGrad.addColorStop(0.0, 'rgba(255,255,255,0)');
    coreGrad.addColorStop(0.20, `rgba(245,252,255,${alpha * 0.85})`);
    coreGrad.addColorStop(0.54, `rgba(255,255,255,${Math.min(1, alpha * 1.18)})`);
    coreGrad.addColorStop(0.84, `rgba(235,248,255,${alpha * 0.72})`);
    coreGrad.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.strokeStyle = coreGrad;
    ctx.lineWidth = width;
    buildPath();
    ctx.stroke();
  };

  drawRibbon(26, 7.5, 0.0, 4.2, 0.74);
  drawRibbon(48, 10.5, 0.55, 5.8, 0.86);
  drawRibbon(70, 6.0, 1.15, 3.6, 0.64);

  // Delicate calligraphic wind-swirl curls matching Concept Sheet 3
  const drawCurl = (cx: number, cy: number, r: number, start: number, end: number, alpha: number) => {
    ctx.strokeStyle = `rgba(92,182,248,${alpha * 0.62})`;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();
  };
  drawCurl(192, 26, 8.5, 0.25, Math.PI * 1.72, 0.82);
  drawCurl(92, 68, 6.5, Math.PI * 0.8, Math.PI * 2.35, 0.68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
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
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const isUpward = Math.abs(forceY) > Math.abs(forceX);
  const wPlane = isUpward ? zh3 * 1.24 : zw3 * 1.32;
  const hPlane = isUpward ? Math.max(1.08, zw3 * 1.00) : Math.max(1.12, zh3 * 0.96);
  const geo = new THREE.PlaneGeometry(wPlane, hPlane, 1, 1);
  if (isUpward) {
    geo.rotateZ(forceY < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  } else {
    geo.rotateZ(Math.atan2(-forceY, forceX || 1) * 0.42);
  }
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffffff,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 4;
  return {
    mesh,
    texture: tex,
    scrollX: 0,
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
  // Rich lower cumulus cloud-sea shelf billowing softly across island gaps without covering sun disk
  for (let gx = -8.0, gi = 0; gx <= worldW3d + 10.0; gx += 6.0, gi++) {
    const s = 1.12 + hashU(4297, gi, 1) * 0.36;
    const gy = -2.18 + hashU(4297, gi, 2) * 0.54;
    const gz = -4.2 - hashU(4297, gi, 3) * 2.6;
    batcher.add(
      'sky_cloud_bank',
      composeMatrix(gx, gy, gz, 0, (hashU(4297, gi, 4) - 0.5) * 0.28, 0, s * 1.24, s * 0.90, s * 0.95),
      { castShadow: false, receiveShadow: false },
    );
  }
  // Distant cumulus horizon sea banks kept low so cerulean sky & radiant sun disk breathe cleanly!
  const bankStep = 8.4;
  for (let bx = -10.0, bi = 0; bx <= worldW3d + 12.0; bx += bankStep, bi++) {
    const s = 1.28 + hashU(4301, bi, 1) * 0.45;
    const by = -2.05 + hashU(4301, bi, 2) * 0.58;
    const bz = -7.8 - hashU(4301, bi, 3) * 4.2;
    batcher.add(
      'sky_cloud_bank',
      composeMatrix(bx, by, bz, 0, (hashU(4301, bi, 4) - 0.5) * 0.30, 0, s * 1.36, s * 0.92, s),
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
