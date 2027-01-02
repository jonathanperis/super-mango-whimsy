/**
 * 2D Blueprint Contraptions Renderer & Hit-Testing:
 *   - Multi-node sculpted brass Track Rails (draggable nodes + motion sim dot)
 *   - Sensor Trigger Zones (dashed cyan frame)
 *   - Color-coded glowing Bezier Signal Wires with animated directional chevrons
 *   - Rider Parenting dashed gold tethers
 *   - Output plug hit-testing & live rubber-band wire preview
 *   - 3D wire arc descriptor builder
 */
import { evalTrackPointPx } from '../../level/trackMath';
import type { LevelData, SignalWireData, WireAction } from '../../level/types';
import {
  findEntityRefByUid,
  getEntityBoundsPx,
  getEntityData,
  getEntityLayer,
  listEntityRefs,
  type EntityRef,
  type LayerId,
} from '../state';

export const WIRE_ACTION_COLORS: Record<WireAction, string> = {
  reveal: '#38bdf8',
  hide: '#f59e0b',
  toggle: '#a78bfa',
  activate_track: '#34d399',
};

export interface ContraptionOverlayOptions {
  timeSec: number;
  motionSim: boolean;
  selection: EntityRef[];
  activeWireDrag?: { fromRef: EntityRef; curX: number; curY: number } | null;
  layerVisible?: Record<LayerId, boolean>;
  layerLocked?: Record<LayerId, boolean>;
  isCreatorLocked?: boolean;
  zoom?: number;
}

export type ContraptionControlHit =
  | { kind: 'wire_plug'; ref: EntityRef; x: number; y: number }
  | { kind: 'track_node'; trackIndex: number; nodeIndex: number; x: number; y: number };

const WIRE_SOURCE_KINDS = new Set(['p_switch', 'key', 'sensor_zone']);

function getPlugPosForRef(level: LevelData, ref: EntityRef): { x: number; y: number } | null {
  const b = getEntityBoundsPx(level, ref);
  if (!b) return null;
  return { x: b.x + b.w + 7, y: b.y + b.h * 0.5 };
}

function drawBezierWithChevron(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  timeSec: number,
  dashed = false,
): void {
  const dx = Math.max(40, Math.abs(x1 - x0) * 0.45);
  const c1x = x0 + dx;
  const c1y = y0 - 20;
  const c2x = x1 - dx;
  const c2y = y1 - 20;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.globalAlpha = 0.88;
  if (dashed) ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.bezierCurveTo(c1x, c1y, c2x, c2y, x1, y1);
  ctx.stroke();

  // Animated directional chevron traveling along the Bezier
  const evalPt = (t: number) => {
    const u = 1 - t;
    return {
      x: u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1,
      y: u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1,
    };
  };
  ctx.setLineDash([]);
  for (let i = 0; i < 2; i++) {
    const t = ((timeSec * 0.42 + i * 0.5) % 1 + 1) % 1;
    const p = evalPt(t);
    const p2 = evalPt(Math.min(1, t + 0.03));
    const ang = Math.atan2(p2.y - p.y, p2.x - p.x);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-4, -3.5);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-4, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

export function drawContraptionsOverlay(
  ctx: CanvasRenderingContext2D,
  level: LevelData,
  opts: ContraptionOverlayOptions,
): void {
  const isVisible = (kind: EntityRef['kind']) =>
    opts.layerVisible ? opts.layerVisible[getEntityLayer(kind)] !== false : true;
  const tracks = isVisible('track_rail') ? (level.tracks || []) : [];
  const sensors = isVisible('sensor_zone') ? (level.sensors || []) : [];
  const wires = (level.wires || []) as SignalWireData[];
  const hasWireSources =
    (level.p_switches?.length ?? 0) > 0 ||
    (level.keys?.length ?? 0) > 0 ||
    sensors.length > 0;
  const allRefs = listEntityRefs(level);
  const riderRefs: Array<{ ref: EntityRef; parentUid: string }> = [];
  let uidMap: Map<string, EntityRef> | null = wires.length > 0 ? new Map<string, EntityRef>() : null;
  for (let i = 0; i < allRefs.length; i++) {
    const r = allRefs[i];
    const d = getEntityData(level, r) as { uid?: string; parentUid?: string } | null;
    if (!d) continue;
    if (d.parentUid && isVisible(r.kind)) {
      riderRefs.push({ ref: r, parentUid: d.parentUid });
      if (!uidMap) uidMap = new Map<string, EntityRef>();
    }
    if (uidMap && d.uid) uidMap.set(d.uid, r);
  }
  if (uidMap && wires.length === 0 && riderRefs.length > 0) {
    for (let i = 0; i < allRefs.length; i++) {
      const r = allRefs[i];
      const d = getEntityData(level, r) as { uid?: string } | null;
      if (d?.uid && !uidMap.has(d.uid)) uidMap.set(d.uid, r);
    }
  }
  if (
    tracks.length === 0 &&
    sensors.length === 0 &&
    wires.length === 0 &&
    riderRefs.length === 0 &&
    !hasWireSources
  ) {
    return;
  }
  // 1. Multi-node Track Rails
  for (let ti = 0; ti < tracks.length; ti++) {
    const tr = tracks[ti];
    const nodes = tr.nodes || [];
    if (nodes.length < 1) continue;
    const isSel = opts.selection.some((r) => r.kind === 'track_rail' && r.index === ti);
    const closed = tr.mode === 'loop';

    ctx.save();
    ctx.strokeStyle = isSel ? '#fde047' : '#d4a348';
    ctx.lineWidth = isSel ? 4.2 : 3.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let ni = 1; ni < nodes.length; ni++) {
      ctx.lineTo(nodes[ni].x, nodes[ni].y);
    }
    if (closed && nodes.length >= 2) ctx.closePath();
    ctx.stroke();

    // Inner bevel stroke
    ctx.strokeStyle = 'rgba(255, 245, 200, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Nodes
    for (let ni = 0; ni < nodes.length; ni++) {
      const n = nodes[ni];
      ctx.fillStyle = isSel ? '#fef08a' : '#334155';
      ctx.strokeStyle = '#d4a348';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(n.x, n.y, isSel ? 5.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(ni), n.x, n.y + 0.5);
    }

    // Track motion sim dot
    if (opts.motionSim && nodes.length >= 2) {
      const pt = evalTrackPointPx(tr, opts.timeSec, 0, tr.activeByDefault !== false);
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = '#064e3b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Sensor Trigger Zones (cyan = signal only, warm amber = lighting/camera mood trigger)
  const moodTagMap: Record<string, string> = {
    sunny: 'SUNNY',
    misty_dawn: 'DAWN',
    golden_hour: 'GOLDEN',
    twilight_dusk: 'DUSK',
    alpenglow_sunset: 'SUNSET',
  };
  for (let si = 0; si < sensors.length; si++) {
    const s = sensors[si];
    const isSel = opts.selection.some((r) => r.kind === 'sensor_zone' && r.index === si);
    const isMood = Boolean(s.lightingPreset || s.cameraZoom !== undefined);
    ctx.save();
    ctx.fillStyle = isMood
      ? isSel ? 'rgba(245, 158, 11, 0.28)' : 'rgba(245, 158, 11, 0.16)'
      : isSel ? 'rgba(56, 189, 248, 0.24)' : 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = isMood
      ? isSel ? '#fef3c7' : '#f59e0b'
      : isSel ? '#e0f2fe' : '#38bdf8';
    ctx.lineWidth = isSel ? 2.2 : 1.5;
    ctx.setLineDash([5, 3]);
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeRect(s.x, s.y, s.w, s.h);
    ctx.setLineDash([]);
    ctx.fillStyle = isMood ? '#fcd34d' : '#7dd3fc';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const parts: string[] = [];
    if (s.channel) parts.push(`C${s.channel}`);
    if (s.lightingPreset) parts.push(moodTagMap[s.lightingPreset] ?? s.lightingPreset.toUpperCase());
    if (typeof s.cameraZoom === 'number' && Number.isFinite(s.cameraZoom)) {
      parts.push(`${s.cameraZoom.toFixed(2)}x`);
    }
    const label = isMood
      ? `MOOD ${parts.join(' ')}`
      : s.channel ? `SENSOR C${s.channel}` : 'SENSOR';
    ctx.fillText(label, s.x + 4, s.y + 3);
    ctx.restore();
  }

  // 3. Rider parenting dashed gold tethers (single batched stroke)
  if (uidMap && riderRefs.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    for (let i = 0; i < riderRefs.length; i++) {
      const { ref, parentUid } = riderRefs[i];
      const parentRef = uidMap.get(parentUid);
      if (!parentRef || !isVisible(parentRef.kind)) continue;
      const bChild = getEntityBoundsPx(level, ref);
      const bParent = getEntityBoundsPx(level, parentRef);
      if (!bChild || !bParent) continue;
      ctx.moveTo(bChild.x + bChild.w * 0.5, bChild.y + bChild.h * 0.5);
      ctx.lineTo(bParent.x + bParent.w * 0.5, bParent.y + bParent.h * 0.5);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4. Signal Wires (glowing color-coded Beziers with directional chevrons)
  if (uidMap && wires.length > 0) {
    for (const w of wires) {
      const fromRef = uidMap.get(w.fromUid);
      const toRef = uidMap.get(w.toUid);
      if (!fromRef || !toRef || !isVisible(fromRef.kind) || !isVisible(toRef.kind)) continue;
      const fromB = getEntityBoundsPx(level, fromRef);
      const toB = getEntityBoundsPx(level, toRef);
      if (!fromB || !toB) continue;
      const color = w.color || WIRE_ACTION_COLORS[w.action] || '#a78bfa';
      drawBezierWithChevron(
        ctx,
        fromB.x + fromB.w + 7,
        fromB.y + fromB.h * 0.5,
        toB.x + toB.w * 0.5,
        toB.y + toB.h * 0.5,
        color,
        opts.timeSec,
        false,
      );
    }
  }

  // 5. Interactive output plugs on P-Switch / Key / Sensor Zone (skip when creator-locked or tiny zoom)
  const showPlugs = hasWireSources && !opts.isCreatorLocked && (opts.zoom ?? 1) >= 0.45;
  if (showPlugs) {
    for (let i = 0; i < allRefs.length; i++) {
      const ref = allRefs[i];
      if (!WIRE_SOURCE_KINDS.has(ref.kind) || !isVisible(ref.kind)) continue;
      if (opts.layerLocked?.[getEntityLayer(ref.kind)]) continue;
      const plug = getPlugPosForRef(level, ref);
      if (!plug) continue;
      ctx.save();
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(plug.x, plug.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(plug.x, plug.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 6. Active rubber-band wire preview
  if (opts.activeWireDrag) {
    const fromPlug = getPlugPosForRef(level, opts.activeWireDrag.fromRef);
    if (fromPlug) {
      drawBezierWithChevron(
        ctx,
        fromPlug.x,
        fromPlug.y,
        opts.activeWireDrag.curX,
        opts.activeWireDrag.curY,
        '#c4b5fd',
        opts.timeSec,
        true,
      );
    }
  }
}

export function hitTestContraptionControl(
  level: LevelData,
  worldX: number,
  worldY: number,
  tol = 10,
  opts?: { layerVisible?: Record<LayerId, boolean>; layerLocked?: Record<LayerId, boolean>; isCreatorLocked?: boolean },
): ContraptionControlHit | null {
  if (opts?.isCreatorLocked) return null;
  const canInteract = (kind: EntityRef['kind']) =>
    (opts?.layerVisible ? opts.layerVisible[getEntityLayer(kind)] !== false : true) &&
    !(opts?.layerLocked?.[getEntityLayer(kind)]);
  // Check output plugs first
  for (const ref of listEntityRefs(level)) {
    if (!WIRE_SOURCE_KINDS.has(ref.kind) || !canInteract(ref.kind)) continue;
    const plug = getPlugPosForRef(level, ref);
    if (plug && Math.hypot(worldX - plug.x, worldY - plug.y) <= tol) {
      return { kind: 'wire_plug', ref, x: plug.x, y: plug.y };
    }
  }
  // Check draggable track rail nodes
  if (!canInteract('track_rail')) return null;
  const tracks = level.tracks || [];
  for (let ti = 0; ti < tracks.length; ti++) {
    const nodes = tracks[ti].nodes || [];
    for (let ni = 0; ni < nodes.length; ni++) {
      const n = nodes[ni];
      if (Math.hypot(worldX - n.x, worldY - n.y) <= tol) {
        return { kind: 'track_node', trackIndex: ti, nodeIndex: ni, x: n.x, y: n.y };
      }
    }
  }
  return null;
}

export interface SignalArc3DDescriptor {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  colorHex: number;
}

export function build3dWireArcsForSelection(
  level: LevelData,
  selection: EntityRef[],
): SignalArc3DDescriptor[] {
  const wires = level.wires || [];
  if (wires.length === 0 || selection.length === 0) return [];
  const selectedUids = new Set<string>();
  for (const ref of selection) {
    const data = getEntityData(level, ref) as { uid?: string } | null;
    if (data?.uid) selectedUids.add(data.uid);
  }
  if (selectedUids.size === 0) return [];

  const out: SignalArc3DDescriptor[] = [];
  for (const w of wires) {
    if (!selectedUids.has(w.fromUid) && !selectedUids.has(w.toUid)) continue;
    const fromRef = findEntityRefByUid(level, w.fromUid);
    const toRef = findEntityRefByUid(level, w.toUid);
    if (!fromRef || !toRef) continue;
    const fromB = getEntityBoundsPx(level, fromRef);
    const toB = getEntityBoundsPx(level, toRef);
    if (!fromB || !toB) continue;
    const hexStr = (w.color || WIRE_ACTION_COLORS[w.action] || '#a78bfa').replace('#', '');
    const colorHex = Number.parseInt(hexStr, 16);
    out.push({
      fromX: fromB.x + fromB.w * 0.5,
      fromY: fromB.y + fromB.h * 0.5,
      toX: toB.x + toB.w * 0.5,
      toY: toB.y + toB.h * 0.5,
      colorHex: Number.isFinite(colorHex) ? colorHex : 0xa78bfa,
    });
  }
  return out;
}
