"""Turns the raw pictures of generate.mjs into what the star charts serve.

    python build.py <raw dir> [<world>,<world>...]

Out: `<world>.webp` (the flat map and the lists), `map/<world>-512.webp` and
`map/<world>-2048.webp` (the globe of the 3D map), `ring-*.webp`, `cloud-*.webp`.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

HERE = Path(__file__).parent
RAW = Path(sys.argv[1])
ONLY = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else None
OUT = HERE.parents[1] / "app/public/img/worlds"
SPEC = json.loads((HERE / "worlds.json").read_text("utf8"))
DISC = 320  # a world is at most 192 units wide on a map that is 1000 px wide

# Which longitude (0..1) faces the reader and how much the globe leans, degrees.
FACE = {"earth": (0.55, 18), "saturn": (0.5, 14), "uranus": (0.4, 8), "jupiter": (0.4, -10), "pluto": (0.5, 10)}
RIM = {
    "earth": (150, 200, 255), "venus": (255, 214, 150), "mars": (255, 170, 130), "uranus": (225, 245, 255),
    "neptune": (150, 185, 255), "pluto": (205, 215, 255), "saturn": (255, 235, 185), "fornax": (190, 230, 255),
    "perita": (170, 215, 255), "jupiter": (255, 215, 160), "veil-proxima": (220, 120, 110),
}


def seamless(img: Image.Image) -> np.ndarray:
    """Joins the left and right edges, and calms the rows that shrink to a point at the poles."""
    a = np.asarray(img.convert("RGB").resize((2048, 1024), Image.LANCZOS), dtype=np.float32)
    h, w, _ = a.shape
    # A world may be darker at one end than at the other: tilt each row until both ends have one colour.
    step = a[:, -80:].mean(1) - a[:, :80].mean(1)
    near = np.ones(121) / 121
    step = np.stack([np.convolve(np.pad(step[:, c], 60, "edge"), near, "valid") for c in range(3)], 1)
    a = (a - step[:, None] * (np.linspace(0, 1, w)[None, :, None] - 0.5)).clip(0, 255).astype(np.float32)
    band = w // 12
    # The strip past the right edge is painted over with the start of the picture, so both ends match.
    t = np.linspace(0, 1, band)[None, :, None]
    t = t * t * (3 - 2 * t)
    left = a[:, :band].copy()
    core = a[:, band:].copy()
    core[:, -band:] = core[:, -band:] * (1 - t) + left * t
    a = np.asarray(Image.fromarray(core.clip(0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS), dtype=np.float32)
    lat = np.abs(np.linspace(-90, 90, h))
    for y in np.where(lat > 66)[0]:
        # The nearer to the pole, the wider the average along the row.
        k = (lat[y] - 66) / 24
        width = int(1 + (w / 2 - 1) * k**2.2)
        if width < 3:
            continue
        row = np.concatenate([a[y, -width:], a[y], a[y, :width]])
        c = np.cumsum(np.vstack([np.zeros((1, 3)), row]), axis=0)
        n = 2 * width + 1
        soft = (c[n:] - c[:-n]) / n
        a[y] = a[y] * (1 - k) + soft[:w] * k if len(soft) >= w else a[y] * (1 - k) + row.mean(0) * k
    return a


def globe(a: np.ndarray, world: str, size: int) -> Image.Image:
    """The world as the game shows it: lit from above, a bright thin rim, the night side below."""
    s = size * 2
    face, lean = FACE.get(world, (0.5, 12))
    y, x = np.mgrid[0:s, 0:s].astype(np.float32)
    r = s * 0.485
    nx, ny = (x - s / 2 + 0.5) / r, (y - s / 2 + 0.5) / r
    rr = nx**2 + ny**2
    nz = np.sqrt(np.clip(1 - rr, 0, 1))
    lr = np.radians(lean)
    ux, uy = nx * np.cos(lr) + ny * np.sin(lr), -nx * np.sin(lr) + ny * np.cos(lr)
    lon = np.arctan2(ux, nz) / (2 * np.pi) + face
    lat = np.arcsin(np.clip(uy, -1, 1)) / np.pi + 0.5
    h, w, _ = a.shape
    col = a[np.clip((lat * h).astype(int), 0, h - 1), (lon % 1 * w).astype(int) % w]
    light = np.array([-0.35, -0.62, 0.7])
    light /= np.linalg.norm(light)
    lit = np.clip(nx * light[0] + ny * light[1] + nz * light[2], 0, 1)
    shade = 0.16 + 1.18 * lit**0.85
    out = col * shade[..., None]
    rim = np.clip(1 - nz, 0, 1) ** 3.2 * np.clip(-ny * 0.8 - nx * 0.4 + 0.35, 0, 1)
    out += np.array(RIM.get(world, (215, 200, 185)), dtype=np.float32) * rim[..., None] * 0.95
    alpha = np.clip((1 - np.sqrt(rr)) * r / 1.5, 0, 1) * 255
    rgba = np.dstack([out.clip(0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA").resize((size, size), Image.LANCZOS)


def band_ring(size: int, inner: float, colour, gaps) -> Image.Image:
    """The ring of a gas giant seen from above; `inner` is its hole, as a part of its radius."""
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    r = np.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / (size / 2)
    k = (r - inner) / (1 - inner)
    rnd = np.random.default_rng(7)
    lanes = np.interp(k, np.linspace(0, 1, 64), 0.45 + 0.55 * rnd.random(64))
    alpha = np.where((k > 0) & (k < 1), lanes, 0) * np.clip(k * 14, 0, 1) * np.clip((1 - k) * 14, 0, 1)
    for at, wide in gaps:
        alpha *= 1 - 0.85 * np.exp(-(((k - at) / wide) ** 2))
    rgba = np.zeros((size, size, 4), np.uint8)
    rgba[..., :3] = colour
    rgba[..., 3] = (alpha * 235).clip(0, 255)
    return Image.fromarray(rgba, "RGBA")


def with_ring(ball: Image.Image, ring: Image.Image, reach: float, tilt: float, lean: float, size: int) -> Image.Image:
    """Puts a ring around a globe: its far half behind, its near half in front."""
    s = size * 2
    d = int(s / reach * 0.98)
    ball = ball.resize((d, d), Image.LANCZOS)
    flat = ring.resize((int(s * 0.98), int(s * 0.98 * tilt)), Image.LANCZOS)
    half = flat.height // 2
    layers = []
    for part in ("far", "near"):
        layer = Image.new("RGBA", (s, s))
        crop = flat.crop((0, 0, flat.width, half)) if part == "far" else flat.crop((0, half, flat.width, flat.height))
        layer.paste(crop, ((s - flat.width) // 2, s // 2 - (half if part == "far" else 0)))
        layers.append(layer.rotate(lean, Image.BICUBIC))
    img = layers[0]
    mid = Image.new("RGBA", (s, s))
    mid.paste(ball, ((s - d) // 2, (s - d) // 2))
    img = Image.alpha_composite(Image.alpha_composite(img, mid), layers[1])
    return img.resize((size, size), Image.LANCZOS)


def trimmed(img: Image.Image, size: int) -> Image.Image:
    img = img.convert("RGBA")
    box = img.getchannel("A").point(lambda v: 255 if v > 12 else 0).getbbox()
    img = img.crop(box)
    side = max(img.size)
    sq = Image.new("RGBA", (side, side))
    sq.paste(img, ((side - img.width) // 2, (side - img.height) // 2))
    return sq.resize((size, size), Image.LANCZOS)


def save(img: Image.Image, name: str, quality: int) -> None:
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "WEBP", quality=quality, method=6)
    print(f"{path.stat().st_size / 1024:7.1f} KB  {name}")


saturn_ring = band_ring(1024, 0.6, (222, 196, 146), [(0.62, 0.035), (0.9, 0.012)])
uranus_ring = band_ring(1024, 0.84, (205, 235, 245), [(0.5, 0.2)])
fornax_ring = trimmed(Image.open(RAW / "fornax-ring.png"), 1024)
rings = {"saturn": (saturn_ring, 2.1, 0.3, 14), "uranus": (uranus_ring, 1.9, 0.3, 24), "fornax": (fornax_ring, 1.62, 0.36, -16)}
for name, (ring, *_rest) in rings.items():
    save(ring, f"ring-{name}.webp", 82)

for world in SPEC["maps"]:
    if ONLY and world not in ONLY:
        continue
    a = seamless(Image.open(RAW / f"{world}.png"))
    full = Image.fromarray(a.clip(0, 255).astype(np.uint8))
    save(full, f"map/{world}-2048.webp", 74)
    save(full.resize((512, 256), Image.LANCZOS), f"map/{world}-512.webp", 74)
    if world == "lua":
        continue  # the flat map shows it with its arcs
    ball = globe(a, world, DISC * 2 if world in rings else DISC)
    save(with_ring(ball, *rings[world], DISC * 2) if world in rings else ball, f"{world}.webp", 84)

for name in SPEC["cutouts"]:
    if name == "fornax-ring" or (ONLY and name not in ONLY):
        continue
    img = trimmed(Image.open(RAW / f"{name}.png"), 416)
    save(img, f"{'lua' if name == 'lua-arcs' else name}.webp", 80)

for name in SPEC["clouds"]:
    if ONLY and name not in ONLY:
        continue
    a = np.asarray(Image.open(RAW / f"{name}.png").convert("RGB").resize((1024, 1024), Image.LANCZOS), np.float32)
    y, x = np.mgrid[0:1024, 0:1024]
    fade = np.clip((1 - np.hypot(x - 511.5, y - 511.5) / 512) * 5, 0, 1)[..., None]
    a = np.clip(a - 6, 0, 255) * fade
    # The brightness is the alpha, so the cloud adds light on any ground.
    alpha = a.max(2, keepdims=True)
    rgb = np.where(alpha > 0, a / np.maximum(alpha, 1) * 255, 0)
    img = Image.fromarray(np.dstack([rgb, alpha]).clip(0, 255).astype(np.uint8), "RGBA").filter(ImageFilter.GaussianBlur(0.6))
    save(img, f"{name}.webp", 70)
