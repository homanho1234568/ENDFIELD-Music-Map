#!/usr/bin/env python3
"""Generate local full-map tile pyramids for the Endfield Music Map.

Composites the verified per-level map placements for Wuling and Valley_4
onto black canvases, saves composite previews for visual check, cuts an
Atlos-style tile pyramid (zooms 0..3, logical tileSize 200), and writes
src/tiles-meta.json describing bounds, extents, counts and coverage.

Local only: no deploy, no HTML changes, no audio changes.
Idempotent: public/clips is cleared before regenerating.
"""

import json
import math
import shutil
import sys
from pathlib import Path

from PIL import Image

Image.MAX_IMAGE_PIXELS = None

APP_ROOT = Path(__file__).resolve().parents[1]
# APP_ROOT = .../endfield-music-map/atlos/talos/apps/music-map
ASSETS_DIR = Path(__file__).resolve().parents[5] / "assets"
if not ASSETS_DIR.is_dir():
    ASSETS_DIR = Path.home() / "workspace" / "endfield-music-map" / "assets"

CLIPS_DIR = APP_ROOT / "public" / "clips"
WORK_DIR = APP_ROOT / "tiles-work"
META_PATH = APP_ROOT / "src" / "tiles-meta.json"

ZOOMS = [0, 1, 2, 3]
TILE_SIZE = 200  # logical units at zoom 0
TILE_QUALITY = 82
PREVIEW_QUALITY = 85

# Placements are verified reference coordinates. scale maps native source
# pixels to reference pixels. Draw order is list order.
# expected_src / expected_bbox are verification references only; the actual
# crop always comes from the live alpha getbbox().
REGIONS = {
    "Wuling": {
        "scale": 0.1794,
        "px_per_ref": 2.0,
        "extent_w_units": 640,
        "alpha_crop": False,
        "preview": "composite-wuling.webp",
        "layers": [
            # code, x, y, expected_src (w, h)
            ("map02lv010", 1292, -1073, (9000, 6000)),
            ("map02lv008", 646, -1181, (6600, 4800)),
            ("map02lv009", 968, -320, (4800, 3600)),
            ("map02lv007", 322, -535, (5400, 4200)),
            ("map02lv005", 753, 324, (4200, 3600)),
            ("map02lv004", -323, 971, (4800, 5400)),
            ("map02lv006", 1077, 1510, (4800, 3600)),
            ("map02lv002", 1, 1, (5400, 6600)),
            ("map02lv001", 217, 1079, (4800, 5400)),
            ("map02lv011", -430, 1401, (4800, 3600)),
            ("map02lv003", 647, 864, (4800, 5400)),
        ],
        "expected_bbox": {},
    },
    "Valley_4": {
        "scale": 0.2194,
        "px_per_ref": 2.6,
        "extent_w_units": 400,
        "alpha_crop": True,
        "preview": "composite-valley.webp",
        "layers": [
            ("map01lv001", 135, 530, (6000, 4800)),
            ("map01lv002", 44, 398, (3000, 3000)),
            ("map01lv003", 1058, 1190, (3000, 3000)),
            ("map01lv005", 1191, 662, (4200, 3600)),
            ("map01lv006", 1059, 9, (4200, 4800)),
            ("map01lv007", 399, 8, (4800, 4800)),
        ],
        "expected_bbox": {
            "map01lv001": (0, 0, 6000, 4800),
            "map01lv002": (196, 0, 3000, 3000),
            "map01lv003": (0, 0, 3000, 2505),
            "map01lv005": (0, 0, 3700, 3600),
            "map01lv006": (0, 630, 4200, 4800),
            "map01lv007": (0, 631, 4800, 4800),
        },
    },
}

WARNINGS = []


def warn(msg):
    WARNINGS.append(msg)
    print("WARNING: " + msg, flush=True)


def load_layer(code, cfg):
    """Load one source image, optionally alpha-crop it.

    Returns (image_rgba, placed_w_ref, placed_h_ref). Caller owns closing.
    """
    path = ASSETS_DIR / ("map-%s-full.png" % code)
    if not path.is_file():
        raise FileNotFoundError("missing source asset: %s" % path)
    im = Image.open(path)
    im.load()
    if im.mode != "RGBA":
        im = im.convert("RGBA")
    if cfg["alpha_crop"]:
        bbox = im.getchannel("A").getbbox()
        if bbox is None:
            raise ValueError("%s: alpha channel is fully transparent" % code)
        expected = cfg["expected_bbox"].get(code)
        if expected is not None and tuple(bbox) != tuple(expected):
            warn(
                "%s alpha bbox %s differs from known %s; using live bbox"
                % (code, tuple(bbox), tuple(expected))
            )
        else:
            print("  %s alpha bbox %s (verified)" % (code, tuple(bbox)))
        if tuple(bbox) != (0, 0, im.width, im.height):
            cropped = im.crop(bbox)
            im.close()
            im = cropped
    scale = cfg["scale"]
    return im, im.width * scale, im.height * scale


def measure_region(name, cfg):
    """First pass: verify source sizes and compute placed rects + bounds.

    Only image headers / alpha channels are read; layers are reloaded one
    at a time during compositing to keep memory sane.
    """
    rects = []
    for code, x, y, expected_src in cfg["layers"]:
        path = ASSETS_DIR / ("map-%s-full.png" % code)
        if not path.is_file():
            raise FileNotFoundError("missing source asset: %s" % path)
        with Image.open(path) as im:
            src_size = im.size
            if src_size != tuple(expected_src):
                warn(
                    "%s src size %s differs from expected %s"
                    % (code, src_size, tuple(expected_src))
                )
            if cfg["alpha_crop"]:
                if im.mode != "RGBA":
                    warn("%s mode is %s, expected RGBA" % (code, im.mode))
                    rgba = im.convert("RGBA")
                    bbox = rgba.getchannel("A").getbbox()
                    rgba.close()
                else:
                    bbox = im.getchannel("A").getbbox()
                if bbox is None:
                    raise ValueError(
                        "%s: alpha channel is fully transparent" % code
                    )
                expected = cfg["expected_bbox"].get(code)
                if expected is not None and tuple(bbox) != tuple(expected):
                    warn(
                        "%s alpha bbox %s differs from known %s; "
                        "using live bbox" % (code, tuple(bbox), tuple(expected))
                    )
                crop_w = bbox[2] - bbox[0]
                crop_h = bbox[3] - bbox[1]
            else:
                crop_w, crop_h = src_size
        w_ref = crop_w * cfg["scale"]
        h_ref = crop_h * cfg["scale"]
        rects.append(
            {"code": code, "x": x, "y": y, "w": w_ref, "h": h_ref}
        )
        print(
            "  %s at (%s, %s) placed %.2f x %.2f ref px"
            % (code, x, y, w_ref, h_ref)
        )
    min_x = min(r["x"] for r in rects)
    min_y = min(r["y"] for r in rects)
    max_x = max(r["x"] + r["w"] for r in rects)
    max_y = max(r["y"] + r["h"] for r in rects)
    bounds = {
        "minX": min_x,
        "minY": min_y,
        "w": max_x - min_x,
        "h": max_y - min_y,
    }
    return rects, bounds


def composite_region(name, cfg, rects, bounds):
    """Second pass: resize + alpha-composite layers in draw order."""
    px_per_ref = cfg["px_per_ref"]
    canvas_w = round(bounds["w"] * px_per_ref)
    canvas_h = round(bounds["h"] * px_per_ref)
    canvas = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 255))
    print(
        "  canvas %d x %d px (%.2f px per ref unit)"
        % (canvas_w, canvas_h, px_per_ref)
    )
    for rect in rects:
        code = rect["code"]
        layer, w_ref, h_ref = load_layer(code, cfg)
        target_w = max(1, round(w_ref * px_per_ref))
        target_h = max(1, round(h_ref * px_per_ref))
        resized = layer.resize((target_w, target_h), Image.LANCZOS)
        layer.close()
        dest_x = round((rect["x"] - bounds["minX"]) * px_per_ref)
        dest_y = round((rect["y"] - bounds["minY"]) * px_per_ref)
        # Clip defensively against rounding overflow at canvas edges.
        clip_l = max(0, -dest_x)
        clip_t = max(0, -dest_y)
        clip_r = min(target_w, canvas_w - dest_x)
        clip_b = min(target_h, canvas_h - dest_y)
        if (clip_l, clip_t, clip_r, clip_b) != (0, 0, target_w, target_h):
            warn(
                "%s clipped at canvas edge: dest (%d, %d) size %dx%d "
                "canvas %dx%d"
                % (code, dest_x, dest_y, target_w, target_h, canvas_w, canvas_h)
            )
            resized = resized.crop((clip_l, clip_t, clip_r, clip_b))
            dest_x += clip_l
            dest_y += clip_t
        canvas.alpha_composite(resized, dest=(dest_x, dest_y))
        resized.close()
        print(
            "  composited %s -> %dx%d px at (%d, %d)"
            % (code, target_w, target_h, dest_x, dest_y)
        )
    rgb = canvas.convert("RGB")
    canvas.close()
    return rgb


def cut_tiles(name, cfg, composite, bounds):
    """Cut zooms 0..3 into public/clips/{name}/{z}/{x}_{y}.webp."""
    extent_w = float(cfg["extent_w_units"])
    extent_h = extent_w * bounds["h"] / bounds["w"]
    canvas_w, canvas_h = composite.size
    px_per_unit = canvas_w / extent_w
    print(
        "  extent %.4f x %.4f units, %.6f px per unit"
        % (extent_w, extent_h, px_per_unit)
    )
    tile_counts = {}
    total_bytes = 0
    coverage_zooms = {}
    for z in ZOOMS:
        unit = TILE_SIZE / (2 ** z)
        tile_px = round(unit * px_per_unit)
        nx = math.ceil(extent_w / unit)
        ny = math.ceil(extent_h / unit)
        out_dir = CLIPS_DIR / name / str(z)
        out_dir.mkdir(parents=True, exist_ok=True)
        rows = {}
        zoom_bytes = 0
        for ty in range(ny):
            rows[str(ty)] = [0, nx - 1]
            y0 = round(ty * unit * px_per_unit)
            for tx in range(nx):
                x0 = round(tx * unit * px_per_unit)
                # Crop the tile footprint, clipped to the canvas, then pad
                # edge tiles with black to the full tile pixel size.
                crop_r = min(canvas_w, x0 + tile_px)
                crop_b = min(canvas_h, y0 + tile_px)
                if crop_r > x0 and crop_b > y0:
                    piece = composite.crop((x0, y0, crop_r, crop_b))
                else:
                    piece = None
                if piece is not None and piece.size == (tile_px, tile_px):
                    tile = piece
                else:
                    tile = Image.new("RGB", (tile_px, tile_px), (0, 0, 0))
                    if piece is not None:
                        tile.paste(piece, (0, 0))
                        piece.close()
                out_path = out_dir / ("%d_%d.webp" % (tx, ty))
                tile.save(out_path, "WEBP", quality=TILE_QUALITY)
                tile.close()
                zoom_bytes += out_path.stat().st_size
        tile_counts[str(z)] = nx * ny
        total_bytes += zoom_bytes
        coverage_zooms[str(z)] = {"": rows}
        print(
            "  z%d unit=%g tilePx=%d grid=%dx%d tiles=%d bytes=%d"
            % (z, unit, tile_px, nx, ny, nx * ny, zoom_bytes)
        )
    meta = {
        "boundsRef": {
            "minX": bounds["minX"],
            "minY": bounds["minY"],
            "w": bounds["w"],
            "h": bounds["h"],
        },
        "extentUnits": {"w": extent_w, "h": extent_h},
        "canvasPx": {"w": canvas_w, "h": canvas_h},
        "scale": cfg["scale"],
        "pxPerRef": cfg["px_per_ref"],
        "tileSize": TILE_SIZE,
        "zooms": ZOOMS,
        "tileCounts": tile_counts,
        "totalTiles": sum(tile_counts.values()),
        "totalBytes": total_bytes,
        "coverage": {"zooms": coverage_zooms},
    }
    return meta


def main():
    print("assets dir: %s" % ASSETS_DIR)
    print("app root:   %s" % APP_ROOT)
    if not ASSETS_DIR.is_dir():
        print("ERROR: assets dir not found: %s" % ASSETS_DIR)
        return 1

    # Idempotent: clear previous tiles before regenerating.
    if CLIPS_DIR.exists():
        shutil.rmtree(CLIPS_DIR)
        print("cleared %s" % CLIPS_DIR)
    CLIPS_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    META_PATH.parent.mkdir(parents=True, exist_ok=True)

    all_meta = {}
    for name, cfg in REGIONS.items():
        print("[%s] measuring placements" % name)
        rects, bounds = measure_region(name, cfg)
        print(
            "[%s] boundsRef minX=%s minY=%s w=%.4f h=%.4f"
            % (name, bounds["minX"], bounds["minY"], bounds["w"], bounds["h"])
        )
        print("[%s] compositing" % name)
        composite = composite_region(name, cfg, rects, bounds)
        preview_path = WORK_DIR / cfg["preview"]
        composite.save(preview_path, "WEBP", quality=PREVIEW_QUALITY)
        print(
            "[%s] preview %s (%d bytes)"
            % (name, preview_path, preview_path.stat().st_size)
        )
        print("[%s] cutting tiles" % name)
        meta = cut_tiles(name, cfg, composite, bounds)
        composite.close()
        all_meta[name] = meta
        print(
            "[%s] done: %d tiles, %d bytes total"
            % (name, meta["totalTiles"], meta["totalBytes"])
        )

    with open(META_PATH, "w", encoding="utf-8") as fh:
        json.dump(all_meta, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    print("meta written: %s" % META_PATH)

    print("=== SUMMARY ===")
    for name, meta in all_meta.items():
        b = meta["boundsRef"]
        e = meta["extentUnits"]
        c = meta["canvasPx"]
        print(
            "%s boundsRef minX=%s minY=%s w=%.4f h=%.4f | "
            "extentUnits %.4f x %.4f | canvasPx %d x %d | "
            "tileCounts %s | totalTiles %d | totalBytes %d"
            % (
                name,
                b["minX"],
                b["minY"],
                b["w"],
                b["h"],
                e["w"],
                e["h"],
                c["w"],
                c["h"],
                meta["tileCounts"],
                meta["totalTiles"],
                meta["totalBytes"],
            )
        )
    if WARNINGS:
        print("WARNINGS (%d):" % len(WARNINGS))
        for msg in WARNINGS:
            print("  - " + msg)
    else:
        print("no warnings")
    return 0


if __name__ == "__main__":
    sys.exit(main())
