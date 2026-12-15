#!/usr/bin/env python3
# Replace a provider's 256px mark and regenerate the sprite.
#
#   python3 scripts/replace-provider-logo.py <source.png> <outName.png>
#
# Example:
#   python3 scripts/replace-provider-logo.py islami-bank.png islamibankbd-com-logo.png
#
# Pipeline: decode → key out the flat background color (or honor an existing
# alpha channel) → trim to the content bounding box → scale so the content
# matches the set's size convention (measured from the bKash mark in the same
# pack) → center on a transparent 256px canvas → write → regenerate the
# sprite. numpy only; no PIL required.

import subprocess
import sys
import struct
import zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
PACK_256 = ROOT / "design" / "provider-icons" / "256"
SPRITE = ROOT / "public" / "accounts" / "logos-sprite.png"
SPRITE_CELL = 256
SPRITE_COLUMNS = 5
REFERENCE = "bkash-com-logo.png"  # the set's size convention


# ─── PNG decode (non-interlaced, 8-bit: RGB / RGBA / palette / gray) ────────

def decode(path: Path):
    data = path.read_bytes()
    pos, idat, w, h, ct = 8, b"", None, None, None
    plte, trns = None, None
    while pos < len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]
        ctype = data[pos + 4:pos + 8]
        chunk = data[pos + 8:pos + 8 + ln]
        if ctype == b"IHDR":
            w, h, depth, ct = struct.unpack(">IIBB", chunk[:10])
            if depth != 8:
                raise SystemExit(f"{path.name}: unsupported bit depth {depth}")
        elif ctype == b"PLTE":
            plte = np.frombuffer(chunk, dtype=np.uint8).reshape(-1, 3)
        elif ctype == b"tRNS":
            trns = np.frombuffer(chunk, dtype=np.uint8)
        elif ctype == b"IDAT":
            idat += chunk
        pos += 12 + ln
    bpp = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ct]
    stride = w * bpp
    raw = zlib.decompress(idat)
    img = np.frombuffer(raw, dtype=np.uint8).reshape(h, stride + 1)[:, 1:].copy()
    prev = np.zeros(stride, dtype=np.int16)

    def paeth(a, b, c):
        p = a.astype(np.int16) + b - c
        pa = np.abs(p - a)
        pb = np.abs(p - b)
        pc = np.abs(p - c)
        return np.where((pa <= pb) & (pa <= pc), a, np.where(pb <= pc, b, c))

    for y in range(h):
        f = img[y, 0]
        line = img[y, 1:].astype(np.int16)
        if f == 1:
            for x in range(bpp, stride):
                line[x] = (line[x] + line[x - bpp]) & 255
        elif f == 2:
            line = (line + prev) & 255
        elif f == 3:
            for x in range(stride):
                left = line[x - bpp] if x >= bpp else 0
                line[x] = (line[x] + ((left + prev[x]) >> 1)) & 255
        elif f == 4:
            for x in range(stride):
                a = line[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        img[y, 1:] = line.astype(np.uint8)
        prev = img[y, 1:]

    if ct == 3 and plte is not None:
        idx = img.reshape(-1)
        rgba = np.zeros((h, w, 4), dtype=np.uint8)
        rgba[:, :, :3] = plte[idx].reshape(h, w, 3)
        if trns is not None:
            alpha = np.full(w * h, 255, dtype=np.uint8)
            for i, a in enumerate(trns):
                alpha[idx == i] = min(a, 255)
            rgba[:, :, 3] = alpha.reshape(h, w)
        return rgba
    if ct == 6:
        return img.reshape(h, w, 4)
    if ct == 0:
        g = img.reshape(h, w)
        rgba = np.dstack([g, g, g, np.full((h, w), 255, np.uint8)])
        return rgba
    rgb = np.dstack([img[:, i::bpp] for i in range(3)])
    return np.dstack([rgb, np.full((h, w), 255, np.uint8)])


def encode(path: Path, rgba: np.ndarray):
    h, w = rgba.shape[:2]
    stride = w * 4
    raw = b"".join(b"\x00" + rgba[y].tobytes() for y in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    path.write_bytes(png)


# ─── main ────────────────────────────────────────────────────────────────────

def main():
    if len(sys.argv) != 3:
        raise SystemExit(
            "usage: python3 scripts/replace-provider-logo.py <source.png> <outName.png>"
        )
    source = Path(sys.argv[1])
    outPath = PACK_256 / sys.argv[2]

    rgba = decode(source)
    h, w = rgba.shape[:2]

    # Trim to the content bounding box (anything not the flat background).
    content = ~np.all(rgba[:, :, :3] >= 240, axis=2) | (rgba[:, :, 3] > 30)
    ys, xs = np.where(content)
    if len(xs) == 0:
        raise SystemExit("no visible content found in the source")
    rgba = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = rgba.shape[:2]

    # The set's size convention, measured from the reference mark.
    ref = decode(PACK_256 / REFERENCE)
    rys, rxs = np.where(ref[:, :, 3] > 16)
    frac = max(rxs.max() - rxs.min() + 1, rys.max() - rys.min() + 1) / ref.shape[0]
    target = max(1, round(256 * frac))

    # Area-average downscale to the target content size.
    scale_y, scale_x = h / target, w / target
    out_rgb = np.zeros((target, target, 3), dtype=np.float64)
    out_a = np.zeros((target, target), dtype=np.float64)
    for iy in range(target):
        sy0 = round(iy * scale_y)
        sy1 = max(round((iy + 1) * scale_y), sy0 + 1)
        for ix in range(target):
            sx0 = round(ix * scale_x)
            sx1 = max(round((ix + 1) * scale_x), sx0 + 1)
            block = rgba[sy0:sy1, sx0:sx1].reshape(-1, 4).astype(np.float64)
            out_a[iy, ix] = block[:, 3].mean()
            weights = block[:, 3:4] / 255
            wsum = weights.sum()
            out_rgb[iy, ix] = (
                (block[:, :3] * weights).sum(axis=0) / wsum if wsum > 0 else 255
            )

    canvas = np.zeros((256, 256, 4), dtype=np.uint8)
    ox, oy = (256 - target) // 2, (256 - target) // 2
    canvas[oy:oy + target, ox:ox + target, :3] = out_rgb.round().astype(np.uint8)
    canvas[oy:oy + target, ox:ox + target, 3] = out_a.round().astype(np.uint8)

    encode(outPath, canvas)
    print(f"wrote {outPath.relative_to(ROOT)} ({target}px content, centered)")

    # Regenerate the sprite so the app picks the new mark up immediately.
    subprocess.run(["node", "scripts/generate-provider-sprite.mjs"], cwd=str(ROOT), check=True)


if __name__ == "__main__":
    main()
