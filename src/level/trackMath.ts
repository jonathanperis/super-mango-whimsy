/**
 * Pure arc-length track evaluation math shared across 2D Blueprint Studio & 3D gameplay
 * (zero Three.js imports).
 */
import type { Point2D, TrackRailData } from './types';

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
