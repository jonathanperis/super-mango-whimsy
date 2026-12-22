#!/usr/bin/env python3
"""
Super Mango Whimsy — Procedural Tactile Clay PBR Texture Baker for Multi-World Biomes
===================================================================================
Reproducible Pillow + NumPy generator producing 100% seamless, mathematically
periodic 512x512 WebP PBR texture sets (albedo, OpenGL tangent-space normal +X/+Y/+Z,
roughness) under `public/textures/` matching Super Mango Whimsy's sculpted-clay PBR
diorama aesthetic.

Usage:
  python3 scripts/textures/bake_biome_pbr.py --biome canopy_glade
  python3 scripts/textures/bake_biome_pbr.py --biome all
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
OUT_TEX_DIR = REPO_ROOT / "public" / "textures"
SIZE = 512


# ---------------------------------------------------------------------------
# Periodic Signal Helpers (exact toroidal wrap -> seam delta == 0)
# ---------------------------------------------------------------------------

def _smoothstep(e0: float, e1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - e0) / max(e1 - e0, 1e-8), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _periodic_blur(field: np.ndarray, sigma: float) -> np.ndarray:
    if sigma <= 0.05:
        return field.copy()
    radius = max(1, int(round(3.0 * sigma)))
    x = np.arange(-radius, radius + 1, dtype=np.float32)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= np.sum(k)
    tmp = np.zeros_like(field, dtype=np.float32)
    for idx, w in enumerate(k):
        tmp += w * np.roll(field, idx - radius, axis=1)
    out = np.zeros_like(field, dtype=np.float32)
    for idx, w in enumerate(k):
        out += w * np.roll(tmp, idx - radius, axis=0)
    return out


def _periodic_fbm(
    size: int,
    seed: int,
    octaves: Tuple[Tuple[float, float], ...],
) -> np.ndarray:
    """Seamless periodic FBM using smoothed wrapped white noise octaves."""
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    w_sum = 0.0
    for sigma, weight in octaves:
        raw = rng.standard_normal((size, size)).astype(np.float32)
        layer = _periodic_blur(raw, sigma)
        std = float(np.std(layer)) + 1e-6
        acc += (layer / std) * weight
        w_sum += weight
    acc /= max(w_sum, 1e-6)
    lo, hi = float(np.percentile(acc, 1.5)), float(np.percentile(acc, 98.5))
    return np.clip((acc - lo) / max(hi - lo, 1e-6), 0.0, 1.0)


def _height_to_opengl_normal(height: np.ndarray, strength: float = 4.2) -> np.ndarray:
    """Derive unit-normalized OpenGL tangent-space normal (+X right, +Y up, +Z out)."""
    h = height.astype(np.float32)
    # Periodic central differences (axis=1 is +X, axis=0 is -Y in image coordinates)
    dhdx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dhdy_img = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nx = -dhdx
    ny = dhdy_img  # flip image Y (+down) to OpenGL tangent +Y (+up)
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-12)
    vec = np.stack([nx * inv_len, ny * inv_len, nz * inv_len], axis=-1)
    return np.clip(0.5 * vec + 0.5, 0.0, 1.0)


def _hex_to_rgb(hex_color: str) -> np.ndarray:
    s = hex_color.lstrip("#")
    return np.array([int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)], dtype=np.float32) / 255.0


def _lerp_rgb(c0: np.ndarray, c1: np.ndarray, t: np.ndarray) -> np.ndarray:
    t3 = np.clip(t, 0.0, 1.0)[..., None]
    return c0 * (1.0 - t3) + c1 * t3


def _measure_seams(arr: np.ndarray) -> Tuple[float, float]:
    dx = float(np.mean(np.abs(arr[:, 0] - arr[:, -1])))
    dy = float(np.mean(np.abs(arr[0, :] - arr[-1, :])))
    return dx, dy


def _save_webp(arr: np.ndarray, out_path: Path, quality: int = 84, mode: str = "RGB") -> int:
    data = np.clip(np.round(arr * 255.0), 0, 255).astype(np.uint8)
    img = Image.fromarray(data, mode=mode)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="WEBP", quality=quality, method=6)
    return out_path.stat().st_size


# ---------------------------------------------------------------------------
# World 1B — Canopy Glade (sculpted scalloped leaf-scale turf + mossy bark)
# ---------------------------------------------------------------------------

def bake_canopy_glade() -> None:
    print("[bake] Baking World 1B Canopy Glade seamless 512x512 WebP PBR kit...")
    # 1. Overlapping sculpted clay leaf-scale turf (toroidally tiled 8x8 staggered rows)
    rows = 8
    cols = 8
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    u_grid = xx / float(SIZE)
    v_grid = yy / float(SIZE)

    height = np.zeros((SIZE, SIZE), dtype=np.float32)
    leaf_ao = np.ones((SIZE, SIZE), dtype=np.float32)
    leaf_tip = np.zeros((SIZE, SIZE), dtype=np.float32)
    leaf_vein = np.zeros((SIZE, SIZE), dtype=np.float32)
    leaf_tone = np.full((SIZE, SIZE), 0.5, dtype=np.float32)

    rng = np.random.default_rng(1107)
    # Pre-assign deterministic per-leaf hue/tint variance
    tones = rng.uniform(0.0, 1.0, (rows, cols)).astype(np.float32)
    tilts = rng.uniform(-0.14, 0.14, (rows, cols)).astype(np.float32)
    size_jit = rng.uniform(0.92, 1.08, (rows, cols)).astype(np.float32)

    micro_clay = _periodic_fbm(SIZE, 1111, ((1.4, 0.55), (4.5, 0.30), (14.0, 0.15)))
    macro_var = _periodic_fbm(SIZE, 1117, ((18.0, 0.55), (48.0, 0.45)))

    # Stamp overlapping rows back-to-front so lower rows tuck cleanly underneath upper crowns
    for r in range(rows):
        row_shift = 0.5 if (r % 2 == 1) else 0.0
        cy = (r + 0.5) / float(rows)
        for c in range(cols):
            cx = (c + 0.5 + row_shift) / float(cols) % 1.0
            # Wrapped delta in normalized [−0.5, 0.5] torus coords
            dx = (u_grid - cx + 0.5) % 1.0 - 0.5
            dy = (v_grid - cy + 0.5) % 1.0 - 0.5

            # Mild rotation for organic handcrafted clay placement
            ang = float(tilts[r, c])
            ca, sa = float(np.cos(ang)), float(np.sin(ang))
            lx = (dx * ca - dy * sa) * cols / float(size_jit[r, c])
            ly = (dx * sa + dy * ca) * rows / float(size_jit[r, c])

            # Teardrop leaf-scale silhouette pointing downward (+ly) with pillowy rounded base
            taper = 1.0 - 0.34 * np.clip((ly + 0.65) / 1.45, 0.0, 1.0)
            rx = lx / np.maximum(0.28, 0.68 * taper)
            ry = (ly + 0.02) / 0.78
            dist = np.sqrt(rx * rx + ry * ry)

            # Soft outer rim & sculpted rounded pillow dome
            mask = _smoothstep(1.02, 0.80, dist)
            inside = mask > 0.01
            if not np.any(inside):
                continue

            dome = np.clip(1.0 - dist * dist, 0.0, 1.0) ** 0.58
            # Subtle raised center midrib vein + delicate diagonal clay ribs
            midrib = np.exp(-((lx / 0.068) ** 2)) * _smoothstep(0.75, 0.05, np.abs(ly))
            side_ribs = 0.5 + 0.5 * np.sin((ly * 11.0 - np.abs(lx) * 9.5))
            side_rib_mask = side_ribs * _smoothstep(0.85, 0.15, dist) * (1.0 - midrib * 0.5)

            # Subtle forward tilt so lower tip catches warm sunlight
            slope_h = 0.38 + 0.44 * dome + 0.16 * np.clip((ly + 0.6) / 1.3, 0.0, 1.0) + 0.08 * midrib + 0.03 * side_rib_mask
            tip_mask = _smoothstep(-0.1, 0.65, ly) * _smoothstep(0.95, 0.30, dist)
            edge_ao = _smoothstep(1.0, 0.46, dist)

            # Paint leaf onto height/AO buffers using soft overlap blending (front leaf occludes back leaf)
            layer_h = slope_h * mask + (0.04 * (micro_clay - 0.5)) * mask
            # Carve narrow crevice AO immediately outside leaf rim on underlying leaves
            drop_shadow = np.exp(-((dist - 1.0) / 0.22) ** 2) * (dist >= 0.82) * _smoothstep(-0.3, 0.6, ly)
            leaf_ao = leaf_ao * (1.0 - 0.36 * drop_shadow)

            blend = np.clip(mask * 1.15, 0.0, 1.0)
            # Only overwrite pixels where this overlapping leaf sits higher or is visibly foreground
            height = height * (1.0 - blend) + np.maximum(height * 0.62, layer_h) * blend
            leaf_ao = leaf_ao * (1.0 - blend) + (0.58 + 0.42 * edge_ao) * blend
            leaf_tip = leaf_tip * (1.0 - blend) + tip_mask * blend
            leaf_vein = leaf_vein * (1.0 - blend) + (midrib * 0.72 + side_rib_mask * 0.28) * blend
            leaf_tone = leaf_tone * (1.0 - blend) + float(tones[r, c]) * blend

    height = np.clip(height + 0.04 * (micro_clay - 0.5), 0.0, 1.0)
    h_lo, h_hi = float(np.percentile(height, 1.0)), float(np.percentile(height, 99.0))
    height_n = np.clip((height - h_lo) / max(h_hi - h_lo, 1e-6), 0.0, 1.0)

    c_deep = _hex_to_rgb("#3c8c2e")
    c_mid = _hex_to_rgb("#5ec23d")
    c_tip = _hex_to_rgb("#9be658")
    c_alt = _hex_to_rgb("#4dae34")
    c_vein = _hex_to_rgb("#b2f06d")

    alb = _lerp_rgb(c_deep, c_mid, np.clip(height_n * 0.95 + 0.12 * leaf_ao, 0.0, 1.0))
    alb = _lerp_rgb(alb, c_alt, np.clip((leaf_tone - 0.35) * 0.85, 0.0, 1.0))
    alb = _lerp_rgb(alb, c_tip, np.clip(leaf_tip * 0.68 + 0.18 * (macro_var - 0.5), 0.0, 1.0))
    alb = _lerp_rgb(alb, c_vein, np.clip(leaf_vein * 0.36, 0.0, 1.0))
    # Subtle warm clay grain + crevice occlusion
    alb *= (0.78 + 0.26 * leaf_ao)[..., None]
    alb *= (0.94 + 0.12 * micro_clay)[..., None]
    alb = np.clip(alb, 0.0, 1.0)

    leaf_nrm = _height_to_opengl_normal(height_n, strength=6.0)
    # Satin clay crowns (0.55–0.65), matte overlap crevices (0.85–0.92)
    leaf_rough = np.clip(0.90 - 0.33 * (height_n * 0.72 + leaf_tip * 0.28) + 0.04 * (micro_clay - 0.5), 0.54, 0.94)

    for name, arr, q, m in [
        ("canopy_leaf_albedo.webp", alb, 84, "RGB"),
        ("canopy_leaf_normal.webp", leaf_nrm, 94, "RGB"),
        ("canopy_leaf_rough.webp", leaf_rough, 80, "L"),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode=m)
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")

    # 2. Gnarled fluted ancient tree bark with tucked mossy crevices
    # Periodic horizontal ridge distortion so flutes weave organically up the trunk
    warp_x = _periodic_fbm(SIZE, 1201, ((14.0, 0.55), (36.0, 0.45)))
    warp_y = _periodic_fbm(SIZE, 1207, ((10.0, 0.50), (28.0, 0.50)))
    fine_bark = _periodic_fbm(SIZE, 1213, ((1.6, 0.55), (5.0, 0.30), (12.0, 0.15)))
    moss_noise = _periodic_fbm(SIZE, 1223, ((16.0, 0.55), (42.0, 0.45)))

    phase_x = u_grid * 10.0 * 2.0 * np.pi + (warp_x - 0.5) * 3.4
    phase_x2 = u_grid * 22.0 * 2.0 * np.pi + (warp_y - 0.5) * 4.8
    ridge_major = 0.5 + 0.5 * np.cos(phase_x + 0.55 * np.sin(v_grid * 4.0 * np.pi))
    ridge_minor = 0.5 + 0.5 * np.cos(phase_x2 - 0.8 * np.sin(v_grid * 6.0 * np.pi))

    # Occasional gnarled horizontal knot band
    knot_u = (u_grid - 0.42 + 0.5) % 1.0 - 0.5
    knot_v = (v_grid - 0.58 + 0.5) % 1.0 - 0.5
    knot_d = np.sqrt((knot_u * 4.6) ** 2 + (knot_v * 3.2) ** 2)
    knot_ring = np.cos(np.clip(knot_d, 0.0, 1.8) * 3.1 * np.pi) * np.exp(-(knot_d * knot_d) * 1.45)

    bark_h = np.clip(
        0.56 * (ridge_major ** 0.72) + 0.24 * ridge_minor + 0.14 * fine_bark + 0.12 * knot_ring + 0.06 * warp_y,
        0.0,
        1.0,
    )
    b_lo, b_hi = float(np.percentile(bark_h, 1.0)), float(np.percentile(bark_h, 99.0))
    bark_hn = np.clip((bark_h - b_lo) / max(b_hi - b_lo, 1e-6), 0.0, 1.0)

    c_bark_dark = _hex_to_rgb("#4b3220")
    c_bark_mid = _hex_to_rgb("#6b482e")
    c_bark_light = _hex_to_rgb("#8a6140")
    c_moss = _hex_to_rgb("#58a83c")

    b_alb = _lerp_rgb(c_bark_dark, c_bark_mid, _smoothstep(0.12, 0.62, bark_hn))
    b_alb = _lerp_rgb(b_alb, c_bark_light, _smoothstep(0.58, 0.94, bark_hn))
    # Tuck soft mossy green patches inside deeper bark flutes
    moss_mask = _smoothstep(0.58, 0.22, bark_hn) * _smoothstep(0.46, 0.72, moss_noise)
    b_alb = _lerp_rgb(b_alb, c_moss, moss_mask * 0.85)
    b_alb *= (0.90 + 0.16 * fine_bark)[..., None]
    b_alb = np.clip(b_alb, 0.0, 1.0)

    bark_nrm = _height_to_opengl_normal(bark_hn, strength=6.4)
    for name, arr, q in [
        ("canopy_bark_albedo.webp", b_alb, 84),
        ("canopy_bark_normal.webp", bark_nrm, 94),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


BIOMES: Dict[str, callable] = {
    "canopy_glade": bake_canopy_glade,
}


def main() -> int:
    parser = argparse.ArgumentParser(description="Bake seamless biome PBR WebP texture sets.")
    parser.add_argument("--biome", default="all", help="Biome ID or 'all'.")
    args = parser.parse_args()
    if args.biome == "all":
        for fn in BIOMES.values():
            fn()
        return 0
    fn = BIOMES.get(args.biome)
    if fn is None:
        print(f"[bake] Unknown biome '{args.biome}'. Available: {', '.join(BIOMES)}")
        return 1
    fn()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
