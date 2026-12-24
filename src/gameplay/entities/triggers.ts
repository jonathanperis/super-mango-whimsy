/**
 * Tactile sculpted-clay Triggers Lite (`keys` locking Goal Star & timed `p_switches`).
 * Uses standard Three.js materials already compiled by the engine so WebGLPrograms delta = 0.
 */
import * as THREE from 'three';
import { FLOOR_Y, GAME_H, TILE_SIZE } from '../../level/coordinates';
import type { PSwitchData, Point2D } from '../../level/types';

function rectsIntersect(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export interface KeyRuntimeItem {
  x: number;
  y: number;
  active: boolean;
  basePos: THREE.Vector3;
  node: THREE.Group;
  phase: number;
}

export interface PSwitchRuntimeItem {
  x: number;
  y: number;
  duration: number;
  active: boolean;
  pressed: boolean;
  basePos: THREE.Vector3;
  node: THREE.Group;
  capMesh: THREE.Mesh;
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

export function spawnTriggers(ctx: any, level: { keys?: Point2D[]; p_switches?: PSwitchData[] }): void {
  ctx._keys = [];
  ctx._pSwitches = [];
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
    const x3 = (sw.x + PSWITCH_W * 0.5) / TILE_SIZE;
    const y3 = (GAME_H - (Number.isFinite(sw.y) ? sw.y : FLOOR_Y - PSWITCH_H) - PSWITCH_H) / TILE_SIZE;
    const { group, cap } = makeClayPSwitchMesh(ctx);
    const basePos = new THREE.Vector3(x3, y3, ACTOR_Z + 0.05);
    group.position.copy(basePos);
    ctx.group.add(group);
    ctx._pSwitches.push({
      x: sw.x,
      y: sw.y,
      duration: Math.max(2, Math.min(30, Number(sw.duration ?? 8))),
      active: true,
      pressed: false,
      basePos,
      node: group,
      capMesh: cap,
    } as PSwitchRuntimeItem);
  }
}

export function resetTriggersInPlace(ctx: any): void {
  ctx._keysCollected = 0;
  ctx._pSwitchTimer = 0;
  ctx._pSwitchWarnTick = 0;
  for (const k of (ctx._keys ?? []) as KeyRuntimeItem[]) {
    k.active = true;
    k.node.visible = true;
    k.node.position.copy(k.basePos);
  }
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
}
