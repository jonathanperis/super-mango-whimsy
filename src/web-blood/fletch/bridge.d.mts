export const WEB_INPUT_PACKET_EX_BYTES: number;
export const M15_EXT3D_BYTES: number;

export interface M15Limits {
  maxV3: number;
  maxI3: number;
  maxD3: number;
  maxU3: number;
  maxV2: number;
  maxI2: number;
  maxD2: number;
  maxTd: number;
  maxTp: number;
  maxSd3: number;
  maxD3x: number;
  maxInst: number;
  maxD2x: number;
  maxRtd: number;
  maxPfx: number;
}

export interface WasmBlock {
  p: number;
  bytes: number;
}

export interface M15Scratch {
  lim: M15Limits;
  v3: WasmBlock;
  i3: WasmBlock;
  d3: WasmBlock;
  u3: WasmBlock;
  v2: WasmBlock;
  i2: WasmBlock;
  d2: WasmBlock;
  td: WasmBlock;
  tp: WasmBlock;
  hdr: WasmBlock;
  sd3: WasmBlock;
  d3x: WasmBlock;
  inst: WasmBlock;
  d2x: WasmBlock;
  rtd: WasmBlock;
  pfx: WasmBlock;
  env: WasmBlock;
  sky: WasmBlock;
  ehdr: WasmBlock;
}

export interface M15MeshDesc {
  meshSlot: number;
  gen: number;
  vertOff: number;
  vertCount: number;
  idxOff: number;
  idxCount: number;
  flags: number;
  pad0: number;
}

export interface M15CompressedTexDesc {
  slot: number;
  width: number;
  height: number;
  fmt: number;
  mipCount: number;
  byteOffset: number;
  byteLen: number;
  pad: number;
}

export interface M15Shader3DDesc {
  slot: number;
  gen: number;
  wgslOff: number;
  wgslLen: number;
  vsOff: number;
  vsLen: number;
  vsiOff: number;
  vsiLen: number;
  fsOff: number;
  fsLen: number;
}

export interface M15Shader2DDesc {
  slot: number;
  gen: number;
  wgslOff: number;
  wgslLen: number;
  glslOff: number;
  glslLen: number;
  flags: number;
  pad0: number;
}

export interface M15TangentMeshDesc {
  slot: number;
  fOff: number;
  fCount: number;
  gen: number;
}

export interface M15SkinMeshDesc {
  slot: number;
  vOff: number;
  vCount: number;
  gen: number;
}

export interface M15SkinBinding {
  tag: number;
  drawIdx: number;
  palIdx: number;
}

export interface M15WebRenderer {
  name?: 'webgpu' | 'webgl2';
  backend: 'webgpu' | 'webgl2';
  canvas?: HTMLCanvasElement;
  compressedTexMask: number;
  isLost?: () => boolean;
  resize?: (newW: number, newH: number, dpr?: number) => { width: number; height: number };
  syncMeshes: (descs: M15MeshDesc[], vertsBytes: Uint8Array, indicesBytes: Uint8Array) => void;
  syncCompressedTextures: (descs: M15CompressedTexDesc[], bytes: Uint8Array) => void;
  setExt3D: (bytes: Uint8Array | null) => void;
  setExt3DPalette: (bytes: Uint8Array | null, count: number, idxU32?: Uint32Array | null) => void;
  syncShaders3D: (descs: M15Shader3DDesc[], srcBytes: Uint8Array, drawsBytes: Uint8Array) => void;
  syncShaders2D: (descs: M15Shader2DDesc[], srcBytes: Uint8Array, drawsBytes: Uint8Array) => void;
  syncTangents3D: (
    v3TangsF32: Float32Array | null,
    meshDescs: M15TangentMeshDesc[],
    meshTangsF32: Float32Array | null,
  ) => void;
  syncSkins3D: (
    meshDescs: M15SkinMeshDesc[],
    jointsU8: Uint8Array | null,
    weightsF32: Float32Array | null,
    palettesF32: Float32Array | null,
    bindings: M15SkinBinding[],
  ) => void;
  renderPrepared: (exports: Record<string, unknown>, scratch: M15Scratch, opts?: { replay?: boolean }) => unknown;
  render: (exports: Record<string, unknown>, scratch: M15Scratch, tick: number) => unknown;
  dispose: () => void;
}

export interface WebInputController {
  state: {
    keys: Set<string>;
    pressed: Set<string>;
    repeat: Set<string>;
    modifiers: number;
    mouseX: number;
    mouseY: number;
    mouseDown: boolean;
    mouseButtons: number;
    wheelX: number;
    wheelY: number;
    touches: Map<number, { id: number; x: number; y: number }>;
    gamepads: Array<Gamepad | null>;
  };
  pollGamepads: () => Array<Gamepad | null>;
  writePacketEx: (memory: WebAssembly.Memory, ptr: number, flags?: number, backingScale?: number, skipGamepads?: boolean) => void;
  dispose: () => void;
}

export function allocM15Scratch(exports: Record<string, unknown>, limitsOverride?: Partial<M15Limits> | null): M15Scratch;
export function freeM15Scratch(exports: Record<string, unknown>, scratch: M15Scratch): void;
export function readM15Ext3D(memory: WebAssembly.Memory, ptr: number, dst?: Uint8Array | null): Uint8Array;
export function readM15Shader3DDescs(memory: WebAssembly.Memory, ptr: number, count: number): M15Shader3DDesc[];
export function readM15Shader3DDraws(memory: WebAssembly.Memory, ptr: number, count: number, dst?: Uint8Array | null): Uint8Array;
export function readM15Shader2DDescs(memory: WebAssembly.Memory, ptr: number, count: number): M15Shader2DDesc[];
export function readM15Shader2DDraws(memory: WebAssembly.Memory, ptr: number, count: number, dst?: Uint8Array | null): Uint8Array;
export function readM15TangentMeshDescs(memory: WebAssembly.Memory, ptr: number, count: number): M15TangentMeshDesc[];
export function readM15SkinMeshDescs(memory: WebAssembly.Memory, ptr: number, count: number): M15SkinMeshDesc[];
export function readM15SkinBindings(memory: WebAssembly.Memory, ptr: number, count: number): M15SkinBinding[];
export function readM15MeshDescs(memory: WebAssembly.Memory, ptr: number, count: number): M15MeshDesc[];
export function readM15CompressedTexDescs(memory: WebAssembly.Memory, ptr: number, count: number): M15CompressedTexDesc[];
export function attachWebInputListeners(
  canvas: HTMLCanvasElement,
  state?: unknown,
  options?: { touchEmulatesMouse?: boolean },
): WebInputController;
export function createM15WebRenderer(opts: {
  canvas: HTMLCanvasElement;
  width?: number;
  height?: number;
  preferredBackend?: 'auto' | 'webgpu' | 'webgl2';
  allowSoftwareAdapter?: boolean;
  fallbackOnLost?: boolean;
  rebuildOnContextRestored?: boolean;
  onFallback?: (info: { backend: 'webgl2'; canvas: HTMLCanvasElement; previousCanvas: HTMLCanvasElement; info: unknown }) => void;
  onDeviceLost?: (info: unknown) => void;
  onUncapturedError?: (ev: unknown) => void;
  onContextLost?: (ev: unknown) => void;
  onContextRestored?: (ev: unknown) => void;
}): Promise<M15WebRenderer>;
