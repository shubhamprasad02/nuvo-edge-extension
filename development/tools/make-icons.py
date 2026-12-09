#!/usr/bin/env python3
"""Nuvo icon generator (needs Pillow). Run from anywhere:

    python3 development/tools/make-icons.py

Writes into extension/icons/:
  icon16/32/48/128.png        brand mark (manifest + store icons)
  state/<state>-<size>.png    final toolbar icons  (safe clear suspicious dangerous unchecked off focus)
  state/scan-<0..7>-<size>.png  scanning animation frames
  state/pop-<state>-<0..1>-<size>.png  "pop in" frames played before a result settles
Pre-rendered PNGs are used (not canvas drawing) so toolbar updates never depend on
OffscreenCanvas support.
"""
import math, os
from PIL import Image, ImageDraw, ImageChops

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'extension', 'icons')
SS = 8
SIZES = (16, 32, 48)

GRAD = {
    'brand':      ('#8B7CFF', '#2F9BFF'),
    'safe':       ('#3EDC97', '#12A05B'),
    'suspicious': ('#FFC23D', '#F97316'),
    'dangerous':  ('#FF7A7A', '#DC2626'),
    'unchecked':  ('#A3AEC2', '#64748B'),
    'off':        ('#D5DCE8', '#A3AEC2'),
    'focus':      ('#46E0CC', '#0F9488'),
}
CLEAR_FILL, CLEAR_LINE = '#DDF8EA', '#12A05B'

def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def bez(p0, p1, p2, p3, n=28):
    out = []
    for i in range(1, n + 1):
        t = i / n; a = (1-t)**3; b = 3*(1-t)**2*t; c = 3*(1-t)*t*t; d = t**3
        out.append((a*p0[0]+b*p1[0]+c*p2[0]+d*p3[0], a*p0[1]+b*p1[1]+c*p2[1]+d*p3[1]))
    return out

def shield_pts():
    pts = [(12, 2.2)]
    pts += bez((12, 2.2), (15, 3.6), (17.6, 4.4), (20, 4.6))
    pts += [(20, 11)]
    pts += bez((20, 11), (20, 16.2), (16.6, 20), (12, 21.8))
    pts += bez((12, 21.8), (7.4, 20), (4, 16.2), (4, 11))
    pts += [(4, 4.6)]
    pts += bez((4, 4.6), (6.4, 4.4), (9, 3.6), (12, 2.2))
    return pts

SHIELD = shield_pts()

class Canvas:
    def __init__(self, size, scale=1.0):
        self.px = size * SS
        self.k = self.px / 24.0
        self.scale = scale
        self.img = Image.new('RGBA', (self.px, self.px), (0, 0, 0, 0))

    def T(self, p):
        x = 12 + (p[0] - 12) * self.scale
        y = 12 + (p[1] - 12) * self.scale
        return (x * self.k, y * self.k)

    def mask(self, pts):
        m = Image.new('L', (self.px, self.px), 0)
        ImageDraw.Draw(m).polygon([self.T(p) for p in pts], fill=255)
        return m

    def gradient(self, top, bottom):
        g = Image.linear_gradient('L').resize((self.px, self.px))
        return Image.composite(Image.new('RGBA', g.size, hexrgb(bottom) + (255,)),
                               Image.new('RGBA', g.size, hexrgb(top) + (255,)), g)

    def stroke(self, pts, w, color='white'):
        d = ImageDraw.Draw(self.img)
        tp = [self.T(p) for p in pts]
        wpx = max(1, int(w * self.scale * self.k))
        for a, b in zip(tp, tp[1:]):
            d.line([a, b], fill=color, width=wpx)
        r = wpx / 2
        for p in tp:
            d.ellipse([p[0]-r, p[1]-r, p[0]+r, p[1]+r], fill=color)

    def dot(self, c, r, color='white'):
        x, y = self.T(c); rr = r * self.scale * self.k
        ImageDraw.Draw(self.img).ellipse([x-rr, y-rr, x+rr, y+rr], fill=color)

    def ellipse(self, c, rx, ry, color='white'):
        x, y = self.T(c)
        ImageDraw.Draw(self.img).ellipse([x-rx*self.scale*self.k, y-ry*self.scale*self.k,
                                          x+rx*self.scale*self.k, y+ry*self.scale*self.k], fill=color)

    def body(self, top, bottom, gloss=True):
        m = self.mask(SHIELD)
        self.img.paste(self.gradient(top, bottom), (0, 0), m)
        if gloss:
            g = Image.new('RGBA', (self.px, self.px), (0, 0, 0, 0))
            a, b = self.T((5.2, 3.4)), self.T((15.5, 11.0))
            ImageDraw.Draw(g).ellipse([a[0], a[1], b[0], b[1]], fill=(255, 255, 255, 46))
            g.putalpha(ImageChops.multiply(g.getchannel('A'), m))
            self.img.alpha_composite(g)

    def done(self, size):
        return self.img.resize((size, size), Image.LANCZOS)

def arc(cx, cy, r, a0, a1, step=10):
    return [(cx + r*math.cos(math.radians(a)), cy + r*math.sin(math.radians(a))) for a in range(a0, a1 + 1, step)]

def glyph(c, state):
    if state == 'safe':
        c.stroke([(8.2, 12.4), (10.9, 15.1), (15.9, 9.6)], 2.5)
    elif state == 'suspicious':
        c.stroke([(12, 8.1), (12, 13.0)], 2.5); c.dot((12, 16.1), 1.35)
    elif state == 'dangerous':
        c.stroke([(9.0, 9.2), (15.0, 15.2)], 2.6); c.stroke([(15.0, 9.2), (9.0, 15.2)], 2.6)
    elif state == 'unchecked':
        c.stroke(arc(12, 10.2, 2.4, 195, 395, 12) + [(12, 13.0), (12, 13.8)], 2.1); c.dot((12, 16.9), 1.25)
    elif state == 'off':
        c.stroke([(10.2, 9.6), (10.2, 14.8)], 2.2); c.stroke([(13.8, 9.6), (13.8, 14.8)], 2.2)
    elif state == 'focus':
        # a single filled leaf on a short stem
        leaf = bez((8.6, 16.2), (7.6, 10.6), (11.6, 7.4), (16.0, 7.6), 24) + bez((16.0, 7.6), (16.4, 12.2), (13.2, 16.6), (8.6, 16.2), 24)
        d = ImageDraw.Draw(c.img)
        d.polygon([c.T(p) for p in leaf], fill='white')
        c.stroke([(8.2, 17.0), (12.4, 12.0)], 1.5, (60, 170, 160, 255))

def face(c, look=0.0):
    c.ellipse((9.0 + look, 10.2), 1.35, 1.8)
    c.ellipse((15.0 + look, 10.2), 1.35, 1.8)
    c.stroke(arc(12 + look*0.6, 12.2, 3.0, 35, 145, 8), 1.55)
    c.dot((7.1 + look*0.5, 13.3), 1.25, (255, 150, 170, 120))
    c.dot((16.9 + look*0.5, 13.3), 1.25, (255, 150, 170, 120))

def render_state(state, size, scale=1.0):
    c = Canvas(size, scale)
    if state == 'brand':
        c.body(*GRAD['brand']); face(c)
    elif state == 'clear':
        m = c.mask(SHIELD)
        c.img.paste(Image.new('RGBA', (c.px, c.px), hexrgb(CLEAR_LINE) + (255,)), (0, 0), m)
        inner = [(12 + (x-12)*0.80, 12.4 + (y-12.4)*0.80) for x, y in SHIELD]
        im = Image.new('L', (c.px, c.px), 0); ImageDraw.Draw(im).polygon([c.T(p) for p in inner], fill=255)
        c.img.paste(Image.new('RGBA', (c.px, c.px), hexrgb(CLEAR_FILL) + (255,)), (0, 0), im)
        c.stroke([(8.4, 12.4), (11.0, 15.0), (15.7, 9.8)], 2.4, CLEAR_LINE)
    else:
        c.body(*GRAD[state]); glyph(c, state)
    return c.done(size)

def render_scan(frame, size, frames=8):
    c = Canvas(size)
    c.body(*GRAD['brand'])
    looks = [-1.1, -1.1, 0, 0, 1.1, 1.1, 0, 0]
    face(c, looks[frame % len(looks)])
    y = 3.0 + (frame / (frames - 1)) * 17.5
    band = Image.new('RGBA', (c.px, c.px), (0, 0, 0, 0))
    d = ImageDraw.Draw(band)
    for off, a in ((-2.0, 45), (-1.2, 110), (-0.5, 200), (0.2, 235), (0.9, 200), (1.6, 110), (2.4, 45)):
        yy = (y + off) * c.k
        d.rectangle([0, yy - 0.45*c.k, c.px, yy + 0.45*c.k], fill=(255, 255, 255, a))
    band.putalpha(ImageChops.multiply(band.getchannel('A'), c.mask(SHIELD)))
    c.img.alpha_composite(band)
    return c.done(size)

def save(img, name):
    img.save(os.path.join(ROOT, name), optimize=True)

os.makedirs(os.path.join(ROOT, 'state'), exist_ok=True)
for size in (16, 32, 48, 128):
    save(render_state('brand', size), f'icon{size}.png')
states = ['safe', 'clear', 'suspicious', 'dangerous', 'unchecked', 'off', 'focus']
count = 4
for size in SIZES:
    for s in states + ['brand']:
        save(render_state(s, size), f'state/{s}-{size}.png'); count += 1
    for f in range(8):
        save(render_scan(f, size), f'state/scan-{f}-{size}.png'); count += 1
    for s in states:
        for i, sc in enumerate((0.70, 1.16)):
            save(render_state(s, size, sc), f'state/pop-{s}-{i}-{size}.png'); count += 1
print('wrote', count, 'images to', os.path.normpath(ROOT))
