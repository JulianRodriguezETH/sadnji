"""The app icon: the figure, from the same model as the one on the first screen.
Run after body.c and make.py (at twice the size: W,H=1800,1680) from the folder with map.png:
python3 icon.py <repo>    writes build/icon.png and build/icon.icns"""
import sys, struct, io, hashlib, numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter
repo = sys.argv[1]; N = 1024; a = cv2.imread('map.png').astype(np.float32); H, W = a.shape[:2]
bri, mat = a[..., 2] / 255, np.round(a[..., 1] / 50).astype(int); mat[(mat == 4) & (bri < .4) & (np.mgrid[0:H, 0:W][0] < H * .36)] = 0; RAMP = [".,`'", ':-;~', '+=ci', '7xo?', 'vzs1', 'XZ0O', '8$&0', '@#B%']
TINT = np.array([(0, 0, 0), (240, 246, 255), (25, 255, 95), (255, 204, 24), (255, 232, 170)], np.float32)
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 60)
def shape(n):  # the rounded square of a Mac icon, with its margin
    s = 4; m = Image.new('L', (n * s, n * s)); g = 100 / 1024 * n * s; ImageDraw.Draw(m).rounded_rectangle((g, g, n * s - g - 1, n * s - g - 1), 186 / 1024 * n * s, fill=255); return m.resize((n, n), Image.LANCZOS)
def icon(n, cell, near=False):
    """cell: width of a letter in pixels, 0 for plain shading (letters are only noise in a tiny icon)"""
    left, top, wide = (-.52, 2.07, 1.16) if near else (-.70, 2.15, 1.80)  # the part of the picture that shows
    x0, y0, w = (left + .95) / 2.25 * W, (2.05 - top) / 2.1 * H, wide / 2.25 * W; R = .515 / wide * .805
    g = 100 / 1024 * n; px = (n - 2 * g) / w; M = np.float32([[px, 0, g - x0 * px], [0, px, g - y0 * px]])
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32); cx, cy = (0 + .95) / 2.25 * W * px + M[0, 2], (2.05 - 1.56) / 2.1 * H * px + M[1, 2]; r = np.hypot(xx - cx - .02 * n, yy - cy) / n
    disc = 1 / (1 + np.exp(np.clip(-(r - R) * 300, -60, 60))); glow = np.exp(-np.clip(r - R, 0, 1) * 11) * .92 * disc  # the eclipse behind
    bg = (np.array([236, 233, 229], np.float32) * (glow[..., None] * .86 + .035 * disc[..., None]) + 4)
    rgb = TINT[mat] * np.clip(bri ** (1.15 if cell else 1.3) * 1.25 + .02, 0, 1.1)[..., None]; on = (mat > 0).astype(np.float32)
    small = lambda im, i=cv2.INTER_AREA: cv2.warpAffine(cv2.GaussianBlur(im, (0, 0), max(.01, .42 / px)), M, (n, n), flags=cv2.INTER_LINEAR)
    c, k = small(rgb * on[..., None]), small(on); out = bg * (1 - k[..., None] * .97)
    if cell:
        ch = cell * 1.6; im = np.zeros((n, n), np.float32); f = {}
        for j in range(int(n / ch) + 1):
            for i in range(int(n / cell) + 1):
                X, Y = int((i + .5) * cell), int((j + .5) * ch)
                if X >= n or Y >= n or k[Y, X] < .45: continue
                A, B, C, D = int(i * cell), int((i + 1) * cell), int(j * ch), int((j + 1) * ch); b = c[C:D, A:B].max(2).mean() / 255; q = int(hashlib.md5(f'{i},{j}'.encode()).hexdigest(), 16) % 4; t = RAMP[min(7, int(np.clip(b, 0, 1) ** .62 * 8))][q]
                if t not in f: l = Image.new('L', (40, 64)); ImageDraw.Draw(l).text((20, 34), t, font=font, fill=255, anchor='mm'); f[t] = np.asarray(l.resize((B - A + 2, D - C + 2), Image.LANCZOS), np.float32) / 255
                h, v = f[t].shape; h, v = min(h, n - C), min(v, n - A); im[C:C + h, A:A + v] = np.maximum(im[C:C + h, A:A + v], f[t][:h, :v])
        hue = cv2.GaussianBlur(c, (0, 0), cell * .45); out += hue * .30 + np.clip(hue * 1.7 + 30 * k[..., None], 0, 255) * im[..., None]
    else: out += c
    out += cv2.GaussianBlur(c, (0, 0), n * .02) * .28  # light around it
    im = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).convert('RGBA'); m = shape(n); im.putalpha(m)
    rim = Image.new('RGBA', (n, n)); e = np.asarray(m, np.float32) - np.asarray(m.filter(ImageFilter.GaussianBlur(max(.5, n / 600))).filter(ImageFilter.MinFilter(3)), np.float32); rim = np.zeros((n, n, 4), np.uint8); rim[..., :3] = 255; rim[..., 3] = np.clip(e, 0, 255) * .28; im.alpha_composite(Image.fromarray(rim)); return im
S = {1024: icon(1024, 9.4), 512: icon(512, 6.6)}; S[256] = icon(256, 0); S[128] = icon(512, 0).resize((128, 128), Image.LANCZOS); S[64] = icon(512, 0, True).resize((64, 64), Image.LANCZOS); S[32] = icon(512, 0, True).resize((32, 32), Image.LANCZOS); S[16] = icon(512, 0, True).resize((16, 16), Image.LANCZOS)
S[1024].save(f'{repo}/build/icon.png'); parts = b''
for t, n in (('icp4', 16), ('icp5', 32), ('ic11', 32), ('ic12', 64), ('ic07', 128), ('ic13', 256), ('ic08', 256), ('ic14', 512), ('ic09', 512), ('ic10', 1024)):
    b = io.BytesIO(); S[n].save(b, 'PNG'); b = b.getvalue(); parts += t.encode() + struct.pack('>I', len(b) + 8) + b
open(f'{repo}/build/icon.icns', 'wb').write(b'icns' + struct.pack('>I', len(parts) + 8) + parts)
o = Image.new('RGBA', (1500, 1024), (92, 98, 112, 255)); o.alpha_composite(S[1024], (0, 0)); y = 20
for n in (256, 128, 64, 32, 16): o.alpha_composite(S[n], (1100, y)); y += n + 20
o.alpha_composite(S[512].resize((256, 256), Image.LANCZOS), (1100, 600)); o.save('/tmp/c.png')
