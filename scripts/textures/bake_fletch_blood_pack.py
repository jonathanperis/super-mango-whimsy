#!/usr/bin/env python3
"""
Bake & validate the Fletch-native BC7+Zstd KTX2 + EXT_meshopt_compression GLB + MP3 asset pack
under `desktop/assets-blood/` without modifying `desktop/assets-hd/` or `public/`.

Matches Fletch `pkg/fletch/ktx2.blood`:
  - `vkFormat` in {145 (BC7_UNORM_BLOCK), 146 (BC7_SRGB_BLOCK)} — zero Basis UASTC (`vkFormat=0`)
  - `supercompressionScheme == 2` (Zstd)
  - Validated individually with Khronos `ktx2check` and direct 80-byte binary KTX2 header parsing.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
HD_DIR = REPO_ROOT / "desktop" / "assets-hd"
HD_MANIFEST = HD_DIR / "manifest.json"
OUT_DIR = REPO_ROOT / "desktop" / "assets-blood"
PUBLIC_AUDIO_DIR = REPO_ROOT / "public" / "audio"
PUBLIC_TEX_DIR = REPO_ROOT / "public" / "textures"
NORMAL_ENCODING_VERSION = "rgb_xyz_v2"

KTX2_MAGIC = b"\xabKTX 20\xbb\r\n\x1a\n"
ALLOWED_VK_FORMATS = {145: "BC7_UNORM_BLOCK", 146: "BC7_SRGB_BLOCK"}
EXPECTED_SUPERCOMP = 2  # ZSTD
MAX_PACK_BYTES = 250_000_000
MAX_AUDIO_BYTES = 2_100_000
EXPECTED_TEXTURE_COUNT = 72
EXPECTED_MODEL_COUNT = 48
EXPECTED_AUDIO_COUNT = 50


def find_ktx_tools() -> tuple[Path, Path]:
    env_bin = os.environ.get("SMW_KTX_BIN", "").strip()
    candidates: list[Path] = []
    if env_bin:
        candidates.append(Path(env_bin))
    which_ktx = shutil.which("ktx")
    if which_ktx:
        candidates.append(Path(which_ktx))
    cache_root = Path.home() / ".cache" / "smw-tools"
    if cache_root.exists():
        for cand in sorted(cache_root.rglob("bin/ktx")):
            candidates.append(cand)

    for ktx_bin in candidates:
        if ktx_bin.is_file() and os.access(ktx_bin, os.X_OK):
            check_bin = ktx_bin.with_name("ktx2check")
            if not check_bin.is_file():
                which_check = shutil.which("ktx2check")
                if which_check:
                    check_bin = Path(which_check)
            if check_bin.is_file() and os.access(check_bin, os.X_OK):
                return ktx_bin, check_bin
    raise RuntimeError(
        "Khronos `ktx` + `ktx2check` not found. Install KTX-Software v4.4.2 under "
        "~/.cache/smw-tools/ktx-4.4.2/ or set SMW_KTX_BIN."
    )


def sha256_file(path: Path) -> tuple[int, str]:
    h = hashlib.sha256()
    total = 0
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            h.update(chunk)
    return total, h.hexdigest()


def link_or_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() or dst.is_symlink():
        dst.unlink()
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def parse_ktx2_header(path: Path) -> dict[str, int]:
    with path.open("rb") as f:
        hdr = f.read(80)
    if len(hdr) < 80:
        raise RuntimeError(f"{path.name}: truncated KTX2 header ({len(hdr)} bytes)")
    if hdr[:12] != KTX2_MAGIC:
        raise RuntimeError(f"{path.name}: invalid KTX2 magic")
    vk_fmt, type_size, width, height, depth, layer_count, face_count, level_count, supercomp = (
        struct.unpack_from("<9I", hdr, 12)
    )
    return {
        "vkFormat": vk_fmt,
        "typeSize": type_size,
        "width": width,
        "height": height,
        "depth": depth,
        "layerCount": layer_count,
        "faceCount": face_count,
        "levelCount": level_count,
        "supercompressionScheme": supercomp,
    }


def _find_toktx_bin(ktx_bin: Path) -> Path:
    toktx_bin = ktx_bin.with_name("toktx")
    if toktx_bin.is_file() and os.access(toktx_bin, os.X_OK):
        return toktx_bin
    which_toktx = shutil.which("toktx")
    if which_toktx:
        return Path(which_toktx)
    raise RuntimeError("Khronos `toktx` not found beside `ktx`.")


def _bake_rgb_normal_png(src_rel: str, dst_png: Path) -> None:
    """Build an unswizzled linear tangent-space RGB (X, Y, Z) normal PNG (no RRRG swizzle)."""
    scripts_tex_dir = Path(__file__).resolve().parent
    if str(scripts_tex_dir) not in sys.path:
        sys.path.insert(0, str(scripts_tex_dir))
    import bake_steam_hd_ktx2 as hd_baker

    stem = Path(src_rel).stem
    if stem == "micro_clay_detail_normal":
        craft_size = 512
        y = np.linspace(0.0, 2.0 * np.pi, craft_size, endpoint=False, dtype=np.float32)[:, None]
        x = np.linspace(0.0, 2.0 * np.pi, craft_size, endpoint=False, dtype=np.float32)[None, :]
        warp = hd_baker._periodic_fbm(craft_size, 1301, ((6, 0.65), (14, 0.35))) * 1.5
        ridge = np.sin(x * 18.0 + y * 14.0 + warp * 3.8) * 0.5 + 0.5
        tooth = hd_baker._periodic_fbm(craft_size, 1302, ((72, 0.55), (160, 0.45))) * 0.5 + 0.5
        clay_h = 0.58 * ridge + 0.42 * tooth
        n_rgb = np.clip(hd_baker._height_to_normal(clay_h, strength=3.4) * 0.5 + 0.5, 0.0, 1.0)
        Image.fromarray((n_rgb * 255.0 + 0.5).astype(np.uint8), mode="RGB").save(dst_png, format="PNG")
        return
    if stem == "micro_felt_detail_normal":
        craft_size = 512
        weft_a = hd_baker._periodic_aniso_grain(craft_size, 2401, fx=14, fy=148)
        weft_b = hd_baker._periodic_aniso_grain(craft_size, 2402, fx=148, fy=14)
        tuft = hd_baker._periodic_fbm(craft_size, 2403, ((64, 0.5), (150, 0.5)))
        felt_h = (0.34 * weft_a + 0.34 * weft_b + 0.32 * tuft) * 0.5 + 0.5
        n_rgb = np.clip(hd_baker._height_to_normal(felt_h, strength=3.8) * 0.5 + 0.5, 0.0, 1.0)
        Image.fromarray((n_rgb * 255.0 + 0.5).astype(np.uint8), mode="RGB").save(dst_png, format="PNG")
        return

    src_webp = PUBLIC_TEX_DIR / f"{stem}.webp"
    if not src_webp.is_file():
        raise RuntimeError(f"Missing source WebP for RGB normal map: {src_webp}")
    size = 1024
    img = Image.open(src_webp).convert("RGB")
    if img.size != (size, size):
        img = img.resize((size, size), Image.Resampling.LANCZOS)
    arr = np.asarray(img, dtype=np.float32) / 255.0
    n = arr * 2.0 - 1.0
    n[:, :, 2] = np.maximum(n[:, :, 2], 0.15)
    if "atlas" not in stem:
        kind = hd_baker._classify_surface_kind(stem)
        seed = hd_baker._seed_from_name(stem)
        micro_h = hd_baker._make_micro_height(size, kind, seed)
        micro_n = hd_baker._height_to_normal(micro_h, strength=1.15 if kind == "felt" else 0.85)
        n[:, :, 0] += micro_n[:, :, 0] * 0.22
        n[:, :, 1] += micro_n[:, :, 1] * 0.22
        n[:, :, 2] = np.maximum(n[:, :, 2], 0.20)
    inv = 1.0 / np.sqrt(np.maximum(np.sum(n * n, axis=-1, keepdims=True), 1e-8))
    arr_out = np.clip((n * inv) * 0.5 + 0.5, 0.0, 1.0)
    Image.fromarray((arr_out * 255.0 + 0.5).astype(np.uint8), mode="RGB").save(dst_png, format="PNG")


def transcode_and_verify_one(
    ktx_bin: Path,
    toktx_bin: Path,
    check_bin: Path,
    category: str,
    logical_key: str,
    rel_hd_path: str,
) -> tuple[str, str, dict[str, Any]]:
    if not rel_hd_path.startswith("hd/"):
        raise RuntimeError(f"Unexpected hd manifest path: {rel_hd_path}")
    src_rel = rel_hd_path[3:]
    src_path = HD_DIR / src_rel
    if not src_path.is_file():
        raise RuntimeError(f"Missing source HD texture: {src_path}")

    dst_path = OUT_DIR / src_rel
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dst_path.with_suffix(".ktx2.tmp")
    if tmp_path.exists():
        tmp_path.unlink()

    is_normal = logical_key.lower().endswith("normal") or src_rel.endswith("_normal.ktx2")
    if is_normal:
        with tempfile.TemporaryDirectory(prefix="smw_rgb_nrm_") as td:
            td_path = Path(td)
            png_path = td_path / "nrm.png"
            uastc_path = td_path / "nrm_uastc.ktx2"
            _bake_rgb_normal_png(src_rel, png_path)
            enc = subprocess.run(
                [
                    str(toktx_bin),
                    "--t2",
                    "--threads",
                    "1",
                    "--encode",
                    "uastc",
                    "--uastc_quality",
                    "1",
                    "--uastc_rdo_l",
                    "1.50",
                    "--zcmp",
                    "5",
                    "--genmipmap",
                    "--lower_left_maps_to_s0t0",
                    "--assign_oetf",
                    "linear",
                    "--target_type",
                    "RGB",
                    str(uastc_path),
                    str(png_path),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            if enc.returncode != 0:
                raise RuntimeError(
                    f"toktx RGB normal encode failed for {src_path.name}: {enc.stderr.strip() or enc.stdout.strip()}"
                )
            u_info = subprocess.run(
                [str(ktx_bin), "info", str(uastc_path)],
                capture_output=True,
                text=True,
                check=False,
            )
            if "KHR_DF_CHANNEL_UASTC_RRRG" in (u_info.stdout + u_info.stderr):
                raise RuntimeError(f"{src_path.name}: unexpected RRRG swizzle on intermediate UASTC normal")
            res = subprocess.run(
                [
                    str(ktx_bin),
                    "transcode",
                    "--target",
                    "bc7",
                    "--zstd",
                    "18",
                    "--testrun",
                    str(uastc_path),
                    str(tmp_path),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
    else:
        stem = src_path.stem
        is_small = (
            category in ("heights", "craftMaps")
            or stem.endswith("_rough")
            or stem.endswith("_mask")
        )
        is_srgb = (
            category == "textures"
            and not stem.endswith("_rough")
            and not stem.endswith("_mask")
        )
        target_size = 512 if is_small else 1024
        src_hdr = parse_ktx2_header(src_path)
        src_w = src_hdr["width"]
        if src_w >= target_size * 4 and src_hdr["levelCount"] > 2:
            mip_level = 2
        elif src_w >= target_size * 2 and src_hdr["levelCount"] > 1:
            mip_level = 1
        else:
            mip_level = 0
        with tempfile.TemporaryDirectory(prefix="smw_downscale_") as td:
            td_path = Path(td)
            png_path = td_path / f"{stem}.png"
            uastc_path = td_path / f"{stem}_uastc.ktx2"
            ext = subprocess.run(
                [
                    str(ktx_bin),
                    "extract",
                    "--transcode",
                    "rgba8",
                    "--level",
                    str(mip_level),
                    str(src_path),
                    str(png_path),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            if ext.returncode != 0:
                raise RuntimeError(
                    f"ktx extract failed for {src_path.name} (mip {mip_level}): {ext.stderr.strip() or ext.stdout.strip()}"
                )
            src_info = subprocess.run(
                [str(ktx_bin), "info", str(src_path)],
                capture_output=True,
                text=True,
                check=False,
            )
            src_is_ru = "KTXorientation: ru" in (src_info.stdout + src_info.stderr)
            with Image.open(png_path) as im:
                has_alpha = im.mode in ("RGBA", "LA")
                changed = False
                if src_is_ru:
                    # `ktx extract` preserves bottom-up `ru` row order; flip back to top-down before `toktx --lower_left_maps_to_s0t0`.
                    im = im.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
                    changed = True
                if im.size != (target_size, target_size):
                    im = im.resize((target_size, target_size), Image.Resampling.LANCZOS)
                    changed = True
                if changed:
                    im.save(png_path, format="PNG")
            toktx_cmd = [
                str(toktx_bin),
                "--t2",
                "--threads",
                "1",
                "--encode",
                "uastc",
                "--uastc_quality",
                "1",
                "--uastc_rdo_l",
                "1.80" if is_small else "1.50",
                "--zcmp",
                "5",
                "--genmipmap",
            ]
            if src_is_ru:
                toktx_cmd.append("--lower_left_maps_to_s0t0")
            toktx_cmd.extend([
                "--assign_oetf",
                "srgb" if is_srgb else "linear",
            ])
            if not has_alpha:
                toktx_cmd.extend(["--target_type", "RGB"])
            toktx_cmd.extend([str(uastc_path), str(png_path)])
            enc = subprocess.run(toktx_cmd, capture_output=True, text=True, check=False)
            if enc.returncode != 0:
                raise RuntimeError(
                    f"toktx downscale encode failed for {src_path.name}: {enc.stderr.strip() or enc.stdout.strip()}"
                )
            res = subprocess.run(
                [
                    str(ktx_bin),
                    "transcode",
                    "--target",
                    "bc7",
                    "--zstd",
                    "18",
                    "--testrun",
                    str(uastc_path),
                    str(tmp_path),
                ],
                capture_output=True,
                text=True,
                check=False,
            )
    if res.returncode != 0:
        if tmp_path.exists():
            tmp_path.unlink()
        raise RuntimeError(
            f"ktx transcode failed for {src_path.name}: {res.stderr.strip() or res.stdout.strip()}"
        )
    tmp_path.replace(dst_path)

    chk = subprocess.run(
        [str(check_bin), str(dst_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    if chk.returncode != 0:
        raise RuntimeError(
            f"ktx2check failed for {dst_path.name}: {chk.stderr.strip() or chk.stdout.strip()}"
        )

    hdr = parse_ktx2_header(dst_path)
    vk_fmt = hdr["vkFormat"]
    if vk_fmt not in ALLOWED_VK_FORMATS:
        raise RuntimeError(
            f"{dst_path.name}: disallowed vkFormat={vk_fmt} (expected 145 or 146)"
        )
    if is_normal and vk_fmt != 145:
        raise RuntimeError(f"{dst_path.name}: normal map must be BC7_UNORM (145), got {vk_fmt}")
    if hdr["supercompressionScheme"] != EXPECTED_SUPERCOMP:
        raise RuntimeError(
            f"{dst_path.name}: disallowed supercompressionScheme={hdr['supercompressionScheme']} "
            f"(expected {EXPECTED_SUPERCOMP})"
        )
    if hdr["levelCount"] < 1:
        raise RuntimeError(f"{dst_path.name}: invalid levelCount={hdr['levelCount']}")

    size_bytes, digest = sha256_file(dst_path)
    return category, logical_key, {
        "category": category,
        "file": src_rel.replace("\\", "/"),
        "bytes": size_bytes,
        "sha256": digest,
        "vkFormat": vk_fmt,
        "vkFormatName": ALLOWED_VK_FORMATS[vk_fmt],
        "supercompressionScheme": hdr["supercompressionScheme"],
        "width": hdr["width"],
        "height": hdr["height"],
        "levelCount": hdr["levelCount"],
    }


def verify_glb_meshopt(glb_path: Path) -> dict[str, Any]:
    data = glb_path.read_bytes()
    if len(data) < 20:
        raise RuntimeError(f"{glb_path.name}: truncated GLB")
    magic, version, total_len = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or total_len > len(data):
        raise RuntimeError(f"{glb_path.name}: invalid GLB v2 header")
    chunk_len, chunk_type = struct.unpack_from("<II", data, 12)
    if chunk_type != 0x4E4F534A:  # JSON
        raise RuntimeError(f"{glb_path.name}: first chunk is not JSON")
    json_bytes = data[20 : 20 + chunk_len]
    json_text = json_bytes.decode("utf-8")
    if "KHR_draco_mesh_compression" in json_text:
        raise RuntimeError(f"{glb_path.name}: contains forbidden KHR_draco_mesh_compression")
    if "EXT_meshopt_compression" not in json_text:
        raise RuntimeError(f"{glb_path.name}: missing EXT_meshopt_compression")
    parsed = json.loads(json_text)
    exts_used = sorted(set(parsed.get("extensionsUsed", [])))
    return {
        "extensionsUsed": exts_used,
        "hasDraco": False,
        "hasMeshopt": "EXT_meshopt_compression" in exts_used,
    }


def is_valid_mp3_header(path: Path) -> bool:
    with path.open("rb") as f:
        head = f.read(4)
    if len(head) < 3:
        return False
    if head[:3] == b"ID3":
        return True
    return head[0] == 0xFF and (head[1] & 0xE0) == 0xE0


def main() -> int:
    if not HD_MANIFEST.is_file():
        raise RuntimeError(
            f"Missing {HD_MANIFEST}. Run `bun run steam:bake:hd` first."
        )

    ktx_bin, check_bin = find_ktx_tools()
    toktx_bin = _find_toktx_bin(ktx_bin)
    hd_manifest = json.loads(HD_MANIFEST.read_text(encoding="utf-8"))

    tex_jobs: list[tuple[str, str, str]] = []
    for cat in ("textures", "heights", "craftMaps"):
        section = hd_manifest.get(cat, {})
        for logical_key, rel_hd_path in sorted(section.items()):
            tex_jobs.append((cat, logical_key, rel_hd_path))

    if len(tex_jobs) != EXPECTED_TEXTURE_COUNT:
        raise RuntimeError(
            f"Expected {EXPECTED_TEXTURE_COUNT} textures in HD manifest, found {len(tex_jobs)}"
        )

    # Clear stale output audio/textures/models directories cleanly
    for sub in ("textures", "models", "audio"):
        sub_dir = OUT_DIR / sub
        if sub_dir.exists():
            shutil.rmtree(sub_dir)
        sub_dir.mkdir(parents=True, exist_ok=True)

    workers = min(8, os.cpu_count() or 4)
    print(f"[blood-pack] Transcoding {len(tex_jobs)} KTX2 textures to BC7+Zstd (workers={workers})...")
    textures_out: dict[str, dict[str, Any]] = {}
    heights_out: dict[str, dict[str, Any]] = {}
    craft_out: dict[str, dict[str, Any]] = {}
    cat_buckets = {
        "textures": textures_out,
        "heights": heights_out,
        "craftMaps": craft_out,
    }
    vk_counts: dict[int, int] = {}
    tex_total_bytes = 0

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futs = [
            pool.submit(transcode_and_verify_one, ktx_bin, toktx_bin, check_bin, cat, key, rel)
            for cat, key, rel in tex_jobs
        ]
        done = 0
        for fut in as_completed(futs):
            category, logical_key, meta = fut.result()
            if category not in cat_buckets:
                raise RuntimeError(f"Unknown texture category: {category}")
            bucket = cat_buckets[category]
            if logical_key in bucket:
                raise RuntimeError(f"Duplicate logical key in {category}: {logical_key}")
            bucket[logical_key] = meta
            vk_counts[meta["vkFormat"]] = vk_counts.get(meta["vkFormat"], 0) + 1
            tex_total_bytes += meta["bytes"]
            done += 1
            if done % 18 == 0 or done == len(tex_jobs):
                print(f"  [ktx2] {done}/{len(tex_jobs)} verified ({tex_total_bytes / 1_000_000:.2f} MB)")

    if len(textures_out) != 56 or len(heights_out) != 13 or len(craft_out) != 3:
        raise RuntimeError(
            f"Unexpected KTX2 category counts: textures={len(textures_out)} (exp 56), "
            f"heights={len(heights_out)} (exp 13), craftMaps={len(craft_out)} (exp 3)"
        )
    ktx2_total = len(textures_out) + len(heights_out) + len(craft_out)
    if ktx2_total != EXPECTED_TEXTURE_COUNT or sum(vk_counts.values()) != EXPECTED_TEXTURE_COUNT:
        raise RuntimeError(
            f"KTX2 count mismatch: total={ktx2_total}, vk_sum={sum(vk_counts.values())}, expected={EXPECTED_TEXTURE_COUNT}"
        )

    # Link & validate all 48 EXT_meshopt_compression GLBs
    models_section = hd_manifest.get("models", {})
    if len(models_section) != EXPECTED_MODEL_COUNT:
        raise RuntimeError(
            f"Expected {EXPECTED_MODEL_COUNT} models in HD manifest, found {len(models_section)}"
        )
    models_out: dict[str, dict[str, Any]] = {}
    models_total_bytes = 0
    for logical_key, rel_hd_path in sorted(models_section.items()):
        if not rel_hd_path.startswith("hd/"):
            raise RuntimeError(f"Unexpected model manifest path: {rel_hd_path}")
        src_rel = rel_hd_path[3:]
        src_path = HD_DIR / src_rel
        if not src_path.is_file():
            raise RuntimeError(f"Missing source meshopt GLB: {src_path}")
        dst_path = OUT_DIR / src_rel
        link_or_copy(src_path, dst_path)
        info = verify_glb_meshopt(dst_path)
        if not info["hasMeshopt"] or info["hasDraco"]:
            raise RuntimeError(f"{dst_path.name}: failed meshopt/no-draco verification")
        size_bytes, digest = sha256_file(dst_path)
        models_total_bytes += size_bytes
        models_out[logical_key] = {
            "file": src_rel.replace("\\", "/"),
            "bytes": size_bytes,
            "sha256": digest,
            "extensionsUsed": info["extensionsUsed"],
            "hasDraco": False,
        }
    print(f"  [glb]  {len(models_out)}/{EXPECTED_MODEL_COUNT} EXT_meshopt_compression verified, 0 Draco ({models_total_bytes / 1_000_000:.2f} MB)")

    # Link & validate all 50 MP3 audio stems (0 .ogg Opus)
    mp3_files = sorted(PUBLIC_AUDIO_DIR.glob("*.mp3"))
    if len(mp3_files) != EXPECTED_AUDIO_COUNT:
        raise RuntimeError(
            f"Expected {EXPECTED_AUDIO_COUNT} .mp3 stems in {PUBLIC_AUDIO_DIR}, found {len(mp3_files)}"
        )
    audio_out: dict[str, dict[str, Any]] = {}
    audio_total_bytes = 0
    for src_path in mp3_files:
        if not is_valid_mp3_header(src_path):
            raise RuntimeError(f"{src_path.name}: invalid MPEG/ID3 MP3 header")
        dst_rel = f"audio/{src_path.name}"
        dst_path = OUT_DIR / dst_rel
        link_or_copy(src_path, dst_path)
        size_bytes, digest = sha256_file(dst_path)
        audio_total_bytes += size_bytes
        audio_out[src_path.stem] = {
            "file": dst_rel,
            "bytes": size_bytes,
            "sha256": digest,
        }

    stray_ogg = list((OUT_DIR / "audio").glob("*.ogg"))
    if stray_ogg:
        raise RuntimeError(f"Found forbidden .ogg files in blood pack: {stray_ogg}")
    if audio_total_bytes > MAX_AUDIO_BYTES:
        raise RuntimeError(
            f"Audio pack exceeded budget ({audio_total_bytes} > {MAX_AUDIO_BYTES} bytes)"
        )
    print(f"  [mp3]  {len(audio_out)}/{EXPECTED_AUDIO_COUNT} MP3 stems verified, 0 Opus .ogg ({audio_total_bytes / 1_000_000:.2f} MB)")

    total_bytes = tex_total_bytes + models_total_bytes + audio_total_bytes
    if total_bytes >= MAX_PACK_BYTES:
        raise RuntimeError(
            f"Blood asset pack exceeded ceiling ({total_bytes} >= {MAX_PACK_BYTES} bytes)"
        )

    manifest = {
        "version": 1,
        "format": "ktx2-bc7-zstd",
        "normalEncoding": NORMAL_ENCODING_VERSION,
        "supercompressionScheme": EXPECTED_SUPERCOMP,
        "counts": {
            "textures": len(textures_out),
            "heights": len(heights_out),
            "craftMaps": len(craft_out),
            "ktx2Total": ktx2_total,
            "models": len(models_out),
            "audio": len(audio_out),
        },
        "vkFormatCounts": {str(k): vk_counts[k] for k in sorted(vk_counts)},
        "bytes": {
            "textures": tex_total_bytes,
            "models": models_total_bytes,
            "audio": audio_total_bytes,
            "total": total_bytes,
            "ceiling": MAX_PACK_BYTES,
        },
        "textures": dict(sorted(textures_out.items())),
        "heights": dict(sorted(heights_out.items())),
        "craftMaps": dict(sorted(craft_out.items())),
        "models": dict(sorted(models_out.items())),
        "audio": dict(sorted(audio_out.items())),
    }
    manifest_path = OUT_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(
        f"[blood-pack] OK! total={total_bytes / 1_000_000:.2f} MB / {MAX_PACK_BYTES / 1_000_000:.0f} MB, "
        f"vkFormats={vk_counts}, manifest={manifest_path.relative_to(REPO_ROOT)}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
