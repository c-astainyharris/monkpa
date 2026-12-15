"""Build MonKpa brand files from the traced symbol and Jost outlines.

Symbol traced from the uploaded "symbol only" artwork (1024 px), snapped to its mirror axis.
Wordmark: Jost Bold, "Mon" in Deep Forest and "Kpa" in Fresh Green, as on the brand board.
"""
import json, sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

OUT = Path(sys.argv[1])
FONTS = Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)

DEEP, FOREST, FRESH, OFFWHITE, CHARCOAL = '#012D1D', '#1B4332', '#006E2D', '#FAF9F6', '#1A1C1A'

# Symbol, 772 x 571 units: left roof, right roof, door.
SYM_W, SYM_H = 772, 571
LEFT = 'M225 1 0 217v354l193-106V318l193-164z'
RIGHT = 'M547 1l225 216v354L579 465V318L386 154z'
DOOR = 'M317 310l127-60v290l-127-59z'


def symbol(left, right, door, x=0, y=0, s=1.0):
    t = f' transform="translate({x:g} {y:g}) scale({s:g})"' if (x or y or s != 1) else ''
    return f'<g{t}><path fill="{left}" d="{LEFT}"/><path fill="{right}" d="{RIGHT}"/><path fill="{door}" d="{DOOR}"/></g>'


def outline(text, weight):
    f = TTFont(FONTS / f'jost-latin-{weight}-normal.woff')
    gs, cmap = f.getGlyphSet(), f.getBestCmap()
    x, out = 0, []
    for ch in text:
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs, lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
        gs[g].draw(TransformPen(pen, (1, 0, 0, -1, x, 0)))  # baseline at y=0, y down
        out.append(pen.getCommands())
        x += gs[g].width
    return out, x


MON, _ = outline('Mon', 700)
MONKPA, WM_ADV = outline('MonKpa', 700)
KPA = MONKPA[3:]
MON = MONKPA[:3]
TAG, TAG_ADV = outline('Connecting People to Places.', 500)
CAP = 700  # Jost cap height (units per em 1000)


def wordmark(mon, kpa, x, baseline, s):
    return (f'<g transform="translate({x:g} {baseline:g}) scale({s:g})">'
            f'<path fill="{mon}" d="{"".join(MON)}"/><path fill="{kpa}" d="{"".join(KPA)}"/></g>')


def tagline(fill, x, baseline, s):
    return f'<g transform="translate({x:g} {baseline:g}) scale({s:g})"><path fill="{fill}" d="{"".join(TAG)}"/></g>'


def svg(w, h, body, title='MonKpa', bg=None):
    rect = f'<rect width="{w:g}" height="{h:g}" fill="{bg}"/>' if bg else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:g} {h:g}" role="img" aria-label="{title}">'
            f'<title>{title}</title>{rect}{body}</svg>\n')


# Horizontal logo: cap height 0.6 x symbol height, caps start 18% down the symbol (brand board 01).
WS = 0.6 * SYM_H / CAP
GAP = 0.2 * SYM_H
TEXT_X = SYM_W + GAP
BASE = 0.18 * SYM_H + CAP * WS
HW = TEXT_X + WM_ADV * WS
HH = SYM_H


def horizontal(left, right, door, mon, kpa, tag=None):
    body = symbol(left, right, door) + wordmark(mon, kpa, TEXT_X, BASE, WS)
    h = HH
    if tag:
        ts = WS * 0.27
        top = BASE + 0.25 * 1000 * WS  # below the descender of the "p"
        tb = top + CAP * ts
        body += tagline(tag, TEXT_X + 4, tb, ts)
        h = tb + 30
    return HW, h, body


files = {}
w, h, b = horizontal(DEEP, FRESH, FRESH, DEEP, FRESH)
files['brand/monkpa-logo.svg'] = svg(w, h, b)
w, h, b = horizontal(DEEP, FRESH, FRESH, DEEP, FRESH, tag=DEEP)
files['brand/monkpa-logo-tagline.svg'] = svg(w, h, b, 'MonKpa. Connecting People to Places.')
w, h, b = horizontal('#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF')
files['brand/monkpa-logo-reversed.svg'] = svg(w, h, b)
w, h, b = horizontal(CHARCOAL, CHARCOAL, CHARCOAL, CHARCOAL, CHARCOAL)
files['brand/monkpa-logo-mono.svg'] = svg(w, h, b)

# Stacked logo: symbol centred over the wordmark (brand board 03).
SS = 0.5 * SYM_H / CAP
sw = WM_ADV * SS
SW = max(sw, SYM_W)
stack = symbol(DEEP, FRESH, FRESH, (SW - SYM_W) / 2, 0) + wordmark(DEEP, FRESH, (SW - sw) / 2, SYM_H + 0.18 * SYM_H + CAP * SS, SS)
files['brand/monkpa-logo-stacked.svg'] = svg(SW, SYM_H + 0.18 * SYM_H + CAP * SS + 0.32 * CAP * SS, stack)

# Symbol alone, square canvas.
PAD = 60
files['brand/monkpa-symbol.svg'] = svg(SYM_W + 2 * PAD, SYM_W + 2 * PAD, symbol(DEEP, FRESH, FRESH, PAD, PAD + (SYM_W - SYM_H) / 2))


def app_icon(size=1024, radius=0.225, scale=0.62, rounded=True):
    """White symbol on Deep Forest (brand board 02). scale = symbol width / icon width."""
    s = size * scale / SYM_W
    x = (size - SYM_W * s) / 2
    y = (size - SYM_H * s) / 2 + size * 0.01
    r = size * radius if rounded else 0
    return svg(size, size, f'<rect width="{size}" height="{size}" rx="{r:g}" fill="{DEEP}"/>' + symbol('#FFFFFF', '#FFFFFF', '#FFFFFF', x, y, s), 'MonKpa')


files['brand/monkpa-app-icon.svg'] = app_icon()
files['icon.svg'] = app_icon(64, 0.22, 0.7)
# Full-bleed square for Android "maskable" icons: the symbol inside the central safe circle.
files['brand/_maskable.svg'] = app_icon(1024, 0, 0.5, rounded=False)
files['brand/_square.svg'] = app_icon(1024, 0, 0.66, rounded=False)
# Notification badge: white symbol on transparent.
bs = 96 * 0.9 / SYM_W
files['brand/_badge.svg'] = svg(96, 96, symbol('#FFFFFF', '#FFFFFF', '#FFFFFF', 96 * 0.05, (96 - SYM_H * bs) / 2, bs))

# Link preview image, 1200 x 630.
ls = 0.42
lw, lh = HW * ls, SYM_H * ls
share = (f'<rect width="1200" height="630" fill="{OFFWHITE}"/>'
         f'<g transform="translate({(1200 - lw) / 2:g} {(630 - lh) / 2 - 30:g}) scale({ls:g})">{horizontal(DEEP, FRESH, FRESH, DEEP, FRESH)[2]}</g>'
         + tagline(FOREST, (1200 - TAG_ADV * 0.05) / 2, (630 + lh) / 2 + 60, 0.05))
files['brand/_share.svg'] = svg(1200, 630, share, 'MonKpa. Connecting People to Places.')

for name, text in files.items():
    p = OUT / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text)
    print(f'{len(text):7d}  {name}')
json.dump({'sym': [SYM_W, SYM_H], 'left': LEFT, 'right': RIGHT, 'door': DOOR,
           'mon': ''.join(MON), 'kpa': ''.join(KPA), 'adv': WM_ADV}, open(OUT / 'geometry.json', 'w'))
