import { describe, expect, test } from 'bun:test';
import { evaluateClearCondition } from '../src/level/clearConditions';
import { createBlankLevel, decodeLevelShareCode, encodeLevelShareCode } from '../src/level/codec';
import { MAX_PACK_STAGES, normalizeCoursePack } from '../src/level/packCodec';
import { EditorStore } from '../src/editor/state';
import {
  GamepadStudioController,
  RADIAL_WHEEL_ITEMS,
  mapControllerGlyphs,
  resolveRadialWheelIndex,
} from '../src/editor/gamepadStudio';
import { CoursePackRunner, computePackVerifySignature } from '../src/editor/packRunner';

describe('Phase 3 Editor Power Pass', () => {
  test('evaluates keys and all 5 Clear Conditions consistently', () => {
    const base = createBlankLevel({ id: 'cc1', par_time: 30, clear_condition: 'reach_goal' });
    const okState = {
      keysCollected: 0,
      totalKeys: 0,
      wonderCoinsCollected: 0,
      totalWonderCoins: 3,
      damageTaken: 0,
      elapsedSec: 20,
      enemiesRemaining: 2,
    };
    expect(evaluateClearCondition(base, okState).allowed).toBe(true);
    expect(evaluateClearCondition(base, { ...okState, totalKeys: 2, keysCollected: 1 }).allowed).toBe(false);
    expect(evaluateClearCondition({ ...base, clear_condition: 'all_wonder_coins' }, okState).allowed).toBe(false);
    expect(evaluateClearCondition({ ...base, clear_condition: 'all_wonder_coins' }, { ...okState, wonderCoinsCollected: 3 }).allowed).toBe(true);
    expect(evaluateClearCondition({ ...base, clear_condition: 'no_damage' }, { ...okState, damageTaken: 1 }).allowed).toBe(false);
    expect(evaluateClearCondition({ ...base, clear_condition: 'speedrun_par' }, { ...okState, elapsedSec: 31 }).allowed).toBe(false);
    expect(evaluateClearCondition({ ...base, clear_condition: 'clear_all_enemies' }, okState).allowed).toBe(false);
    expect(evaluateClearCondition({ ...base, clear_condition: 'clear_all_enemies' }, { ...okState, enemiesRemaining: 0 }).allowed).toBe(true);
  });

  test('round-trips clear_condition, keys, p_switches, and atmosphere overrides via smw1z', async () => {
    const level = createBlankLevel({
      id: 'power_stage',
      name: 'Power Stage',
      clear_condition: 'no_damage',
      keys: [{ x: 180, y: 180 }],
      p_switches: [{ x: 260, y: 232, duration: 12 }],
      atmosphere: {
        skyTop: '#112233',
        skyHorizon: '#ff9944',
        fogColor: '#223344',
        sunAngleDeg: 55,
        strataHumus: '#445566',
      },
    });
    const code = await encodeLevelShareCode(level);
    const decoded = await decodeLevelShareCode(code);
    expect(decoded.clear_condition).toBe('no_damage');
    expect(decoded.keys).toEqual([{ x: 180, y: 180 }]);
    expect(decoded.p_switches).toEqual([{ x: 260, y: 232, duration: 12 }]);
    expect(decoded.atmosphere).toEqual(level.atmosphere);
  });

  test('supports 20-stage course packs with shared rules, death heatmap, and best-clear ghost', () => {
    expect(MAX_PACK_STAGES).toBe(20);
    const pack = normalizeCoursePack({
      id: 'p20',
      name: 'Twenty',
      sharedLives: 7,
      scorePerLife: 2500,
      stages: Array.from({ length: 25 }, (_, i) => ({ id: `st_${i}`, name: `Stage ${i}` })),
    });
    expect(pack.stages.length).toBe(20);
    expect(pack.sharedLives).toBe(7);
    expect(pack.scorePerLife).toBe(2500);

    const store = new EditorStore(createBlankLevel({ id: 'hm' }));
    store.recordDeathPoint({ x: 200, y: 240, cause: 'gap', tSec: 4.5 });
    expect(store.deathHeatmap.length).toBe(1);
    store.clearDeathHeatmap();
    expect(store.deathHeatmap.length).toBe(0);

    store.setBestClearGhost([{ x: 64, y: 252, vx: 0, vy: 0, onGround: true, wonder: false, t: 0 }]);
    expect(store.bestClearGhost.length).toBe(1);

    const kRef = store.addEntity('key', 160, 180);
    const pRef = store.addEntity('p_switch', 240, 232);
    expect(kRef?.kind).toBe('key');
    expect(pRef?.kind).toBe('p_switch');
    expect(store.level.keys?.length).toBe(1);
    expect(store.level.p_switches?.length).toBe(1);
  });

  test('maps Steam Input controller glyphs and drives Studio gamepad actions cleanly', () => {
    expect(mapControllerGlyphs('SteamDeckController').family).toBe('steam_deck');
    expect(mapControllerGlyphs('PS5Controller').confirm).toBe('Cross');
    expect(mapControllerGlyphs('SwitchProController').confirm).toBe('B');
    expect(mapControllerGlyphs('XBoxOneController').confirm).toBe('A');

    const log: string[] = [];
    const ctrl = new GamepadStudioController({
      isPlaying: () => false,
      isModalOpen: () => false,
      closeModal: () => log.push('close'),
      getGridSnapPx: () => 16,
      moveCursor: (dx, dy) => log.push(`move:${Math.round(dx)},${Math.round(dy)}`),
      panCamera: (dx) => log.push(`pan:${Math.round(dx)}`),
      zoomBy: () => log.push('zoom'),
      confirmAtCursor: () => log.push('confirm'),
      eraseAtCursor: () => log.push('erase'),
      cycleTool: () => log.push('tool'),
      cycleBrush: (d) => log.push(`brush:${d}`),
      toggleRadialWheel: () => log.push('wheel'),
      togglePlaytest: () => log.push('playtest'),
      renameStage: () => {},
      getStageName: () => 'Test',
    });

    const mkPad = (pressedIdx: number[]) => ({
      axes: [1, 0, 0, 0],
      buttons: Array.from({ length: 16 }, (_, i) => ({
        pressed: pressedIdx.includes(i),
        value: pressedIdx.includes(i) ? 1 : 0,
      })),
    }) as unknown as Gamepad;

    ctrl.pollOnce(0.1, mkPad([0, 2, 5]));
    expect(log).toContain('confirm');
    expect(log).toContain('wheel');
    expect(log).toContain('brush:1');
    ctrl.dispose();
  });

  test('routes 2D stick movement, radial wheel gating, and glyph change callback cleanly', () => {
    expect(RADIAL_WHEEL_ITEMS.length).toBe(8);
    expect(resolveRadialWheelIndex(0, -1, 8)).toBe(0);
    expect(resolveRadialWheelIndex(1, 0, 8)).toBe(2);
    expect(resolveRadialWheelIndex(0, 1, 8)).toBe(4);
    expect(resolveRadialWheelIndex(-1, 0, 8)).toBe(6);
    expect(resolveRadialWheelIndex(0.1, 0.1, 8)).toBeNull();

    let wheelOpen = false;
    let lastMove = [0, 0];
    let aimed = [0, 0];
    let glyphsSeen = '';
    let confirmedWheel = false;
    const ctrl = new GamepadStudioController(
      {
        isPlaying: () => false,
        isModalOpen: () => wheelOpen,
        closeModal: () => { wheelOpen = false; },
        getGridSnapPx: () => 16,
        moveCursor: (dx, dy) => { lastMove = [Math.round(dx), Math.round(dy)]; },
        panCamera: () => {},
        zoomBy: () => {},
        confirmAtCursor: () => { throw new Error('should not confirm cursor when wheel open'); },
        eraseAtCursor: () => {},
        cycleTool: () => {},
        cycleBrush: () => {},
        toggleRadialWheel: () => { wheelOpen = !wheelOpen; },
        isRadialWheelOpen: () => wheelOpen,
        aimRadialWheel: (lx, ly) => { aimed = [lx, ly]; },
        confirmRadialWheel: () => { confirmedWheel = true; wheelOpen = false; },
        closeRadialWheel: () => { wheelOpen = false; },
        togglePlaytest: () => {},
        renameStage: () => {},
        getStageName: () => 'Test',
      },
      (g) => { glyphsSeen = g.family; },
    );
    const pad = (axes: number[], pressed: number[], id = 'Sony DualSense Wireless Controller') => ({
      id,
      axes,
      buttons: Array.from({ length: 16 }, (_, i) => ({
        pressed: pressed.includes(i),
        value: pressed.includes(i) ? 1 : 0,
      })),
    }) as unknown as Gamepad;

    ctrl.pollOnce(0.1, pad([1, -0.5, 0, 0], []));
    expect(glyphsSeen).toBe('playstation');
    expect(lastMove[0]).toBeGreaterThan(0);
    expect(lastMove[1]).toBeLessThan(0);

    ctrl.pollOnce(0.1, pad([0, 0, 0, 0], [2]));
    expect(wheelOpen).toBe(true);
    ctrl.pollOnce(0.1, pad([0, 1, 0, 0], []));
    expect(aimed).toEqual([0, 1]);
    ctrl.pollOnce(0.1, pad([0, 1, 0, 0], [0]));
    expect(confirmedWheel).toBe(true);
    expect(wheelOpen).toBe(false);
    ctrl.dispose();
  });

  test('CoursePackRunner advances sequentially, grants 1-UPs, and tracks game over', () => {
    const pack = normalizeCoursePack({
      id: 'runner_pack',
      name: 'Runner Trio',
      sharedLives: 2,
      scorePerLife: 600,
      stages: [
        createBlankLevel({ id: 'r1', name: 'One' }),
        createBlankLevel({ id: 'r2', name: 'Two' }),
        createBlankLevel({ id: 'r3', name: 'Three' }),
      ],
    });
    const sig1 = computePackVerifySignature(pack);
    const sig2 = computePackVerifySignature(normalizeCoursePack({ ...pack, name: 'Renamed' }));
    expect(sig1).toBe(sig2);

    const runner = new CoursePackRunner();
    const s0 = runner.start(pack);
    expect(s0.livesRemaining).toBe(2);
    expect(s0.stageIndex).toBe(0);

    const c1 = runner.onStageCleared(10, 2); // +700 => 1-UP!
    expect(c1.done).toBe(false);
    expect(c1.snapshot.gotExtraLife).toBe(true);
    expect(c1.snapshot.livesRemaining).toBe(3);

    expect(runner.advanceToNextStage()?.id).toBe('r2');
    const c2 = runner.onStageCleared(12, 1);
    expect(c2.done).toBe(false);
    expect(runner.advanceToNextStage()?.id).toBe('r3');
    const c3 = runner.onStageCleared(15, 0);
    expect(c3.done).toBe(true);
    expect(c3.snapshot.status).toBe('pack_clear');

    runner.start(pack);
    expect(runner.onPlayerDeath().gameOver).toBe(false);
    expect(runner.onPlayerDeath().gameOver).toBe(true);
    expect(runner.getSnapshot()?.status).toBe('game_over');
  });
});
