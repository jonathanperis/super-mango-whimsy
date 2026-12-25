/**
 * Dual-Backend Renderer Factory (WebGPURenderer + TSL vs locked-60 WebGL2).
 *
 * Strictly uses dynamic `import('three/webgpu')` and `import('./tsl/index')` so
 * **0 KB** of WebGPU/TSL code downloads on WebGL2 cold boot.
 */
import * as THREE from 'three';

export type RequestedRendererBackend = 'auto' | 'webgpu' | 'webgl2';
export type ActiveRendererBackendKind = 'webgpu' | 'webgl2';

export interface WebGpuAdapterSummary {
  supported: boolean;
  vendor: string;
  architecture: string;
  description: string;
}

export interface RendererBackendInfo {
  kind: ActiveRendererBackendKind;
  requested: RequestedRendererBackend;
  webgpuReady: boolean;
  tslMaterialsAvailable: boolean;
  adapter: WebGpuAdapterSummary;
  fallbackReason: string | null;
}

export interface RenderBackendOptions {
  requested?: RequestedRendererBackend;
  antialias?: boolean;
  preserveDrawingBuffer?: boolean;
  pixelRatio?: number;
  width?: number;
  height?: number;
  exposure?: number;
  shadows?: boolean;
}

export interface RenderBackendHandle {
  kind: ActiveRendererBackendKind;
  webgpuReady: boolean;
  renderer: THREE.WebGLRenderer | unknown;
  info: RendererBackendInfo;
  tslFacade: typeof import('./tsl/index') | null;
  dispose: () => void;
}

let _activeBackendInfo: RendererBackendInfo = {
  kind: 'webgl2',
  requested: 'auto',
  webgpuReady: false,
  tslMaterialsAvailable: false,
  adapter: { supported: false, vendor: '', architecture: '', description: '' },
  fallbackReason: null,
};

export function resolveRequestedRendererBackend(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): RequestedRendererBackend {
  try {
    const params = new URLSearchParams(search);
    const raw = (params.get('renderer') || 'auto').trim().toLowerCase();
    if (raw === 'webgpu') return 'webgpu';
    if (raw === 'webgl2' || raw === 'webgl') return 'webgl2';
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function getActiveRendererBackendInfo(): RendererBackendInfo {
  return {
    ..._activeBackendInfo,
    adapter: { ..._activeBackendInfo.adapter },
  };
}

export function setActiveRendererBackendInfo(next: Partial<RendererBackendInfo>): RendererBackendInfo {
  _activeBackendInfo = {
    ..._activeBackendInfo,
    ...next,
    adapter: next.adapter ? { ...next.adapter } : { ..._activeBackendInfo.adapter },
  };
  if (typeof window !== 'undefined') {
    (window as unknown as { __RENDERER_BACKEND__?: RendererBackendInfo }).__RENDERER_BACKEND__ =
      getActiveRendererBackendInfo();
    window.__WEBGPU_SUPPORTED__ = _activeBackendInfo.adapter.supported;
    window.__WEBGPU_INFO__ = { ..._activeBackendInfo.adapter };
  }
  return getActiveRendererBackendInfo();
}

export async function probeWebGpuAdapter(): Promise<WebGpuAdapterSummary> {
  const navGpu =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          gpu?: {
            requestAdapter?: (opts?: { powerPreference?: string }) => Promise<{
              info?: { vendor?: string; architecture?: string; description?: string; device?: string };
              requestAdapterInfo?: () => Promise<{
                vendor?: string;
                architecture?: string;
                description?: string;
                device?: string;
              }>;
            } | null>;
          };
        }).gpu
      : undefined;

  if (!navGpu || typeof navGpu.requestAdapter !== 'function') {
    const empty: WebGpuAdapterSummary = {
      supported: false,
      vendor: '',
      architecture: '',
      description: '',
    };
    setActiveRendererBackendInfo({ adapter: empty, webgpuReady: false });
    return empty;
  }

  try {
    const adapter = await navGpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      const empty: WebGpuAdapterSummary = {
        supported: false,
        vendor: '',
        architecture: '',
        description: '',
      };
      setActiveRendererBackendInfo({ adapter: empty, webgpuReady: false });
      return empty;
    }
    let meta: { vendor?: string; architecture?: string; description?: string; device?: string } | null =
      adapter.info || null;
    const legacyAdapter = adapter as unknown as {
      requestAdapterInfo?: () => Promise<{ vendor?: string; architecture?: string; description?: string; device?: string }>;
    };
    if (!meta && typeof legacyAdapter.requestAdapterInfo === 'function') {
      try {
        meta = await legacyAdapter.requestAdapterInfo();
      } catch {
        meta = null;
      }
    }
    const summary: WebGpuAdapterSummary = {
      supported: true,
      vendor: String(meta?.vendor || ''),
      architecture: String(meta?.architecture || ''),
      description: String(meta?.description || meta?.device || ''),
    };
    setActiveRendererBackendInfo({ adapter: summary, webgpuReady: true });
    return summary;
  } catch {
    const empty: WebGpuAdapterSummary = {
      supported: false,
      vendor: '',
      architecture: '',
      description: '',
    };
    setActiveRendererBackendInfo({ adapter: empty, webgpuReady: false });
    return empty;
  }
}

/**
 * Initialize a WebGPU (`WebGPURenderer` + TSL) backend when requested/supported,
 * falling back seamlessly to `THREE.WebGLRenderer` (WebGL2) otherwise.
 */
export async function createRenderBackend(
  canvas: HTMLCanvasElement,
  opts: RenderBackendOptions = {},
): Promise<RenderBackendHandle> {
  const requested = opts.requested ?? resolveRequestedRendererBackend();
  const adapter = requested === 'webgl2'
    ? { supported: false, vendor: '', architecture: '', description: '' }
    : await probeWebGpuAdapter();

  let fallbackReason: string | null = requested === 'webgl2' ? 'forced-webgl2' : null;

  if ((requested === 'webgpu' || requested === 'auto') && adapter.supported) {
    try {
      const [threeWebGpu, tslFacade] = await Promise.all([
        import('three/webgpu'),
        import('./tsl/index'),
      ]);
      const gpuRenderer = new threeWebGpu.WebGPURenderer({
        canvas,
        antialias: opts.antialias ?? true,
        powerPreference: 'high-performance',
      });
      await gpuRenderer.init();
      gpuRenderer.setPixelRatio(opts.pixelRatio ?? 1);
      gpuRenderer.setSize(opts.width ?? 1280, opts.height ?? 720, false);
      gpuRenderer.toneMapping = THREE.AgXToneMapping;
      gpuRenderer.toneMappingExposure = opts.exposure ?? 1.24;
      gpuRenderer.outputColorSpace = THREE.SRGBColorSpace;
      gpuRenderer.shadowMap.enabled = opts.shadows ?? true;

      const info = setActiveRendererBackendInfo({
        kind: 'webgpu',
        requested,
        webgpuReady: true,
        tslMaterialsAvailable: true,
        adapter,
        fallbackReason: null,
      });

      return {
        kind: 'webgpu',
        webgpuReady: true,
        renderer: gpuRenderer,
        info,
        tslFacade,
        dispose: () => {
          gpuRenderer.dispose();
        },
      };
    } catch (err) {
      fallbackReason = err instanceof Error ? err.message : String(err);
    }
  } else if (requested !== 'webgl2' && !adapter.supported) {
    fallbackReason = 'no-webgpu-adapter';
  }

  const glRenderer = new THREE.WebGLRenderer({
    canvas,
    antialias: opts.antialias ?? false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: Boolean(opts.preserveDrawingBuffer),
  });
  glRenderer.setPixelRatio(opts.pixelRatio ?? 1);
  glRenderer.setSize(opts.width ?? 1280, opts.height ?? 720, false);
  glRenderer.toneMapping = THREE.AgXToneMapping;
  glRenderer.toneMappingExposure = opts.exposure ?? 1.24;
  glRenderer.outputColorSpace = THREE.SRGBColorSpace;
  glRenderer.shadowMap.enabled = opts.shadows ?? true;

  const info = setActiveRendererBackendInfo({
    kind: 'webgl2',
    requested,
    webgpuReady: adapter.supported,
    tslMaterialsAvailable: false,
    adapter,
    fallbackReason,
  });

  return {
    kind: 'webgl2',
    webgpuReady: adapter.supported,
    renderer: glRenderer,
    info,
    tslFacade: null,
    dispose: () => {
      glRenderer.dispose();
    },
  };
}
