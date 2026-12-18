"""Cuts the three inked drawings (made with Kling for this app) into the parts the interface uses:
python3 art/carve.py    writes bar.png, eclipse.png and run.png in src/ui"""
import cv2, numpy as np
from PIL import Image

def cut(path, box, hole=None, glass=255, gaps=True):
    a = cv2.imread(path)[:, :, ::-1]; x0, y0, x1, y1 = box; a = a[y0:y1, x0:x1].copy(); h, w = a.shape[:2]
    low = a.min(2); paper = (low > 226).astype(np.uint8); n, lab, st, _ = cv2.connectedComponentsWithStats(paper, connectivity=4)
    out = np.zeros((h, w), bool); edge = set(lab[0]) | set(lab[-1]) | set(lab[:, 0]) | set(lab[:, -1])
    for i in range(1, n):
        m = lab == i
        if i in edge or (gaps and st[i, 4] > 14 and low[m].mean() > 236): out |= m  # the paper outside, and the paper seen through gaps
    near = cv2.dilate(out.astype(np.uint8), np.ones((5, 5))).astype(bool) & ~out
    al = np.full((h, w), 255, np.uint8); al[out] = 0; soft = 255 - low.astype(int); al[near] = np.clip(soft[near] * 1.15, 0, 255); col = a.copy(); col[near] = (col[near] * (al[near][:, None] / 255.0)).astype(np.uint8)
    if hole:  # the empty middle lets a little of the picture through
        m = np.zeros((h + 2, w + 2), np.uint8); cv2.floodFill(a.copy(), m, hole, (0, 0, 0), (14,) * 3, (14,) * 3, 4 | cv2.FLOODFILL_FIXED_RANGE | cv2.FLOODFILL_MASK_ONLY | (1 << 8)); m = cv2.erode(m[1:-1, 1:-1], np.ones((3, 3))).astype(bool); al[m] = glass; col[m] = 0
    hsv = cv2.cvtColor(col, cv2.COLOR_RGB2HSV).astype(float); v = (hsv[..., 1] > 105) & ((hsv[..., 0] < 95) | (hsv[..., 0] > 112) | (hsv[..., 2] < 120)); hsv[..., 1][v] = np.clip(hsv[..., 1][v] * 1.06, 0, 255); hsv[..., 2][v] = np.clip(hsv[..., 2][v] * 1.18 + 4, 0, 255)  # a little more light, they sit on a dark picture
    return Image.fromarray(np.dstack([cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB), al]))

f = cut('art/frame.jpg', (22, 126, 1506, 502), hole=(742, 200), glass=222); W, H = f.size
g, t, r = 560 - 22, 630 - 22, 998 - 22  # a gem, the middle of a row of teeth, and the matching gem on the right
def longer(n):  # gem to tooth and back again, so the rails grow without a seam
    p = f.crop((g, 0, t, H)); back = p.transpose(Image.FLIP_LEFT_RIGHT); parts = [f.crop((0, 0, g, H))] + [p, back] * n + [f.crop((g, 0, r, H))] + [p, back] * n + [f.crop((r, 0, W, H))]
    o = Image.new('RGBA', (sum(q.width for q in parts), H)); x = 0
    for q in parts: o.paste(q, (x, 0)); x += q.width
    return o
def small(im, width, path): im = im.crop(im.getbbox()); im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS); im.quantize(230, method=Image.FASTOCTREE, dither=Image.FLOYDSTEINBERG).save(path, optimize=True); print(path, im.size)
small(longer(2), 1320, 'src/ui/bar.png')
small(cut('art/eclipse.jpg', (76, 70, 708, 710)), 176, 'src/ui/eclipse.png')
small(cut('art/run.jpg', (520, 70, 1050, 616), hole=(264, 272)), 160, 'src/ui/run.png')
