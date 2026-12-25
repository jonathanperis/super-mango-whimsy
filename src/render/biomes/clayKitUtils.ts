/**
 * Shared Procedural Sculpted-Clay Geometry & Material Helpers for Biome Kits.
 *
 * Keeps all 6 biome kits (`canopyGlade`, `magmaBasalt`, `cloudspireSkyway`,
 * `obsidianKeep`, `frostbiteGlacier`, `starlightWhimsy`) DRY with zero extra
 * WebGLPrograms (all materials route through `createBackdropClayMaterial`).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBackdropClayMaterial, type BackdropClayMode } from '../dioramaScene';

/** Deterministic hash mapping (seed, a, b) -> [0, 1). */
export function hashU(seed: number, a: number, b: number): number {
  let h =
    (Math.imul(seed | 0, 374761393) +
      Math.imul(a | 0, 668265263) +
      Math.imul(b | 0, 2147483647)) |
    0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** Rescale extruded shape UVs into world-consistent clay tiling scale. */
export function scaleExtrudeUVs(geo: THREE.BufferGeometry, scale = 0.34): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
  }
  uv.needsUpdate = true;
}

export interface VertexGradientOptions {
  /** Compute flat normals on the un-indexed geometry instead of smooth indexed normals. */
  flatNormals?: boolean;
  /** Vertical gradient curve exponent (default 0.78). */
  gamma?: number;
  /** Base ambient-occlusion floor (default 0.84; span = 1.04 - aoMin or custom aoSpan). */
  aoMin?: number;
  /** Ambient-occlusion range added by upward normal (default 0.20). */
  aoSpan?: number;
  /** Synthesized UV scale when input lacks UVs (default 0.36). */
  uvScale?: number;
  /** Optional mossy vertex accent color hex. */
  accentMossHex?: number;
  /** Optional moss blend strength [0..1]. */
  mossStrength?: number;
}

/** Bake smooth or flat vertical gradient vertex color + normal-weighted clay AO. */
export function paintVertexGradient(
  src: THREE.BufferGeometry,
  cBottom: number,
  cTop: number,
  opts: VertexGradientOptions = {},
): THREE.BufferGeometry {
  const {
    flatNormals = false,
    gamma = 0.78,
    aoMin = 0.84,
    aoSpan = 0.20,
    uvScale = 0.36,
    accentMossHex,
    mossStrength = 0,
  } = opts;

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
  const colMoss = mossStrength > 0 ? new THREE.Color(accentMossHex ?? 0x58a83c) : null;
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nrm.getY(i);
    const t = Math.max(0, Math.min(1, (y - yMin) / ySpan));
    tmp.copy(colA).lerp(colB, Math.pow(t, gamma));
    const ao = aoMin + aoSpan * Math.max(0, Math.min(1, ny * 0.5 + 0.5));
    tmp.multiplyScalar(ao);
    if (colMoss && mossStrength > 0) {
      const flute = Math.sin(x * 5.2 + y * 1.9) * Math.cos(z * 5.4 - y * 1.4);
      const mossMask = Math.max(0, Math.min(1, ny * 0.55 + 0.25 + flute * 0.35 - 0.15));
      tmp.lerp(colMoss, mossMask * mossStrength);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (!g.attributes.uv) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * uvScale;
      uvs[i * 2 + 1] = pos.getY(i) * uvScale;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  return g;
}

/** Bake a uniform vertex color (optionally flat-shaded) onto a cloned non-indexed geometry. */
export function paintSolidColor(
  src: THREE.BufferGeometry,
  hex: number,
  flatNormals = false,
  uvScale = 0.44,
): THREE.BufferGeometry {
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
      uvs[i * 2] = (pos.getX(i) + pos.getZ(i)) * uvScale;
      uvs[i * 2 + 1] = pos.getY(i) * uvScale;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  return g;
}

/** Safely normalize attributes, merge geometries, and dispose all intermediate parts. */
export function mergeSafe(parts: THREE.BufferGeometry[], label = 'clayKit'): THREE.BufferGeometry {
  const clean = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (p.index) p.dispose();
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
    throw new Error(`[${label}] mergeGeometries failed`);
  }
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

/** Create a storybook star `THREE.Shape`. */
export function makeStarShape(outerR: number, innerR: number, points = 5): THREE.Shape {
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

/** Create a sculpted crescent moon `THREE.Shape`. */
export function makeCrescentShape(outerR: number, innerR: number, offset = 0.34): THREE.Shape {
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

export interface BiomeClayMatOptions {
  mode?: BackdropClayMode;
  map?: THREE.Texture | null;
  normalMap?: THREE.Texture | null;
  normalScale?: number;
  wrap?: number;
  shadowTint: string;
  shadowTintStrength?: number;
  rimColor: string;
  coolRimColor?: string;
  rimStrength?: number;
  rimPower?: number;
  bottomBounceColor: string;
  bottomBounceStrength?: number;
  envFill?: number;
  charlieSheen?: number;
  charlieTint?: string;
  clearcoat?: number;
  refraction?: number;
  refractionTint?: string;
  wind?: { timeUniform: { value: number }; height: number; amp: number; freq: number };
}

/** Shared wrapper over `createBackdropClayMaterial` (0 new WebGLPrograms). */
export function createBiomeClayMaterial(opts: BiomeClayMatOptions): THREE.ShaderMaterial {
  return createBackdropClayMaterial({
    mode: opts.mode ?? 'mountain',
    color: '#FFFFFF',
    map: opts.map || null,
    normalMap: opts.normalMap || null,
    normalScale: opts.normalScale ?? 0.46,
    wrap: opts.wrap ?? 0.54,
    shadowTint: opts.shadowTint,
    shadowTintStrength: opts.shadowTintStrength ?? 0.22,
    rimColor: opts.rimColor,
    coolRimColor: opts.coolRimColor,
    rimStrength: opts.rimStrength ?? 0.34,
    rimPower: opts.rimPower,
    bottomBounceColor: opts.bottomBounceColor,
    bottomBounceStrength: opts.bottomBounceStrength ?? 0.20,
    envFill: opts.envFill ?? 0.40,
    charlieSheen: opts.charlieSheen,
    charlieTint: opts.charlieTint,
    clearcoat: opts.clearcoat,
    refraction: opts.refraction,
    refractionTint: opts.refractionTint,
    wind: opts.wind,
  });
}
