import { describe, expect, test } from 'bun:test';
import { GamepadStudioController, type GamepadStudioHost } from '../src/editor/gamepadStudio';
import { EditorStore } from '../src/editor/state';
import { createBlankLevel } from '../src/level/codec';

function fakePad(buttonsPressed: number[] = [], axes: number[] = [0, 0, 0, 0]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, idx) => {
    const down = buttonsPressed.includes(idx);
    return { pressed: down, touched: down, value: down ? 1 : 0 };
  });
  return {
    id: 'Steam Deck Controller',
    index: 0,
    connected: true,
    timestamp: 0,
    mapping: 'standard',
    axes,
    buttons,
    hapticActuators: [],
    vibrationActuator: null,
  } as unknown as Gamepad;
}

describe('Zero-mouse gamepad modal navigation', () => {
  test('D-pad/stick cycle focus with hold repeat throttle, A activates, LB/RB switch tabs, B closes, canvas stays gated', () => {
    const log: string[] = [];
    let modalOpen = true;
    const host: GamepadStudioHost = {
      isPlaying: () => false,
      isModalOpen: () => modalOpen,
      closeModal: () => {
        log.push('close');
        modalOpen = false;
      },
      navigateModal: (dir) => log.push(`nav:${dir}`),
      activateModalFocus: () => log.push('activate'),
      cycleModalTab: (delta) => log.push(`tab:${delta}`),
      getGridSnapPx: () => 16,
      moveCursor: () => log.push('cursor'),
      panCamera: () => log.push('pan'),
      zoomBy: () => log.push('zoom'),
      confirmAtCursor: () => log.push('confirm'),
      eraseAtCursor: () => log.push('erase'),
      cycleTool: () => log.push('tool'),
      cycleBrush: () => log.push('brush'),
      toggleRadialWheel: () => log.push('radial'),
      togglePlaytest: () => log.push('play'),
      renameStage: () => {},
      getStageName: () => 'Test',
    };

    const ctrl = new GamepadStudioController(host);

    // Fresh D-pad down fires immediately
    ctrl.pollOnce(0.016, fakePad([13]));
    expect(log).toEqual(['nav:next']);

    // Holding D-pad down within initial 0.28s cooldown does NOT repeat yet
    ctrl.pollOnce(0.1, fakePad([13]));
    expect(log).toEqual(['nav:next']);

    // After cooldown expires it repeats at ~0.14s cadence
    ctrl.pollOnce(0.2, fakePad([13]));
    expect(log).toEqual(['nav:next', 'nav:next']);

    // Release -> left stick up fires 'prev'
    ctrl.pollOnce(0.016, fakePad([]));
    ctrl.pollOnce(0.016, fakePad([], [0, -0.8, 0, 0]));
    expect(log).toEqual(['nav:next', 'nav:next', 'nav:prev']);

    // LB / RB cycle tabs, A activates, B closes (and canvas actions never fire!)
    ctrl.pollOnce(0.016, fakePad([4]));
    ctrl.pollOnce(0.016, fakePad([5]));
    ctrl.pollOnce(0.016, fakePad([0]));
    ctrl.pollOnce(0.016, fakePad([1]));
    expect(log).toEqual([
      'nav:next',
      'nav:next',
      'nav:prev',
      'tab:-1',
      'tab:1',
      'activate',
      'close',
    ]);
    expect(modalOpen).toBe(false);
    ctrl.dispose();
  });
});

describe('EditorStore cached undo serialization & byte cap', () => {
  test('100 mutations on a 20-screen course round-trip cleanly via undo/redo and stay within byte cap', () => {
    const base = createBlankLevel({
      id: 'undo_20scr',
      name: '20 Screen Undo Bench',
      screen_count: 20,
    });
    const store = new EditorStore(base);
    const initialCoins = store.level.coins.length;

    const t0 = performance.now();
    for (let i = 0; i < 100; i++) {
      store.addEntity('coin', 120 + i * 24, 160);
    }
    const elapsedMs = performance.now() - t0;
    expect(store.level.coins.length).toBe(initialCoins + 100);
    expect(store.undoStack.length).toBe(100);
    expect(elapsedMs).toBeLessThan(3000);

    // Total stored undo bytes remain bounded below 4 MB + overhead
    const totalBytes = store.undoStack.reduce((sum, s) => sum + s.length, 0);
    expect(totalBytes).toBeLessThanOrEqual(4 * 1024 * 1024);

    // Full undo/redo round-trip preserves exact coin counts
    for (let i = 0; i < 100; i++) {
      expect(store.undo()).toBe(true);
    }
    expect(store.level.coins.length).toBe(initialCoins);
    for (let i = 0; i < 100; i++) {
      expect(store.redo()).toBe(true);
    }
    expect(store.level.coins.length).toBe(initialCoins + 100);
  });
});
