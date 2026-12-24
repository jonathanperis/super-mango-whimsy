/**
 * Shared HTML escaping utility for Studio UI templates.
 * Escapes all five HTML-significant characters (`&`, `<`, `>`, `"`, `'`).
 */
export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
