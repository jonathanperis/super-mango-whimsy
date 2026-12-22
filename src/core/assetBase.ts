/**
 * Runtime asset root resolution for multi-page routes (`/` vs `/editor/` vs `/about/`).
 *
 * Ensures shared `./models/`, `./textures/`, `./audio/`, and `./draco/` paths
 * resolve cleanly from root (`./`), `/editor/` & `/about/` (`../`), and GitHub Pages subpaths
 * while remaining safe when `window` is undefined in headless unit tests.
 */

const SUBPAGE_PATH_RE = /\/(?:editor|about)(?:\/(?:index\.html)?)?$/i;
const EXTERNAL_URL_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * Return the relative asset root prefix (`'../'` inside `/editor/` or `/about/`, `'./'` otherwise).
 */
export function getAssetRoot(pathname?: string): string {
  const rawPath =
    typeof pathname === 'string'
      ? pathname
      : typeof window !== 'undefined'
        ? String(window.location?.pathname ?? '')
        : '';
  const cleanPath = rawPath.split(/[?#]/, 1)[0];
  return SUBPAGE_PATH_RE.test(cleanPath) ? '../' : './';
}

/**
 * Normalize a relative public asset path and prepend `getAssetRoot()`.
 */
export function assetUrl(relPath: string): string {
  const raw = String(relPath ?? '');
  if (EXTERNAL_URL_RE.test(raw)) {
    return raw;
  }
  const normalized = raw.replace(/^(?:\.\/|\/)+/, '');
  return `${getAssetRoot()}${normalized}`;
}
