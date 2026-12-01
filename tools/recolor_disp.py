"""2026-12-01: 変動量（アンラップ）の画像を、濃淡がはっきり出る色に塗り直す。
元の画像は RdBu_r（±colorRangeCm）で塗られているので、色から値（cm）を逆算し、
新しい色（濃い青→水色→白→橙→濃い赤）と、半分の幅（±10cm→±5cm、±20cm→±10cm）で塗り直す。
元の画像はそのまま残し、*_disp_v2.png として書き出す。"""
import json, sys
import numpy as np
from PIL import Image
from matplotlib import colormaps
from matplotlib.colors import LinearSegmentedColormap

STOPS = [(0.0, '#08245c'), (0.2, '#1f5fbf'), (0.38, '#7fb2ea'), (0.5, '#f4f4ef'),
         (0.62, '#f6b26b'), (0.8, '#e0531f'), (1.0, '#7f0d0d')]
NEW = LinearSegmentedColormap.from_list('sakura_disp', STOPS, N=256)
LUT = (colormaps['RdBu_r'](np.linspace(0, 1, 256))[:, :3] * 255).astype(np.float32)

def recolor(src, dst, old_range, new_range):
    a = np.asarray(Image.open(src).convert('RGBA')).astype(np.float32)
    rgb, alpha = a[..., :3], a[..., 3]
    m = alpha > 0
    px = rgb[m]
    best = np.empty(len(px), np.int32); dist = np.empty(len(px), np.float32)
    for i in range(0, len(px), 200000):
        d = ((px[i:i+200000, None, :] - LUT[None]) ** 2).sum(-1)
        best[i:i+200000] = d.argmin(1); dist[i:i+200000] = np.sqrt(d.min(1))
    cm = (best / 255.0 * 2 - 1) * old_range
    t = np.clip((cm / new_range + 1) / 2, 0, 1)
    out = np.zeros_like(a, dtype=np.uint8)
    out[m, :3] = (NEW(t)[:, :3] * 255).astype(np.uint8)
    out[..., 3] = alpha.astype(np.uint8)
    Image.fromarray(out, 'RGBA').save(dst)
    return float(np.percentile(dist, 99)), float(dist.max())

if __name__ == '__main__':
    path = 'data/analyses.json'
    data = json.load(open(path, encoding='utf-8'))
    for e in data:
        url = e.get('imageUrl') or ''
        if e.get('status') != 'done' or not url.endswith('_disp.png'):
            continue
        old = float(e.get('colorRangeCm') or 10)
        new = old / 2
        dst = url.replace('_disp.png', '_disp_v2.png')
        p99, mx = recolor(url, dst, old, new)
        print(f"{e['date']} ±{old:g}→±{new:g}cm  色の一致 99%:{p99:.1f} 最大:{mx:.1f}  → {dst}")
        e['imageUrl'] = dst
        e['colorRangeCm'] = new
    if '--write' in sys.argv:
        json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
        print('analyses.json を更新しました')
