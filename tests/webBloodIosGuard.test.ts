import { describe, expect, test } from 'bun:test';
import { isIosWebKit, resolvePreferredWebBackend } from '../src/web-blood/shell';

describe('web-blood iOS WKWebView backend guard', () => {
  test('isIosWebKit identifies iOS browsers and iPadOS desktop UA', () => {
    // iPhone 15 Chrome (CriOS)
    expect(
      isIosWebKit({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.103 Mobile/15E148 Safari/604.1',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    // iPhone 15 Safari
    expect(
      isIosWebKit({
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    // iPadOS requesting desktop site
    expect(
      isIosWebKit({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Safari/605.1.15',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
    // Desktop macOS Safari
    expect(
      isIosWebKit({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Safari/605.1.15',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
    // Linux / Windows Chrome
    expect(
      isIosWebKit({
        userAgent:
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        maxTouchPoints: 0,
      }),
    ).toBe(false);
  });

  test('resolvePreferredWebBackend defaults iOS WebKit to webgl2 while preserving overrides', () => {
    expect(resolvePreferredWebBackend(null, false, true)).toBe('webgl2');
    expect(resolvePreferredWebBackend('webgpu', false, true)).toBe('webgpu');
    expect(resolvePreferredWebBackend('webgl2', false, false)).toBe('webgl2');
    expect(resolvePreferredWebBackend(null, false, false)).toBe('auto');
    expect(resolvePreferredWebBackend(null, true, false)).toBe('webgl2');
  });
});
