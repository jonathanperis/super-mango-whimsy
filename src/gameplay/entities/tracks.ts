/**
 * Multi-Node Track Rails, Sculpted Brass/Clay 3D Track Builder & Rider Parenting
 * for Super Mango Whimsy.
 *
 * Uses ONLY plain MeshStandardMaterial so WebGLPrograms delta = 0.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLOOR_Y, GAME_H, TILE_SIZE } from '../../level/coordinates';
import type { LevelData, Point2D, TrackRailData } from '../../level/types';

export interface TrackLengthTable {
  segLens: number[];
  totalLen: number;
}

const _trackLengthCache = new WeakMap<TrackRailData, { closed: boolean; nodeCount: number; table: TrackLengthTable }>();

export function computeTrackLengths(nodes: Point2D[], closed: boolean): TrackLengthTable {
  const segLens: number[] = [];
  let totalLen = 0;
  if (nodes.length < 2) return { segLens, totalLen };
  const count = closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < count; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segLens.push(len);
    totalLen += len;
  }
  return { segLens, totalLen };
}

function samplePolylineAtDist(
  nodes: Point2D[],
  segLens: number[],
  dist: number,
  closed: boolean,
): { x: number; y: number } {
  let rem = Math.max(0, dist);
  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    if (rem <= segLen || i === segLens.length - 1) {
      const t = segLen > 1e-5 ? Math.max(0, Math.min(1, rem / segLen)) : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    rem -= segLen;
  }
  const end = closed ? nodes[0] : nodes[nodes.length - 1];
  return { x: end.x, y: end.y };
}

/**
 * Pure arc-length track evaluator used identically in 2D Motion Sim & 3D Playtest.
 * `tOffset` is normalized `[0..1]` starting phase along the track.
 */
export function evalTrackPointPx(
  track: TrackRailData,
  elapsedSec: number,
  tOffset = 0,
  activated = true,
): { x: number; y: number; dropped: boolean } {
  const nodes = track.nodes;
  if (!nodes || nodes.length === 0) return { x: 0, y: 0, dropped: false };
  if (nodes.length === 1) return { x: nodes[0].x, y: nodes[0].y, dropped: false };

  const closed = track.mode === 'loop';
  let cached = _trackLengthCache.get(track);
  if (!cached || cached.closed !== closed || cached.nodeCount !== nodes.length) {
    cached = { closed, nodeCount: nodes.length, table: computeTrackLengths(nodes, closed) };
    _trackLengthCache.set(track, cached);
  }
  const { segLens, totalLen } = cached.table;
  if (totalLen <= 1e-4) return { x: nodes[0].x, y: nodes[0].y, dropped: false };

  const speed = Math.max(0, Math.abs(track.speed || 0));
  const effElapsed = activated ? Math.max(0, elapsedSec) : 0;
  const startDist = (((tOffset || 0) % 1) + 1) % 1 * totalLen;
  const travel = startDist + speed * effElapsed;

  if (track.mode === 'loop') {
    const d = ((travel % totalLen) + totalLen) % totalLen;
    const p = samplePolylineAtDist(nodes, segLens, d, true);
    return { x: p.x, y: p.y, dropped: false };
  }

  if (track.mode === 'open_drop') {
    if (travel <= totalLen) {
      const p = samplePolylineAtDist(nodes, segLens, travel, false);
      return { x: p.x, y: p.y, dropped: false };
    }
    const end = nodes[nodes.length - 1];
    const overSec = speed > 1e-4 ? (travel - totalLen) / speed : 0;
    const dy = 0.5 * 480 * overSec * overSec;
    return { x: end.x, y: end.y + dy, dropped: true };
  }

  // Default: 'ping_pong'
  const cycle = totalLen * 2;
  const m = ((travel % cycle) + cycle) % cycle;
  const d = m <= totalLen ? m : cycle - m;
  const p = samplePolylineAtDist(nodes, segLens, d, false);
  return { x: p.x, y: p.y, dropped: false };
}

/**
 * Render sculpted brass & slate-clay 3D track rails for every `TrackRailData`.
 * Zero custom shaders (`MeshStandardMaterial` only) -> 0 new WebGLPrograms.
 */
export function buildTrackRails3D(
  parentGroup: THREE.Group,
  tracks: TrackRailData[] | undefined,
  disposables: Array<{ dispose?: () => void }>,
): void {
  if (!Array.isArray(tracks) || tracks.length === 0) return;

  const brassMat = new THREE.MeshStandardMaterial({
    name: 'TrackRailBrass',
    color: 0xd4a348,
    metalness: 0.55,
    roughness: 0.34,
    emissive: 0x3b2605,
    emissiveIntensity: 0.14,
  });
  const rivetMat = new THREE.MeshStandardMaterial({
    name: 'TrackRailRivetClay',
    color: 0x334155,
    metalness: 0.25,
    roughness: 0.58,
  });
  const endRingGeo = new THREE.TorusGeometry(0.14, 0.036, 8, 16);
  const rivetGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.12, 12);
  rivetGeo.rotateX(Math.PI * 0.5);
  const sleeveGeo = new THREE.CylinderGeometry(0.068, 0.052, 0.16, 10);
  const segUnitGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.0, 10);

  disposables.push(brassMat, rivetMat, endRingGeo, rivetGeo, sleeveGeo, segUnitGeo);

  const up = new THREE.Vector3(0, 1, 0);
  const a3 = new THREE.Vector3();
  const b3 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const mat4 = new THREE.Matrix4();
  const brassGeos: THREE.BufferGeometry[] = [];
  const rivetGeos: THREE.BufferGeometry[] = [];

  const pushTransformed = (
    target: THREE.BufferGeometry[],
    src: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
  ): void => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.applyMatrix4(matrix);
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal') g.deleteAttribute(attr);
    }
    target.push(g);
  };

  for (const track of tracks) {
    const nodes = track.nodes;
    if (!Array.isArray(nodes) || nodes.length < 2) continue;

    const closed = track.mode === 'loop';
    const segCount = closed ? nodes.length : nodes.length - 1;
    const zRail = -0.34;

    for (let i = 0; i < segCount; i++) {
      const n0 = nodes[i];
      const n1 = nodes[(i + 1) % nodes.length];
      a3.set(n0.x / TILE_SIZE, (GAME_H - n0.y) / TILE_SIZE, zRail);
      b3.set(n1.x / TILE_SIZE, (GAME_H - n1.y) / TILE_SIZE, zRail);
      dir.subVectors(b3, a3);
      const len = dir.length();
      if (len < 1e-4) continue;
      mid.addVectors(a3, b3).multiplyScalar(0.5);
      quat.setFromUnitVectors(up, dir.normalize());
      scale.set(1, len, 1);
      mat4.compose(mid, quat, scale);
      pushTransformed(brassGeos, segUnitGeo, mat4);
    }

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const nx = n.x / TILE_SIZE;
      const ny = (GAME_H - n.y) / TILE_SIZE;
      mid.set(nx, ny, zRail + 0.02);
      quat.identity();
      scale.set(1, 1, 1);
      mat4.compose(mid, quat, scale);
      pushTransformed(rivetGeos, rivetGeo, mat4);

      const isEnd = !closed && (i === 0 || i === nodes.length - 1);
      if (isEnd) {
        if (track.mode === 'open_drop' && i === nodes.length - 1) {
          quat.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.5);
          mat4.compose(mid, quat, scale);
          pushTransformed(brassGeos, sleeveGeo, mat4);
        } else {
          quat.identity();
          mat4.compose(mid, quat, scale);
          pushTransformed(brassGeos, endRingGeo, mat4);
        }
      }
    }
  }

  const tg = new THREE.Group();
  tg.name = 'TracksMergedGroup';
  if (brassGeos.length > 0) {
    const mergedBrass = brassGeos.length === 1 ? brassGeos[0] : mergeGeometries(brassGeos, false);
    if (brassGeos.length > 1) for (const g of brassGeos) g.dispose();
    if (mergedBrass) {
      disposables.push(mergedBrass);
      const brassMesh = new THREE.Mesh(mergedBrass, brassMat);
      brassMesh.name = 'TracksBrass_Merged';
      tg.add(brassMesh);
    }
  }
  if (rivetGeos.length > 0) {
    const mergedRivets = rivetGeos.length === 1 ? rivetGeos[0] : mergeGeometries(rivetGeos, false);
    if (rivetGeos.length > 1) for (const g of rivetGeos) g.dispose();
    if (mergedRivets) {
      disposables.push(mergedRivets);
      const rivetMesh = new THREE.Mesh(mergedRivets, rivetMat);
      rivetMesh.name = 'TracksRivets_Merged';
      tg.add(rivetMesh);
    }
  }
  if (tg.children.length > 0) {
    parentGroup.add(tg);
  }
}

export function initTracksRuntime(ctx: any, level: Partial<LevelData>): void {
  const tracks = Array.isArray(level?.tracks) ? level.tracks : [];
  ctx._tracks = tracks;
  ctx._trackMap = new Map<string, TrackRailData>();
  ctx._trackElapsed = new Map<string, number>();
  ctx._trackActivated = new Map<string, boolean>();
  ctx._parentDeltas = new Map<string, { dx: number; dy: number }>();

  for (const tr of tracks) {
    if (!tr?.uid) continue;
    ctx._trackMap.set(tr.uid, tr);
    ctx._trackElapsed.set(tr.uid, 0);
    ctx._trackActivated.set(tr.uid, tr.activeByDefault !== false);
  }
}

export function resetTracksRuntime(ctx: any): void {
  if (!ctx._trackMap) return;
  ctx._parentDeltas?.clear?.();
  for (const [uid, tr] of (ctx._trackMap as Map<string, TrackRailData>).entries()) {
    ctx._trackElapsed.set(uid, 0);
    ctx._trackActivated.set(uid, tr.activeByDefault !== false);
  }
}

export function stepTracksRuntime(ctx: any, dt: number): void {
  ctx._parentDeltas?.clear?.();
  if (!ctx._trackMap || ctx._trackMap.size === 0) return;
  for (const [uid] of (ctx._trackMap as Map<string, TrackRailData>).entries()) {
    if (!ctx._trackActivated.get(uid)) continue;
    ctx._trackElapsed.set(uid, (ctx._trackElapsed.get(uid) ?? 0) + dt);
  }
}

export function resolveTrackPositionPx(
  ctx: any,
  trackId: string | undefined,
  tOffset = 0,
): { x: number; y: number; dropped: boolean } | null {
  if (!trackId || !ctx._trackMap) return null;
  const track = (ctx._trackMap as Map<string, TrackRailData>).get(trackId);
  if (!track) return null;
  const elapsed = ctx._trackElapsed?.get(trackId) ?? 0;
  const active = Boolean(ctx._trackActivated?.get(trackId));
  return evalTrackPointPx(track, elapsed, tOffset, active);
}

export function recordParentDelta(
  ctx: any,
  uid: string | undefined,
  prevX: number,
  prevY: number,
  nextX: number,
  nextY: number,
): void {
  if (!uid || !ctx._parentDeltas) return;
  const dx = nextX - prevX;
  const dy = nextY - prevY;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
  ctx._parentDeltas.set(uid, { dx, dy });
}

export function applyRiderParentOffsets(ctx: any): void {
  const deltas: Map<string, { dx: number; dy: number }> | undefined = ctx._parentDeltas;
  if (!deltas || deltas.size === 0) return;

  let movedCoin = false;
  for (const c of ctx._coins || []) {
    if (!c.parentUid) continue;
    const d = deltas.get(c.parentUid);
    if (!d) continue;
    c.x += d.dx;
    c.y += d.dy;
    const dx3 = d.dx / TILE_SIZE;
    const dy3 = -d.dy / TILE_SIZE;
    c.basePos.x += dx3;
    c.basePos.y += dy3;
    c.node.position.x += dx3;
    c.node.position.y += dy3;
    movedCoin = true;
  }
  if (movedCoin) {
    ctx.flushVisualDragCoins?.();
  }

  for (const bp of ctx._bouncepads || []) {
    if (!bp.parentUid) continue;
    const d = deltas.get(bp.parentUid);
    if (!d) continue;
    bp.x += d.dx;
    bp.y += d.dy;
    bp.node.position.x += d.dx / TILE_SIZE;
    bp.node.position.y += -d.dy / TILE_SIZE;
  }

  for (const sr of ctx._spikeRows || []) {
    if (!sr.parentUid) continue;
    const d = deltas.get(sr.parentUid);
    if (!d) continue;
    sr.x += d.dx;
    sr.y += d.dy;
    sr.node.position.x += d.dx / TILE_SIZE;
    sr.node.position.y += -d.dy / TILE_SIZE;
  }

  for (const sp of ctx._spiders || []) {
    if (!sp.parentUid) continue;
    const d = deltas.get(sp.parentUid);
    if (!d) continue;
    sp.x += d.dx;
    sp.groundY = (sp.groundY ?? FLOOR_Y) + d.dy;
    sp.patrolX0 += d.dx;
    sp.patrolX1 += d.dx;
    const dx3 = d.dx / TILE_SIZE;
    const dy3 = -d.dy / TILE_SIZE;
    sp.node.position.x += dx3;
    sp.node.position.y += dy3;
    if (sp.prevPos3) {
      sp.prevPos3.x += dx3;
      sp.prevPos3.y += dy3;
    }
    if (sp.currPos3) {
      sp.currPos3.x += dx3;
      sp.currPos3.y += dy3;
    }
  }

  for (const js of ctx._jumpingSpiders || []) {
    if (!js.parentUid) continue;
    const d = deltas.get(js.parentUid);
    if (!d) continue;
    js.x += d.dx;
    js.groundY = (js.groundY ?? FLOOR_Y) + d.dy;
    js.patrolX0 += d.dx;
    js.patrolX1 += d.dx;
    const dx3 = d.dx / TILE_SIZE;
    const dy3 = -d.dy / TILE_SIZE;
    js.node.position.x += dx3;
    js.node.position.y += dy3;
    if (js.prevPos3) {
      js.prevPos3.x += dx3;
      js.prevPos3.y += dy3;
    }
    if (js.currPos3) {
      js.currPos3.x += dx3;
      js.currPos3.y += dy3;
    }
  }
}
