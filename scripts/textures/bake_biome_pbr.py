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
    if e0 > e1:
        t = np.clip((e0 - x) / max(e0 - e1, 1e-8), 0.0, 1.0)
    else:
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
        ("canopy_leaf_normal.webp", leaf_nrm, 82, "RGB"),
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
        ("canopy_bark_normal.webp", bark_nrm, 82),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


# ---------------------------------------------------------------------------
# World 2 — Magma Basalt Depths (chiseled basalt slabs + cracked cliff strata)
# ---------------------------------------------------------------------------

def _periodic_voronoi_edges(
    size: int,
    cells_x: int,
    cells_y: int,
    seed: int,
    warp_field: np.ndarray | None = None,
    warp_amp: float = 0.0,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Toroidally tiled Voronoi returning (edge_dist, cell_id_norm, center_dist)."""
    rng = np.random.default_rng(seed)
    pts_x = rng.uniform(0.12, 0.88, (cells_y, cells_x)).astype(np.float32)
    pts_y = rng.uniform(0.12, 0.88, (cells_y, cells_x)).astype(np.float32)
    cell_val = rng.uniform(0.0, 1.0, (cells_y, cells_x)).astype(np.float32)

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / float(size)
    v = yy / float(size)
    if warp_field is not None and warp_amp > 0.0:
        u = (u + (warp_field - 0.5) * warp_amp) % 1.0
        v = (v + (np.roll(warp_field, size // 3, axis=0) - 0.5) * warp_amp) % 1.0

    ux = u * cells_x
    vy = v * cells_y
    ix = np.floor(ux).astype(np.int32)
    iy = np.floor(vy).astype(np.int32)

    d1 = np.full((size, size), 1e9, dtype=np.float32)
    d2 = np.full((size, size), 1e9, dtype=np.float32)
    cid = np.zeros((size, size), dtype=np.float32)

    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            nx_idx = (ix + ox) % cells_x
            ny_idx = (iy + oy) % cells_y
            px = (ix + ox) + pts_x[ny_idx, nx_idx]
            py = (iy + oy) + pts_y[ny_idx, nx_idx]
            dx = ux - px
            dy = vy - py
            dist = np.sqrt(dx * dx + dy * dy)
            closer = dist < d1
            d2 = np.where(closer, d1, np.minimum(d2, dist))
            cid = np.where(closer, cell_val[ny_idx, nx_idx], cid)
            d1 = np.where(closer, dist, d1)

    edge = d2 - d1
    return edge, cid, d1


def bake_magma_basalt() -> None:
    print("[bake] Baking World 2 Magma Basalt Depths seamless 512x512 WebP PBR kit (V3 sculpted slate)...")
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    u_grid = xx / float(SIZE)
    v_grid = yy / float(SIZE)

    # 1. Broad hand-sculpted cool charcoal-slate flagstone cap (3x3 soft beveled slabs, zero busy 9x9 mud web!)
    warp_cap = _periodic_fbm(SIZE, 2101, ((10.0, 0.55), (24.0, 0.45)))
    dimple_clay = _periodic_fbm(SIZE, 2107, ((5.5, 0.60), (13.0, 0.40)))
    micro_stone = _periodic_fbm(SIZE, 2111, ((1.4, 0.55), (4.0, 0.30), (10.0, 0.15)))
    ash_macro = _periodic_fbm(SIZE, 2117, ((18.0, 0.55), (44.0, 0.45)))

    edge_major, cell_id, _ = _periodic_voronoi_edges(SIZE, 3, 3, 2123, warp_cap, 0.065)

    cleft = _smoothstep(0.008, 0.065, edge_major)
    bevel_top = _smoothstep(0.015, 0.22, edge_major) ** 0.62
    facet_tilt = 0.90 + 0.18 * (cell_id - 0.5)

    cap_h = np.clip(
        (0.32 + 0.50 * bevel_top * facet_tilt)
        + 0.10 * (dimple_clay - 0.5)
        + 0.07 * (micro_stone - 0.5),
        0.0,
        1.0,
    )
    cap_h *= (0.48 + 0.52 * cleft)
    ch_lo, ch_hi = float(np.percentile(cap_h, 1.0)), float(np.percentile(cap_h, 99.0))
    cap_hn = np.clip((cap_h - ch_lo) / max(ch_hi - ch_lo, 1e-6), 0.0, 1.0)

    # Pure cool charcoal-slate palette (0% brown mud smear -> crisp golden sunset rim contrast!)
    c_crev = _hex_to_rgb("#2C2E38")
    c_basalt_lo = _hex_to_rgb("#4C505E")
    c_basalt_mid = _hex_to_rgb("#626678")
    c_basalt_hi = _hex_to_rgb("#7E8396")
    c_cool_ash = _hex_to_rgb("#888D9E")

    cap_alb = _lerp_rgb(c_basalt_lo, c_basalt_mid, _smoothstep(0.18, 0.62, cap_hn))
    cap_alb = _lerp_rgb(cap_alb, c_basalt_hi, _smoothstep(0.60, 0.95, cap_hn) * (0.55 + 0.45 * cell_id))
    ash_mask = _smoothstep(0.45, 0.82, ash_macro) * _smoothstep(0.25, 0.78, cap_hn)
    cap_alb = _lerp_rgb(cap_alb, c_cool_ash, ash_mask * 0.28)
    cap_alb = _lerp_rgb(c_crev, cap_alb, _smoothstep(0.0, 0.52, cleft))
    cap_alb *= (0.94 + 0.12 * micro_stone)[..., None]
    cap_alb = np.clip(cap_alb, 0.0, 1.0)

    cap_nrm = _height_to_opengl_normal(cap_hn, strength=5.6)
    # Tactile matte clay slate (0.60-0.90)
    cap_rough = np.clip(0.88 - 0.26 * cap_hn + 0.04 * ash_mask + 0.03 * (micro_stone - 0.5), 0.60, 0.90)

    for name, arr, q, m in [
        ("basalt_cap_albedo.webp", cap_alb, 84, "RGB"),
        ("basalt_cap_normal.webp", cap_nrm, 82, "RGB"),
        ("basalt_cap_rough.webp", cap_rough, 80, "L"),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode=m)
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")

    # 2. Vertical sculpted basalt cliff wall (broad 4x3 staggered rock blocks + sharp stepped geological shelves)
    warp_wall = _periodic_fbm(SIZE, 2203, ((10.0, 0.55), (24.0, 0.45)))
    fine_wall = _periodic_fbm(SIZE, 2209, ((1.5, 0.55), (4.5, 0.30), (11.0, 0.15)))

    e_col, c_col, _ = _periodic_voronoi_edges(SIZE, 4, 3, 2221, warp_wall, 0.068)
    col_mask = _smoothstep(0.012, 0.115, e_col)
    col_bevel = _smoothstep(0.025, 0.26, e_col) ** 0.60

    # Sharp stepped horizontal geological strata shelves (4 bold strata cycles)
    strata_wave = 0.5 + 0.5 * np.sin((v_grid * 4.0 + (warp_wall - 0.5) * 0.48) * 2.0 * np.pi)
    strata_step = _smoothstep(0.36, 0.64, strata_wave)

    wall_h = np.clip(
        (0.24 + 0.44 * col_bevel * (0.86 + 0.26 * (c_col - 0.5)))
        + 0.26 * strata_step
        + 0.10 * (fine_wall - 0.5),
        0.0,
        1.0,
    )
    wall_h *= (0.34 + 0.66 * col_mask)
    wh_lo, wh_hi = float(np.percentile(wall_h, 1.0)), float(np.percentile(wall_h, 99.0))
    wall_hn = np.clip((wall_h - wh_lo) / max(wh_hi - wh_lo, 1e-6), 0.0, 1.0)

    # Clean neutral-cool bright slate so dioramaScene 4-stop uniforms paint razor-sharp slate vs terracotta strata!
    cw_crev = _hex_to_rgb("#3B3D48")
    cw_lo = _hex_to_rgb("#7E8292")
    cw_mid = _hex_to_rgb("#9DA2B4")
    cw_hi = _hex_to_rgb("#BDC2D4")

    w_alb = _lerp_rgb(cw_lo, cw_mid, _smoothstep(0.16, 0.60, wall_hn))
    w_alb = _lerp_rgb(w_alb, cw_hi, _smoothstep(0.58, 0.94, wall_hn) * (0.5 + 0.5 * c_col))
    w_alb = _lerp_rgb(cw_crev, w_alb, _smoothstep(0.0, 0.46, col_mask))
    w_alb *= (0.93 + 0.14 * fine_wall)[..., None]
    w_alb = np.clip(w_alb, 0.0, 1.0)

    wall_nrm = _height_to_opengl_normal(wall_hn, strength=6.6)
    for name, arr, q in [
        ("basalt_cliff_albedo.webp", w_alb, 84),
        ("basalt_cliff_normal.webp", wall_nrm, 82),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


def bake_cloudspire_skyway() -> None:
    print("[bake] Baking World 4 Cloudspire Skyway seamless 512x512 WebP PBR kit...")
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    v_grid = yy / float(SIZE)

    # 1. Pillowy quilted white-cream cumulus clay puffs (layered rounded domes + velvety micro grain)
    warp_c = _periodic_fbm(SIZE, 4101, ((12.0, 0.55), (26.0, 0.45)))
    micro_clay = _periodic_fbm(SIZE, 4107, ((1.5, 0.55), (4.5, 0.30), (11.0, 0.15)))
    _, cid_big, d_big = _periodic_voronoi_edges(SIZE, 4, 4, 4111, warp_c, 0.055)
    _, cid_sm, d_sm = _periodic_voronoi_edges(SIZE, 7, 7, 4127, warp_c, 0.045)

    # Rounded pillowy dome height per cell (broad domed tops, gentle dimpled seams)
    dome_big = np.clip(1.0 - (d_big / 0.72) ** 2.1, 0.0, 1.0)
    dome_sm = np.clip(1.0 - (d_sm / 0.76) ** 1.9, 0.0, 1.0)
    cloud_h = np.clip(0.62 * dome_big * (0.90 + 0.18 * cid_big) + 0.38 * dome_sm * (0.90 + 0.16 * cid_sm) + 0.04 * (micro_clay - 0.5), 0.0, 1.0)
    ch_lo, ch_hi = float(np.percentile(cloud_h, 1.0)), float(np.percentile(cloud_h, 99.0))
    cloud_hn = np.clip((cloud_h - ch_lo) / max(ch_hi - ch_lo, 1e-6), 0.0, 1.0)

    c_dimple = _hex_to_rgb("#C9DFEF")
    c_ivory = _hex_to_rgb("#F2F4F2")
    c_cream = _hex_to_rgb("#FFFFFF")

    c_alb = _lerp_rgb(c_dimple, c_ivory, _smoothstep(0.06, 0.48, cloud_hn))
    c_alb = _lerp_rgb(c_alb, c_cream, _smoothstep(0.45, 0.90, cloud_hn))
    c_alb *= (0.97 + 0.06 * micro_clay)[..., None]
    c_alb = np.clip(c_alb, 0.0, 1.0)

    c_nrm = _height_to_opengl_normal(cloud_hn, strength=4.6)
    c_rough = np.clip(0.92 - 0.20 * cloud_hn + 0.03 * (micro_clay - 0.5), 0.70, 0.94)

    for name, arr, q, m in [
        ("cloud_turf_albedo.webp", c_alb, 84, "RGB"),
        ("cloud_turf_normal.webp", c_nrm, 82, "RGB"),
        ("cloud_turf_rough.webp", c_rough, 80, "L"),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode=m)
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")

    # 2. Cool faceted sky-island limestone cliff strata (4x3 staggered blocks + crisp horizontal ledges)
    warp_l = _periodic_fbm(SIZE, 4201, ((10.0, 0.55), (24.0, 0.45)))
    fine_l = _periodic_fbm(SIZE, 4207, ((1.5, 0.55), (4.5, 0.30), (11.0, 0.15)))
    warm_dust = _periodic_fbm(SIZE, 4211, ((16.0, 0.55), (40.0, 0.45)))

    e_blk, c_blk, _ = _periodic_voronoi_edges(SIZE, 4, 3, 4229, warp_l, 0.062)
    blk_mask = _smoothstep(0.012, 0.11, e_blk)
    blk_bevel = _smoothstep(0.024, 0.25, e_blk) ** 0.58

    strata_wave = 0.5 + 0.5 * np.sin((v_grid * 4.0 + (warp_l - 0.5) * 0.42) * 2.0 * np.pi)
    strata_step = _smoothstep(0.36, 0.64, strata_wave)

    lime_h = np.clip(
        (0.24 + 0.44 * blk_bevel * (0.86 + 0.24 * (c_blk - 0.5)))
        + 0.25 * strata_step
        + 0.10 * (fine_l - 0.5),
        0.0,
        1.0,
    )
    lime_h *= (0.50 + 0.50 * blk_mask)
    lh_lo, lh_hi = float(np.percentile(lime_h, 1.0)), float(np.percentile(lime_h, 99.0))
    lime_hn = np.clip((lime_h - lh_lo) / max(lh_hi - lh_lo, 1e-6), 0.0, 1.0)

    l_crev = _hex_to_rgb("#6E7C8E")
    l_lo = _hex_to_rgb("#96A6B8")
    l_mid = _hex_to_rgb("#BAC6D4")
    l_hi = _hex_to_rgb("#DCE6EE")
    l_dust = _hex_to_rgb("#DED6C8")

    l_alb = _lerp_rgb(l_lo, l_mid, _smoothstep(0.16, 0.60, lime_hn))
    l_alb = _lerp_rgb(l_alb, l_hi, _smoothstep(0.58, 0.94, lime_hn) * (0.5 + 0.5 * c_blk))
    l_alb = _lerp_rgb(l_alb, l_dust, _smoothstep(0.46, 0.80, warm_dust) * 0.22)
    l_alb = _lerp_rgb(l_crev, l_alb, _smoothstep(0.0, 0.44, blk_mask))
    l_alb *= (0.95 + 0.10 * fine_l)[..., None]
    l_alb = np.clip(l_alb, 0.0, 1.0)

    l_nrm = _height_to_opengl_normal(lime_hn, strength=4.6)
    for name, arr, q in [
        ("limestone_cliff_albedo.webp", l_alb, 84),
        ("limestone_cliff_normal.webp", l_nrm, 82),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


def bake_obsidian_keep() -> None:
    print("[bake] World 5 — Obsidian Keep (staggered indigo ashlar brick + beveled silver-slate capstones)")
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    u_grid = xx / float(SIZE)
    v_grid = yy / float(SIZE)

    # 1. Staggered sculpted-clay indigo-navy dungeon ashlar brickwork (8 rows x 4 cols)
    warp_b = _periodic_fbm(SIZE, 5101, ((12.0, 0.55), (28.0, 0.45)))
    fine_b = _periodic_fbm(SIZE, 5107, ((1.5, 0.55), (4.0, 0.30), (10.0, 0.15)))
    row_f = v_grid * 8.0 + (warp_b - 0.5) * 0.08
    row_idx = np.floor(row_f).astype(np.int32) % 8
    row_frac = row_f - np.floor(row_f)

    col_shift = (row_idx % 2).astype(np.float32) * 0.5
    col_f = u_grid * 4.0 + col_shift + (warp_b - 0.5) * 0.05
    col_idx = np.floor(col_f).astype(np.int32) % 4
    col_frac = col_f - np.floor(col_f)

    edge_v = np.minimum(row_frac, 1.0 - row_frac)
    edge_h = np.minimum(col_frac, 1.0 - col_frac)
    # Match physical aspect (~2:1 brick width:height)
    edge_dist = np.minimum(edge_v, edge_h * 2.0)

    mortar_mask = _smoothstep(0.032, 0.095, edge_dist)
    bevel = _smoothstep(0.065, 0.24, edge_dist) ** 0.62

    # Deterministic per-brick variation hash (toroidal via wrapped row_idx/col_idx)
    brick_hash = (((row_idx * 73856093) ^ (col_idx * 19349663)) & 0xFFFF).astype(np.float32) / 65535.0
    brick_h = np.clip(
        (0.28 + 0.56 * bevel * (0.86 + 0.26 * (brick_hash - 0.5))) + 0.10 * (fine_b - 0.5),
        0.0,
        1.0,
    )
    brick_h *= (0.18 + 0.82 * mortar_mask)
    bh_lo, bh_hi = float(np.percentile(brick_h, 1.0)), float(np.percentile(brick_h, 99.0))
    brick_hn = np.clip((brick_h - bh_lo) / max(bh_hi - bh_lo, 1e-6), 0.0, 1.0)

    b_mortar = _hex_to_rgb("#20263B")
    b_lo = _hex_to_rgb("#4B587A")
    b_mid = _hex_to_rgb("#64749B")
    b_hi = _hex_to_rgb("#8C9CC0")
    b_tint_violet = _hex_to_rgb("#6B6896")

    b_alb = _lerp_rgb(b_lo, b_mid, _smoothstep(0.18, 0.64, brick_hn))
    b_alb = _lerp_rgb(b_alb, b_tint_violet, np.clip((brick_hash - 0.35) * 0.55, 0.0, 0.32))
    b_alb = _lerp_rgb(b_alb, b_hi, _smoothstep(0.62, 0.96, brick_hn) * (0.45 + 0.55 * mortar_mask))
    b_alb = _lerp_rgb(b_mortar, b_alb, _smoothstep(0.0, 0.45, mortar_mask))
    b_alb *= (0.94 + 0.12 * fine_b)[..., None]
    b_alb = np.clip(b_alb, 0.0, 1.0)

    b_nrm = _height_to_opengl_normal(brick_hn, strength=5.4)
    b_rough = np.clip(0.90 - 0.24 * brick_hn + 0.04 * (fine_b - 0.5), 0.60, 0.92)

    for name, arr, q, m in [
        ("castle_brick_albedo.webp", b_alb, 84, "RGB"),
        ("castle_brick_normal.webp", b_nrm, 82, "RGB"),
        ("castle_brick_rough.webp", b_rough, 80, "L"),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode=m)
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")

    # 2. Beveled silver-slate fortress capstone slabs (4x2 cut ashlar blocks with subtle chiseled bevels)
    warp_s = _periodic_fbm(SIZE, 5201, ((10.0, 0.55), (26.0, 0.45)))
    fine_s = _periodic_fbm(SIZE, 5207, ((1.5, 0.55), (4.5, 0.30), (11.0, 0.15)))
    s_row_f = v_grid * 2.0 + (warp_s - 0.5) * 0.04
    s_row_idx = np.floor(s_row_f).astype(np.int32) % 2
    s_row_frac = s_row_f - np.floor(s_row_f)
    s_col_f = u_grid * 4.0 + (s_row_idx % 2).astype(np.float32) * 0.5 + (warp_s - 0.5) * 0.04
    s_col_idx = np.floor(s_col_f).astype(np.int32) % 4
    s_col_frac = s_col_f - np.floor(s_col_f)

    s_dist = np.minimum(np.minimum(s_row_frac, 1.0 - s_row_frac) * 2.0, np.minimum(s_col_frac, 1.0 - s_col_frac))
    s_mask = _smoothstep(0.018, 0.068, s_dist)
    s_bevel = _smoothstep(0.040, 0.22, s_dist) ** 0.58
    s_hash = (((s_row_idx * 41231) ^ (s_col_idx * 98299)) & 0xFFFF).astype(np.float32) / 65535.0

    cap_h = np.clip((0.30 + 0.56 * s_bevel * (0.90 + 0.20 * (s_hash - 0.5))) + 0.12 * (fine_s - 0.5), 0.0, 1.0)
    cap_h *= (0.34 + 0.66 * s_mask)
    ch_lo, ch_hi = float(np.percentile(cap_h, 1.0)), float(np.percentile(cap_h, 99.0))
    cap_hn = np.clip((cap_h - ch_lo) / max(ch_hi - ch_lo, 1e-6), 0.0, 1.0)

    c_seam = _hex_to_rgb("#485064")
    c_lo = _hex_to_rgb("#788298")
    c_mid = _hex_to_rgb("#98A2B8")
    c_hi = _hex_to_rgb("#BAC4D8")

    c_alb = _lerp_rgb(c_lo, c_mid, _smoothstep(0.18, 0.62, cap_hn))
    c_alb = _lerp_rgb(c_alb, c_hi, _smoothstep(0.60, 0.94, cap_hn))
    c_alb = _lerp_rgb(c_seam, c_alb, _smoothstep(0.0, 0.45, s_mask))
    c_alb *= (0.95 + 0.10 * fine_s)[..., None]
    c_alb = np.clip(c_alb, 0.0, 1.0)

    c_nrm = _height_to_opengl_normal(cap_hn, strength=4.2)
    for name, arr, q in [
        ("castle_cap_albedo.webp", c_alb, 84),
        ("castle_cap_normal.webp", c_nrm, 82),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


def bake_frostbite_glacier() -> None:
    print("[bake] World 6 — Frostbite Glacier (wind-sculpted snowdrift cap + crystalline blue-slate cliff)")
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    u_grid = xx / float(SIZE)
    v_grid = yy / float(SIZE)

    # 1. Pillowy wind-sculpted snowdrifts with soft ice-glaze ripples (512x512 seamless)
    drift_macro = _periodic_fbm(SIZE, 6101, ((26.0, 0.56), (11.0, 0.30), (4.5, 0.14)))
    drift_ridge = np.sin((v_grid * 6.0 + (drift_macro - 0.5) * 0.85) * 2.0 * np.pi) * 0.5 + 0.5
    sparkle_fine = _periodic_fbm(SIZE, 6107, ((1.2, 0.55), (3.0, 0.30), (8.0, 0.15)))
    glaze_mask = _smoothstep(0.56, 0.88, _periodic_fbm(SIZE, 6113, ((18.0, 0.60), (7.5, 0.40))))

    snow_h = np.clip(0.58 * drift_macro + 0.28 * drift_ridge + 0.14 * sparkle_fine, 0.0, 1.0)
    sh_lo, sh_hi = float(np.percentile(snow_h, 1.0)), float(np.percentile(snow_h, 99.0))
    snow_hn = np.clip((snow_h - sh_lo) / max(sh_hi - sh_lo, 1e-6), 0.0, 1.0)

    s_trough = _hex_to_rgb("#B6D6EC")
    s_mid = _hex_to_rgb("#E2F2FC")
    s_crest = _hex_to_rgb("#F6FBFF")
    s_ice = _hex_to_rgb("#9EE2F8")

    s_alb = _lerp_rgb(s_trough, s_mid, _smoothstep(0.14, 0.60, snow_hn))
    s_alb = _lerp_rgb(s_alb, s_crest, _smoothstep(0.58, 0.94, snow_hn))
    s_alb = _lerp_rgb(s_alb, s_ice, glaze_mask * 0.26 * (1.0 - _smoothstep(0.75, 0.98, snow_hn)))
    s_alb *= (0.97 + 0.06 * sparkle_fine)[..., None]
    s_alb = np.clip(s_alb, 0.0, 1.0)

    s_nrm = _height_to_opengl_normal(snow_hn, strength=3.4)
    # Roughness 0.42..0.72 with smoother translucent ice-glaze sheen patches
    s_rough = np.clip(0.70 - 0.16 * snow_hn - 0.16 * glaze_mask + 0.05 * (sparkle_fine - 0.5), 0.42, 0.72)

    for name, arr, q, m in [
        ("glacier_snow_albedo.webp", s_alb, 82, "RGB"),
        ("glacier_snow_normal.webp", s_nrm, 82, "RGB"),
        ("glacier_snow_rough.webp", s_rough, 78, "L"),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode=m)
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")

    # 2. Clean sculpted faceted blue-slate rock plates (periodic toroidal Voronoi) + sparse turquoise crystal veins
    rng_v = np.random.default_rng(6219)
    n_sites = 18
    sx = rng_v.uniform(0.0, 1.0, n_sites).astype(np.float32)
    sy = rng_v.uniform(0.0, 1.0, n_sites).astype(np.float32)
    site_tone = rng_v.uniform(0.0, 1.0, n_sites).astype(np.float32)
    site_has_vein = (rng_v.uniform(0.0, 1.0, n_sites) > 0.62)

    warp_u = (_periodic_fbm(SIZE, 6201, ((14.0, 0.7), (5.0, 0.3))) - 0.5) * 0.06
    warp_v = (_periodic_fbm(SIZE, 6203, ((14.0, 0.7), (5.0, 0.3))) - 0.5) * 0.06
    ug = (u_grid + warp_u) % 1.0
    vg = (v_grid + warp_v) % 1.0

    d1 = np.full((SIZE, SIZE), 10.0, dtype=np.float32)
    d2 = np.full((SIZE, SIZE), 10.0, dtype=np.float32)
    id1 = np.zeros((SIZE, SIZE), dtype=np.int32)
    for idx in range(n_sites):
        dx = np.abs(ug - sx[idx])
        dx = np.minimum(dx, 1.0 - dx)
        dy = np.abs(vg - sy[idx])
        dy = np.minimum(dy, 1.0 - dy) * 1.65
        dist = np.sqrt(dx * dx + dy * dy)
        closer = dist < d1
        d2 = np.where(closer, d1, np.minimum(d2, dist))
        d1 = np.where(closer, dist, d1)
        id1 = np.where(closer, idx, id1)

    edge_dist = d2 - d1
    plate_bevel = _smoothstep(0.004, 0.11, edge_dist) ** 0.52
    plate_tone = site_tone[id1]
    subtle_grain = _periodic_fbm(SIZE, 6209, ((4.0, 0.6), (1.8, 0.4)))

    cliff_h = np.clip(plate_bevel * (0.68 + 0.24 * plate_tone) + 0.08 * (subtle_grain - 0.5), 0.0, 1.0)
    ch_lo, ch_hi = float(np.percentile(cliff_h, 1.0)), float(np.percentile(cliff_h, 99.0))
    cliff_hn = np.clip((cliff_h - ch_lo) / max(ch_hi - ch_lo, 1e-6), 0.0, 1.0)

    # Sparse crisp glowing turquoise crystal seams tucked along select plate edges
    vein_pick = site_has_vein[id1].astype(np.float32)
    vein_mask = (1.0 - _smoothstep(0.003, 0.022, edge_dist)) * vein_pick
    vein_core = (1.0 - _smoothstep(0.001, 0.009, edge_dist)) * vein_pick

    r_crev = _hex_to_rgb("#567494")
    r_mid = _hex_to_rgb("#6F90AE")
    r_edge = _hex_to_rgb("#96B8D6")
    r_vein = _hex_to_rgb("#5CE6FF")
    r_core = _hex_to_rgb("#C4FAFF")

    c_alb = _lerp_rgb(r_crev, r_mid, _smoothstep(0.10, 0.52, cliff_hn))
    c_alb = _lerp_rgb(c_alb, r_edge, _smoothstep(0.56, 0.94, cliff_hn))
    c_alb = _lerp_rgb(c_alb, r_vein, vein_mask * 0.76)
    c_alb = _lerp_rgb(c_alb, r_core, vein_core * 0.88)
    c_alb *= (0.96 + 0.08 * subtle_grain)[..., None]
    c_alb = np.clip(c_alb, 0.0, 1.0)

    c_nrm = _height_to_opengl_normal(np.clip(cliff_hn - 0.12 * (1.0 - plate_bevel), 0.0, 1.0), strength=4.8)
    for name, arr, q in [
        ("glacier_cliff_albedo.webp", c_alb, 82),
        ("glacier_cliff_normal.webp", c_nrm, 82),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


def bake_starlight_whimsy() -> None:
    print("[bake] World 7 — Starlight Whimsy (diamond-tufted lavender velvet cap + kintsugi amethyst cliff)")
    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    u_grid = xx / float(SIZE)
    v_grid = yy / float(SIZE)

    # 1. Diamond-tufted lavender-periwinkle velvet quilt with brushed-gold tuft studs (6x6 periodic)
    warp_q = (_periodic_fbm(SIZE, 7101, ((14.0, 0.65), (5.5, 0.35))) - 0.5) * 0.022
    weave_fine = _periodic_fbm(SIZE, 7107, ((1.4, 0.55), (3.2, 0.30), (9.0, 0.15)))
    shimmer = _periodic_fbm(SIZE, 7113, ((20.0, 0.55), (8.0, 0.45)))

    freq = 6.0
    du = (u_grid + warp_q) * freq
    dv = (v_grid - warp_q) * freq
    a = (du + dv) * 0.5
    b = (du - dv) * 0.5
    fa = np.abs((a - np.floor(a)) - 0.5) * 2.0  # 0 at center, 1 at seam
    fb = np.abs((b - np.floor(b)) - 0.5) * 2.0
    seam_dist = np.minimum(1.0 - fa, 1.0 - fb)

    # Plump pillow dome + crisp pinched tuft creases
    pillow = np.clip(1.0 - (fa * fa * 0.46 + fb * fb * 0.46), 0.0, 1.0) ** 0.72
    crease = _smoothstep(0.0, 0.16, seam_dist)
    # Distance to diamond corners (where both a and b are near integers)
    da = np.minimum(a - np.floor(a), 1.0 - (a - np.floor(a)))
    db = np.minimum(b - np.floor(b), 1.0 - (b - np.floor(b)))
    corner_r = np.sqrt(da * da + db * db)
    stud_mask = 1.0 - _smoothstep(0.052, 0.088, corner_r)
    stud_core = 1.0 - _smoothstep(0.014, 0.048, corner_r)
    dimple = _smoothstep(0.05, 0.20, corner_r)

    velvet_h = np.clip(
        (0.24 + 0.64 * pillow * crease * (0.48 + 0.52 * dimple))
        + 0.22 * stud_mask
        + 0.05 * (weave_fine - 0.5),
        0.0,
        1.0,
    )
    vh_lo, vh_hi = float(np.percentile(velvet_h, 1.0)), float(np.percentile(velvet_h, 99.0))
    velvet_hn = np.clip((velvet_h - vh_lo) / max(vh_hi - vh_lo, 1e-6), 0.0, 1.0)

    q_trough = _hex_to_rgb("#7B69BE")
    q_mid = _hex_to_rgb("#A494E8")
    q_crest = _hex_to_rgb("#D6CCFF")
    q_stud_rim = _hex_to_rgb("#E5B24C")
    q_stud_hi = _hex_to_rgb("#FCE07A")
    q_stud_spec = _hex_to_rgb("#FFF6C8")

    q_alb = _lerp_rgb(q_trough, q_mid, _smoothstep(0.10, 0.58, pillow * crease * (0.55 + 0.45 * dimple)))
    q_alb = _lerp_rgb(q_alb, q_crest, _smoothstep(0.56, 0.94, pillow) * (0.72 + 0.28 * shimmer))
    # Subtle starlight velvet sheen tint
    q_alb *= (0.95 + 0.09 * weave_fine)[..., None]
    # Gold button studs at tuft vertices
    stud_col = _lerp_rgb(q_stud_rim, q_stud_hi, _smoothstep(0.0, 0.75, stud_core))
    stud_col = _lerp_rgb(stud_col, q_stud_spec, (1.0 - _smoothstep(0.008, 0.028, corner_r)) * 0.72)
    q_alb = _lerp_rgb(q_alb, stud_col, stud_mask)
    q_alb = np.clip(q_alb, 0.0, 1.0)

    q_nrm = _height_to_opengl_normal(velvet_hn, strength=4.2)
    q_rough = np.clip(0.78 - 0.18 * pillow + 0.05 * (weave_fine - 0.5) - 0.42 * stud_mask, 0.22, 0.84)

    for name, arr, q, m in [
        ("whimsy_cap_albedo.webp", q_alb, 82, "RGB"),
        ("whimsy_cap_normal.webp", q_nrm, 82, "RGB"),
        ("whimsy_cap_rough.webp", q_rough, 78, "L"),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode=m)
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")

    # 2. Deep amethyst Voronoi rock plates + horizontal sapphire-teal band + liquid-gold kintsugi cracks
    rng_v = np.random.default_rng(7219)
    n_sites = 18
    sx = rng_v.uniform(0.0, 1.0, n_sites).astype(np.float32)
    sy = rng_v.uniform(0.0, 1.0, n_sites).astype(np.float32)
    site_tone = rng_v.uniform(0.0, 1.0, n_sites).astype(np.float32)
    site_has_kintsugi = rng_v.uniform(0.0, 1.0, n_sites) > 0.34

    warp_u = (_periodic_fbm(SIZE, 7201, ((14.0, 0.65), (5.0, 0.35))) - 0.5) * 0.065
    warp_v = (_periodic_fbm(SIZE, 7203, ((14.0, 0.65), (5.0, 0.35))) - 0.5) * 0.065
    ug = (u_grid + warp_u) % 1.0
    vg = (v_grid + warp_v) % 1.0

    d1 = np.full((SIZE, SIZE), 10.0, dtype=np.float32)
    d2 = np.full((SIZE, SIZE), 10.0, dtype=np.float32)
    id1 = np.zeros((SIZE, SIZE), dtype=np.int32)
    for idx in range(n_sites):
        dx = np.abs(ug - sx[idx])
        dx = np.minimum(dx, 1.0 - dx)
        dy = np.abs(vg - sy[idx])
        dy = np.minimum(dy, 1.0 - dy) * 1.55
        dist = np.sqrt(dx * dx + dy * dy)
        closer = dist < d1
        d2 = np.where(closer, d1, np.minimum(d2, dist))
        d1 = np.where(closer, dist, d1)
        id1 = np.where(closer, idx, id1)

    edge_dist = d2 - d1
    plate_bevel = _smoothstep(0.004, 0.11, edge_dist) ** 0.54
    plate_tone = site_tone[id1]
    subtle_grain = _periodic_fbm(SIZE, 7209, ((4.0, 0.60), (1.8, 0.40)))

    cliff_h = np.clip(plate_bevel * (0.66 + 0.26 * plate_tone) + 0.09 * (subtle_grain - 0.5), 0.0, 1.0)
    ch_lo, ch_hi = float(np.percentile(cliff_h, 1.0)), float(np.percentile(cliff_h, 99.0))
    cliff_hn = np.clip((cliff_h - ch_lo) / max(ch_hi - ch_lo, 1e-6), 0.0, 1.0)

    # Shimmering teal-sapphire mineral stratum ribbon (toroidally wrapped sine)
    band_wave = v_grid + (_periodic_fbm(SIZE, 7213, ((18.0, 0.7), (7.0, 0.3))) - 0.5) * 0.14
    teal_band = np.exp(-(((np.sin((band_wave - 0.58) * 2.0 * np.pi)) / 0.52) ** 2))
    teal_band *= _smoothstep(0.32, 0.85, np.cos((band_wave - 0.58) * 2.0 * np.pi) * 0.5 + 0.5)

    # Non-inverted liquid-gold kintsugi cracks along Voronoi plate seams
    crack_pick = site_has_kintsugi[id1].astype(np.float32)
    gold_halo = (1.0 - _smoothstep(0.002, 0.018, edge_dist)) * crack_pick
    gold_core = (1.0 - _smoothstep(0.0008, 0.007, edge_dist)) * crack_pick

    w_crev = _hex_to_rgb("#3D2E6F")
    w_mid = _hex_to_rgb("#624C9C")
    w_edge = _hex_to_rgb("#8F78CA")
    w_teal = _hex_to_rgb("#4690BA")
    w_gold = _hex_to_rgb("#FFE27A")
    w_core = _hex_to_rgb("#FFF8D0")

    w_alb = _lerp_rgb(w_crev, w_mid, _smoothstep(0.10, 0.52, cliff_hn))
    w_alb = _lerp_rgb(w_alb, w_edge, _smoothstep(0.56, 0.94, cliff_hn))
    w_alb = _lerp_rgb(w_alb, w_teal, teal_band * 0.58 * (0.45 + 0.55 * plate_bevel))
    w_alb = _lerp_rgb(w_alb, w_gold, gold_halo * 0.88)
    w_alb = _lerp_rgb(w_alb, w_core, gold_core * 0.96)
    w_alb *= (0.95 + 0.10 * subtle_grain)[..., None]
    w_alb = np.clip(w_alb, 0.0, 1.0)

    w_nrm = _height_to_opengl_normal(np.clip(cliff_hn - 0.14 * (1.0 - plate_bevel), 0.0, 1.0), strength=4.9)
    for name, arr, q in [
        ("whimsy_cliff_albedo.webp", w_alb, 82),
        ("whimsy_cliff_normal.webp", w_nrm, 82),
    ]:
        dx, dy = _measure_seams(arr)
        sz = _save_webp(arr, OUT_TEX_DIR / name, quality=q, mode="RGB")
        print(f"  [ok] {name:28s} {sz/1024:5.1f} KB  seam=({dx:.4f}, {dy:.4f})")


BIOMES: Dict[str, callable] = {
    "canopy_glade": bake_canopy_glade,
    "magma_basalt": bake_magma_basalt,
    "cloudspire_skyway": bake_cloudspire_skyway,
    "obsidian_keep": bake_obsidian_keep,
    "frostbite_glacier": bake_frostbite_glacier,
    "starlight_whimsy": bake_starlight_whimsy,
}


def main() -> int:
    parser = argparse.ArgumentParser(description="Bake seamless biome PBR WebP texture sets.")
    parser.add_argument("--biome", default="all", help="Biome ID or 'all'.")
    parser.add_argument("--only", default="", help="Optional comma-separated biome IDs (alias for --biome).")
    args = parser.parse_args()
    target = args.only.strip() or args.biome.strip()
    if target == "all":
        for fn in BIOMES.values():
            fn()
        return 0
    for key in [k.strip() for k in target.split(",") if k.strip()]:
        fn = BIOMES.get(key)
        if fn is None:
            print(f"[bake] Unknown biome '{key}'. Available: {', '.join(BIOMES)}")
            return 1
        fn()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
