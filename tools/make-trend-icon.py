"""Builds android/assets/trend-icon.png: the supplied trends icon (tools/trend-icon-source.png) recoloured in the app's gold,
using the same top-to-bottom gradient as the "Trends" title (#fff3b0 -> #e8b93a -> #a8760f)."""
import os
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__))
src = Image.open(os.path.join(here, 'trend-icon-source.png')).convert('RGBA')
alpha = src.getchannel('A')
x0, y0, x1, y1 = alpha.point(lambda v: 255 if v > 8 else 0).getbbox()
src, alpha = src.crop((x0, y0, x1, y1)), alpha.crop((x0, y0, x1, y1))
W, H = src.size
stops = [(0, (255, 243, 176)), (.55, (232, 185, 58)), (1, (168, 118, 15))]
def gold(t):
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if t <= b:
            k = (t - a) / (b - a)
            return tuple(round(ca[i] + (cb[i] - ca[i]) * k) for i in range(3))
    return stops[-1][1]
grad = Image.new('RGB', (W, H))
for y in range(H):
    c = gold(y / max(1, H - 1))
    grad.paste(c, (0, y, W, y + 1))
out = grad.convert('RGBA'); out.putalpha(alpha)
side = max(W, H); sq = Image.new('RGBA', (side, side), (0, 0, 0, 0)); sq.paste(out, ((side - W) // 2, (side - H) // 2))
sq.resize((96, 96), Image.LANCZOS).save(os.path.join(here, '..', 'android', 'assets', 'trend-icon.png'), optimize=True)
print('ok', sq.size)
