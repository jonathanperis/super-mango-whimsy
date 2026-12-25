#!/usr/bin/env python3
"""
Super Mango Whimsy Studio — Steam HD 2K KTX2 (UASTC -> BC7/ASTC) Craft Pack Baker
=================================================================================
Reproducible offline $0.00 pipeline producing:
  - 2048x2048 KTX2 (UASTC + Zstd supercompression + mipmaps) PBR textures under
    `desktop/assets-hd/textures/` from every `public/textures/*.webp`, enhanced with
    material-matched periodic 2K craft micro-detail (polymer clay tooth, wood grain,
    felt/wool cross-fibers, chiseled mineral facets).
  - Exact periodic 2D FFT Poisson-integrated 2K height maps (`*_height.ktx2`) for
    Parallax Occlusion Mapping (POM) masonry, cobbles, cliffs, and carved wood.
  - 3 shared 1024x1024 UASTC KTX2 craft micro-maps:
      * micro_clay_detail_normal.ktx2
      * micro_felt_detail_normal.ktx2
      * craft_thickness_sss.ktx2
  - Offline Basis Universal transcoder files under `desktop/assets-hd/basis/`.
  - `desktop/assets-hd/manifest.json` (preserving any `models` entries from pack_meshopt.mjs).

Uses `--lower_left_maps_to_s0t0` so Three.js KTX2Loader CompressedTextures (flipY=false)
match WebP (flipY=true) orientation 1:1. Enforces `< 250 MB` total pack ceiling.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
SRC_TEX_DIR = REPO_ROOT / "public" / "textures"
BASIS_SRC_DIR = REPO_ROOT / "node_modules" / "three" / "examples" / "jsm" / "libs" / "basis"
HD_ROOT = REPO_ROOT / "desktop" / "assets-hd"
OUT_TEX_DIR = HD_ROOT / "textures"
OUT_BASIS_DIR = HD_ROOT / "basis"
MANIFEST_PATH = HD_ROOT / "manifest.json"
MAX_PACK_BYTES = 250_000_000

# Base material stems for which Poisson-integrated 2K height maps are generated.
POM_HEIGHT_BASES = (
    "terracotta_clay",
    "organic_earth",
    "carved_wood",
    "mossy_stone",
    "river_boulders",
    "castle_brick",
    "castle_cap",
    "basalt_cliff",
    "basalt_cap",
    "limestone_cliff",
    "glacier_cliff",
    "whimsy_cliff",
    "canopy_bark",
)


def find_toktx() -> Path:
    env_bin = os.environ.get("SMW_TOKTX_BIN")
    if env_bin and Path(env_bin).is_file():
        return Path(env_bin)
    which = shutil.which("toktx")
    if which:
        return Path(which)
    cache_root = Path.home() / ".cache" / "smw-tools"
    if cache_root.is_dir():
        for candidate in sorted(cache_root.rglob("toktx")):
            if candidate.is_file() and os.access(candidate, os.X_OK):
                return candidate
    raise FileNotFoundError(
        "toktx not found. Install Khronos KTX-Software v4.4.2 into ~/.cache/smw-tools/ktx-4.4.2/ or set SMW_TOKTX_BIN."
    )


def _periodic_fbm(size: int, seed: int, freqs_amps: Tuple[Tuple[int, float], ...]) -> np.ndarray:
    """Fast FFT-bandlimited periodic noise in [-1, 1] with exact toroidal wrap."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    ky = np.fft.fftfreq(size)[:, None] * size
    kx = np.fft.rfftfreq(size)[None, :] * size
    k_mag = np.sqrt(kx * kx + ky * ky)
    for freq, amp in freqs_amps:
        phase = rng.uniform(0.0, 2.0 * np.pi, size=(size, size // 2 + 1))
        gauss = np.exp(-0.5 * ((k_mag - float(freq)) / max(2.0, float(freq) * 0.42)) ** 2)
        gauss[0, 0] = 0.0
        spec = gauss * (np.cos(phase) + 1j * np.sin(phase))
        layer = np.fft.irfft2(spec, s=(size, size)).astype(np.float32)
        std = float(np.std(layer))
        if std > 1e-6:
            layer /= std
        acc += layer * float(amp)
    peak = float(np.max(np.abs(acc)))
    return acc / peak if peak > 1e-6 else acc


def _periodic_aniso_grain(size: int, seed: int, fx: int, fy: int) -> np.ndarray:
    """Directional periodic wood/fiber grain in [-1, 1]."""
    rng = np.random.default_rng(seed)
    ky = np.fft.fftfreq(size)[:, None] * size
    kx = np.fft.rfftfreq(size)[None, :] * size
    dist = np.sqrt((kx / max(1.0, float(fx))) ** 2 + (ky / max(1.0, float(fy))) ** 2)
    band = np.exp(-0.5 * ((dist - 1.0) / 0.48) ** 2)
    band[0, 0] = 0.0
    phase = rng.uniform(0.0, 2.0 * np.pi, size=band.shape)
    field = np.fft.irfft2(band * (np.cos(phase) + 1j * np.sin(phase)), s=(size, size)).astype(np.float32)
    peak = float(np.max(np.abs(field)))
    return field / peak if peak > 1e-6 else field


def _height_to_normal(height: np.ndarray, strength: float) -> np.ndarray:
    """Periodic central-difference tangent-space OpenGL normal (+X/+Y/+Z) in [-1, 1]."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5 * strength
    nx = -dx
    ny = dy  # OpenGL +Y up
    nz = np.ones_like(height, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(np.maximum(nx * nx + ny * ny + nz * nz, 1e-8))
    return np.stack([nx * inv_len, ny * inv_len, nz * inv_len], axis=-1)


def _poisson_integrate_height(normal_rgb01: np.ndarray) -> np.ndarray:
    """Exact periodic 2D FFT Poisson integration from tangent-space OpenGL normal map."""
    h, w, _ = normal_rgb01.shape
    nx = normal_rgb01[:, :, 0] * 2.0 - 1.0
    ny = normal_rgb01[:, :, 1] * 2.0 - 1.0
    nz = np.clip(normal_rgb01[:, :, 2] * 2.0 - 1.0, 0.2, 1.0)
    # Surface gradient (image row index increases downward, OpenGL +Y is upward)
    p = -nx / nz
    q = ny / nz

    p_hat = np.fft.fft2(p)
    q_hat = np.fft.fft2(q)
    wx = (2.0 * np.pi) * np.fft.fftfreq(w)[None, :]
    wy = (2.0 * np.pi) * np.fft.fftfreq(h)[:, None]
    denom = wx * wx + wy * wy
    denom[0, 0] = 1.0
    z_hat = (-1j * wx * p_hat - 1j * wy * q_hat) / denom
    z_hat[0, 0] = 0.0
    height = np.real(np.fft.ifft2(z_hat)).astype(np.float32)
    lo = float(np.percentile(height, 0.5))
    hi = float(np.percentile(height, 99.5))
    if hi - lo < 1e-6:
        return np.full((h, w), 0.5, dtype=np.float32)
    return np.clip((height - lo) / (hi - lo), 0.0, 1.0)


def _classify_surface_kind(stem: str) -> str:
    if any(k in stem for k in ("wood", "bark")):
        return "wood"
    if any(k in stem for k in ("grass", "felt", "leaf", "cloud", "snow", "whimsy_cap")):
        return "felt"
    if any(k in stem for k in ("stone", "basalt", "glacier", "boulder", "limestone", "mountain")):
        return "stone"
    return "clay"


def _make_micro_height(size: int, kind: str, seed: int) -> np.ndarray:
    if kind == "wood":
        grain = _periodic_aniso_grain(size, seed, fx=14, fy=140)
        pores = _periodic_fbm(size, seed + 1, ((64, 0.5), (140, 0.5)))
        return 0.72 * grain + 0.28 * pores
    if kind == "felt":
        weft_x = _periodic_aniso_grain(size, seed, fx=18, fy=180)
        weft_y = _periodic_aniso_grain(size, seed + 2, fx=180, fy=18)
        tufts = _periodic_fbm(size, seed + 3, ((96, 0.55), (210, 0.45)))
        return 0.35 * (weft_x + weft_y) + 0.30 * tufts
    if kind == "stone":
        chisel = _periodic_fbm(size, seed, ((42, 0.45), (96, 0.35), (210, 0.20)))
        return chisel
    # polymer clay tooth & subtle thumbprint swirls
    y = np.linspace(0.0, 2.0 * np.pi, size, endpoint=False, dtype=np.float32)[:, None]
    x = np.linspace(0.0, 2.0 * np.pi, size, endpoint=False, dtype=np.float32)[None, :]
    warp = _periodic_fbm(size, seed, ((8, 0.65), (18, 0.35))) * 1.4
    swirl = np.sin(x * 16.0 + y * 12.0 + warp * 3.8)
    tooth = _periodic_fbm(size, seed + 4, ((110, 0.55), (220, 0.45)))
    return 0.42 * swirl + 0.58 * tooth


def _run_toktx(
    toktx: Path,
    src_png: Path,
    out_ktx2: Path,
    *,
    is_srgb: bool,
    is_normal: bool = False,
    uastc_quality: int = 1,
    rdo_lambda: float = 1.5,
    zcmp: int = 18,
    alpha_mode: bool = False,
) -> int:
    out_ktx2.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(toktx),
        "--t2",
        "--threads",
        "1",
        "--encode",
        "uastc",
        "--uastc_quality",
        str(uastc_quality),
        "--uastc_rdo_l",
        f"{rdo_lambda:.2f}",
        "--zcmp",
        str(zcmp),
        "--genmipmap",
        "--lower_left_maps_to_s0t0",
    ]
    if is_srgb:
        cmd.extend(["--assign_oetf", "srgb"])
    else:
        cmd.extend(["--assign_oetf", "linear"])
    if is_normal:
        cmd.append("--normal_mode")
    if not alpha_mode:
        cmd.extend(["--target_type", "RGB"])
    cmd.extend([str(out_ktx2), str(src_png)])
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"toktx failed for {out_ktx2.name}: {res.stderr.strip() or res.stdout.strip()}")
    return out_ktx2.stat().st_size


def _seed_from_name(name: str) -> int:
    h = 2166136261
    for ch in name.encode("utf-8"):
        h ^= ch
        h = (h * 16777619) & 0xFFFFFFFF
    return int(h)


def _encode_one_source_texture(
    toktx: Path,
    src_path: Path,
    out_path: Path,
    tmp_dir: Path,
    size: int,
    uastc_quality: int,
    rdo_albedo: float,
    rdo_linear: float,
    zcmp: int,
    skip_existing: bool,
) -> Tuple[str, int]:
    stem = src_path.stem
    if skip_existing and out_path.is_file() and out_path.stat().st_size > 1024:
        return stem, out_path.stat().st_size
    is_atlas = "atlas" in stem or stem == "waterfall_cascade"
    is_normal = stem.endswith("_normal")
    is_rough = stem.endswith("_rough") or stem.endswith("_mask")
    is_srgb = (not is_normal) and (not is_rough)

    img = Image.open(src_path)
    has_alpha = img.mode in ("RGBA", "LA") or ("transparency" in img.info)
    target_mode = "RGBA" if has_alpha else "RGB"
    img = img.convert(target_mode)
    if img.size != (size, size):
        img = img.resize((size, size), Image.Resampling.LANCZOS)

    arr = np.asarray(img, dtype=np.float32) / 255.0
    kind = _classify_surface_kind(stem)
    seed = _seed_from_name(stem)

    if is_normal:
        n = arr[:, :, :3] * 2.0 - 1.0
        n[:, :, 2] = np.maximum(n[:, :, 2], 0.15)
        if not is_atlas:
            micro_h = _make_micro_height(size, kind, seed)
            micro_n = _height_to_normal(micro_h, strength=1.15 if kind == "felt" else 0.85)
            n[:, :, 0] += micro_n[:, :, 0] * 0.22
            n[:, :, 1] += micro_n[:, :, 1] * 0.22
            n[:, :, 2] = np.maximum(n[:, :, 2], 0.20)
        inv = 1.0 / np.sqrt(np.maximum(np.sum(n * n, axis=-1, keepdims=True), 1e-8))
        arr[:, :, :3] = np.clip((n * inv) * 0.5 + 0.5, 0.0, 1.0)
    elif is_srgb and not is_atlas:
        micro_h = _make_micro_height(size, kind, seed)
        amp = 0.022 if kind == "felt" else 0.018
        arr[:, :, :3] = np.clip(arr[:, :, :3] * (1.0 + micro_h[:, :, None] * amp), 0.0, 1.0)
    elif is_rough and not is_atlas:
        micro_h = _make_micro_height(size, kind, seed)
        arr[:, :, :3] = np.clip(arr[:, :, :3] + micro_h[:, :, None] * 0.028, 0.02, 0.99)

    png_path = tmp_dir / f"{stem}.png"
    out_img = Image.fromarray((np.clip(arr, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8), mode=target_mode)
    out_img.save(png_path, format="PNG", compress_level=1)

    nbytes = _run_toktx(
        toktx,
        png_path,
        out_path,
        is_srgb=is_srgb,
        is_normal=is_normal,
        uastc_quality=uastc_quality,
        rdo_lambda=rdo_albedo if is_srgb else rdo_linear,
        zcmp=zcmp,
        alpha_mode=has_alpha,
    )
    png_path.unlink(missing_ok=True)
    return stem, nbytes


def _encode_one_height_map(
    toktx: Path,
    base: str,
    tmp_dir: Path,
    size: int,
    uastc_quality: int,
    rdo_height: float,
    zcmp: int,
    skip_existing: bool,
) -> Optional[Tuple[str, int]]:
    out_path = OUT_TEX_DIR / f"{base}_height.ktx2"
    if skip_existing and out_path.is_file() and out_path.stat().st_size > 1024:
        return f"{base}_height", out_path.stat().st_size
    normal_path = SRC_TEX_DIR / f"{base}_normal.webp"
    if not normal_path.is_file():
        return None
    n_img = Image.open(normal_path).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    n_arr = np.asarray(n_img, dtype=np.float32) / 255.0
    height = _poisson_integrate_height(n_arr)

    rough_path = SRC_TEX_DIR / f"{base}_rough.webp"
    if rough_path.is_file():
        r_img = Image.open(rough_path).convert("L").resize((size, size), Image.Resampling.LANCZOS)
        r_arr = np.asarray(r_img, dtype=np.float32) / 255.0
        # Invert roughness so recessed dark mortar/crevices deepen POM height
        cavity = 1.0 - r_arr
        height = np.clip(height * 0.75 + cavity * 0.25, 0.0, 1.0)

    rgb = np.repeat((height * 255.0 + 0.5).astype(np.uint8)[:, :, None], 3, axis=2)
    png_path = tmp_dir / f"{base}_height.png"
    Image.fromarray(rgb, mode="RGB").save(png_path, format="PNG", compress_level=1)
    nbytes = _run_toktx(
        toktx,
        png_path,
        out_path,
        is_srgb=False,
        is_normal=False,
        uastc_quality=uastc_quality,
        rdo_lambda=rdo_height,
        zcmp=zcmp,
        alpha_mode=False,
    )
    png_path.unlink(missing_ok=True)
    return f"{base}_height", nbytes


def _encode_craft_micro_maps(toktx: Path, tmp_dir: Path, craft_size: int = 1024, zcmp: int = 11) -> Dict[str, str]:
    craft_maps: Dict[str, str] = {}

    # 1. micro_clay_detail_normal.ktx2 (thumbprint swirl ridges + fine ceramic tooth)
    y = np.linspace(0.0, 2.0 * np.pi, craft_size, endpoint=False, dtype=np.float32)[:, None]
    x = np.linspace(0.0, 2.0 * np.pi, craft_size, endpoint=False, dtype=np.float32)[None, :]
    warp = _periodic_fbm(craft_size, 1301, ((6, 0.65), (14, 0.35))) * 1.5
    ridge = np.sin(x * 18.0 + y * 14.0 + warp * 3.8) * 0.5 + 0.5
    tooth = _periodic_fbm(craft_size, 1302, ((72, 0.55), (160, 0.45))) * 0.5 + 0.5
    clay_h = 0.58 * ridge + 0.42 * tooth
    clay_n = np.clip(_height_to_normal(clay_h, strength=3.4) * 0.5 + 0.5, 0.0, 1.0)
    p1 = tmp_dir / "micro_clay_detail_normal.png"
    Image.fromarray((clay_n * 255.0 + 0.5).astype(np.uint8), mode="RGB").save(p1, format="PNG")
    out1 = OUT_TEX_DIR / "micro_clay_detail_normal.ktx2"
    _run_toktx(toktx, p1, out1, is_srgb=False, is_normal=True, uastc_quality=1, rdo_lambda=1.2, zcmp=zcmp)
    craft_maps["clayDetailNormal"] = "hd/textures/micro_clay_detail_normal.ktx2"

    # 2. micro_felt_detail_normal.ktx2 (plush wool/velvet cross-fibers & micro-tufts)
    weft_a = _periodic_aniso_grain(craft_size, 2401, fx=14, fy=148)
    weft_b = _periodic_aniso_grain(craft_size, 2402, fx=148, fy=14)
    tuft = _periodic_fbm(craft_size, 2403, ((64, 0.5), (150, 0.5)))
    felt_h = (0.34 * weft_a + 0.34 * weft_b + 0.32 * tuft) * 0.5 + 0.5
    felt_n = np.clip(_height_to_normal(felt_h, strength=3.8) * 0.5 + 0.5, 0.0, 1.0)
    p2 = tmp_dir / "micro_felt_detail_normal.png"
    Image.fromarray((felt_n * 255.0 + 0.5).astype(np.uint8), mode="RGB").save(p2, format="PNG")
    out2 = OUT_TEX_DIR / "micro_felt_detail_normal.ktx2"
    _run_toktx(toktx, p2, out2, is_srgb=False, is_normal=True, uastc_quality=1, rdo_lambda=1.2, zcmp=zcmp)
    craft_maps["feltDetailNormal"] = "hd/textures/micro_felt_detail_normal.ktx2"

    # 3. craft_thickness_sss.ktx2 (organic leaf venation & cellular translucency mask)
    midrib = np.exp(-((np.sin(x * 2.0) * 0.5) ** 2) * 32.0)
    vein_wave = np.abs(np.sin(y * 10.0 + np.abs(np.sin(x * 2.0)) * 5.2))
    veins = np.exp(-(vein_wave ** 2) * 18.0)
    cells = _periodic_fbm(craft_size, 3501, ((28, 0.55), (68, 0.45))) * 0.5 + 0.5
    thickness = np.clip(0.32 + 0.38 * cells + 0.34 * veins - 0.30 * midrib, 0.08, 1.0)
    t_rgb = np.repeat((thickness * 255.0 + 0.5).astype(np.uint8)[:, :, None], 3, axis=2)
    p3 = tmp_dir / "craft_thickness_sss.png"
    Image.fromarray(t_rgb, mode="RGB").save(p3, format="PNG")
    out3 = OUT_TEX_DIR / "craft_thickness_sss.ktx2"
    _run_toktx(toktx, p3, out3, is_srgb=False, is_normal=False, uastc_quality=1, rdo_lambda=1.6, zcmp=zcmp)
    craft_maps["thicknessSss"] = "hd/textures/craft_thickness_sss.ktx2"

    return craft_maps


def _dir_size_bytes(root: Path) -> int:
    if not root.is_dir():
        return 0
    total = 0
    for p in root.rglob("*"):
        if p.is_file():
            total += p.stat().st_size
    return total


def _copy_basis_transcoder() -> None:
    OUT_BASIS_DIR.mkdir(parents=True, exist_ok=True)
    for fname in ("basis_transcoder.js", "basis_transcoder.wasm"):
        src = BASIS_SRC_DIR / fname
        if not src.is_file():
            raise FileNotFoundError(f"Missing Three.js Basis transcoder file: {src}")
        shutil.copy2(src, OUT_BASIS_DIR / fname)


def main() -> int:
    parser = argparse.ArgumentParser(description="Bake 2K KTX2 (UASTC) Steam HD Craft Pack")
    parser.add_argument("--size", type=int, default=2048, help="Output texture size (default: 2048)")
    parser.add_argument("--craft-size", type=int, default=1024, help="Shared craft micro-map size (default: 1024)")
    parser.add_argument("--rdo-albedo", type=float, default=1.5, help="UASTC RDO lambda for sRGB textures")
    parser.add_argument("--rdo-linear", type=float, default=1.8, help="UASTC RDO lambda for normal/rough/mask maps")
    parser.add_argument("--uastc-quality", type=int, default=0, help="UASTC quality 0..4 (default: 0 for fast RDO-compressed 2K bakes)")
    parser.add_argument("--rdo-height", type=float, default=2.2, help="UASTC RDO lambda for height maps")
    parser.add_argument("--zcmp", type=int, default=5, help="Zstd supercompression level (default: 5)")
    parser.add_argument("--skip-existing", action="store_true", help="Reuse existing valid .ktx2 outputs (> 1 KB)")
    parser.add_argument("--workers", type=int, default=max(2, min(4, os.cpu_count() or 4)))
    args = parser.parse_args()

    toktx = find_toktx()
    print(f"[steam-hd] Using toktx: {toktx}")
    OUT_TEX_DIR.mkdir(parents=True, exist_ok=True)
    _copy_basis_transcoder()

    src_files = sorted(SRC_TEX_DIR.glob("*.webp"))
    if not src_files:
        raise RuntimeError(f"No .webp textures found in {SRC_TEX_DIR}")

    textures_map: Dict[str, str] = {}
    heights_map: Dict[str, str] = {}
    tex_bytes = 0
    height_bytes = 0

    with tempfile.TemporaryDirectory(prefix="smw_hd_bake_") as tmp_str:
        tmp_dir = Path(tmp_str)
        print(f"[steam-hd] Baking {len(src_files)} PBR textures at {args.size}x{args.size} ({args.workers} workers)...")
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futs = [
                pool.submit(
                    _encode_one_source_texture,
                    toktx,
                    src,
                    OUT_TEX_DIR / f"{src.stem}.ktx2",
                    tmp_dir,
                    args.size,
                    args.uastc_quality,
                    args.rdo_albedo,
                    args.rdo_linear,
                    args.zcmp,
                    args.skip_existing,
                )
                for src in src_files
            ]
            for fut in as_completed(futs):
                stem, nb = fut.result()
                tex_bytes += nb
                textures_map[f"textures/{stem}.webp"] = f"hd/textures/{stem}.ktx2"

        print(f"[steam-hd] Baking {len(POM_HEIGHT_BASES)} Poisson-integrated 2K height maps...")
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            hfuts = [
                pool.submit(
                    _encode_one_height_map,
                    toktx,
                    base,
                    tmp_dir,
                    args.size,
                    args.uastc_quality,
                    args.rdo_height,
                    args.zcmp,
                    args.skip_existing,
                )
                for base in POM_HEIGHT_BASES
            ]
            for fut in as_completed(hfuts):
                res = fut.result()
                if res is not None:
                    h_stem, nb = res
                    base = h_stem[: -len("_height")]
                    height_bytes += nb
                    heights_map[f"textures/{base}_albedo.webp"] = f"hd/textures/{h_stem}.ktx2"

        print(f"[steam-hd] Baking 3 shared {args.craft_size}x{args.craft_size} craft micro-maps...")
        craft_maps = _encode_craft_micro_maps(toktx, tmp_dir, craft_size=args.craft_size, zcmp=args.zcmp)

    # Preserve existing models entries written by pack_meshopt.mjs
    existing_models: Dict[str, str] = {}
    if MANIFEST_PATH.is_file():
        try:
            prev = json.loads(MANIFEST_PATH.read_text("utf-8"))
            if isinstance(prev.get("models"), dict):
                existing_models = dict(prev["models"])
        except Exception:
            pass

    total_bytes = _dir_size_bytes(HD_ROOT)
    manifest = {
        "version": 1,
        "textureSize": args.size,
        "craftMapSize": args.craft_size,
        "format": "ktx2-uastc-zstd",
        "textures": dict(sorted(textures_map.items())),
        "heights": dict(sorted(heights_map.items())),
        "craftMaps": craft_maps,
        "models": dict(sorted(existing_models.items())),
        "totalBytes": total_bytes,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(
        f"[steam-hd] Done: textures={len(textures_map)} ({tex_bytes / 1e6:.2f} MB), "
        f"heights={len(heights_map)} ({height_bytes / 1e6:.2f} MB), "
        f"craftMaps={len(craft_maps)}, total={total_bytes / 1e6:.2f} MB / {MAX_PACK_BYTES / 1e6:.0f} MB"
    )
    if total_bytes >= MAX_PACK_BYTES:
        raise RuntimeError(
            f"Steam HD pack exceeded 250 MB ceiling ({total_bytes / 1e6:.2f} MB >= 250.00 MB)"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
