import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GamepadStudioController, type GamepadStudioHost } from '../src/editor/gamepadStudio';

function makePad(pressedBtns: number[], axes: number[] = [0, 0, 0, 0]): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: pressedBtns.includes(i),
    touched: pressedBtns.includes(i),
    value: pressedBtns.includes(i) ? 1 : 0,
  }));
  return {
    id: 'SteamDeckController',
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

function makeMockHost(overrides: Partial<GamepadStudioHost> = {}) {
  const log: string[] = [];
  const host: GamepadStudioHost = {
    isPlaying: () => false,
    isModalOpen: () => false,
    closeModal: () => { log.push('closeModal'); },
    getGridSnapPx: () => 16,
    moveCursor: (dx, dy) => { log.push(`move:${Math.round(dx)},${Math.round(dy)}`); },
    panCamera: () => {},
    zoomBy: () => {},
    confirmAtCursor: () => { log.push('confirm'); },
    beginConfirmHoldAtCursor: () => { log.push('beginHold'); return true; },
    dragConfirmHoldAtCursor: () => { log.push('dragHold'); },
    endConfirmHoldAtCursor: () => { log.push('endHold'); },
    eraseAtCursor: () => { log.push('erase'); },
    cycleTool: () => {},
    cycleBrush: (d) => { log.push(`brush:${d}`); },
    isPrefabToolActive: () => false,
    cyclePrefab: (d) => { log.push(`prefab:${d}`); },
    toggleWireLinkAtCursor: () => { log.push('wire'); },
    addTrackNodeAtCursor: () => { log.push('trackNode'); },
    toggleRadialWheel: () => { log.push('wheel'); },
    togglePlaytest: () => { log.push('playtest'); },
    pauseToEditHere: () => { log.push('pauseEditHere'); },
    togglePhysicsDebug: () => { log.push('physicsDebug'); },
    cycleSlowMo: () => { log.push('slowMo'); },
    renameStage: () => {},
    getStageName: () => 'Test',
    ...overrides,
  };
  return { host, log };
}

describe('Milestone 6 — Steam Deck Gamepad Parity', () => {
  test('supports hold-confirm click-drag sizing via A button + stick', () => {
    const { host, log } = makeMockHost();
    const ctrl = new GamepadStudioController(host);
    ctrl.pollOnce(0.1, makePad([0], [0, 0])); // press A -> beginHold
    ctrl.pollOnce(0.1, makePad([0], [0.8, 0])); // hold A + stick -> dragHold
    ctrl.pollOnce(0.1, makePad([], [0, 0])); // release A -> endHold
    expect(log).toContain('beginHold');
    expect(log).toContain('dragHold');
    expect(log).toContain('endHold');
    ctrl.dispose();
  });

  test('wires L3 wire linking, R3 track node append, and L1/R1 prefab cycling', () => {
    const { host, log } = makeMockHost({ isPrefabToolActive: () => true });
    const ctrl = new GamepadStudioController(host);
    ctrl.pollOnce(0.05, makePad([10])); // L3
    ctrl.pollOnce(0.05, makePad([]));
    ctrl.pollOnce(0.05, makePad([11])); // R3
    ctrl.pollOnce(0.05, makePad([]));
    ctrl.pollOnce(0.05, makePad([4])); // L1
    ctrl.pollOnce(0.05, makePad([]));
    ctrl.pollOnce(0.05, makePad([5])); // R1
    expect(log).toEqual(['wire', 'trackNode', 'prefab:-1', 'prefab:1']);
    ctrl.dispose();
  });

  test('routes View/Select (8), L3 (10), and R3 (11) during active playtest', () => {
    const { host, log } = makeMockHost({ isPlaying: () => true });
    const ctrl = new GamepadStudioController(host);
    ctrl.pollOnce(0.05, makePad([8]));
    ctrl.pollOnce(0.05, makePad([10]));
    ctrl.pollOnce(0.05, makePad([11]));
    expect(log).toEqual(['pauseEditHere', 'slowMo', 'physicsDebug']);
    ctrl.dispose();
  });

  test('preserves line-count caps and updated 41-asset search placeholder', () => {
    const chromeSrc = readFileSync(resolve('src/editor/chrome.ts'), 'utf8');
    expect(chromeSrc.split('\n').length).toBeLessThan(4500);
    expect(chromeSrc).toContain('Filter 41 assets');
    expect(readFileSync(resolve('src/editor/canvas2d.ts'), 'utf8').split('\n').length).toBeLessThan(4800);
  });
});
