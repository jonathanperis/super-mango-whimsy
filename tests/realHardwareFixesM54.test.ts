import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { HudUI } from '../src/ui/hud';

const require = createRequire(import.meta.url);
const {
  pruneMacLprojDirs,
  pruneForeignSteamworksBinaries,
} = require('../desktop/scripts/prune-locales.cjs');

describe('M54 real-hardware fixes', () => {
  test('triggerHaptic suppresses navigator.vibrate before user activation and fires after', () => {
    const origNav = globalThis.navigator;
    const calls: unknown[] = [];
    const hud = Object.create(HudUI.prototype) as {
      _reducedShake: boolean;
      _isShotMode: boolean;
      triggerHaptic: (kind?: string) => void;
    };
    hud._reducedShake = false;
    hud._isShotMode = false;

    try {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          userActivation: { hasBeenActive: false },
          vibrate: (p: unknown) => {
            calls.push(p);
            return true;
          },
        },
      });
      hud.triggerHaptic('jump');
      expect(calls.length).toBe(0);

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          userActivation: { hasBeenActive: true },
          vibrate: (p: unknown) => {
            calls.push(p);
            return true;
          },
        },
      });
      hud.triggerHaptic('jump');
      expect(calls.length).toBe(1);
    } finally {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
    }
  });

  test('desktop/src/main.cjs uses native Metal (not SwiftShader) for darwin smoke tests', () => {
    const src = fs.readFileSync(path.resolve('desktop/src/main.cjs'), 'utf8');
    expect(src).toContain("if (process.platform === 'darwin')");
    expect(src).toContain("app.commandLine.appendSwitch('use-angle', 'metal')");
    expect(src).toContain("app.commandLine.appendSwitch('use-angle', 'swiftshader')");
  });

  test('pruneMacLprojDirs and pruneForeignSteamworksBinaries clean macOS .app bundles accurately', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'smw-mac-prune-'));
    try {
      const appDir = path.join(tmp, 'Super Mango Whimsy Studio.app');
      const fwRes = path.join(
        appDir,
        'Contents',
        'Frameworks',
        'Electron Framework.framework',
        'Versions',
        'A',
        'Resources',
      );
      const swDist = path.join(
        appDir,
        'Contents',
        'Resources',
        'app.asar.unpacked',
        'node_modules',
        'steamworks.js',
        'dist',
      );

      for (const dir of ['en.lproj', 'pt_BR.lproj', 'Base.lproj', 'ru.lproj', 'ar.lproj', 'tr.lproj']) {
        const p = path.join(fwRes, dir);
        fs.mkdirSync(p, { recursive: true });
        fs.writeFileSync(path.join(p, 'locale.pak'), 'data');
      }
      for (const plat of ['osx', 'linux64', 'win64']) {
        const p = path.join(swDist, plat);
        fs.mkdirSync(p, { recursive: true });
        fs.writeFileSync(path.join(p, 'steam_api'), 'bin');
      }

      const macRes = pruneMacLprojDirs(tmp);
      expect(macRes.keptCount).toBe(3);
      expect(macRes.removedCount).toBe(3);
      expect(fs.existsSync(path.join(fwRes, 'en.lproj'))).toBe(true);
      expect(fs.existsSync(path.join(fwRes, 'pt_BR.lproj'))).toBe(true);
      expect(fs.existsSync(path.join(fwRes, 'ru.lproj'))).toBe(false);

      const swRes = pruneForeignSteamworksBinaries(tmp, 'darwin');
      expect(swRes.removedDirs.length).toBe(2);
      expect(fs.existsSync(path.join(swDist, 'osx'))).toBe(true);
      expect(fs.existsSync(path.join(swDist, 'linux64'))).toBe(false);
      expect(fs.existsSync(path.join(swDist, 'win64'))).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
