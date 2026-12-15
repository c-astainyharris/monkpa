"""Compose the MonKpa demo video from beats.json: one H.264 file per scene, joined later.

Layout 1920 x 1080 @ 30 fps. Brand: Warm Off-White background, Deep Forest and Fresh Green,
Jost headings and Radio Canada Big body text.
"""
import json, math, os, subprocess, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1920, 1080, 30
D = '/home/claude/demo'
SC = f'{D}/scenes'; os.makedirs(SC, exist_ok=True)
F = f'{D}/fonts'
DEEP, FOREST, FRESH, OFF, CHAR = (1, 45, 29), (27, 67, 50), (0, 110, 45), (250, 249, 246), (26, 28, 26)
MUTED = (74, 88, 80)
XF = 12  # crossfade frames between scenes (0.4 s)

def font(name, size): return ImageFont.truetype(f'{F}/{name}.ttf', size)

def ease(t): t = min(max(t, 0), 1); return t * t * (3 - 2 * t)

def to_bgr(img): return cv2.cvtColor(np.asarray(img.convert('RGB')), cv2.COLOR_RGB2BGR)

def wrap(draw, text, fnt, width):
    words, lines, cur = text.split(), [], ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if draw.textlength(t, font=fnt) <= width: cur = t
        else: lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

# ---------- brand pieces ----------
def svg_png(svg, width):
    out = f'/tmp/_{os.path.basename(svg)}_{width}.png'
    subprocess.run(['rsvg-convert', '-w', str(width), svg, '-o', out], check=True)
    return Image.open(out).convert('RGBA')

BR = '/home/claude/work/monkpa/apps/web/public/brand'
LOGO_SMALL = svg_png(f'{BR}/monkpa-logo.svg', 230)
SYMBOL_BIG = svg_png(f'{BR}/monkpa-symbol.svg', 900)

def background():
    im = Image.new('RGB', (W, H), OFF)
    # faint symbol watermark, bottom right
    wm = SYMBOL_BIG.copy(); a = wm.split()[3].point(lambda v: int(v * 0.045)); wm.putalpha(a)
    im.paste(wm, (W - 760, H - 640), wm)
    return im

PARTS = ['Finding a place', 'Posting a place', 'Trust and safety', 'Running MonKpa']
def part_of(ch): return 0 if ch in ('Finding a place', 'Signing in') else PARTS.index(ch)

def chrome_layer(kind, part):
    """Background, small logo, part progress; and the device frame."""
    im = background(); d = ImageDraw.Draw(im)
    im.paste(LOGO_SMALL, (90, 64), LOGO_SMALL)
    # progress: four parts along the bottom left
    x, y = 90, 990; f = font('jost-600', 22)
    for i, p in enumerate(PARTS):
        on = i == part; done = i < part
        w = d.textlength(p, font=f)
        d.rounded_rectangle([x, y + 34, x + w, y + 38], 2, fill=FRESH if (on or done) else (210, 214, 208))
        d.text((x, y), p, font=f, fill=DEEP if on else (130, 140, 134))
        x += w + 44
    if kind == 'phone':
        # phone body with soft shadow
        sh = Image.new('L', (W, H), 0); ds = ImageDraw.Draw(sh)
        ds.rounded_rectangle([PX - 16 + 14, PY - 16 + 26, PX + SW + 16 + 14, PY + SH + 16 + 26], 62, fill=90)
        sh = sh.filter(ImageFilter.GaussianBlur(28))
        im.paste(Image.new('RGB', (W, H), (40, 50, 44)), (0, 0), sh)
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([PX - 16, PY - 16, PX + SW + 16, PY + SH + 16], 62, fill=CHAR)
        d.rounded_rectangle([PX - 13, PY - 13, PX + SW + 13, PY + SH + 13], 59, outline=(60, 64, 62), width=2)
    else:
        sh = Image.new('L', (W, H), 0); ds = ImageDraw.Draw(sh)
        ds.rounded_rectangle([BX + 10, BY + 22, BX + BW + 10, BY + BH + 22], 16, fill=80)
        sh = sh.filter(ImageFilter.GaussianBlur(26))
        im.paste(Image.new('RGB', (W, H), (40, 50, 44)), (0, 0), sh)
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([BX, BY, BX + BW, BY + BH], 14, fill=(233, 236, 232), outline=(205, 210, 204))
        for i, c in enumerate([(237, 106, 94), (245, 191, 79), (98, 197, 84)]):
            d.ellipse([BX + 22 + i * 24, BY + 15, BX + 36 + i * 24, BY + 29], fill=c)
        d.rounded_rectangle([BX + 300, BY + 9, BX + BW - 300, BY + 35], 13, fill=(255, 255, 255))
        d.text((BX + BW / 2, BY + 22), 'monkpa.app', font=font('radio-canada-big-400', 17), fill=MUTED, anchor='mm')
    return to_bgr(im)

# phone geometry: content 390 css wide shown at 1.02
S_PH = 1.02; SW = round(390 * S_PH); BAR = 34; CH = round(844 * S_PH); SH = BAR + CH
PX, PY = 1400 - SW // 2, (H - SH) // 2
# browser geometry
BX, BW = 640, 1220; S_DK = BW / 1440; DCH = round(900 * S_DK); BH = 44 + DCH; BY = (H - BH) // 2 + 10

def status_bar():
    im = Image.new('RGB', (SW, BAR), (255, 255, 255)); d = ImageDraw.Draw(im)
    d.text((34, BAR / 2 + 1), '9:41', font=font('jost-600', 17), fill=CHAR, anchor='lm')
    x = SW - 34
    d.rounded_rectangle([x - 26, 11, x, 23], 3, outline=CHAR, width=2); d.rectangle([x - 23, 14, x - 7, 20], fill=CHAR)
    for i in range(4): d.rectangle([x - 62 + i * 6, 22 - (i + 1) * 3, x - 58 + i * 6, 22], fill=CHAR)
    d.rounded_rectangle([SW / 2 - 52, 6, SW / 2 + 52, 28], 11, fill=CHAR)  # camera island
    return to_bgr(im)
STATUS = status_bar()

def round_mask(w, h, r):
    m = np.zeros((h, w), np.uint8); cv2.rectangle(m, (r, 0), (w - r, h), 255, -1); cv2.rectangle(m, (0, r), (w, h - r), 255, -1)
    for cx, cy in [(r, r), (w - r - 1, r), (r, h - r - 1), (w - r - 1, h - r - 1)]: cv2.circle(m, (cx, cy), r, 255, -1, cv2.LINE_AA)
    return (m.astype(np.float32) / 255)[..., None]
PH_MASK = round_mask(SW, SH, 46)
DK_MASK = np.ones((DCH, BW, 1), np.float32); DK_MASK[-14:, :14] = DK_MASK[-14:, -14:] = 1  # square bottom is fine under the frame

def text_layer(b, kind):
    """Chapter, title and body as RGBA (transparent), placed in the left column."""
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    x = 90; width = 760 if kind == 'phone' else 470
    tsize = 64 if kind == 'phone' else 50; bsize = 32 if kind == 'phone' else 27
    tf, bf, cf = font('jost-700', tsize), font('radio-canada-big-400', bsize), font('jost-600', 24)
    tl = wrap(d, b['title'], tf, width); bl = wrap(d, b['body'], bf, width)
    th = len(tl) * tsize * 1.12; bh = len(bl) * bsize * 1.45
    y = (H - (40 + th + 34 + bh)) / 2 - 10
    d.text((x, y), b['chapter'].upper(), font=cf, fill=FRESH + (255,));
    d.rounded_rectangle([x, y + 34, x + 56, y + 38], 2, fill=FRESH + (255,))
    y += 58
    for ln in tl: d.text((x, y), ln, font=tf, fill=DEEP + (255,)); y += tsize * 1.12
    y += 24
    for ln in bl: d.text((x, y), ln, font=bf, fill=MUTED + (255,)); y += bsize * 1.45
    a = np.asarray(im).astype(np.float32)
    return cv2.cvtColor(a[..., :3].astype(np.uint8), cv2.COLOR_RGB2BGR).astype(np.float32), a[..., 3:4] / 255

def blend_text(frame, tl, t_in):
    rgb, al = tl
    k = ease(t_in); dy = int((1 - k) * 22)
    if dy:
        rgb = np.roll(rgb, dy, axis=0); al = np.roll(al, dy, axis=0)
    a = al * k
    np.copyto(frame, (frame * (1 - a) + rgb * a).astype(np.uint8))

def load(path, scale):
    im = cv2.imread(path)
    return cv2.resize(im, (round(im.shape[1] * scale), round(im.shape[0] * scale)), interpolation=cv2.INTER_AREA)

def draw_tap(frame, x, y, t):
    """Finger marker: grows in, then a ring expands (t from 0 to 1 over the last 0.9 s)."""
    over = frame.copy()
    k = ease(t / 0.35)
    r = int(26 * k)
    if r > 0:
        cv2.circle(over, (int(x), int(y)), r, (45, 110, 0), -1, cv2.LINE_AA)
    cv2.addWeighted(over, 0.45, frame, 0.55, 0, frame)
    if t > 0.3:
        rt = (t - 0.3) / 0.7
        cv2.circle(frame, (int(x), int(y)), int(26 + 34 * rt), (45, 110, 0), 3, cv2.LINE_AA)
    if r > 0:
        cv2.circle(frame, (int(x), int(y)), max(1, r // 3), (255, 255, 255), -1, cv2.LINE_AA)

class Enc:
    def __init__(self, name):
        self.name = name; self.tmp = f'{SC}/{name}.part.mp4'
        self.p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                                   '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', self.tmp], stdin=subprocess.PIPE)
    def write(self, f): self.p.stdin.write(f.tobytes())
    def close(self):
        self.p.stdin.close(); assert self.p.wait() == 0
        os.replace(self.tmp, f'{SC}/{self.name}.mp4')

# ---------- scene renderers ----------
def scene_beat(i, b, prev_last, chrome_cache, prev_title):
    kind = b['kind']; part = part_of(b['chapter'])
    key = (kind, part)
    if key not in chrome_cache: chrome_cache[key] = chrome_layer(kind, part)
    base = chrome_cache[key]
    tl = text_layer(b, kind)
    n = round(b['dur'] * FPS)
    if kind == 'phone':
        s = SW / 780  # 2x captures
        if b.get('pan'):
            page = load(b['img'], s); top = load(b['top'], s)
            hh = round(b['bars']['header'] * 2 * s); nh = round(b['bars']['nav'] * 2 * s)
            y0, y1 = [round(v * 2 * s) for v in b['pan']]
            y1 = min(y1, page.shape[0] - CH)
        else:
            shot = load(b['img'], s)[:CH]
    else:
        s = BW / 1440
        if b.get('pan'):
            page = load(b['img'], s); top = load(b['top'], s); hh = nh = 0
            y0, y1 = [round(v * s) for v in b['pan']]
            y1 = min(y1, page.shape[0] - DCH, round(1700 * s))
        else:
            shot = load(b['img'], s)[:DCH]
    hold0, hold1 = 0.9 * FPS, (1.3 if b.get('tap') else 0.6) * FPS
    enc = Enc(f'{i + 2:02d}')
    new_text = b['title'] != prev_title
    last = None
    for f in range(n):
        frame = base.copy()
        if b.get('pan'):
            k = ease((f - hold0) / max(1, n - hold0 - hold1)) if y1 > y0 else 0
            off = int(y0 + (y1 - y0) * k)
            ch = CH if kind == 'phone' else DCH
            scr = page[off:off + ch].copy()
            if scr.shape[0] < ch: scr = np.vstack([scr, np.full((ch - scr.shape[0], scr.shape[1], 3), 250, np.uint8)])
            if hh: scr[:hh] = top[:hh]
            if nh: scr[-nh:] = top[CH - nh:CH]
        else:
            scr = shot
        if kind == 'phone':
            screen = np.vstack([STATUS, scr])
            reg = frame[PY:PY + SH, PX:PX + SW]
            np.copyto(reg, (reg * (1 - PH_MASK) + screen * PH_MASK).astype(np.uint8))
            ox, oy, sc = PX, PY + BAR, S_PH
        else:
            frame[BY + 44:BY + 44 + DCH, BX:BX + BW] = scr[:DCH, :BW]
            ox, oy, sc = BX, BY + 44, S_DK
        if b.get('tap'):
            tt = (f - (n - 0.9 * FPS)) / (0.9 * FPS)
            if tt >= 0: draw_tap(frame, ox + b['tap'][0] * sc, oy + b['tap'][1] * sc, tt)
        blend_text(frame, tl, (f - 4) / 12 if new_text else 1)
        if prev_last is not None and f < XF:
            a = ease((f + 1) / (XF + 1))
            frame = cv2.addWeighted(frame, a, prev_last, 1 - a, 0)
        enc.write(frame); last = frame
    enc.close()
    return last

def title_card(name, lines, secs, prev_last, logo_w=760, sub=None):
    """Logo, then text lines, on the brand background."""
    bg = to_bgr(background())
    logo = svg_png(f'{BR}/monkpa-logo-tagline.svg', logo_w)
    L = np.asarray(logo).astype(np.float32); lrgb = cv2.cvtColor(L[..., :3].astype(np.uint8), cv2.COLOR_RGB2BGR).astype(np.float32); la = L[..., 3:4] / 255
    tx = Image.new('RGBA', (W, 220), (0, 0, 0, 0)); d = ImageDraw.Draw(tx)
    y = 10
    for txt, fn, sz, col in lines:
        d.text((W / 2, y), txt, font=font(fn, sz), fill=col + (255,), anchor='ma'); y += sz * 1.5
    T = np.asarray(tx).astype(np.float32); trgb = cv2.cvtColor(T[..., :3].astype(np.uint8), cv2.COLOR_RGB2BGR).astype(np.float32); ta = T[..., 3:4] / 255
    n = round(secs * FPS); enc = Enc(name); last = None
    lx = (W - logo.width) // 2; ly = 330 - logo.height // 2 + 60
    for f in range(n):
        frame = bg.copy().astype(np.float32)
        k = ease(f / 20); dy = int((1 - k) * 24)
        reg = frame[ly + dy:ly + dy + logo.height, lx:lx + logo.width]
        reg[:] = reg * (1 - la * k) + lrgb * la * k
        k2 = ease((f - 14) / 18)
        ty = ly + logo.height + 70
        reg = frame[ty:ty + 220]
        reg[:] = reg * (1 - ta * k2) + trgb * ta * k2
        fr = frame.astype(np.uint8)
        if prev_last is not None and f < XF:
            a = ease((f + 1) / (XF + 1)); fr = cv2.addWeighted(fr, a, prev_last, 1 - a, 0)
        enc.write(fr); last = fr
    enc.close(); return last

def part_card(name, num, title, sub, secs, prev_last):
    bg = Image.new('RGB', (W, H), DEEP); d = ImageDraw.Draw(bg)
    wm = svg_png(f'{BR}/monkpa-symbol.svg', 1000); a = wm.split()[3].point(lambda v: int(v * 0.07))
    white = Image.new('RGBA', wm.size, (255, 255, 255, 0)); white.putalpha(a); bg.paste(white, (W - 820, 160), white)
    base = to_bgr(bg)
    tx = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(tx)
    d.text((160, 400), f'PART {num} OF 4', font=font('jost-600', 30), fill=(165, 208, 185, 255))
    d.text((160, 450), title, font=font('jost-700', 104), fill=(255, 255, 255, 255))
    d.text((160, 600), sub, font=font('radio-canada-big-400', 36), fill=(205, 226, 214, 255))
    T = np.asarray(tx).astype(np.float32); trgb = cv2.cvtColor(T[..., :3].astype(np.uint8), cv2.COLOR_RGB2BGR).astype(np.float32); ta = T[..., 3:4] / 255
    n = round(secs * FPS); enc = Enc(name); last = None
    for f in range(n):
        k = ease((f - 4) / 16); dx = int((1 - k) * 40)
        rgb = np.roll(trgb, dx, axis=1); al = np.roll(ta, dx, axis=1) * k
        fr = (base * (1 - al) + rgb * al).astype(np.uint8)
        if prev_last is not None and f < XF:
            a2 = ease((f + 1) / (XF + 1)); fr = cv2.addWeighted(fr, a2, prev_last, 1 - a2, 0)
        enc.write(fr); last = fr
    enc.close(); return last

PART_SUB = {
    'Finding a place': 'Search, check and call the owner, from any phone.',
    'Posting a place': 'An owner lists a room in a few minutes.',
    'Trust and safety': 'Badges, safety advice and help built in.',
    'Running MonKpa': 'The admin console keeps listings real.',
}

def main(only=None):
    B = json.load(open(f'{D}/beats.json'))
    for b in B:
        if b.get('pan') and b['kind'] == 'desk': b['pan'][1] = min(b['pan'][1], 1500)
    plan = []  # (name, callable)
    order = []
    order.append(('00', lambda prev: title_card('00', [('Product demo', 'jost-600', 44, DEEP), ('Find your room. See it is real. Call the owner.', 'radio-canada-big-400', 34, MUTED)], 5.0, prev)))
    seen = set(); idx = 1
    for i, b in enumerate(B):
        p = part_of(b['chapter'])
        if p not in seen:
            seen.add(p); nm = f'{i + 2:02d}a'
            order.append((nm, lambda prev, p=p, nm=nm: part_card(nm, p + 1, PARTS[p], PART_SUB[PARTS[p]], 2.4, prev)))
        order.append((f'{i + 2:02d}', ('beat', i)))
    order.append(('99', lambda prev: title_card('99', [('Connecting People to Places.', 'jost-600', 46, DEEP), ('Now piloting in Montserrado County, Liberia', 'radio-canada-big-400', 34, MUTED)], 6.0, prev)))
    prev = None; cache = {}; prev_title = None
    names = []
    for nm, job in order:
        if isinstance(job, tuple):
            b = B[job[1]]
            prev = scene_beat(job[1], b, prev, cache, prev_title); prev_title = b['title']
        else:
            prev = job(prev); prev_title = None
        names.append(nm); print('scene', nm, flush=True)
    with open(f'{SC}/list.txt', 'w') as fh:
        for nm in names: fh.write(f"file '{SC}/{nm}.mp4'\n")

if __name__ == '__main__':
    main()
