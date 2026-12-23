/**
 * Procedural Sculpted-Clay Biome Kit: World 7 — Starlight Whimsy
 *
 * Original grand-finale celestial storybook diorama matching
 * `starlight_whimsy_concept_art_1798031113159.jpg`:
 * - Quilted lavender velvet caps with brushed-gold embossed rim stars
 * - Deep amethyst Voronoi cliffs with liquid-gold kintsugi cracks
 * - Cream-porcelain & indigo crescent-moon observatory spires + spinning brass orrery rings
 * - Swirled pastel cotton-candy dream trees with dangling crystal & star pendants
 * - Gold shepherd's-crook star lanterns, porcelain-gold axe arch, floating crystal-keel platforms
 * - Double-ringed Sun-and-Moon Storybook Goal Portal & vivid rose/cyan/gold aurora curtains
 *
 * Zero extra WebGLPrograms: binds only shared `backdrop-clay-v1` / `MeshBasicMaterial`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial } from '../dioramaScene';

export interface WhimsyTextureSet {
  whimsyCapAlbedo?: THREE.Texture | null;
  whimsyCapNormal?: THREE.Texture | null;
  whimsyCapRough?: THREE.Texture | null;
  whimsyCliffAlbedo?: THREE.Texture | null;
  whimsyCliffNormal?: THREE.Texture | null;
}

export interface WhimsyBatcherLike {
  add: (
    key: string,
    matrix: THREE.Matrix4,
    opts?: { color?: THREE.Color | null; castShadow?: boolean; receiveShadow?: boolean },
  ) => void;
}

export interface WhimsyProtoPair {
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

function scaleExtrudeUVs(geo: THREE.BufferGeometry, scale = 0.36): void {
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
    throw new Error('[starlightWhimsy] mergeGeometries failed');
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

function makeStarShape(outerR: number, innerR: number, points = 5): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const ang = (i * Math.PI) / points + Math.PI * 0.5;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function makeCrescentShape(outerR: number, innerR: number, offset = 0.34): THREE.Shape {
  const shape = new THREE.Shape();
  const segs = 16;
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI * 0.65 + (i / segs) * Math.PI * 1.3;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = -Math.PI * 0.65 + (i / segs) * Math.PI * 1.3;
    const x = Math.cos(a) * innerR + outerR * offset;
    const y = Math.sin(a) * innerR;
    shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function makeWhimsyClayMat(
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
    normalScale: opts.normalScale ?? 0.42,
    wrap: opts.wrap ?? 0.58,
    shadowTint: opts.shadowTint ?? '#342862',
    shadowTintStrength: 0.22,
    rimColor: opts.rimColor ?? '#FFEEC0',
    rimStrength: 0.34,
    bottomBounceColor: opts.bottomBounceColor ?? '#C072FF',
    bottomBounceStrength: opts.bottomBounceStrength ?? 0.22,
    envFill: opts.envFill ?? 0.56,
  });
}

/**
 * 1. Cream-porcelain & lavender-indigo Crescent-Moon Celestial Observatory Spire (~5.8m tall).
 */
export function buildWhimsyCrescentSpireProto(textures: WhimsyTextureSet): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Stepped cylindrical amethyst base
  const base = new THREE.CylinderGeometry(1.16, 1.48, 0.72, 12);
  base.translate(0, 0.36, 0);
  parts.push(paintVertexGradient(base, 0x2e2256, 0x5c4a94));
  base.dispose();

  // Tapered cream-porcelain tower shaft
  const shaft = new THREE.CylinderGeometry(0.68, 1.04, 3.35, 14);
  shaft.translate(0, 2.38, 0);
  parts.push(paintVertexGradient(shaft, 0xd8cef0, 0xfdf8ff));
  shaft.dispose();

  // Brushed-gold waist & crown cornice rings
  for (const [ry, rr, tube] of [
    [0.74, 1.12, 0.08],
    [2.18, 0.90, 0.06],
    [4.02, 0.74, 0.095],
  ] as const) {
    const ring = new THREE.TorusGeometry(rr, tube, 8, 18);
    ring.rotateX(Math.PI * 0.5);
    ring.translate(0, ry, 0);
    parts.push(paintVertexGradient(ring, 0xc89228, 0xffe68a));
    ring.dispose();
  }

  // Warm glowing gold arched lancet windows facing +Z
  for (const wy of [1.55, 2.95]) {
    const wFrame = new THREE.BoxGeometry(0.32, 0.56, 0.14);
    wFrame.translate(0, wy, 0.80 - (wy > 2 ? 0.12 : 0));
    parts.push(paintSolidColor(wFrame, 0xf0be4a));
    wFrame.dispose();

    const wGlow = new THREE.BoxGeometry(0.20, 0.42, 0.16);
    wGlow.translate(0, wy, 0.81 - (wy > 2 ? 0.12 : 0));
    parts.push(paintSolidColor(wGlow, 0xfff0a4, true));
    wGlow.dispose();
  }

  // Lavender-indigo conical observatory roof with slight whimsical curve
  const roof = new THREE.ConeGeometry(0.92, 1.56, 14, 3);
  const rp = roof.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) {
    const y = rp.getY(i);
    const t = Math.max(0, Math.min(1, (y + 0.78) / 1.56));
    const sway = Math.pow(t, 2.0) * 0.14;
    rp.setX(i, rp.getX(i) + sway);
  }
  roof.translate(0, 4.82, 0);
  parts.push(paintVertexGradient(roof, 0x45357c, 0x8e7cd6));
  roof.dispose();

  // Golden finial sphere + extruded Crescent Moon crowning the spire
  const ball = new THREE.SphereGeometry(0.11, 10, 8);
  ball.translate(0.14, 5.62, 0);
  parts.push(paintVertexGradient(ball, 0xc89228, 0xffe88c));
  ball.dispose();

  const crescent = new THREE.ExtrudeGeometry(makeCrescentShape(0.38, 0.29, 0.36), {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.020,
    bevelSegments: 2,
  });
  crescent.center();
  crescent.rotateZ(0.22);
  crescent.translate(0.14, 6.02, 0);
  scaleExtrudeUVs(crescent, 0.6);
  parts.push(paintVertexGradient(crescent, 0xdca030, 0xfff2a8));
  crescent.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: textures.whimsyCliffNormal || null,
      normalScale: 0.26,
      wrap: 0.62,
      shadowTint: '#362868',
      rimColor: '#FFF2C0',
      bottomBounceColor: '#C478FF',
      bottomBounceStrength: 0.24,
      envFill: 0.58,
    }),
  };
}

/**
 * 2. Interlocking brushed-gold rotating brass armillary/orrery ring cluster (origin centered at 0,0,0).
 */
export function buildWhimsyOrreryRingProto(): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const specs: Array<[number, number, number, number, number]> = [
    [1.18, 0.052, 0.32, 0.14, 0xf6c84f],
    [0.92, 0.044, -0.58, 0.72, 0xffe68a],
    [0.66, 0.036, 0.94, -0.35, 0xd8a238],
  ];
  for (const [rad, tube, rx, ry, col] of specs) {
    const torus = new THREE.TorusGeometry(rad, tube, 8, 28);
    torus.rotateX(rx);
    torus.rotateY(ry);
    parts.push(paintVertexGradient(torus, 0xc89028, col));
    torus.dispose();
  }
  // Tiny pearl/star planets mounted on the outer rings
  const beads: Array<[number, number, number, number, number]> = [
    [1.18, 0.0, 0.0, 0.11, 0x7ef2ff],
    [-0.90, 0.24, 0.0, 0.095, 0xff94dc],
    [0.0, 0.66, 0.12, 0.09, 0xfff4b0],
  ];
  for (const [bx, by, bz, br, bcol] of beads) {
    const sph = new THREE.SphereGeometry(br, 9, 7);
    sph.translate(bx, by, bz);
    parts.push(paintSolidColor(sph, bcol));
    sph.dispose();
  }

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      wrap: 0.74,
      shadowTint: '#7A5416',
      rimColor: '#FFF8D0',
      bottomBounceColor: '#FFE07A',
      bottomBounceStrength: 0.30,
      envFill: 0.72,
    }),
  };
}

/**
 * 3. Swirled pastel cotton-candy dream tree with twisted trunk & hanging crystal/star pendants.
 */
export function buildWhimsyDreamTreeProto(textures: WhimsyTextureSet): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Twisted lavender-plum trunk with root toes
  const trunk = new THREE.CylinderGeometry(0.14, 0.24, 1.48, 10, 4);
  const tp = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i) + 0.74;
    const t = Math.max(0, Math.min(1, y / 1.48));
    const flare = 1.0 + 0.45 * Math.pow(1.0 - t, 2.2);
    const twistX = Math.sin(t * Math.PI * 1.4) * 0.09;
    const twistZ = Math.cos(t * Math.PI * 1.1) * 0.05;
    tp.setXYZ(i, tp.getX(i) * flare + twistX, y, tp.getZ(i) * flare + twistZ);
  }
  parts.push(paintVertexGradient(trunk, 0x4b346c, 0x9c7ec4));
  trunk.dispose();

  // Swirled pastel cotton-candy canopy puffs (mint, rose-pink, lavender, buttercream)
  const puffs: Array<[number, number, number, number, number, number]> = [
    [-0.46, 1.72, 0.06, 0.56, 0x5cc9c0, 0xa8f5ea], // mint swirl
    [0.44, 1.66, -0.04, 0.52, 0xd876ae, 0xffc0e4], // rose swirl
    [0.02, 2.18, 0.02, 0.64, 0x8e72d8, 0xe8d8ff],  // lavender crown
    [-0.14, 1.56, 0.24, 0.36, 0xe8b468, 0xfff0b2], // buttercream accent
  ];
  for (const [px, py, pz, pr, cBot, cTop] of puffs) {
    const core = new THREE.SphereGeometry(pr, 12, 9);
    core.scale(1.12, 0.88, 0.94);
    core.translate(px, py, pz);
    parts.push(paintVertexGradient(core, cBot, cTop));
    core.dispose();

    const swirl = new THREE.TorusGeometry(pr * 0.56, pr * 0.16, 8, 18);
    swirl.rotateX(-0.24);
    swirl.rotateY(px * 0.38);
    swirl.translate(px, py - pr * 0.02, pz + pr * 0.50);
    parts.push(paintVertexGradient(swirl, cBot, 0xfff8ff));
    swirl.dispose();

    const innerCurl = new THREE.TorusGeometry(pr * 0.28, pr * 0.11, 7, 14);
    innerCurl.rotateX(-0.24);
    innerCurl.rotateY(px * 0.38);
    innerCurl.translate(px, py + pr * 0.04, pz + pr * 0.62);
    parts.push(paintVertexGradient(innerCurl, cTop, 0xffffff));
    innerCurl.dispose();
  }

  // Hanging gold threads with faceted teardrop crystal & tiny star charms
  const drops: Array<[number, number, number, number]> = [
    [-0.64, 1.24, 0.18, 0x76f4ff],
    [0.58, 1.18, 0.16, 0xff9ae4],
    [0.14, 1.28, 0.32, 0xffe478],
  ];
  for (const [dx, dy, dz, dcol] of drops) {
    const thread = new THREE.CylinderGeometry(0.012, 0.012, 0.38, 5);
    thread.translate(dx, dy + 0.19, dz);
    parts.push(paintSolidColor(thread, 0xf6cc58));
    thread.dispose();

    const gem = new THREE.OctahedronGeometry(0.095, 0);
    gem.scale(0.85, 1.38, 0.85);
    gem.translate(dx, dy - 0.04, dz);
    parts.push(paintSolidColor(gem, dcol, true));
    gem.dispose();
  }

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: textures.whimsyCapNormal || null,
      normalScale: 0.22,
      wrap: 0.66,
      shadowTint: '#483476',
      rimColor: '#FFF4F8',
      bottomBounceColor: '#D696FF',
      bottomBounceStrength: 0.24,
      envFill: 0.62,
    }),
  };
}

/**
 * 4. Brushed-gold shepherd's-crook lantern post holding a glowing warm 5-point star bulb.
 */
export function buildWhimsyStarLanternProto(): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  const plinth = new THREE.CylinderGeometry(0.14, 0.20, 0.16, 8);
  plinth.translate(0, 0.08, 0);
  parts.push(paintVertexGradient(plinth, 0x3b2c68, 0x8a74c4));
  plinth.dispose();

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.14, 0),
    new THREE.Vector3(0, 1.32, 0),
    new THREE.Vector3(0.05, 1.72, 0),
    new THREE.Vector3(0.28, 1.84, 0),
    new THREE.Vector3(0.46, 1.66, 0),
  ]);
  const post = new THREE.TubeGeometry(curve, 16, 0.045, 7, false);
  parts.push(paintVertexGradient(post, 0xb88424, 0xffe482));
  post.dispose();

  const cord = new THREE.CylinderGeometry(0.012, 0.012, 0.22, 5);
  cord.translate(0.46, 1.54, 0);
  parts.push(paintSolidColor(cord, 0xf6ca54));
  cord.dispose();

  const bulb = new THREE.ExtrudeGeometry(makeStarShape(0.20, 0.092, 5), {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.024,
    bevelSegments: 2,
  });
  bulb.translate(0.46, 1.30, -0.035);
  scaleExtrudeUVs(bulb, 0.8);
  parts.push(paintSolidColor(bulb, 0xfff096, true));
  bulb.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      wrap: 0.78,
      shadowTint: '#5A3E18',
      rimColor: '#FFFBE0',
      bottomBounceColor: '#FFE070',
      bottomBounceStrength: 0.34,
      envFill: 0.74,
    }),
  };
}

/**
 * 5. Distant miniature floating amethyst-and-velvet dream sky-island.
 */
export function buildWhimsyFloatingIsleProto(textures: WhimsyTextureSet): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Sculpted organic underbelly cluster (soft rounded amethyst rock massif + crystal keels instead of stark pyramid)
  const belly = new THREE.SphereGeometry(1.18, 10, 7);
  belly.scale(1.28, 0.72, 0.86);
  belly.translate(0, -0.26, 0);
  parts.push(paintVertexGradient(belly, 0x3b2b72, 0x705ab4));
  belly.dispose();

  for (const [kx, ky, kr, kh, rz] of [
    [0.0, -0.82, 0.72, 1.38, 0.0],
    [-0.78, -0.58, 0.48, 0.96, 0.22],
    [0.80, -0.56, 0.44, 0.88, -0.20],
  ] as const) {
    const rock = new THREE.ConeGeometry(kr, kh, 7, 2);
    rock.rotateX(Math.PI);
    rock.rotateZ(rz);
    rock.translate(kx, ky, 0);
    parts.push(paintVertexGradient(rock, 0x2e2058, 0x6e58b0, true));
    rock.dispose();
  }

  // Gold kintsugi girdle around isle waist
  const band = new THREE.TorusGeometry(1.22, 0.052, 6, 18);
  band.rotateX(Math.PI * 0.5);
  band.scale(1.26, 0.86, 1.0);
  band.translate(0, -0.18, 0);
  parts.push(paintSolidColor(band, 0xffe27a));
  band.dispose();

  const cap = new THREE.CylinderGeometry(1.62, 1.48, 0.36, 12);
  cap.scale(1.24, 1.0, 0.84);
  cap.translate(0, 0.16, 0);
  parts.push(paintVertexGradient(cap, 0x8674ce, 0xd8ccff));
  cap.dispose();

  // Miniature pastel swirled dream trees atop the floating isle
  const stemA = new THREE.CylinderGeometry(0.08, 0.12, 0.48, 6);
  stemA.translate(-0.56, 0.42, 0);
  parts.push(paintVertexGradient(stemA, 0x5c4284, 0x9c7ec4));
  stemA.dispose();
  const puffA = new THREE.SphereGeometry(0.42, 10, 8);
  puffA.scale(1.15, 0.84, 0.96);
  puffA.translate(-0.56, 0.78, 0);
  parts.push(paintVertexGradient(puffA, 0x5ec6c0, 0xb8f6ef));
  puffA.dispose();

  const stemB = new THREE.CylinderGeometry(0.07, 0.10, 0.38, 6);
  stemB.translate(0.58, 0.38, -0.08);
  parts.push(paintVertexGradient(stemB, 0x5c4284, 0x9c7ec4));
  stemB.dispose();
  const puffB = new THREE.SphereGeometry(0.34, 10, 8);
  puffB.scale(1.15, 0.86, 0.96);
  puffB.translate(0.58, 0.66, -0.08);
  parts.push(paintVertexGradient(puffB, 0xd876ae, 0xffc4e8));
  puffB.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: textures.whimsyCliffNormal || null,
      normalScale: 0.32,
      wrap: 0.62,
      shadowTint: '#2E2056',
      rimColor: '#FFE8B6',
      bottomBounceColor: '#C878FF',
      bottomBounceStrength: 0.28,
      envFill: 0.56,
    }),
  };
}

/**
 * 6. Embossed brushed-gold 5-pointed clay star badge studded along velvet cap rims.
 */
export function buildWhimsyRimStarProto(): WhimsyProtoPair {
  const geo = new THREE.ExtrudeGeometry(makeStarShape(0.115, 0.052, 5), {
    depth: 0.036,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.018);
  scaleExtrudeUVs(geo, 1.0);
  const painted = paintVertexGradient(geo, 0xd69a28, 0xfff096);
  geo.dispose();
  return {
    geometry: mergeSafe([painted]),
    material: makeWhimsyClayMat({
      wrap: 0.78,
      shadowTint: '#7A5216',
      rimColor: '#FFFBE0',
      bottomBounceColor: '#FFE070',
      bottomBounceStrength: 0.30,
      envFill: 0.74,
    }),
  };
}

/**
 * 7. Porcelain-and-gold curved celestial axe arch (origin matches volcanic/castle/glacier axe arch 1:1).
 */
export function buildWhimsyAxeArchProto(textures: WhimsyTextureSet): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const pierX = 1.02;

  for (const side of [-1, 1]) {
    const px = side * pierX;
    const footBase = new THREE.BoxGeometry(0.56, 0.22, 0.52);
    footBase.translate(px, -2.54, 0);
    parts.push(paintVertexGradient(footBase, 0x2e2256, 0x5d4996));
    footBase.dispose();

    const footCap = new THREE.BoxGeometry(0.48, 0.16, 0.44);
    footCap.translate(px, -2.35, 0);
    parts.push(paintVertexGradient(footCap, 0xc89228, 0xffe484));
    footCap.dispose();

    const pier = new THREE.BoxGeometry(0.36, 1.92, 0.38);
    pier.rotateZ(side * 0.04);
    pier.translate(px * 0.985, -1.34, 0);
    parts.push(paintVertexGradient(pier, 0xd4caee, 0xfdf8ff));
    pier.dispose();

    for (const bandY of [-1.96, -1.26, -0.58]) {
      const bx = px * (bandY > -0.9 ? 0.97 : 0.99);
      const band = new THREE.BoxGeometry(0.42, 0.10, 0.44);
      band.translate(bx, bandY, 0);
      parts.push(paintVertexGradient(band, 0xc89028, 0xffe68a));
      band.dispose();

      for (const rx of [-0.12, 0.12]) {
        const rivet = new THREE.SphereGeometry(0.036, 7, 6);
        rivet.translate(bx + rx, bandY, 0.225);
        parts.push(paintSolidColor(rivet, 0xfff4bc));
        rivet.dispose();
      }
    }

    for (const inlayY of [-1.62, -0.92]) {
      const ix = px * (inlayY > -1.0 ? 0.975 : 0.985);
      const gem = new THREE.OctahedronGeometry(0.075, 0);
      gem.scale(0.85, 1.25, 0.55);
      gem.translate(ix, inlayY, 0.21);
      parts.push(paintSolidColor(gem, inlayY > -1.2 ? 0xff7ce2 : 0x6af0ff, true));
      gem.dispose();
    }
  }

  const archShape = new THREE.Shape();
  archShape.moveTo(-1.16, -0.46);
  archShape.quadraticCurveTo(-0.78, 0.36, 0.0, 0.50);
  archShape.quadraticCurveTo(0.78, 0.36, 1.16, -0.46);
  archShape.lineTo(0.84, -0.46);
  archShape.quadraticCurveTo(0.56, 0.10, 0.0, 0.22);
  archShape.quadraticCurveTo(-0.56, 0.10, -0.84, -0.46);
  archShape.closePath();
  const archGeo = new THREE.ExtrudeGeometry(archShape, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.036,
    bevelSegments: 2,
    curveSegments: 14,
  });
  archGeo.translate(0, 0, -0.18);
  scaleExtrudeUVs(archGeo, 0.42);
  parts.push(paintVertexGradient(archGeo, 0xd4caee, 0xfefaff));
  archGeo.dispose();

  const housing = new THREE.BoxGeometry(0.46, 0.44, 0.56);
  housing.translate(0, 0.05, 0.02);
  parts.push(paintVertexGradient(housing, 0x3b2c68, 0x745cb8));
  housing.dispose();

  const crown = new THREE.BoxGeometry(0.54, 0.10, 0.58);
  crown.translate(0, 0.28, 0.02);
  parts.push(paintVertexGradient(crown, 0xc89228, 0xffe88a));
  crown.dispose();

  const axle = new THREE.CylinderGeometry(0.09, 0.12, 0.64, 12);
  axle.rotateX(Math.PI * 0.5);
  axle.translate(0, 0, 0.30);
  parts.push(paintVertexGradient(axle, 0xc89228, 0xffe68a));
  axle.dispose();

  const jewelRing = new THREE.TorusGeometry(0.118, 0.026, 8, 16);
  jewelRing.translate(0, 0, 0.56);
  parts.push(paintSolidColor(jewelRing, 0xff7ce2));
  jewelRing.dispose();

  const hubCap = new THREE.CylinderGeometry(0.068, 0.082, 0.07, 10);
  hubCap.rotateX(Math.PI * 0.5);
  hubCap.translate(0, 0, 0.61);
  parts.push(paintSolidColor(hubCap, 0xfff4be));
  hubCap.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: textures.whimsyCliffNormal || null,
      normalScale: 0.28,
      wrap: 0.62,
      shadowTint: '#362866',
      rimColor: '#FFF2C0',
      bottomBounceColor: '#C878FF',
      bottomBounceStrength: 0.26,
      envFill: 0.58,
    }),
  };
}

/**
 * 8. Grand double-ringed Sun-and-Moon Storybook Goal Portal (height ~3.25m, scaled 0.94 in-world).
 */
export function buildWhimsyCrownPortalProto(textures: WhimsyTextureSet): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Stepped circular ivory-porcelain & gold dais
  const stepA = new THREE.CylinderGeometry(1.56, 1.72, 0.16, 18);
  stepA.scale(1.0, 1.0, 0.56);
  stepA.translate(0, 0.08, 0);
  parts.push(paintVertexGradient(stepA, 0x3f2e70, 0xd8d0f2));
  stepA.dispose();

  const stepB = new THREE.CylinderGeometry(1.30, 1.42, 0.14, 18);
  stepB.scale(1.0, 1.0, 0.54);
  stepB.translate(0, 0.22, 0);
  parts.push(paintVertexGradient(stepB, 0xc89228, 0xffe88c));
  stepB.dispose();

  // Twin side piers
  for (const side of [-1, 1]) {
    const px = side * 1.18;
    const pier = new THREE.CylinderGeometry(0.18, 0.22, 1.38, 10);
    pier.translate(px, 0.96, 0);
    parts.push(paintVertexGradient(pier, 0x3f2e72, 0xf6f0ff));
    pier.dispose();

    const cap = new THREE.BoxGeometry(0.52, 0.16, 0.48);
    cap.translate(px, 1.66, 0);
    parts.push(paintVertexGradient(cap, 0xc89228, 0xffe68a));
    cap.dispose();

    const gem = new THREE.OctahedronGeometry(0.11, 0);
    gem.translate(px, 1.12, 0.20);
    parts.push(paintSolidColor(gem, side < 0 ? 0x6cf2ff : 0xff82e2, true));
    gem.dispose();
  }

  // Outer sculpted indigo-and-gold storybook arch ring
  const outerRing = new THREE.TorusGeometry(1.18, 0.18, 10, 28, Math.PI * 1.34);
  outerRing.rotateZ(-Math.PI * 0.17);
  outerRing.translate(0, 1.56, 0);
  parts.push(paintVertexGradient(outerRing, 0x45357e, 0xa892e8));
  outerRing.dispose();

  const outerGoldRim = new THREE.TorusGeometry(1.36, 0.055, 8, 28, Math.PI * 1.34);
  outerGoldRim.rotateZ(-Math.PI * 0.17);
  outerGoldRim.translate(0, 1.56, 0.02);
  parts.push(paintVertexGradient(outerGoldRim, 0xc89228, 0xfff0a4));
  outerGoldRim.dispose();

  // Inner luminous full celestial ring
  const innerRing = new THREE.TorusGeometry(0.88, 0.075, 8, 28);
  innerRing.translate(0, 1.56, -0.02);
  parts.push(paintVertexGradient(innerRing, 0xd8a234, 0xfff2a8));
  innerRing.dispose();

  // Star medallions dotted around the outer arch ring
  for (let s = 0; s < 7; s++) {
    const a = Math.PI * 0.12 + (s / 6) * Math.PI * 0.76;
    if (Math.abs(s - 3) === 0) continue; // apex reserved for sun crest
    const star = new THREE.ExtrudeGeometry(makeStarShape(0.11, 0.048, 5), {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.010,
      bevelSegments: 1,
    });
    star.translate(Math.cos(a) * 1.18, 1.56 + Math.sin(a) * 1.18, 0.16);
    scaleExtrudeUVs(star, 0.9);
    parts.push(paintSolidColor(star, 0xffe888, true));
    star.dispose();
  }

  // Radiant 8-point Sun crest crowning the portal apex (~y = 3.22 max!)
  const sun = new THREE.ExtrudeGeometry(makeStarShape(0.32, 0.15, 8), {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.026,
    bevelSize: 0.022,
    bevelSegments: 2,
  });
  sun.translate(0, 2.90, 0.02);
  scaleExtrudeUVs(sun, 0.8);
  parts.push(paintVertexGradient(sun, 0xe8a830, 0xfff8c4, true));
  sun.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: textures.whimsyCapNormal || null,
      normalScale: 0.24,
      wrap: 0.68,
      shadowTint: '#362866',
      rimColor: '#FFF6CC',
      bottomBounceColor: '#FFE084',
      bottomBounceStrength: 0.28,
      envFill: 0.66,
    }),
  };
}

/**
 * 9. Floating porcelain-and-gold platform with faceted amethyst crystal keel & star charms
 *    matching exact `w3 x h3` solid collider AABB 1:1.
 */
export function buildWhimsyStarPlatformGeo(w3: number, h3: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const topY = h3 * 0.5;

  // Creamy ivory-porcelain beveled deck
  const deck = new THREE.BoxGeometry(Math.max(0.5, w3 - 0.14), 0.18, 1.06);
  deck.translate(0, topY - 0.09, 0);
  parts.push(paintVertexGradient(deck, 0xd8d0ee, 0xfefaff));
  deck.dispose();

  // Soft quilted lavender inner mat inlay atop deck
  const mat = new THREE.BoxGeometry(Math.max(0.36, w3 - 0.34), 0.06, 0.84);
  mat.translate(0, topY - 0.02, 0);
  parts.push(paintVertexGradient(mat, 0x8e7ad6, 0xcabaff));
  mat.dispose();

  // Brushed-gold trim rim bars around deck edge
  for (const zSign of [-1, 1]) {
    const rimBar = new THREE.BoxGeometry(w3 - 0.04, 0.10, 0.08);
    rimBar.translate(0, topY - 0.08, zSign * 0.54);
    parts.push(paintVertexGradient(rimBar, 0xc89228, 0xffe88c));
    rimBar.dispose();
  }
  for (const xSign of [-1, 1]) {
    const sideBar = new THREE.BoxGeometry(0.09, 0.10, 1.12);
    sideBar.translate(xSign * (w3 * 0.5 - 0.05), topY - 0.08, 0);
    parts.push(paintVertexGradient(sideBar, 0xc89228, 0xffe88c));
    sideBar.dispose();

    // Scrolled corner gold curl studs
    const curl = new THREE.SphereGeometry(0.072, 8, 6);
    curl.translate(xSign * (w3 * 0.5 - 0.06), topY - 0.08, 0.58);
    parts.push(paintSolidColor(curl, 0xffe88c));
    curl.dispose();
  }

  // Faceted inverted amethyst crystal keel beneath porcelain deck
  const keelCount = Math.max(2, Math.round(w3 * 1.15));
  for (let i = 0; i < keelCount; i++) {
    const u = keelCount === 1 ? 0 : i / (keelCount - 1) - 0.5;
    const kx = u * Math.max(0.2, w3 - 0.52);
    const depth = i === Math.floor(keelCount * 0.5) ? 0.56 : 0.40;
    const prism = new THREE.ConeGeometry(0.32, depth, 6);
    prism.rotateX(Math.PI);
    prism.scale(1.24, 1.0, 0.88);
    prism.translate(kx, topY - 0.18 - depth * 0.5, 0);
    parts.push(paintVertexGradient(prism, 0x4b2e8a, 0xd88cff, true));
    prism.dispose();
  }

  // Tiny hanging gold star charms along front rim
  const starN = Math.max(2, Math.round(w3 * 1.1));
  for (let i = 0; i < starN; i++) {
    const u = starN === 1 ? 0 : i / (starN - 1) - 0.5;
    const sx = u * (w3 - 0.36);
    const dropLen = 0.18 + 0.10 * (i % 2);
    const wire = new THREE.CylinderGeometry(0.009, 0.009, dropLen, 4);
    wire.translate(sx, topY - 0.15 - dropLen * 0.5, 0.54);
    parts.push(paintSolidColor(wire, 0xf6ca54));
    wire.dispose();

    const ch = new THREE.ExtrudeGeometry(makeStarShape(0.068, 0.031, 5), {
      depth: 0.02,
      bevelEnabled: false,
    });
    ch.translate(sx, topY - 0.16 - dropLen, 0.53);
    scaleExtrudeUVs(ch, 1.0);
    parts.push(paintSolidColor(ch, 0xffe888, true));
    ch.dispose();
  }

  return mergeSafe(parts);
}

let _cachedWhimsyAuroraTex: THREE.CanvasTexture | null = null;

function getWhimsyAuroraTexture(): THREE.CanvasTexture {
  if (_cachedWhimsyAuroraTex) return _cachedWhimsyAuroraTex;
  if (typeof document === 'undefined') {
    const cv = { width: 1, height: 1 } as unknown as HTMLCanvasElement;
    return new THREE.CanvasTexture(cv);
  }
  const w = 512;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Vivid seamless rose-magenta, electric-cyan, and warm-gold vertical aurora nebula curtains
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const waveA = Math.sin(u * Math.PI * 4.0) * 0.5 + 0.5;
    const waveB = Math.cos(u * Math.PI * 6.0 + 1.2) * 0.5 + 0.5;
    const waveC = Math.sin(u * Math.PI * 10.0 + 0.5) * 0.5 + 0.5;
    const intensity = 0.28 + 0.72 * Math.pow(waveA * 0.52 + waveB * 0.34 + waveC * 0.14, 1.05);
    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0.0, 'rgba(242, 86, 198, 0.0)');
    grad.addColorStop(0.22, `rgba(242, 86, 198, ${(0.88 * intensity).toFixed(3)})`);
    grad.addColorStop(0.50, `rgba(80, 232, 255, ${(0.82 * intensity).toFixed(3)})`);
    grad.addColorStop(0.76, `rgba(255, 224, 118, ${(0.64 * intensity).toFixed(3)})`);
    grad.addColorStop(1.0, 'rgba(164, 110, 255, 0.0)');
    ctx.fillStyle = grad;
    const topOff = Math.sin(u * Math.PI * 4.0 + 0.4) * 14;
    ctx.fillRect(x, Math.max(0, topOff), 1, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  _cachedWhimsyAuroraTex = tex;
  return tex;
}

/**
 * 10. Vivid rose-magenta, electric-cyan & warm-gold nebula aurora curtain spanning the twilight sky.
 * Uses RepeatWrapping horizontally so scrolling/wide levels never show stretched edges.
 */
export function buildWhimsyAuroraRibbonMesh(worldW3d: number): {
  mesh: THREE.Mesh;
  texture: THREE.CanvasTexture;
} {
  const tex = getWhimsyAuroraTexture().clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const width = Math.max(40, worldW3d + 28);
  tex.repeat.set(Math.max(1.5, width / 22.0), 1);

  const geo = new THREE.PlaneGeometry(width, 7.2, 32, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    pos.setZ(i, Math.sin(lx * 0.16) * 1.55);
    pos.setY(i, pos.getY(i) + Math.cos(lx * 0.13) * 0.48);
  }
  geo.computeVertexNormals();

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
  mesh.position.set(worldW3d * 0.5, 5.0, -15.8);
  mesh.renderOrder = -2;
  mesh.userData.excludeFromAO = true;
  return { mesh, texture: tex };
}

/**
 * 11. Enqueues celestial crescent-moon observatory spires & floating dream islands in dual parallax depth.
 */
export function enqueueStarlightWhimsyBackdrop(
  batcher: WhimsyBatcherLike,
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
): { orreryAnchors: Array<{ x: number; y: number; z: number; scale: number }> } {
  const orreryAnchors: Array<{ x: number; y: number; z: number; scale: number }> = [];

  // Far cathedral silhouette row of crescent observatory spires
  for (let gx = -6.0, gi = 0; gx <= worldW3d + 12.0; gx += 12.4, gi++) {
    const sc = 0.86 + hashU(7101, gi, 1) * 0.34;
    const gz = -22.2 - hashU(7101, gi, 2) * 3.4;
    batcher.add(
      'whimsy_crescent_spire',
      composeMatrix(gx, -4.6 + hashU(7101, gi, 3) * 0.6, gz, 0, (hashU(7101, gi, 4) - 0.5) * 0.35, 0, sc, sc * 1.12, sc),
      { castShadow: false, receiveShadow: false },
    );
  }

  // Hero mid-distance observatory spires sporting animated rotating brass orrery rings!
  for (let mx = 4.5, mi = 0; mx <= worldW3d + 6.0; mx += 13.8, mi++) {
    const sc = 0.92 + hashU(7133, mi, 1) * 0.24;
    const baseY = -3.8 + hashU(7133, mi, 2) * 0.55;
    const mz = -14.8 - hashU(7133, mi, 3) * 2.2;
    batcher.add(
      'whimsy_crescent_spire',
      composeMatrix(mx, baseY, mz, 0, (hashU(7133, mi, 4) - 0.5) * 0.22, 0, sc, sc, sc),
      { castShadow: false, receiveShadow: false },
    );
    if (mi % 2 === 0) {
      orreryAnchors.push({ x: mx, y: baseY + 4.35 * sc, z: mz + 0.05, scale: 1.05 * sc });
    }
  }

  // Floating amethyst-and-velvet dream sky-islands drifting across upper parallax planes
  for (let ix = 1.5, ii = 0; ix <= worldW3d + 6.0; ix += 9.4, ii++) {
    const sc = 0.62 + hashU(7177, ii, 1) * 0.44;
    const iy = 2.6 + hashU(7177, ii, 2) * 2.3;
    const iz = -10.8 - hashU(7177, ii, 3) * 7.6;
    batcher.add(
      'whimsy_floating_isle',
      composeMatrix(ix, iy, iz, 0, (hashU(7177, ii, 4) - 0.5) * 0.6, 0, sc, sc, sc),
      { castShadow: false, receiveShadow: false },
    );
  }

  return { orreryAnchors };
}
