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
import {
  createBiomeClayMaterial,
  hashU,
  mergeSafe as mergeSafeBase,
  paintSolidColor as paintSolidColorBase,
  paintVertexGradient as paintVertexGradientBase,
  scaleExtrudeUVs,
} from './clayKitUtils';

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

function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  flatNormals = false,
): THREE.BufferGeometry {
  return paintVertexGradientBase(src, cBottom, cTop, {
    flatNormals,
    gamma: 0.78,
    aoMin: 0.84,
    aoSpan: 0.20,
    uvScale: 0.36,
  });
}

function paintSolidColor(src: THREE.BufferGeometry, hex: number, flatNormals = false): THREE.BufferGeometry {
  return paintSolidColorBase(src, hex, flatNormals, 0.44);
}

function mergeSafe(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeSafeBase(parts, 'frostbiteGlacier');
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
    clearcoat?: number;
    refraction?: number;
    refractionTint?: string;
  } = {},
): THREE.ShaderMaterial {
  return createBiomeClayMaterial({
    mode: 'mountain',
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
    clearcoat: opts.clearcoat,
    refraction: opts.refraction,
    refractionTint: opts.refractionTint,
  });
}

/**
 * 1. Sculpted curved Matterhorn-style alpine glacial horn massif with cobalt cirques & crest snow plumes.
 */
export function buildGlacierPeakProto(_textures: GlacierTextureSet): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const makePeak = (
    cx: number,
    cz: number,
    rx: number,
    rz: number,
    h: number,
    seed: number,
    bendX: number,
  ) => {
    const cone = new THREE.ConeGeometry(1.0, h, 18, 12);
    const pos = cone.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const cCirque = new THREE.Color(0x132b58);
    const cSlate = new THREE.Color(0x2d5894);
    const cIce = new THREE.Color(0x5ec6f0);
    const cSnow = new THREE.Color(0xf6fcff);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i) + h * 0.5;
      const lz = pos.getZ(i);
      const t = Math.max(0, Math.min(1, ly / h));
      const ang = Math.atan2(lz, lx);
      // Asymmetrical stepped Matterhorn buttress ridges & glacial ledges (breaks regular cone silhouettes!)
      const rib =
        1.0 +
        0.24 * Math.cos(ang * 3.0 + seed) +
        0.16 * Math.sin(ang * 5.0 - t * 3.1 + seed * 1.6) +
        0.08 * Math.cos(ang * 7.0 + t * 4.8);
      const stepLedge = 1.0 + 0.08 * Math.sin(t * 14.0 + seed) * (1.0 - t * 0.65);
      const concaveFlare = (Math.pow(1.0 - t, 1.52) * 0.62 + 0.66) * stepLedge;
      const hornSweepX = bendX * Math.pow(t, 1.75) + 0.14 * Math.sin(t * 5.2 + seed) * t;
      const hornSweepZ = -0.34 * Math.pow(t, 1.55) * Math.sin(seed);
      const wx = cx + lx * rx * rib * concaveFlare + hornSweepX;
      const wz = cz + lz * rz * rib * concaveFlare + hornSweepZ;
      const wy = ly;
      pos.setXYZ(i, wx, wy, wz);

      // Rich deep sapphire-cobalt cirques (lower 65-70%) crowned by crisp snow ridges & turquoise ice chutes
      const sunFace = Math.cos(ang - 0.52) * 0.5 + 0.5;
      const couloir = Math.max(0, Math.cos(ang * 3.0 + seed + t * 0.85));
      const snowLine = 0.74 - 0.14 * couloir - 0.06 * sunFace;
      if (t > snowLine + 0.10) {
        tmp.copy(cSnow).lerp(cIce, (1.0 - sunFace) * 0.22);
      } else if (t > snowLine - 0.05) {
        const k = (t - (snowLine - 0.05)) / 0.15;
        tmp.copy(cSlate).lerp(cSnow, Math.max(0, Math.min(1, k)));
      } else {
        tmp.copy(cCirque).lerp(cSlate, Math.max(0, Math.min(1, t * 0.68 + sunFace * 0.42)));
        if (couloir > 0.62 && t > 0.24) {
          tmp.lerp(cIce, 0.52);
        }
      }
      cols[i * 3] = tmp.r;
      cols[i * 3 + 1] = tmp.g;
      cols[i * 3 + 2] = tmp.b;
    }
    cone.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    cone.computeVertexNormals();
    const nonIdx = cone.toNonIndexed();
    cone.dispose();
    parts.push(nonIdx);
  };

  makePeak(0.0, 0.0, 3.6, 2.4, 5.9, 0.4, 0.58);
  makePeak(-3.2, -0.5, 3.0, 2.2, 4.5, 1.9, -0.46);
  makePeak(3.4, -0.3, 2.8, 2.0, 3.9, 3.1, 0.42);
  makePeak(-1.3, 0.8, 1.8, 1.3, 2.6, 4.7, 0.26);

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      normalMap: null,
      normalScale: 0,
      wrap: 0.48,
      shadowTint: '#1A3668',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#74D2FA',
      bottomBounceStrength: 0.22,
      envFill: 0.34,
    }),
  };
}

/**
 * 2. Lush 4-tier scalloped alpine spruce pine with draped pillowy snowdrift blankets & gnarled flared trunk.
 */
export function buildFrostedPineProto(_textures: GlacierTextureSet): GlacierProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Flared gnarled warm cinnamon-bark trunk with sculpted root toes
  const trunk = new THREE.CylinderGeometry(0.11, 0.21, 0.92, 10, 4);
  const tp = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i) + 0.46;
    const t = Math.max(0, Math.min(1, y / 0.92));
    const flare = 1.0 + 0.52 * Math.pow(1.0 - t, 2.1);
    tp.setXYZ(i, tp.getX(i) * flare + Math.sin(t * 2.4) * 0.03, y, tp.getZ(i) * flare);
  }
  parts.push(paintVertexGradient(trunk, 0x4b2e20, 0x86563b));
  trunk.dispose();

  for (let ri = 0; ri < 3; ri++) {
    const a = (ri / 3) * Math.PI * 2 + 0.3;
    const root = new THREE.SphereGeometry(0.12, 7, 5);
    root.scale(1.5, 0.55, 0.85);
    root.rotateY(-a);
    root.translate(Math.cos(a) * 0.19, 0.04, Math.sin(a) * 0.19);
    parts.push(paintVertexGradient(root, 0x41281c, 0x764c34));
    root.dispose();
  }

  const tiers: Array<[number, number, number, number]> = [
    [0.98, 0.72, 0.86, 8],
    [0.82, 1.18, 0.82, 7],
    [0.64, 1.62, 0.76, 6],
    [0.44, 2.02, 0.68, 5],
  ];
  for (let i = 0; i < tiers.length; i++) {
    const [rad, yBase, height, lobeN] = tiers[i];
    // Rounded scalloped evergreen bough skirt (drooping petal lobes instead of sharp flat cone!)
    const bough = new THREE.ConeGeometry(rad, height, 12, 2);
    const bp = bough.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < bp.count; v++) {
      const lx = bp.getX(v);
      const ly = bp.getY(v);
      const lz = bp.getZ(v);
      const t = Math.max(0, Math.min(1, (ly + height * 0.5) / height));
      const ang = Math.atan2(lz, lx);
      const scallop = 1.0 + 0.18 * Math.sin(ang * lobeN + i * 1.15) * (1.0 - t * 0.75);
      const droop = (1.0 - t) * (1.0 - t) * -0.10 * (0.5 + 0.5 * Math.sin(ang * lobeN + i * 1.15));
      const bell = 1.0 + 0.14 * Math.sin((1.0 - t) * Math.PI);
      bp.setXYZ(v, lx * scallop * bell, ly + yBase + height * 0.36 + droop, lz * scallop * bell);
    }
    parts.push(paintVertexGradient(bough, 0x1e4d45, 0x4b8b7c));
    bough.dispose();

    // Draped pillowy sculpted clay snowdrift blanket crowning each bough tier
    const blanket = new THREE.SphereGeometry(rad * 0.58, 9, 5);
    blanket.scale(1.04, 0.42, 1.04);
    blanket.translate(0, yBase + height * 0.52, 0);
    parts.push(paintVertexGradient(blanket, 0xcce8fa, 0xffffff));
    blanket.dispose();

    for (let p = 0; p < lobeN; p++) {
      const a = (p / lobeN) * Math.PI * 2 + i * 0.52;
      const pr = rad * 0.62;
      const puff = new THREE.SphereGeometry(rad * 0.28, 7, 5);
      puff.scale(1.18, 0.56, 1.12);
      puff.rotateZ(Math.sin(a) * -0.34);
      puff.rotateX(Math.cos(a) * 0.34);
      puff.translate(Math.cos(a) * pr, yBase + height * 0.22 + (p % 2) * 0.03, Math.sin(a) * pr);
      parts.push(paintVertexGradient(puff, 0xc8e4f8, 0xffffff));
      puff.dispose();
    }
  }

  // Cute sculpted pillowy snow-tuft dome & tiny faceted ice-crystal apex finial (no pointy dunce cap!)
  const crownDome = new THREE.SphereGeometry(0.24, 8, 6);
  crownDome.scale(1.06, 0.88, 1.06);
  crownDome.translate(0, 2.52, 0);
  parts.push(paintVertexGradient(crownDome, 0xc8e4f8, 0xffffff));
  crownDome.dispose();

  for (let pi = 0; pi < 3; pi++) {
    const pa = (pi / 3) * Math.PI * 2 + 0.4;
    const lobe = new THREE.SphereGeometry(0.145, 6, 4);
    lobe.scale(1.18, 0.62, 1.08);
    lobe.translate(Math.cos(pa) * 0.16, 2.40, Math.sin(pa) * 0.16);
    parts.push(paintVertexGradient(lobe, 0xbfe0f6, 0xffffff));
    lobe.dispose();
  }

  const apexCrystal = new THREE.OctahedronGeometry(0.085, 0);
  apexCrystal.scale(0.86, 1.38, 0.86);
  apexCrystal.translate(0, 2.74, 0);
  parts.push(paintVertexGradient(apexCrystal, 0x9ce8ff, 0xffffff, true));
  apexCrystal.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeGlacierClayMat({
      normalMap: null,
      normalScale: 0,
      wrap: 0.62,
      shadowTint: '#486E92',
      rimColor: '#FFFFFF',
      bottomBounceColor: '#7CE8FF',
      bottomBounceStrength: 0.22,
      envFill: 0.52,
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
      bottomBounceStrength: 0.36,
      envFill: 0.68,
      clearcoat: 0.94,
      refraction: 0.96,
      refractionTint: '#5CE8FF',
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
      bottomBounceStrength: 0.32,
      envFill: 0.66,
      clearcoat: 0.92,
      refraction: 0.92,
      refractionTint: '#6CEEFF',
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
      bottomBounceStrength: 0.30,
      envFill: 0.60,
      clearcoat: 0.88,
      refraction: 0.80,
      refractionTint: '#5CE8FF',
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

    const shaft = new THREE.BoxGeometry(0.48, 1.34, 0.56);
    shaft.translate(px, 1.17, 0);
    parts.push(paintVertexGradient(shaft, 0x6684a4, 0xc2dcef));
    shaft.dispose();

    const cap = new THREE.BoxGeometry(0.68, 0.22, 0.72);
    cap.translate(px, 1.90, 0);
    parts.push(paintVertexGradient(cap, 0x7292b2, 0xd8ecfa));
    cap.dispose();

    // Glowing cyan rune inlay bars along front face
    for (let r = 0; r < 2; r++) {
      const rune = new THREE.BoxGeometry(0.16, 0.22, 0.06);
      rune.translate(px, 0.84 + r * 0.52, 0.29);
      parts.push(paintSolidColor(rune, 0x78eaff, true));
      rune.dispose();
    }

    // Little hanging icicles under pier capitals
    const ic = new THREE.ConeGeometry(0.055, 0.28, 6);
    ic.rotateX(Math.PI);
    ic.translate(px + side * 0.26, 1.66, 0.24);
    parts.push(paintVertexGradient(ic, 0x6ed4f6, 0xeefbff, true));
    ic.dispose();
  }

  // Smooth beveled semicircular frosty stone arch + carved keystone boss (framed cleanly below HUD!)
  const archShape = new THREE.Shape();
  archShape.moveTo(-1.30, 1.88);
  archShape.absarc(0, 1.88, 1.30, Math.PI, 0, true);
  archShape.lineTo(0.86, 1.88);
  archShape.absarc(0, 1.88, 0.86, 0, Math.PI, false);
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

  const keystone = new THREE.BoxGeometry(0.46, 0.48, 0.72);
  keystone.translate(0, 2.94, 0);
  parts.push(paintVertexGradient(keystone, 0x7898b8, 0xe8f6ff));
  keystone.dispose();

  const keyGem = new THREE.OctahedronGeometry(0.135, 0);
  keyGem.scale(0.85, 1.25, 0.55);
  keyGem.translate(0, 2.94, 0.36);
  parts.push(paintSolidColor(keyGem, 0x7ceeff, true));
  keyGem.dispose();

  // Snug pillowy snowdrift cushion crowning the keystone + shoulders (zero gap!)
  const snowCrown = new THREE.SphereGeometry(0.42, 10, 7);
  snowCrown.scale(1.42, 0.44, 0.88);
  snowCrown.translate(0, 3.10, 0);
  parts.push(paintVertexGradient(snowCrown, 0xd4ecfc, 0xffffff));
  snowCrown.dispose();
  for (const s of [-1, 1]) {
    const sh = new THREE.SphereGeometry(0.28, 9, 6);
    sh.scale(1.28, 0.42, 0.84);
    sh.rotateZ(s * -0.42);
    sh.translate(s * 0.66, 2.94, 0.02);
    parts.push(paintVertexGradient(sh, 0xcce8fa, 0xffffff));
    sh.dispose();
  }

  // Intrados icicles beneath the inner arch curve
  for (const ang of [Math.PI * 0.30, Math.PI * 0.50, Math.PI * 0.70]) {
    const ic = new THREE.ConeGeometry(0.048, 0.24, 6);
    ic.rotateX(Math.PI);
    ic.translate(Math.cos(ang) * 0.84, 1.88 + Math.sin(ang) * 0.84 - 0.12, 0.18);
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

  // Continuous rounded pillowy snowdrift blanket enveloping the platform top (zero cylinder seam!)
  const puffCount = Math.max(6, Math.round(w3 * 2.8));
  for (let i = 0; i < puffCount; i++) {
    const u = puffCount === 1 ? 0 : i / (puffCount - 1) - 0.5;
    const px = u * Math.max(0.2, w3 - 0.30);
    const lip = new THREE.SphereGeometry(0.30 + 0.035 * Math.sin(i * 1.9 + 0.4), 10, 8);
    lip.scale(1.22, 0.48, 1.88);
    lip.translate(px, topY - 0.13 + (i % 2 === 0 ? 0.008 : -0.008), (i % 2 === 0 ? 1 : -1) * 0.05);
    parts.push(paintVertexGradient(lip, 0xcbe8fa, 0xffffff));
    lip.dispose();
  }
  const frontOverhangCount = Math.max(4, Math.round(w3 * 2.2));
  for (let i = 0; i < frontOverhangCount; i++) {
    const u = frontOverhangCount === 1 ? 0 : i / (frontOverhangCount - 1) - 0.5;
    const px = u * Math.max(0.2, w3 - 0.26);
    const drape = new THREE.SphereGeometry(0.21 + 0.03 * (i % 2), 9, 7);
    drape.scale(1.26, 0.58, 0.92);
    drape.translate(px, topY - 0.19, 0.44 + (i % 2) * 0.04);
    parts.push(paintVertexGradient(drape, 0xbde0f6, 0xfafdff));
    drape.dispose();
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

let _cachedAuroraTex: THREE.DataTexture | null = null;

export function disposeFrostbiteGlacierCaches(): void {
  _cachedAuroraTex?.dispose();
  _cachedAuroraTex = null;
}

function getAuroraTexture(): THREE.DataTexture {
  if (_cachedAuroraTex) return _cachedAuroraTex;
  const w = 256;
  const h = 96;
  const data = new Uint8Array(w * h * 4);
  const stops: Array<[number, number, number, number, number]> = [
    [0.0, 38, 224, 192, 0.0],
    [0.22, 38, 224, 192, 0.88],
    [0.52, 74, 188, 255, 0.72],
    [0.80, 148, 108, 255, 0.52],
    [1.0, 148, 108, 255, 0.0],
  ];
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const waveA = Math.sin(u * Math.PI * 4.0) * 0.5 + 0.5;
    const waveB = Math.cos(u * Math.PI * 6.0 + 1.1) * 0.5 + 0.5;
    const edgeFade = Math.sin(u * Math.PI);
    const intensity = Math.pow(edgeFade, 0.65) * (0.35 + 0.65 * Math.pow(waveA * 0.65 + waveB * 0.35, 1.15));
    const topOff = Math.sin(u * Math.PI * 3.0 + 0.6) * (16 / 160);
    for (let y = 0; y < h; y++) {
      const vRaw = y / (h - 1);
      const v = Math.max(0, Math.min(1, vRaw + topOff));
      let s0 = stops[0];
      let s1 = stops[stops.length - 1];
      for (let s = 0; s < stops.length - 1; s++) {
        if (v >= stops[s][0] && v <= stops[s + 1][0]) {
          s0 = stops[s];
          s1 = stops[s + 1];
          break;
        }
      }
      const f = s1[0] > s0[0] ? (v - s0[0]) / (s1[0] - s0[0]) : 0;
      const idx = (y * w + x) * 4;
      data[idx] = Math.round(s0[1] + (s1[1] - s0[1]) * f);
      data[idx + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * f);
      data[idx + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * f);
      const edgeBot = Math.min(1, vRaw / 0.10);
      const edgeTop = Math.min(1, (1 - vRaw) / 0.10);
      const edgeFade = edgeBot * edgeBot * (3 - 2 * edgeBot) * (edgeTop * edgeTop * (3 - 2 * edgeTop));
      const a = (s0[4] + (s1[4] - s0[4]) * f) * intensity * edgeFade;
      data[idx + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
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
  texture: THREE.DataTexture;
} {
  const tex = getAuroraTexture().clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const width = Math.max(84, worldW3d + 72);
  tex.repeat.set(Math.max(1.5, width / 26.0), 1);
  const geo = new THREE.PlaneGeometry(width, 5.0, 48, 1);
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
    opacity: 0.50,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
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
