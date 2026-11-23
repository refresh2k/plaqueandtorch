#!/usr/bin/env python3
"""Card-art image ingest + gate (Run X sidecar for pregenerate-card-art.mjs).

ingest: read the model's raw bytes (any PIL-decodable format), normalize to
  RGB JPEG (max 1024 px on a side, quality 82), and enforce the sanity gate:
  decodable, >=256 px per side, >=10 KiB on disk, and not blank (grayscale
  stddev above MIN_STDDEV). A blank or degenerate image exits nonzero with a
  JSON reason instead of shipping.
verify: enforce the same gate on an already-stored .jpg (resumability check).

Only JSON goes to stdout; the exit code is the verdict.
"""
import argparse
import io
import json
import os
import sys

from PIL import Image, ImageStat

MAX_SIDE = 1024
JPEG_QUALITY = 82
MIN_SIDE = 256
MIN_BYTES = 10 * 1024
MIN_STDDEV = 8.0


def gate(path):
    size = os.path.getsize(path)
    if size < MIN_BYTES:
        return {"ok": False, "reason": f"{size}B < {MIN_BYTES}B minimum"}
    with Image.open(path) as im:
        im.load()
        w, h = im.size
        if min(w, h) < MIN_SIDE:
            return {"ok": False, "reason": f"{w}x{h} < {MIN_SIDE}px minimum side"}
        gray = im.convert("L")
        sd = ImageStat.Stat(gray).stddev[0]
        if sd < MIN_STDDEV:
            return {"ok": False, "reason": f"blank/degenerate (stddev {sd:.2f} < {MIN_STDDEV})"}
        return {"ok": True, "width": w, "height": h, "bytes": size,
                "stddev": round(sd, 2), "mode": im.mode, "format": im.format}


def ingest(raw_path, out_path):
    with open(raw_path, "rb") as f:
        raw = f.read()
    if len(raw) == 0:
        return {"ok": False, "reason": "zero-byte model response"}
    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except Exception as e:  # noqa: BLE001 - any decode failure fails the gate
        return {"ok": False, "reason": f"undecodable image bytes: {e}"}
    rgb = im.convert("RGB")
    rgb.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    tmp = out_path + ".tmp"
    rgb.save(tmp, "JPEG", quality=JPEG_QUALITY)
    os.replace(tmp, out_path)
    return gate(out_path)


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p_in = sub.add_parser("ingest")
    p_in.add_argument("--raw", required=True)
    p_in.add_argument("--out", required=True)
    p_v = sub.add_parser("verify")
    p_v.add_argument("path")
    args = ap.parse_args()
    rep = ingest(args.raw, args.out) if args.cmd == "ingest" else gate(args.path)
    print(json.dumps(rep))
    return 0 if rep.get("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
