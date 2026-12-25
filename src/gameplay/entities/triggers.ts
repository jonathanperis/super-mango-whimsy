/**
 * Tactile sculpted-clay Triggers Lite (`keys` locking Goal Star & timed `p_switches`).
 * Uses standard Three.js materials already compiled by the engine so WebGLPrograms delta = 0.
 */
import * as THREE from 'three';
import { FLOOR_Y, GAME_H, TILE_SIZE } from '../../level/coordinates';
import type { LightingPreset, PSwitchData, Point2D, SensorZoneData, SignalWireData } from '../../level/types';

function rectsIntersect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export interface KeyRuntimeItem {
  uid?: string;
  x: number;
  y: number;
  active: boolean;
  basePos: THREE.Vector3;
  node: THREE.Group;
  phase: number;
}

export interface PSwitchRuntimeItem {
  uid?: string;
  channel?: number;
  x: number;
  y: number;
  duration: number;
  active: boolean;
  pressed: boolean;
  basePos: THREE.Vector3;
  node: THREE.Group;
  capMesh: THREE.Mesh;
}

export interface SensorZoneRuntimeItem {
  uid?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  once: boolean;
  channel?: number;
  lightingPreset?: LightingPreset;
  cameraZoom?: number;
  fired: boolean;
  inside: boolean;
  node: THREE.Group;
}

function findTargetChannelByUid(ctx: any, uid: string): number {
  for (const fp of ctx._floatPlatforms || []) {
    if (fp?.uid === uid) return Number(fp.channel ?? 0);
  }
  for (const c of ctx._coins || []) {
    if (c?.uid === uid) return Number(c.channel ?? 0);
  }
  return 0;
}

/**
 * Evaluate effective visibility/solidity combining explicit signal wire overrides
 * and trigger channels (`0` always, `1`/`3` reveal on active, `2`/`4` hide on active).
 */
export function isEntitySignalVisible(
  ctx: any,
  uid: string | undefined,
  channel: number | undefined,
): boolean {
  if (uid && ctx._signalOverrides && ctx._signalOverrides.has(uid)) {
    return Boolean(ctx._signalOverrides.get(uid));
  }
  const ch = Number(channel ?? 0);
  if (ch === 0) return true;
  const pActive = (ctx._pSwitchTimer ?? 0) > 0;
  const chActive =
    Boolean(ctx._activeChannels?.has?.(ch)) ||
    (pActive && (Boolean(ctx._pSwitchChannels?.has?.(ch)) || ch <= 2));
  if (ch === 1 || ch === 3) return chActive;
  if (ch === 2 || ch === 4) return !chActive;
  return true;
}

export function dispatchSignalFromUid(
  ctx: any,
  fromUid: string | undefined,
  channel?: number,
  timed = false,
): void {
  // Resolve wire overrides BEFORE mutating channel sets so `toggle` observes the true pre-signal state.
  if (fromUid) {
    const wires: SignalWireData[] = ctx._wires || [];
    if (!ctx._signalOverrides) ctx._signalOverrides = new Map<string, boolean>();
    const pendingToggles: Array<{ toUid: string; nextVal: boolean }> = [];
    for (const w of wires) {
      if (w.fromUid !== fromUid) continue;
      if (w.action === 'activate_track') {
        if (ctx._trackActivated) {
          if (ctx._trackMap?.has?.(w.toUid)) {
            ctx._trackActivated.set(w.toUid, true);
          } else {
            // Allow wiring to an entity riding a track
            for (const fp of ctx._floatPlatforms || []) {
              if (fp.uid === w.toUid && fp.trackId) ctx._trackActivated.set(fp.trackId, true);
            }
            for (const s of ctx._circularSaws || []) {
              if (s.uid === w.toUid && s.trackId) ctx._trackActivated.set(s.trackId, true);
            }
            for (const sb of ctx._spikeBlocks || []) {
              if (sb.uid === w.toUid && sb.trackId) ctx._trackActivated.set(sb.trackId, true);
            }
          }
        }
        continue;
      }
      const prev = ctx._signalOverrides.has(w.toUid) ? Boolean(ctx._signalOverrides.get(w.toUid)) : undefined;
      if (w.action === 'reveal') {
        ctx._signalOverrides.set(w.toUid, true);
      } else if (w.action === 'hide') {
        ctx._signalOverrides.set(w.toUid, false);
      } else if (w.action === 'toggle') {
        const currentVis = prev !== undefined ? prev : isEntitySignalVisible(ctx, undefined, findTargetChannelByUid(ctx, w.toUid));
        pendingToggles.push({ toUid: w.toUid, nextVal: !currentVis });
      }
    }
    for (let i = 0; i < pendingToggles.length; i++) {
      ctx._signalOverrides.set(pendingToggles[i].toUid, pendingToggles[i].nextVal);
    }
  }
  const ch = Number(channel ?? 0);
  if (ch >= 1 && ch <= 4) {
    if (timed) {
      if (!ctx._pSwitchChannels) ctx._pSwitchChannels = new Set<number>();
      ctx._pSwitchChannels.add(ch);
    } else {
      if (!ctx._activeChannels) ctx._activeChannels = new Set<number>();
      ctx._activeChannels.add(ch);
    }
  }
}

export function snapshotTriggersAtCheckpoint(ctx: any): void {
  if (!ctx._checkpointKeysCollected) {
    ctx._checkpointKeysCollected = new Set<number>();
  }
  const keys = (ctx._keys ?? []) as KeyRuntimeItem[];
  for (let i = 0; i < keys.length; i++) {
    if (!keys[i].active) {
      ctx._checkpointKeysCollected.add(i);
    }
  }
}

function makeSensorFrameMesh(ctx: any, wPx: number, hPx: number, isMoodZone = false): THREE.Group {
  const g = new THREE.Group();
  const w3 = Math.max(0.4, wPx / TILE_SIZE);
  const h3 = Math.max(0.4, hPx / TILE_SIZE);
  const mat = new THREE.MeshBasicMaterial({
    color: isMoodZone ? 0xfbbf24 : 0x38bdf8,
    transparent: true,
    opacity: isMoodZone ? 0.16 : 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: isMoodZone ? 0xd97706 : 0x0284c7,
    emissive: isMoodZone ? 0x92400e : 0x0369a1,
    emissiveIntensity: 0.3,
    roughness: 0.4,
    metalness: 0.3,
  });
  const planeGeo = new THREE.PlaneGeometry(w3, h3);
  const postGeo = new THREE.BoxGeometry(0.06, h3, 0.06);
  trackDisposable(ctx, mat);
  trackDisposable(ctx, postMat);
  trackDisposable(ctx, planeGeo);
  trackDisposable(ctx, postGeo);
  const pane = new THREE.Mesh(planeGeo, mat);
  g.add(pane);
  const left = new THREE.Mesh(postGeo, postMat);
  left.position.x = -w3 * 0.5;
  const right = new THREE.Mesh(postGeo, postMat);
  right.position.x = w3 * 0.5;
  g.add(left, right);
  g.name = 'TriggerSensorZone';
  return g;
}

const KEY_W = 22;
const KEY_H = 26;
const PSWITCH_W = 28;
const PSWITCH_H = 20;
const ACTOR_Z = 0;

function trackDisposable(ctx: any, obj: { dispose?: () => void }): void {
  if (ctx._levelDisposables && obj && typeof obj.dispose === 'function') {
    ctx._levelDisposables.push(obj);
  }
}

function makeClayKeyMesh(ctx: any): THREE.Group {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xffd23f,
    metalness: 0.72,
    roughness: 0.24,
    emissive: 0x6b4700,
    emissiveIntensity: 0.35,
  });
  const ringGeo = new THREE.TorusGeometry(0.16, 0.05, 10, 18);
  const shaftGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.36, 10);
  const tooth1Geo = new THREE.BoxGeometry(0.14, 0.05, 0.05);
  const tooth2Geo = new THREE.BoxGeometry(0.1, 0.045, 0.05);
  trackDisposable(ctx, goldMat);
  trackDisposable(ctx, ringGeo);
  trackDisposable(ctx, shaftGeo);
  trackDisposable(ctx, tooth1Geo);
  trackDisposable(ctx, tooth2Geo);
  const ring = new THREE.Mesh(ringGeo, goldMat);
  ring.position.set(0, 0.16, 0);
  const shaft = new THREE.Mesh(shaftGeo, goldMat);
  shaft.position.set(0, -0.1, 0);
  const tooth1 = new THREE.Mesh(tooth1Geo, goldMat);
  tooth1.position.set(0.08, -0.22, 0);
  const tooth2 = new THREE.Mesh(tooth2Geo, goldMat);
  tooth2.position.set(0.06, -0.13, 0);
  g.add(ring, shaft, tooth1, tooth2);
  g.name = 'TriggerClayKey';
  return g;
}

function makeClayPSwitchMesh(ctx: any): { group: THREE.Group; cap: THREE.Mesh } {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.2,
    roughness: 0.65,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    metalness: 0.18,
    roughness: 0.32,
    emissive: 0x0369a1,
    emissiveIntensity: 0.35,
  });
  const baseGeo = new THREE.CylinderGeometry(0.32, 0.36, 0.14, 16);
  const capGeo = new THREE.CylinderGeometry(0.24, 0.26, 0.2, 16);
  trackDisposable(ctx, baseMat);
  trackDisposable(ctx, capMat);
  trackDisposable(ctx, baseGeo);
  trackDisposable(ctx, capGeo);
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.position.set(0, 0.07, 0);
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.position.set(0, 0.22, 0);
  group.add(base, cap);
  group.name = 'TriggerPSwitch';
  return { group, cap };
}

export function spawnTriggers(
  ctx: any,
  level: {
    keys?: Point2D[];
    p_switches?: PSwitchData[];
    sensors?: SensorZoneData[];
    wires?: SignalWireData[];
  },
): void {
  ctx._keys = [];
  ctx._pSwitches = [];
  ctx._sensors = [];
  ctx._wires = Array.isArray(level.wires) ? level.wires : [];
  ctx._signalOverrides = new Map<string, boolean>();
  ctx._activeChannels = new Set<number>();
  ctx._pSwitchChannels = new Set<number>();
  ctx._checkpointKeysCollected = new Set<number>();
  ctx._keysCollected = 0;
  ctx._pSwitchTimer = 0;
  ctx._pSwitchDuration = 8;
  ctx._pSwitchWarnTick = 0;

  const rawKeys = Array.isArray(level.keys) ? level.keys : [];
  for (let i = 0; i < rawKeys.length; i++) {
    const k = rawKeys[i];
    const x3 = (k.x + KEY_W * 0.5) / TILE_SIZE;
    const y3 = (GAME_H - (k.y + KEY_H * 0.5)) / TILE_SIZE;
    const node = makeClayKeyMesh(ctx);
    const basePos = new THREE.Vector3(x3, y3, ACTOR_Z + 0.08);
    node.position.copy(basePos);
    ctx.group.add(node);
    ctx._keys.push({
      uid: k.uid,
      x: k.x,
      y: k.y,
      active: true,
      basePos,
      node,
      phase: i * 1.13,
    } as KeyRuntimeItem);
  }

  const rawSwitches = Array.isArray(level.p_switches) ? level.p_switches : [];
  for (let i = 0; i < rawSwitches.length; i++) {
    const sw = rawSwitches[i];
    const swY = Number.isFinite(sw.y) ? sw.y : FLOOR_Y - PSWITCH_H;
    const x3 = (sw.x + PSWITCH_W * 0.5) / TILE_SIZE;
    const y3 = (GAME_H - swY - PSWITCH_H) / TILE_SIZE;
    const { group, cap } = makeClayPSwitchMesh(ctx);
    const basePos = new THREE.Vector3(x3, y3, ACTOR_Z + 0.05);
    group.position.copy(basePos);
    ctx.group.add(group);
    ctx._pSwitches.push({
      uid: sw.uid,
      channel: sw.channel,
      x: sw.x,
      y: swY,
      duration: Math.max(2, Math.min(30, Number(sw.duration ?? 8))),
      active: true,
      pressed: false,
      basePos,
      node: group,
      capMesh: cap,
    } as PSwitchRuntimeItem);
  }

  const rawSensors = Array.isArray(level.sensors) ? level.sensors : [];
  for (let i = 0; i < rawSensors.length; i++) {
    const s = rawSensors[i];
    const w = Math.max(16, Number(s.w ?? 64));
    const h = Math.max(16, Number(s.h ?? 64));
    const isMoodZone = Boolean(s.lightingPreset || s.cameraZoom !== undefined);
    const node = makeSensorFrameMesh(ctx, w, h, isMoodZone);
    node.position.set(
      (s.x + w * 0.5) / TILE_SIZE,
      (GAME_H - (s.y + h * 0.5)) / TILE_SIZE,
      ACTOR_Z - 0.05,
    );
    ctx.group.add(node);
    ctx._sensors.push({
      uid: s.uid,
      x: s.x,
      y: s.y,
      w,
      h,
      once: s.once !== false,
      channel: s.channel,
      lightingPreset: s.lightingPreset,
      cameraZoom: s.cameraZoom,
      fired: false,
      inside: false,
      node,
    } as SensorZoneRuntimeItem);
  }
}

export function resetTriggersInPlace(ctx: any, preserveCheckpointKeys = false): void {
  ctx._pSwitchTimer = 0;
  ctx._pSwitchWarnTick = 0;
  ctx._signalOverrides?.clear?.();
  ctx._activeChannels?.clear?.();
  ctx._pSwitchChannels?.clear?.();
  if (!preserveCheckpointKeys) {
    ctx._checkpointKeysCollected?.clear?.();
  }
  const savedKeys: Set<number> | undefined = preserveCheckpointKeys ? ctx._checkpointKeysCollected : undefined;
  let keptCollected = 0;
  for (const s of (ctx._sensors ?? []) as SensorZoneRuntimeItem[]) {
    s.fired = false;
    s.inside = false;
  }
  const keys = (ctx._keys ?? []) as KeyRuntimeItem[];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (savedKeys?.has(i)) {
      k.active = false;
      k.node.visible = false;
      keptCollected += 1;
    } else {
      k.active = true;
      k.node.visible = true;
      k.node.position.copy(k.basePos);
    }
  }
  ctx._keysCollected = keptCollected;
  for (const sw of (ctx._pSwitches ?? []) as PSwitchRuntimeItem[]) {
    sw.active = true;
    sw.pressed = false;
    sw.capMesh.position.y = 0.22;
    const mat = sw.capMesh.material as THREE.MeshStandardMaterial;
    mat.color.setHex(0x38bdf8);
    mat.emissiveIntensity = 0.35;
  }
}

export function updateTriggers(ctx: any, dt: number, t: number): void {
  if ((ctx._pSwitchTimer ?? 0) > 0) {
    ctx._pSwitchTimer = Math.max(0, ctx._pSwitchTimer - dt);
    if (ctx._pSwitchTimer > 0 && ctx._pSwitchTimer <= 2.0) {
      ctx._pSwitchWarnTick = (ctx._pSwitchWarnTick ?? 0) - dt;
      if (ctx._pSwitchWarnTick <= 0) {
        ctx._pSwitchWarnTick = 0.45;
        ctx.audio?.playUiClick?.();
      }
    }
    if (ctx._pSwitchTimer === 0) {
      ctx._pSwitchWarnTick = 0;
      ctx._pSwitchChannels?.clear?.();
      for (const sw of (ctx._pSwitches ?? []) as PSwitchRuntimeItem[]) {
        if (sw.pressed) {
          sw.pressed = false;
          sw.capMesh.position.y = 0.22;
          const mat = sw.capMesh.material as THREE.MeshStandardMaterial;
          mat.color.setHex(0x38bdf8);
          mat.emissiveIntensity = 0.35;
        }
      }
    }
  }
  for (const k of (ctx._keys ?? []) as KeyRuntimeItem[]) {
    if (!k.active) continue;
    k.node.position.y = k.basePos.y + Math.sin(t * 2.9 + k.phase) * 0.08;
    k.node.rotation.y = t * 1.9 + k.phase;
  }
}

const _tmpRect = { x: 0, y: 0, w: 0, h: 0 };

export function checkTriggerCollisions(ctx: any, phit: { x: number; y: number; w: number; h: number }): void {
  for (const k of (ctx._keys ?? []) as KeyRuntimeItem[]) {
    if (!k.active) continue;
    _tmpRect.x = k.x;
    _tmpRect.y = k.y;
    _tmpRect.w = KEY_W;
    _tmpRect.h = KEY_H;
    if (rectsIntersect(phit, _tmpRect)) {
      k.active = false;
      k.node.visible = false;
      ctx._keysCollected = (ctx._keysCollected ?? 0) + 1;
      const p = k.node.position;
      ctx.particles?.emitSparkle?.(p.x, p.y, p.z, 14, 0xffd23f);
      ctx.particles?.emitPopup?.(p.x, p.y + 0.16, p.z, 'KEY!', '#ffe252', 1.08);
      ctx.audio?.playStar?.(ctx._audioPan?.(p.x) ?? 0);
      dispatchSignalFromUid(ctx, k.uid);
      ctx.callbacks?.onKeyCollected?.(ctx._keysCollected, (ctx._keys ?? []).length);
    }
  }

  for (const sw of (ctx._pSwitches ?? []) as PSwitchRuntimeItem[]) {
    if (sw.pressed) continue;
    _tmpRect.x = sw.x;
    _tmpRect.y = sw.y;
    _tmpRect.w = PSWITCH_W;
    _tmpRect.h = PSWITCH_H;
    if (rectsIntersect(phit, _tmpRect)) {
      sw.pressed = true;
      sw.capMesh.position.y = 0.09;
      const mat = sw.capMesh.material as THREE.MeshStandardMaterial;
      mat.color.setHex(0xfacc15);
      mat.emissiveIntensity = 0.65;
      dispatchSignalFromUid(ctx, sw.uid, sw.channel, true);
      ctx._pSwitchTimer = sw.duration;
      ctx._pSwitchDuration = sw.duration;
      ctx._pSwitchWarnTick = 0;
      const p = sw.node.position;
      ctx.particles?.emitSparkle?.(p.x, p.y + 0.18, p.z, 16, 0x38bdf8);
      ctx.particles?.emitPopup?.(p.x, p.y + 0.34, p.z, `P-SWITCH ${sw.duration}s!`, '#7dd3fc', 1.06);
      ctx.audio?.playCheckpoint?.(ctx._audioPan?.(p.x) ?? 0);
      ctx.callbacks?.onPSwitchActivated?.(sw.duration);
    }
  }

  for (const s of (ctx._sensors ?? []) as SensorZoneRuntimeItem[]) {
    _tmpRect.x = s.x;
    _tmpRect.y = s.y;
    _tmpRect.w = s.w;
    _tmpRect.h = s.h;
    const hit = rectsIntersect(phit, _tmpRect);
    if (hit && !s.inside && !(s.once && s.fired)) {
      s.fired = true;
      dispatchSignalFromUid(ctx, s.uid, s.channel);
      if (s.lightingPreset || s.cameraZoom !== undefined) {
        ctx.callbacks?.onSensorMoodChange?.({
          lightingPreset: s.lightingPreset,
          cameraZoom: s.cameraZoom,
        });
      }
      const p = s.node.position;
      ctx.particles?.emitSparkle?.(
        p.x,
        p.y,
        p.z + 0.1,
        10,
        s.lightingPreset || s.cameraZoom !== undefined ? 0xfbbf24 : 0x38bdf8,
      );
      ctx.audio?.playUiClick?.();
    }
    s.inside = hit;
  }
}
