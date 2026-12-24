import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { HudUI } from '../src/ui/hud';

const ROOT = path.resolve(import.meta.dir, '..');

class MockClassList {
  private set = new Set<string>();
  add(...tokens: string[]): void {
    for (const t of tokens) if (t) this.set.add(t);
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
  toggle(token: string, force?: boolean): boolean {
    const next = force === undefined ? !this.set.has(token) : force;
    if (next) this.set.add(token);
    else this.set.delete(token);
    return next;
  }
}

class MockElement {
  tagName: string;
  id = '';
  classList = new MockClassList();
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: MockElement[] = [];
  parentElement: MockElement | null = null;
  textContent = '';
  innerHTML = '';
  offsetWidth = 100;
  private attrs = new Map<string, string>();
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  set className(v: string) {
    this.classList = new MockClassList();
    for (const tok of String(v).split(/\s+/)) if (tok) this.classList.add(tok);
  }
  get className(): string {
    return '';
  }
  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v));
    if (k === 'id') this.id = String(v);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  contains(t: unknown): boolean {
    return t === this || this.children.some((c) => c.contains(t));
  }
  closest(): MockElement | null {
    return null;
  }
  focus(): void {}
  querySelectorAll(): MockElement[] {
    return [];
  }
  findByClass(cls: string): MockElement | null {
    for (const c of this.children) {
      if (c.classList.contains(cls)) return c;
      const nested = c.findByClass(cls);
      if (nested) return nested;
    }
    return null;
  }
}

const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
const origWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
const origHtmlEl = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
const origRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
const origCancelRaf = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');

function installMockDom(): { root: MockElement } {
  const body = new MockElement('body');
  const root = new MockElement('div');
  root.id = 'hud-root';
  body.appendChild(root);
  const doc = Object.assign(new MockElement('document'), {
    body,
    activeElement: null as MockElement | null,
    createElement: (tag: string) => new MockElement(tag),
    createElementNS: (_ns: string, tag: string) => new MockElement(tag),
  });
  const win = {
    location: new URL('https://jonathanperis.dev/super-mango-whimsy/'),
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false }),
    innerWidth: 390,
    innerHeight: 844,
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: doc });
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: win });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, writable: true, value: MockElement });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, writable: true, value: () => 1 });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', { configurable: true, writable: true, value: () => {} });
  return { root };
}

afterEach(() => {
  const restore = (key: string, desc: PropertyDescriptor | undefined) => {
    if (desc) Object.defineProperty(globalThis, key, desc);
    else Reflect.deleteProperty(globalThis, key);
  };
  restore('document', origDoc);
  restore('window', origWin);
  restore('HTMLElement', origHtmlEl);
  restore('requestAnimationFrame', origRaf);
  restore('cancelAnimationFrame', origCancelRaf);
});

describe('Mobile HUD hurt flash & 2-row compact layout', () => {
  test('pulseHurt() applies hurt class and auto-clears within 500ms', async () => {
    const { root } = installMockDom();
    const hud = new HudUI(root as unknown as HTMLElement, { suppressWelcome: true });
    const leftPill = root.findByClass('hud-pill');
    expect(leftPill).toBeTruthy();

    hud.pulseHurt();
    expect(leftPill!.classList.contains('hurt')).toBe(true);

    await new Promise((r) => setTimeout(r, 500));
    expect(leftPill!.classList.contains('hurt')).toBe(false);
    hud.dispose();
  });

  test('popHearts(), healing via updateStats(), and resetForRestart() clear hurt synchronously', () => {
    const { root } = installMockDom();
    const hud = new HudUI(root as unknown as HTMLElement, { suppressWelcome: true });
    const leftPill = root.findByClass('hud-pill')!;

    hud.pulseHurt();
    expect(leftPill.classList.contains('hurt')).toBe(true);
    hud.popHearts();
    expect(leftPill.classList.contains('hurt')).toBe(false);

    hud.updateStats({ hearts: 2 });
    hud.pulseHurt();
    expect(leftPill.classList.contains('hurt')).toBe(true);
    hud.updateStats({ hearts: 3 });
    expect(leftPill.classList.contains('hurt')).toBe(false);

    hud.pulseHurt();
    expect(leftPill.classList.contains('hurt')).toBe(true);
    hud.resetForRestart();
    expect(leftPill.classList.contains('hurt')).toBe(false);
    hud.dispose();
  });

  test('style.css defines blush-cream hurt pill and 2-row mobile wonder strip', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/ui/style.css'), 'utf8');

    const hurtBlock = css.match(/\.hud-pill\.hurt\s*\{[^}]*\}/)?.[0] ?? '';
    expect(hurtBlock).toContain('#fff1f2');
    expect(hurtBlock).not.toContain('#e03449 100%');
    expect(css).toMatch(/\.hud-trigger-badge\.hidden\s*\{\s*display:\s*none;/);

    const portraitStart = css.indexOf('@media (max-width: 640px)');
    const portraitEnd = css.indexOf('@media (max-width: 480px)');
    const portraitBlock = css.slice(portraitStart, portraitEnd);
    expect(portraitBlock).toContain('flex-direction: row;');
    expect(portraitBlock).toMatch(/\.hud-wonder-row\s*\{\s*display:\s*contents;/);
    expect(portraitBlock).toMatch(/\.hud-checkpoint-badge\s*\{\s*display:\s*none;/);

    const landscapeStart = css.indexOf('@media (max-height: 500px)');
    const landscapeEnd = css.indexOf('@media (pointer: coarse)');
    const landscapeBlock = css.slice(landscapeStart, landscapeEnd);
    expect(landscapeBlock).toContain('flex-direction: row;');
    expect(landscapeBlock).toMatch(/\.hud-wonder-row\s*\{\s*display:\s*contents;/);
  });
});
