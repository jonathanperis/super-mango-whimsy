declare interface ImportMeta {
  dir: string;
  file?: string;
  path?: string;
  url: string;
}

declare const Bun: {
  gzipSync(data: Uint8Array | string, opts?: Record<string, unknown>): Uint8Array;
  gunzipSync(data: Uint8Array): Uint8Array;
  deflateSync(data: Uint8Array | string, opts?: Record<string, unknown>): Uint8Array;
  inflateSync(data: Uint8Array): Uint8Array;
  file(path: string): {
    text(): Promise<string>;
    bytes(): Promise<Uint8Array>;
    exists(): Promise<boolean>;
    size: number;
  };
  write(path: string, data: string | Uint8Array): Promise<number>;
  spawnSync(cmd: string[], opts?: Record<string, unknown>): {
    exitCode: number;
    stdout: Uint8Array;
    stderr: Uint8Array;
  };
  [key: string]: any;
};

declare const Buffer: {
  from(data: any, encoding?: string): Uint8Array & { toString(enc?: string): string };
  byteLength(str: string, enc?: string): number;
  isBuffer(obj: unknown): boolean;
  concat(list: Uint8Array[]): Uint8Array & { toString(enc?: string): string };
  alloc(size: number, fill?: number | string): Uint8Array;
  [key: string]: any;
};

declare const process: {
  env: Record<string, string | undefined>;
  cwd(): string;
  platform: string;
  exitCode?: number;
  argv: string[];
  [key: string]: any;
};

declare function require(id: string): any;

declare module 'bun:test' {
  export function describe(name: string, fn: () => void): void;
  export function test(name: string, fn: () => void | Promise<void>, opts?: number | Record<string, unknown>): void;
  export const it: typeof test;
  export function expect(actual: any): any;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function beforeAll(fn: () => void | Promise<void>): void;
  export function afterAll(fn: () => void | Promise<void>): void;
  export function mock<T extends (...args: any[]) => any>(fn: T): T;
  export const spyOn: any;
}

declare module 'node:fs' {
  const fs: any;
  export const existsSync: any;
  export const readFileSync: any;
  export const writeFileSync: any;
  export const readdirSync: any;
  export const statSync: any;
  export const mkdirSync: any;
  export const mkdtempSync: any;
  export const rmSync: any;
  export const unlinkSync: any;
  export const copyFileSync: any;
  export default fs;
}

declare module 'node:path' {
  const path: any;
  export const resolve: any;
  export const join: any;
  export const relative: any;
  export const dirname: any;
  export const basename: any;
  export const extname: any;
  export const normalize: any;
  export const sep: string;
  export default path;
}

declare module 'node:crypto' {
  const crypto: any;
  export const createHash: any;
  export const randomBytes: any;
  export const webcrypto: any;
  export default crypto;
}

declare module 'node:os' {
  const os: any;
  export const tmpdir: any;
  export default os;
}

declare module 'node:vm' {
  const vm: any;
  export const runInNewContext: any;
  export default vm;
}

declare module 'node:child_process' {
  const cp: any;
  export const spawn: any;
  export const spawnSync: any;
  export const execFileSync: any;
  export default cp;
}

declare module 'node:module' {
  export const createRequire: any;
}

declare module 'node:url' {
  export const fileURLToPath: any;
  export const pathToFileURL: any;
}

declare module 'node:http' {
  const http: any;
  export const createServer: any;
  export default http;
}
