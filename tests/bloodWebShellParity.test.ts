import { describe, expect, test } from 'bun:test';
import {
  MICRO_ARMOR_CRACK,
  MICRO_ENEMY_HP_SHIFT,
  MICRO_GUARDIAN_DEFEATED,
  MICRO_GUARDIAN_HIT,
} from '../src/web-blood/audio';
import { formatEnemyStompPopup, projectWorldToScreenWithCamera } from '../src/web-blood/shellHelpers';
import { parseBloodLaunchParams } from '../src/web-blood/urlParams';

describe('Blood Web shell parity helpers (Wave 19a)', () => {
  test('parseBloodLaunchParams handles lighting, clean HUD, biome aliases, and editKey', () => {
    const valid = parseBloodLaunchParams(
      '?lighting=golden_hour&clean=1&world=canopy_glade&stage=magma_basalt&backend=webgpu',
      '#editKey=secret-123',
    );
    expect(valid.lighting).toBe('golden_hour');
    expect(valid.clean).toBe(true);
    expect(valid.world).toBe('canopy_glade');
    expect(valid.stage).toBe('magma_basalt');
    expect(valid.backend).toBe('webgpu');
    expect(valid.editKey).toBe('secret-123');

    const invalid = parseBloodLaunchParams('?lighting=neon&clean=0', '');
    expect(invalid.lighting).toBeNull();
    expect(invalid.clean).toBe(false);
    expect(invalid.backend).toBe('auto');
  });

  test('formatEnemyStompPopup matches canonical Three.js stomp combo and Guardian labels', () => {
    expect(formatEnemyStompPopup(0, 0, false)).toBeNull();

    expect(formatEnemyStompPopup(1, 0, true)).toEqual({
      text: '+100',
      color: '#ffe85c',
      scale: 1.0,
      isComboOneUp: false,
      isNonLethalHit: false,
    });
    expect(formatEnemyStompPopup(2, 0, true)).toEqual({
      text: '×2 +200',
      color: '#68f0ff',
      scale: 1.15,
      isComboOneUp: false,
      isNonLethalHit: false,
    });
    expect(formatEnemyStompPopup(3, 0, true)).toEqual({
      text: '×3 +400',
      color: '#ff85ea',
      scale: 1.15,
      isComboOneUp: false,
      isNonLethalHit: false,
    });
    expect(formatEnemyStompPopup(4, 0, true)).toEqual({
      text: '×4 SUPER!',
      color: '#ff85ea',
      scale: 1.15,
      isComboOneUp: true,
      isNonLethalHit: false,
    });

    const bossDefeat = formatEnemyStompPopup(4, MICRO_GUARDIAN_DEFEATED, true);
    expect(bossDefeat).toEqual({
      text: '+1000 GUARDIAN DEFEATED!',
      color: '#ffd94a',
      scale: 1.25,
      isComboOneUp: true,
      isNonLethalHit: false,
    });

    const bossHit = formatEnemyStompPopup(1, MICRO_GUARDIAN_HIT | (2 << MICRO_ENEMY_HP_SHIFT), false);
    expect(bossHit).toEqual({
      text: 'GUARDIAN HIT! (2 HP)',
      color: '#ffda55',
      scale: 1.12,
      isComboOneUp: false,
      isNonLethalHit: true,
    });

    const armorHit = formatEnemyStompPopup(1, MICRO_ARMOR_CRACK | (1 << MICRO_ENEMY_HP_SHIFT), false);
    expect(armorHit).toEqual({
      text: 'ARMOR CRACK! (1 HP)',
      color: '#ffda55',
      scale: 1.12,
      isComboOneUp: false,
      isNonLethalHit: true,
    });
  });

  test('projectWorldToScreenWithCamera uses live camera framing and clamps behind-camera points', () => {
    const fallback = projectWorldToScreenWithCamera(4.35, 3.0, 0.22, 1280, 720, {
      eyeX: 0,
      eyeY: 5.6,
      eyeZ: 0,
      tgtX: 4.35,
      tgtY: 2.4,
      fovy: 0,
      fallbackCamX: 4.35,
    });
    const zoomedPortrait = projectWorldToScreenWithCamera(4.35, 3.0, 0.22, 390, 844, {
      eyeX: 5.1,
      eyeY: 7.2,
      eyeZ: 18.0,
      tgtX: 4.8,
      tgtY: 3.1,
      fovy: 46,
      fallbackCamX: 4.35,
    });
    const shifted = projectWorldToScreenWithCamera(4.35, 3.0, 0.22, 1280, 720, {
      eyeX: 6.35,
      eyeY: 5.6,
      eyeZ: 10.0,
      tgtX: 6.35,
      tgtY: 2.4,
      fovy: 28,
      fallbackCamX: 4.35,
    });
    expect(shifted.x).toBeLessThan(fallback.x - 100);
    expect(zoomedPortrait.x).toBeGreaterThanOrEqual(48);
    expect(zoomedPortrait.x).toBeLessThanOrEqual(342);
    expect(zoomedPortrait.y).toBeGreaterThanOrEqual(64);
    expect(zoomedPortrait.y).toBeLessThanOrEqual(780);

    const behind = projectWorldToScreenWithCamera(4.35, 3.0, 20.0, 1280, 720, {
      eyeX: 4.35,
      eyeY: 5.6,
      eyeZ: 13.0,
      tgtX: 4.35,
      tgtY: 2.4,
      fovy: 28,
      fallbackCamX: 4.35,
    });
    expect(behind).toEqual({ x: 640, y: Math.round(720 * 0.42 * 1000) / 1000 });
  });
});
