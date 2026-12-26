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
import {
  createBiomeClayMaterial,
  hashU,
  makeCrescentShape,
  makeStarShape,
  mergeSafe as mergeSafeBase,
  paintSolidColor as paintSolidColorBase,
  paintVertexGradient as paintVertexGradientBase,
  scaleExtrudeUVs,
} from './clayKitUtils';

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
  return mergeSafeBase(parts, 'starlightWhimsy');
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
    clearcoat?: number;
    refraction?: number;
    refractionTint?: string;
  } = {},
): THREE.ShaderMaterial {
  return createBiomeClayMaterial({
    mode: 'mountain',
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
    clearcoat: opts.clearcoat,
    refraction: opts.refraction,
    refractionTint: opts.refractionTint,
  });
}

/**
 * 1. Cream-porcelain & lavender-indigo Crescent-Moon Celestial Observatory Spire (~5.8m tall).
 */
export function buildWhimsyCrescentSpireProto(_textures: WhimsyTextureSet): WhimsyProtoPair {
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

  // Golden finial sphere + gleaming roof-eave cornice ring + plump extruded Crescent Moon crowning the spire
  const eaveGold = new THREE.TorusGeometry(0.92, 0.068, 8, 20);
  eaveGold.rotateX(Math.PI * 0.5);
  eaveGold.translate(0, 4.06, 0);
  parts.push(paintVertexGradient(eaveGold, 0xc89228, 0xffe88c));
  eaveGold.dispose();

  const ball = new THREE.SphereGeometry(0.14, 10, 8);
  ball.translate(0.14, 5.64, 0);
  parts.push(paintVertexGradient(ball, 0xc89228, 0xffe88c));
  ball.dispose();

  const crescent = new THREE.ExtrudeGeometry(makeCrescentShape(0.46, 0.34, 0.42), {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.028,
    bevelSegments: 2,
  });
  crescent.center();
  crescent.rotateZ(0.22);
  crescent.translate(0.14, 6.10, 0);
  scaleExtrudeUVs(crescent, 0.6);
  parts.push(paintVertexGradient(crescent, 0xe4a830, 0xfff6b8));
  crescent.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: null,
      normalScale: 0,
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
 * 3. Lush 3-cluster cotton-candy rosette dream tree matching concept art with coiled pastel swirls,
 *    golden star finial, flared twisted trunk & hanging crystal drops.
 */
export function buildWhimsyDreamTreeProto(_textures: WhimsyTextureSet): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Flared pearl-plum twisted trunk with soft sculptural root toes
  const trunk = new THREE.CylinderGeometry(0.13, 0.25, 1.50, 10, 4);
  const tp = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i) + 0.75;
    const t = Math.max(0, Math.min(1, y / 1.50));
    const flare = 1.0 + 0.56 * Math.pow(1.0 - t, 2.1);
    const twistX = Math.sin(t * Math.PI * 1.45) * 0.09;
    const twistZ = Math.cos(t * Math.PI * 1.15) * 0.05;
    tp.setXYZ(i, tp.getX(i) * flare + twistX, y, tp.getZ(i) * flare + twistZ);
  }
  parts.push(paintVertexGradient(trunk, 0x453068, 0xa88cd4));
  trunk.dispose();

  for (let ri = 0; ri < 3; ri++) {
    const ra = (ri / 3) * Math.PI * 2 + 0.4;
    const toe = new THREE.SphereGeometry(0.16, 8, 6);
    toe.scale(1.45, 0.55, 0.85);
    toe.rotateY(-ra);
    toe.translate(Math.cos(ra) * 0.26, 0.05, Math.sin(ra) * 0.26);
    parts.push(paintVertexGradient(toe, 0x3b285c, 0x8d72bc));
    toe.dispose();
  }

  // Soft filler collar puffs underneath so canopy reads lush & cohesive from every camera angle
  for (const [fx, fy, fz, frx, fry, frz, cBot, cTop] of [
    [0.0, 1.56, -0.06, 0.78, 0.46, 0.62, 0x624498, 0xb896e4],
    [-0.36, 1.44, 0.02, 0.44, 0.34, 0.42, 0x7e4e98, 0xd8a0d8],
    [0.36, 1.46, -0.02, 0.42, 0.34, 0.40, 0x4c8ca0, 0x9ce2e8],
  ] as const) {
    const skirt = new THREE.SphereGeometry(1.0, 8, 6);
    skirt.scale(frx, fry, frz);
    skirt.translate(fx, fy, fz);
    parts.push(paintVertexGradient(skirt, cBot, cTop));
    skirt.dispose();
  }

  // 3 hero cotton-candy cloud clusters sporting flush spiral frosting rosettes!
  const clusters: Array<[number, number, number, number, number, number, number]> = [
    [-0.50, 1.78, 0.08, 0.54, 0xd85ca8, 0xffcbe8, 0.26],   // rose-magenta left rosette
    [0.50, 1.74, -0.04, 0.52, 0x8262d4, 0xe8d4ff, -0.24],  // orchid-violet right rosette
    [0.00, 2.24, 0.04, 0.64, 0x48b8b6, 0xc2fcf4, 0.0],     // mint-starlight hero crown
  ];
  for (const [cx, cy, cz, cr, cBot, cTop, rotY] of clusters) {
    const puff = new THREE.SphereGeometry(cr, 10, 7);
    puff.scale(1.14, 0.90, 0.96);
    puff.translate(cx, cy, cz);
    parts.push(paintVertexGradient(puff, cBot, cTop));
    puff.dispose();

    // Flush coiled Archimedean frosting rosette hugging the front curve of each puff
    const rosPts: THREE.Vector3[] = [];
    const rSteps = 22;
    const rTurns = 2.15;
    for (let s = 0; s <= rSteps; s++) {
      const u = s / rSteps;
      const ang = u * Math.PI * 2 * rTurns + rotY;
      const rr = cr * (0.10 + 0.56 * u);
      const lx = Math.cos(ang) * rr * 1.05;
      const ly = Math.sin(ang) * rr * 0.86;
      // Curve along spherical front dome so frosting sits seamlessly flush
      const domeZ = Math.sqrt(Math.max(0.05, 1.0 - Math.min(0.92, (rr / cr) ** 2))) * cr * 0.86;
      rosPts.push(new THREE.Vector3(cx + lx, cy + ly, cz + domeZ * 0.92));
    }
    const rosCurve = new THREE.CatmullRomCurve3(rosPts);
    const rosTube = new THREE.TubeGeometry(rosCurve, 22, cr * 0.145, 5, false);
    parts.push(paintVertexGradient(rosTube, cTop, 0xfff8e6));
    rosTube.dispose();
  }

  // Buttercream mini curl nestled between left & right rosettes
  const centerBud = new THREE.SphereGeometry(0.28, 8, 6);
  centerBud.scale(1.16, 0.86, 0.92);
  centerBud.translate(0.0, 1.66, 0.34);
  parts.push(paintVertexGradient(centerBud, 0xe8b45c, 0xfff4c2));
  centerBud.dispose();

  // Golden 5-point star finial perched atop the mint crown
  const finial = new THREE.ExtrudeGeometry(makeStarShape(0.15, 0.068, 5), {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.016,
    bevelSegments: 2,
  });
  finial.translate(0, 2.94, -0.025);
  scaleExtrudeUVs(finial, 0.9);
  parts.push(paintSolidColor(finial, 0xffe878, true));
  finial.dispose();

  // Hanging gold threads with faceted glowing crystal & star charm beads beneath lower rim
  const drops: Array<[number, number, number, number]> = [
    [-0.72, 1.18, 0.22, 0x76f4ff],
    [0.68, 1.14, 0.20, 0xff9ae4],
    [-0.26, 1.18, 0.42, 0xffe478],
    [0.28, 1.16, 0.38, 0xc8a4ff],
  ];
  for (const [dx, dy, dz, dcol] of drops) {
    const thread = new THREE.CylinderGeometry(0.012, 0.012, 0.36, 5);
    thread.translate(dx, dy + 0.18, dz);
    parts.push(paintSolidColor(thread, 0xf6cc58));
    thread.dispose();

    const gem = new THREE.OctahedronGeometry(0.088, 0);
    gem.scale(0.86, 1.38, 0.86);
    gem.translate(dx, dy - 0.04, dz);
    parts.push(paintSolidColor(gem, dcol, true));
    gem.dispose();
  }

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: null,
      normalScale: 0,
      wrap: 0.72,
      shadowTint: '#483476',
      rimColor: '#FFF6FA',
      bottomBounceColor: '#D696FF',
      bottomBounceStrength: 0.28,
      envFill: 0.68,
    }),
  };
}

/**
 * 3b. Celestial Starlight Brazier replacing stark black ember_bedrock over nebula gaps.
 */
export function buildWhimsyStarBrazierProto(): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];

  // Deep indigo beveled basin ring
  const basin = new THREE.CylinderGeometry(0.46, 0.32, 0.22, 10);
  basin.scale(1.18, 1.0, 0.96);
  basin.translate(0, 0.04, 0);
  parts.push(paintVertexGradient(basin, 0x2a1f58, 0x6c54b4, true));
  basin.dispose();

  const goldRim = new THREE.TorusGeometry(0.48, 0.055, 8, 16);
  goldRim.rotateX(Math.PI * 0.5);
  goldRim.scale(1.16, 0.94, 1.0);
  goldRim.translate(0, 0.15, 0);
  parts.push(paintSolidColor(goldRim, 0xffe27a));
  goldRim.dispose();

  // Four curved burnished-gold astrological prongs cradling the starfire core
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const prongCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.44, 0.10, Math.sin(a) * 0.38),
      new THREE.Vector3(Math.cos(a) * 0.56, 0.30, Math.sin(a) * 0.46),
      new THREE.Vector3(Math.cos(a) * 0.38, 0.52, Math.sin(a) * 0.32),
    ]);
    const prong = new THREE.TubeGeometry(prongCurve, 10, 0.038, 6, false);
    parts.push(paintVertexGradient(prong, 0xc89632, 0xfff0a0));
    prong.dispose();
  }

  // Luminous violet-gold faceted starfire core inside the celestial ring
  const core = new THREE.OctahedronGeometry(0.28, 0);
  core.scale(1.12, 0.72, 0.96);
  core.translate(0, 0.24, 0);
  parts.push(paintVertexGradient(core, 0xde68ff, 0xfff2a6, true));
  core.dispose();

  const halo = new THREE.TorusGeometry(0.32, 0.024, 6, 16);
  halo.rotateX(Math.PI * 0.36);
  halo.rotateZ(0.22);
  halo.translate(0, 0.30, 0);
  parts.push(paintSolidColor(halo, 0x8ef4ff));
  halo.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      wrap: 0.80,
      shadowTint: '#3A2872',
      rimColor: '#FFF6D8',
      bottomBounceColor: '#D67EFF',
      bottomBounceStrength: 0.38,
      envFill: 0.78,
    }),
  };
}

/**
 * 3c. Faceted royal amethyst & opal-gold crystal cluster accent for tall terrace cliff faces & gap piers.
 */
export function buildWhimsyCrystalClusterProto(): WhimsyProtoPair {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.SphereGeometry(0.28, 8, 6);
  base.scale(1.22, 0.38, 0.94);
  base.translate(0, 0.04, 0);
  parts.push(paintVertexGradient(base, 0x2e2058, 0x6c54aa));
  base.dispose();

  const shards: Array<[number, number, number, number, number, number, number, number]> = [
    [0.0, 0.0, 0.13, 0.76, 0.06, -0.05, 0x7642d6, 0xf2a6ff],
    [-0.17, 0.04, 0.095, 0.52, 0.10, 0.34, 0x5c38b8, 0xa8f4ff],
    [0.18, 0.03, 0.10, 0.58, -0.08, -0.32, 0xb858c8, 0xffe69c],
    [0.04, 0.12, 0.072, 0.36, 0.28, 0.10, 0x8656e4, 0xffe8ff],
  ];
  for (const [sx, sz, rad, h, rx, rz, cBot, cTop] of shards) {
    const body = new THREE.CylinderGeometry(rad * 0.72, rad, h * 0.72, 6);
    body.translate(0, h * 0.36, 0);
    body.rotateX(rx);
    body.rotateZ(rz);
    body.translate(sx, 0.02, sz);
    parts.push(paintVertexGradient(body, cBot, cTop, true));
    body.dispose();

    const tip = new THREE.ConeGeometry(rad * 0.74, h * 0.34, 6);
    tip.translate(0, h * 0.72 + h * 0.17, 0);
    tip.rotateX(rx);
    tip.rotateZ(rz);
    tip.translate(sx, 0.02, sz);
    parts.push(paintVertexGradient(tip, cTop, 0xffffff, true));
    tip.dispose();
  }

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      wrap: 0.76,
      shadowTint: '#362468',
      rimColor: '#FFF6D8',
      bottomBounceColor: '#D684FF',
      bottomBounceStrength: 0.34,
      envFill: 0.68,
      clearcoat: 0.92,
      refraction: 0.84,
      refractionTint: '#E09CFF',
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
export function buildWhimsyFloatingIsleProto(_textures: WhimsyTextureSet): WhimsyProtoPair {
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

  // Dainty golden celestial star spire perched between the two pastel puffs
  const spireStem = new THREE.CylinderGeometry(0.032, 0.06, 0.56, 6);
  spireStem.translate(0.02, 0.58, 0.06);
  parts.push(paintSolidColor(spireStem, 0xe8bc52));
  spireStem.dispose();
  const spireStar = new THREE.ExtrudeGeometry(makeStarShape(0.16, 0.072, 5), {
    depth: 0.04,
    bevelEnabled: false,
  });
  spireStar.translate(0.02, 0.96, 0.04);
  scaleExtrudeUVs(spireStar, 1.0);
  parts.push(paintSolidColor(spireStar, 0xfff094, true));
  spireStar.dispose();

  return {
    geometry: mergeSafe(parts),
    material: makeWhimsyClayMat({
      normalMap: null,
      normalScale: 0,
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

let _cachedWhimsyAuroraTex: THREE.DataTexture | null = null;

export function disposeStarlightWhimsyCaches(): void {
  _cachedWhimsyAuroraTex?.dispose();
  _cachedWhimsyAuroraTex = null;
}

function getWhimsyAuroraTexture(): THREE.DataTexture {
  if (_cachedWhimsyAuroraTex) return _cachedWhimsyAuroraTex;
  const w = 256;
  const h = 96;
  const data = new Uint8Array(w * h * 4);
  const stops: Array<[number, number, number, number, number]> = [
    [0.0, 242, 86, 198, 0.0],
    [0.26, 218, 72, 194, 0.52],
    [0.54, 68, 224, 248, 0.56],
    [0.80, 255, 220, 128, 0.34],
    [1.0, 130, 86, 232, 0.0],
  ];
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const waveA = Math.sin(u * Math.PI * 4.0) * 0.5 + 0.5;
    const waveB = Math.cos(u * Math.PI * 6.0 + 1.2) * 0.5 + 0.5;
    const waveC = Math.sin(u * Math.PI * 10.0 + 0.5) * 0.5 + 0.5;
    const intensity = 0.28 + 0.72 * Math.pow(waveA * 0.52 + waveB * 0.34 + waveC * 0.14, 1.05);
    const topOff = Math.sin(u * Math.PI * 4.0 + 0.4) * (14 / 192);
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
  texture: THREE.DataTexture;
} {
  const tex = getWhimsyAuroraTexture().clone();
  tex.needsUpdate = true;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const width = Math.max(84, worldW3d + 72);
  tex.repeat.set(Math.max(1.5, width / 22.0), 1);

  const geo = new THREE.PlaneGeometry(width, 7.2, 48, 1);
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
    opacity: 0.48,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(worldW3d * 0.5, 5.6, -15.8);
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
  for (let gx = -18.0, gi = 0; gx <= worldW3d + 12.0; gx += 12.4, gi++) {
    const sc = 0.86 + hashU(7101, gi, 1) * 0.34;
    const gz = -22.2 - hashU(7101, gi, 2) * 3.4;
    batcher.add(
      'whimsy_crescent_spire',
      composeMatrix(gx, -4.6 + hashU(7101, gi, 3) * 0.6, gz, 0, (hashU(7101, gi, 4) - 0.5) * 0.35, 0, sc, sc * 1.12, sc),
      { castShadow: false, receiveShadow: false },
    );
  }

  // Hero mid-distance observatory spires sporting animated rotating brass orrery rings!
  for (let mx = -9.3, mi = 0; mx <= worldW3d + 6.0; mx += 13.8, mi++) {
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
  for (let ix = -17.3, ii = 0; ix <= worldW3d + 6.0; ix += 9.4, ii++) {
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
