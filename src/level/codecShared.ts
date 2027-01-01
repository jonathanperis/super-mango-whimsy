/**
 * Shared sanitization, byte-cap, base64url, and streaming deflate/inflate helpers
 * for `src/level/codec.ts` and `src/level/packCodec.ts`.
 */

export const MAX_LEVEL_ENCODED_BYTES = 196 * 1024;
export const MAX_LEVEL_INFLATED_BYTES = 512 * 1024;
export const MAX_PACK_ENCODED_BYTES = 1024 * 1024;
export const MAX_PACK_INFLATED_BYTES = 4 * 1024 * 1024;
export const MAX_THUMBNAIL_DATA_URL_BYTES = 256 * 1024;

export const PROTO_POLLUTION_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
]);

const RASTER_THUMBNAIL_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const textEncoder = new TextEncoder();
export const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });

export function isPlainObject(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

export function finiteNumber(val: unknown, fallback: number): number {
  if (typeof val === 'boolean' || val === null || val === undefined || val === '') {
    return fallback;
  }
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = finiteNumber(val, fallback);
  return Math.max(min, Math.min(max, n));
}

export function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(finiteNumber(val, fallback));
  return Math.max(min, Math.min(max, n));
}

export function sanitizeString(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

export function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && !PROTO_POLLUTION_KEYS.has(key) && !PROTO_POLLUTION_KEYS.has(key.toLowerCase());
}

/**
 * Sanitize an ID string and neutralize prototype-polluting identifiers
 * (`__proto__`, `constructor`, `prototype`, etc.) by prefixing with `id_`.
 */
export function sanitizeSafeId(val: unknown, fallback: string, maxLen: number): string {
  const cleaned = sanitizeString(val, fallback, maxLen);
  if (!cleaned) return fallback;
  if (PROTO_POLLUTION_KEYS.has(cleaned) || PROTO_POLLUTION_KEYS.has(cleaned.toLowerCase())) {
    return `id_${cleaned}`.slice(0, maxLen);
  }
  return cleaned;
}

/**
 * Accept only bounded raster base64 data URLs (`png`, `jpeg`, `webp`) for stored thumbnails.
 */
export function validateThumbnailDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_THUMBNAIL_DATA_URL_BYTES) return undefined;
  if (!RASTER_THUMBNAIL_DATA_URL_RE.test(trimmed)) return undefined;
  return trimmed;
}

export function encodeUtf8(text: string): Uint8Array {
  return textEncoder.encode(text);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(raw: string, maxBytes: number, label = 'share code'): Uint8Array {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error(`${label} payload is empty.`);
  }
  const maxEncodedLen = Math.ceil((maxBytes * 4) / 3) + 16;
  if (cleaned.length > maxEncodedLen) {
    throw new Error(`${label} exceeds maximum encoded size (${maxBytes} bytes).`);
  }
  if (!/^[A-Za-z0-9\-_+/=]+$/.test(cleaned)) {
    throw new Error(`${label} contains invalid base64url characters.`);
  }
  let b64 = cleaned.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/g, '');
  if (b64.length % 4 === 1) {
    throw new Error(`${label} base64url payload has invalid length.`);
  }
  const estimatedBytes = Math.ceil((b64.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    throw new Error(`${label} exceeds maximum encoded size (${maxBytes} bytes).`);
  }
  while (b64.length % 4 !== 0) {
    b64 += '=';
  }
  let binary: string;
  try {
    binary = atob(b64);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'decode failed';
    throw new Error(`Invalid base64url ${label}: ${msg}`);
  }
  if (binary.length > maxBytes) {
    throw new Error(`${label} exceeds maximum encoded size (${maxBytes} bytes).`);
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function deflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const writeAndClose = writer.write(input as unknown as BufferSource).then(() => writer.close());
    const [buf] = await Promise.all([new Response(cs.readable).arrayBuffer(), writeAndClose]);
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/**
 * Stream-inflate a raw DEFLATE buffer while strictly capping uncompressed output
 * so crafted zip bombs abort cleanly without exhausting memory.
 */
export async function inflateRawWithLimit(
  input: Uint8Array,
  maxBytes: number,
  label: string,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(`Compressed ${label} requires DecompressionStream support in this environment.`);
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  let abortedForLimit = false;
  const writePromise = (async () => {
    try {
      await writer.write(input as unknown as BufferSource);
      await writer.close();
    } catch {
      // Ignored when aborted early for exceeding maxBytes or corrupt stream
    }
  })();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        abortedForLimit = true;
        await reader.cancel().catch(() => {});
        await writer.abort().catch(() => {});
        throw new Error(`${label} exceeds maximum uncompressed size (${maxBytes} bytes).`);
      }
      chunks.push(value);
    }
  } catch (err: unknown) {
    if (abortedForLimit) {
      await writePromise.catch(() => {});
      throw err;
    }
    await reader.cancel().catch(() => {});
    await writer.abort().catch(() => {});
    await writePromise.catch(() => {});
    const msg = err instanceof Error ? err.message : 'decompression failed';
    throw new Error(`Corrupt compressed ${label}: ${msg}`);
  }

  await writePromise.catch(() => {});

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
