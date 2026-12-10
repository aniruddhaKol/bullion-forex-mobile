"""Builds android/assets/page-bg.webp: teal damask, gold-edged teal ribbons and gold corner flourishes (style from bg-reference.webp).
Laid out for a phone: the dashboard covers the middle, so ribbons and flourishes sit in the top and bottom bands."""
import math, random
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageOps
W, H, S = 1080, 2400, 2            # output size, supersampling for smooth curves
import os; here = os.path.dirname(os.path.abspath(__file__))
ref = Image.open(f'{here}/bg-reference.webp').convert('RGB')
random.seed(7)

# 1. Base: teal-black with a soft centre glow.
base = Image.new('RGB', (W, H))
px = base.load()
for y in range(H):
    for x in range(W):
        d = math.hypot((x - W / 2) / W, (y - H * 0.5) / H * 0.9)
        k = max(0.0, 1 - d * 1.6)
        px[x, y] = (int(3 + 9 * k), int(8 + 22 * k), int(10 + 24 * k))

# 2. Damask: sample from the reference, mirrored 4 ways into a seamless tile, laid over the base very softly.
cell = ref.crop((740, 70, 900, 330)).resize((240, 390), Image.LANCZOS)
tile = Image.new('RGB', (480, 780))
tile.paste(cell, (0, 0)); tile.paste(ImageOps.mirror(cell), (240, 0))
tile.paste(ImageOps.flip(cell), (0, 390)); tile.paste(ImageOps.flip(ImageOps.mirror(cell)), (240, 390))
tile = ImageOps.autocontrast(ImageOps.grayscale(tile), cutoff=2)
damask = Image.new('L', (W, H))
for ty in range(0, H, 780):
    for tx in range(-120, W, 480):
        damask.paste(tile, (tx, ty))
damask = damask.filter(ImageFilter.GaussianBlur(0.8))
tint = Image.new('RGB', (W, H), (40, 78, 84))
base = Image.composite(tint, base, damask.point(lambda v: int(v * 0.16)))

# 3. Ribbons (drawn at S x size, then reduced).
layer = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
draw = ImageDraw.Draw(layer)
def bez(p, t):
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = p
    u = 1 - t
    return (u**3*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t**3*x3, u**3*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t**3*y3)
def ribbon(p, width, n=260, edge=True, dots=True, alpha=1.0):
    p = [(x * S, y * S) for x, y in p]
    pts = [bez(p, i / n) for i in range(n + 1)]
    normals = []
    for i in range(n + 1):
        a, b = pts[max(0, i - 1)], pts[min(n, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dy) or 1
        normals.append((-dy / L, dx / L))
    inner = [(pts[i][0] + normals[i][0] * width * S * math.sin(math.pi * i / n) ** 0.8, pts[i][1] + normals[i][1] * width * S * math.sin(math.pi * i / n) ** 0.8) for i in range(n + 1)]
    for i in range(n):
        f = math.sin(math.pi * (i + .5) / n)
        draw.polygon([pts[i], pts[i + 1], inner[i + 1], inner[i]], fill=(18, 70, 78, int(120 * f * alpha)))
    for k in range(1, 7):                                   # fine sheen lines across the band
        line = [(pts[i][0] + (inner[i][0] - pts[i][0]) * k / 7, pts[i][1] + (inner[i][1] - pts[i][1]) * k / 7) for i in range(n + 1)]
        for i in range(n):
            f = math.sin(math.pi * (i + .5) / n)
            draw.line([line[i], line[i + 1]], fill=(70, 150, 160, int(40 * f * alpha)), width=S)
    if dots:
        for _ in range(int(900 * alpha)):
            i = random.randrange(n); r = random.random() ** 1.8
            x = pts[i][0] + (inner[i][0] - pts[i][0]) * r; y = pts[i][1] + (inner[i][1] - pts[i][1]) * r
            f = math.sin(math.pi * i / n); rad = random.choice((1, 1.2, 1.6)) * S
            draw.ellipse((x - rad, y - rad, x + rad, y + rad), fill=(230, 185, 80, int(random.randint(90, 230) * f)))
    if edge:
        for i in range(n):
            f = math.sin(math.pi * (i + .5) / n) ** 0.6
            draw.line([pts[i], pts[i + 1]], fill=(240, 196, 90, int(235 * f * alpha)), width=int(2.4 * S))
# top band: one sweep from the left edge up to the top-right, a fainter one above it
ribbon([(-60, 470), (420, 440), (600, 40), (1160, 10)], 74)
ribbon([(-60, 320), (380, 250), (720, -20), (1150, -40)], 42, dots=False, alpha=.6)
# bottom band: the mirror image
bottom = Image.new('RGBA', layer.size, (0, 0, 0, 0)); draw = ImageDraw.Draw(bottom)
layer_top = layer; layer = bottom
ribbon([(-60, 470), (420, 440), (600, 40), (1160, 10)], 74)
ribbon([(-60, 320), (380, 250), (720, -20), (1150, -40)], 42, dots=False, alpha=.6)
layer = Image.alpha_composite(layer_top, bottom.rotate(180))
glow = layer.filter(ImageFilter.GaussianBlur(6 * S))
layer = Image.alpha_composite(glow, layer)
layer = layer.resize((W, H), Image.LANCZOS)
out = Image.alpha_composite(base.convert('RGBA'), layer)

# 5. Vignette.
vig = Image.new('L', (W, H), 0); vd = ImageDraw.Draw(vig)
for i in range(60):
    vd.rectangle((i * 4, i * 6, W - i * 4, H - i * 6), outline=int(110 * (1 - i / 60) ** 2))
out = Image.composite(Image.new('RGBA', (W, H), (0, 0, 0, 255)), out, vig.filter(ImageFilter.GaussianBlur(30)))
# 4. Gold flourishes from the reference, keyed out of their dark background (ribbon edges masked off).
def flourish(box, keep, size):
    crop = ref.crop(box).convert('RGB')
    r, g, b = crop.split()
    a = ImageChops.subtract(r, b).point(lambda v: max(0, min(255, (v - 22) * 5)))
    mask = Image.new('L', crop.size, 0); ImageDraw.Draw(mask).polygon(keep, fill=255)
    a = ImageChops.multiply(a, mask.filter(ImageFilter.GaussianBlur(4)))
    img = crop.copy(); img.putalpha(a)
    return img.resize(size, Image.LANCZOS)
tr = flourish((930, 0, 1095, 175), [(40, 0), (165, 0), (165, 175), (95, 175), (60, 60)], (400, 424))
br = flourish((900, 1220, 1095, 1436), [(0, 130), (60, 60), (130, 0), (195, 0), (195, 216), (0, 216)], (420, 465))
out.alpha_composite(tr, (W - 400, 40)); out.alpha_composite(ImageOps.mirror(tr), (0, 40))
out.alpha_composite(br, (W - 420, H - 520)); out.alpha_composite(ImageOps.mirror(br), (0, H - 520))

out.convert('RGB').save(f'{here}/../android/assets/page-bg.webp', quality=82, method=6)
out.convert('RGB').resize((360, 800)).save(f'{here}/page-bg-preview.png')
print('ok')
