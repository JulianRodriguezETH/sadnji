# Traces a sheet of white icons on black (3 by 2) into small vector paths.
# python3 art/icons.py art/icons.png src/ui/icons.js     needs: pillow numpy potracer
import sys, numpy as np, potrace
from PIL import Image, ImageFilter
im = Image.open(sys.argv[1]).convert('L'); im = im.resize((im.width*4, im.height*4), Image.LANCZOS).filter(ImageFilter.GaussianBlur(5)); a = np.array(im) > 128
W, H = im.size; names = ['link', 'pentest', 'scan', 'run', 'ask', 'sound']; out = []
for i, n in enumerate(names):
    x0, y0 = i % 3 * W // 3, i // 3 * H // 2; c = a[y0:y0+H//2, x0:x0+W//3]; ys, xs = np.where(c); c = c[ys.min():ys.max()+1, xs.min():xs.max()+1]
    if n == 'pentest': c = np.array([np.arange(c.shape[1]).__ge__(r.argmax()) & np.arange(c.shape[1]).__lt__(c.shape[1]-r[::-1].argmax()) if r.any() else r for r in c])  # a plain shield: fill its inside
    h, w = c.shape; k = (17 if n == 'pentest' else 22) / max(w, h); ox, oy = 12 - w*k/2, 12 - h*k/2; f = lambda p: f'{round((p.x-4)*k+ox, 2):g} {round((p.y-4)*k+oy, 2):g}'; d = ''
    for curve in potrace.Bitmap(Image.fromarray((~np.pad(c, 4)).astype('uint8') * 255)).trace(turdsize=200, alphamax=.9, opttolerance=1.6):
        d += 'M' + f(curve.start_point)
        for s in curve.segments: d += f'L{f(s.c)}L{f(s.end_point)}' if s.is_corner else f'C{f(s.c1)} {f(s.c2)} {f(s.end_point)}'
        d += 'z'
    out.append(f"  {n}: '{d}',")
out.insert(0, """  lock: 'M12 1.5C8.4 1.5 5.8 4.2 5.8 7.8V10.2H5.4C4.3 10.2 3.5 11 3.5 12.1V20.6C3.5 21.7 4.3 22.5 5.4 22.5H18.6C19.7 22.5 20.5 21.7 20.5 20.6V12.1C20.5 11 19.7 10.2 18.6 10.2H18.2V7.8C18.2 4.2 15.6 1.5 12 1.5zM12 5C13.6 5 14.7 6.2 14.7 7.8V10.2H9.3V7.8C9.3 6.2 10.4 5 12 5zM12 13.6C13.2 13.6 14.1 14.5 14.1 15.6C14.1 16.3 13.7 16.9 13.2 17.3V19.4H10.8V17.3C10.3 16.9 9.9 16.3 9.9 15.6C9.9 14.5 10.8 13.6 12 13.6z',""")  # drawn by hand to match
open(sys.argv[2], 'w').write('// Drawn with Kling AI from our own brief, then traced by art/icons.py. 24 by 24.\nexport const ICON = {\n' + '\n'.join(out) + '\n};\n')

# The speaker again, as a solid: pushed back, turned, and drawn with perspective.
# Every wall of the solid gets an amount of light, so the page only has to paint it.
import math, re
def contours(d):
    for part in d.split('z'):
        t = re.findall(r'[MLC]|-?[\d.]+', part); p = []; i = 0; op = ''
        while i < len(t):
            if t[i] in 'MLC': op = t[i]; i += 1; continue
            n = 6 if op == 'C' else 2; v = [float(x) for x in t[i:i+n]]; i += n
            if op == 'C':
                a = p[-1]; b, c, e = (v[0], v[1]), (v[2], v[3]), (v[4], v[5])
                for k in range(1, 5): s = k/4; p.append(tuple((1-s)**3*a[j] + 3*(1-s)**2*s*b[j] + 3*(1-s)*s*s*c[j] + s**3*e[j] for j in (0, 1)))
            else: p.append((v[0], v[1]))
        if len(p) > 2: yield slim(p)
def slim(p, tol=.09):
    out = []
    for q in p:
        if not out or math.dist(q, out[-1]) > .12: out.append(q)
    i = 0
    while len(out) > 6 and i < len(out):
        a, b, c = out[i-1], out[i], out[(i+1) % len(out)]; l = math.dist(a, c) or 1; dist = abs((c[0]-a[0])*(a[1]-b[1]) - (a[0]-b[0])*(c[1]-a[1])) / l
        if dist < tol: out.pop(i)
        else: i += 1
    return out
RY, RX, DEEP, CAM = math.radians(-24), math.radians(13), 6, 62; L = (-.42, -.72, .55)
def turn(x, y, z): x, z = x*math.cos(RY) + z*math.sin(RY), -x*math.sin(RY) + z*math.cos(RY); y, z = y*math.cos(RX) - z*math.sin(RX), y*math.sin(RX) + z*math.cos(RX); return x, y, z
BOX = [1, 0, 1, 0]  # fits the turned solid in a square, so it never looks stretched
def raw(x, y, z): x, y, z = turn(x-12, y-12, z); k = CAM/(CAM - z); return x*k, y*k
def see(x, y, z): x, y = raw(x, y, z); return x*BOX[0] + BOX[1], y*BOX[2] + BOX[3]
def poly(pts): return 'M' + 'L'.join(f'{round(x, 2):g} {round(y, 2):g}' for x, y in pts) + 'z'
def solid(shapes):
    pts = [raw(x, y, z) for s in shapes for x, y in s for z in (DEEP/2, -DEEP/2)]; X, Y = [p[0] for p in pts], [p[1] for p in pts]; kx, ky = 21/(max(X)-min(X)), 21/(max(Y)-min(Y)); BOX[:] = [kx, 1.5 - min(X)*kx, ky, 1.5 - min(Y)*ky]; print('stretch', round(kx/ky, 3))
    front = ''.join(poly([see(x, y, DEEP/2) for x, y in s]) for s in shapes); back = ''.join(poly([see(x, y, -DEEP/2) for x, y in s]) for s in shapes); near, far = {}, {}
    for s in shapes:
        area = sum(a[0]*b[1] - b[0]*a[1] for a, b in zip(s, s[1:] + s[:1])); sign = 1 if area > 0 else -1
        for a, b in zip(s, s[1:] + s[:1]):
            l = math.dist(a, b) or 1; n = turn(sign*(b[1]-a[1])/l, -sign*(b[0]-a[0])/l, 0); lit = max(0, sum(i*j for i, j in zip(n, L))); q = poly([see(*a, DEEP/2), see(*b, DEEP/2), see(*b, -DEEP/2), see(*a, -DEEP/2)]); g = round((.07 + .62*lit**1.4)*12)/12
            (near if n[2] > 0 else far).setdefault(g, []).append(q)
    group = lambda m: [[round(k, 2), ''.join(v)] for k, v in sorted(m.items())]
    return {'back': back, 'far': group(far), 'near': group(near), 'front': front}
import json
d = re.search(r"sound: '([^']+)'", open(sys.argv[2]).read()).group(1); s = list(contours(d)); cone = min(s, key=lambda p: min(x for x, _ in p))
cross = [(19.5 + (x-y)*.707, 12 + (x+y)*.707) for x, y in [(1, 1), (4.2, 1), (4.2, -1), (1, -1), (1, -4.2), (-1, -4.2), (-1, -1), (-4.2, -1), (-4.2, 1), (-1, 1), (-1, 4.2), (1, 4.2)]]
open(sys.argv[2], 'a').write(f'// The speaker as a solid, loud and muted: walls come with the light they get.\nexport const LOUD = {json.dumps(solid(s))};\nexport const MUTED = {json.dumps(solid([cone, cross]))};\n')
