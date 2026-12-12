"""
Draw the sample photos used by the demo listings (local development only).

They are simple drawings, not photos of real places, and each carries a "Sample photo" label so
nobody mistakes a demo listing for a real one. Re-run with:

    pip install cairocffi pillow
    python apps/api/prisma/data/sample-photos/generate.py
"""
import io
import math
import os
import random

import cairocffi as cairo
from PIL import Image

W, H = 1200, 900
HERE = os.path.dirname(os.path.abspath(__file__))


def rgb(hex_):
    hex_ = hex_.lstrip('#')
    return tuple(int(hex_[i:i + 2], 16) / 255 for i in (0, 2, 4))


def fill(ctx, color, alpha=1.0):
    r, g, b = rgb(color)
    ctx.set_source_rgba(r, g, b, alpha)
    ctx.fill()


def rect(ctx, x, y, w, h, color, alpha=1.0):
    ctx.rectangle(x, y, w, h)
    fill(ctx, color, alpha)


def rounded(ctx, x, y, w, h, r):
    ctx.new_sub_path()
    ctx.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    ctx.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    ctx.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    ctx.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    ctx.close_path()


def vertical(ctx, x, y, w, h, top, bottom):
    grad = cairo.LinearGradient(0, y, 0, y + h)
    grad.add_color_stop_rgb(0, *rgb(top))
    grad.add_color_stop_rgb(1, *rgb(bottom))
    ctx.rectangle(x, y, w, h)
    ctx.set_source(grad)
    ctx.fill()


def label(ctx, text='Sample photo'):
    ctx.select_font_face('Inter', cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    ctx.set_font_size(30)
    ext = ctx.text_extents(text)
    pad = 18
    w = ext[2] + pad * 2
    rounded(ctx, 28, H - 28 - 58, w, 58, 12)
    fill(ctx, '#1b1c1a', 0.78)
    ctx.move_to(28 + pad, H - 28 - 18)
    ctx.set_source_rgb(1, 1, 1)
    ctx.show_text(text)


def bedroom(ctx, p, seed):
    rnd = random.Random(seed)
    vertical(ctx, 0, 0, W, 620, p['wall'], p['wall2'])
    vertical(ctx, 0, 620, W, 280, p['floor'], p['floor2'])
    for i in range(0, W, 60):  # floor tiles
        ctx.move_to(i, 620)
        ctx.line_to(i - 260 + i * 0.4, H)
    ctx.set_source_rgba(0, 0, 0, 0.08)
    ctx.set_line_width(2)
    ctx.stroke()
    rect(ctx, 0, 600, W, 22, p['skirting'])
    # window with daylight
    wx = 140 + rnd.randint(0, 120)
    rect(ctx, wx - 14, 150, 328, 288, '#f4f1ea')
    vertical(ctx, wx, 164, 300, 260, '#bfe3f5', '#f3f9fc')
    rect(ctx, wx + 146, 164, 8, 260, '#f4f1ea')
    rect(ctx, wx, 290, 300, 8, '#f4f1ea')
    rect(ctx, wx - 60, 130, 70, 360, p['curtain'])
    rect(ctx, wx + 304, 130, 70, 360, p['curtain'])
    # bed
    bx = 560 + rnd.randint(-40, 60)
    rect(ctx, bx, 420, 520, 60, p['frame'])
    rounded(ctx, bx + 10, 470, 500, 150, 16)
    fill(ctx, p['sheet'])
    rounded(ctx, bx + 30, 440, 140, 60, 20)
    fill(ctx, '#ffffff')
    rect(ctx, bx, 600, 22, 80, p['frame'])
    rect(ctx, bx + 498, 600, 22, 80, p['frame'])
    rect(ctx, bx + 520, 300, 30, 380, p['frame'])
    # door
    rect(ctx, 1080, 220, 120, 400, p['door'])
    ctx.arc(1100, 430, 8, 0, 2 * math.pi)
    fill(ctx, '#d9b36b')
    # light falling on the floor
    ctx.move_to(wx, 620)
    ctx.line_to(wx + 300, 620)
    ctx.line_to(wx + 520, H)
    ctx.line_to(wx + 60, H)
    ctx.close_path()
    fill(ctx, '#ffffff', 0.12)


def exterior(ctx, p, seed):
    rnd = random.Random(seed)
    vertical(ctx, 0, 0, W, 520, '#8ec9ea', '#e3f2fa')
    vertical(ctx, 0, 520, W, 380, p['ground'], p['ground2'])
    # trees behind
    for _ in range(5):
        x = rnd.randint(0, W)
        ctx.arc(x, 470, rnd.randint(70, 130), 0, 2 * math.pi)
        fill(ctx, '#3f7d4c', 0.85)
    # house body
    hx = 240 + rnd.randint(-40, 40)
    rect(ctx, hx, 330, 720, 260, p['house'])
    # zinc roof
    ctx.move_to(hx - 60, 340)
    ctx.line_to(hx + 360, 200)
    ctx.line_to(hx + 780, 340)
    ctx.close_path()
    fill(ctx, '#9aa3a8')
    ctx.set_source_rgba(0, 0, 0, 0.12)
    ctx.set_line_width(3)
    for i in range(0, 840, 28):
        ctx.move_to(hx - 60 + i, 340)
        ctx.line_to(hx + 360, 200)
    ctx.stroke()
    rect(ctx, hx, 330, 720, 14, '#000000', 0.15)
    # door and windows
    rect(ctx, hx + 320, 430, 90, 160, p['door'])
    for wx in (hx + 90, hx + 520):
        rect(ctx, wx, 400, 130, 100, '#f4f1ea')
        rect(ctx, wx + 10, 410, 110, 80, '#5b6b73')
        for k in range(1, 6):
            rect(ctx, wx + 10, 410 + k * 13, 110, 3, '#f4f1ea')
    # fence wall with gate
    rect(ctx, 0, 600, W, 120, p['fence'])
    for i in range(0, W, 80):
        rect(ctx, i, 600, 4, 120, '#000000', 0.1)
    rect(ctx, 520, 590, 170, 140, p['gate'])
    for i in range(530, 690, 20):
        rect(ctx, i, 600, 6, 120, '#000000', 0.2)
    rect(ctx, 0, 720, W, 180, p['ground2'])


def bathroom(ctx, p, seed):
    vertical(ctx, 0, 0, W, 640, p['tile'], p['tile2'])
    ctx.set_source_rgba(0, 0, 0, 0.07)
    ctx.set_line_width(2)
    for x in range(0, W, 90):
        ctx.move_to(x, 0)
        ctx.line_to(x, 640)
    for y in range(0, 640, 90):
        ctx.move_to(0, y)
        ctx.line_to(W, y)
    ctx.stroke()
    vertical(ctx, 0, 640, W, 260, '#c9c4ba', '#a9a397')
    # small high window
    rect(ctx, 820, 90, 220, 120, '#f4f1ea')
    vertical(ctx, 832, 102, 196, 96, '#bfe3f5', '#eef7fb')
    # shower pipe and head
    rect(ctx, 300, 120, 16, 360, '#b8bec2')
    rect(ctx, 300, 120, 120, 16, '#b8bec2')
    ctx.arc(430, 150, 34, 0, math.pi)
    fill(ctx, '#d4d9dc')
    # drain and bucket
    ctx.arc(360, 760, 22, 0, 2 * math.pi)
    fill(ctx, '#6d6a63')
    ctx.move_to(620, 600)
    ctx.line_to(800, 600)
    ctx.line_to(780, 780)
    ctx.line_to(640, 780)
    ctx.close_path()
    fill(ctx, p['bucket'])
    ctx.arc(710, 600, 90, math.pi, 2 * math.pi)
    ctx.set_source_rgba(*rgb('#4a4a4a'), 0.8)
    ctx.set_line_width(5)
    ctx.stroke()
    # toilet
    rounded(ctx, 920, 460, 150, 120, 20)
    fill(ctx, '#fbfbfb')
    rounded(ctx, 900, 560, 190, 90, 40)
    fill(ctx, '#f2f2f2')
    rect(ctx, 960, 650, 70, 110, '#ececec')


def yard(ctx, p, seed):
    rnd = random.Random(seed)
    vertical(ctx, 0, 0, W, 360, '#9fd2ee', '#e8f4fb')
    vertical(ctx, 0, 360, W, 540, p['ground'], p['ground2'])
    rect(ctx, 0, 250, W, 140, p['fence'])
    for _ in range(4):
        x = rnd.randint(0, W)
        ctx.arc(x, 230, rnd.randint(60, 110), 0, 2 * math.pi)
        fill(ctx, '#3f7d4c', 0.9)
    # well with a cover
    ctx.save()
    ctx.translate(380, 600)
    ctx.scale(1, 0.45)
    ctx.arc(0, 0, 130, 0, 2 * math.pi)
    ctx.restore()
    fill(ctx, '#8b8478')
    rect(ctx, 250, 600, 260, 120, '#a39c8f')
    ctx.save()
    ctx.translate(380, 600)
    ctx.scale(1, 0.45)
    ctx.arc(0, 0, 110, 0, 2 * math.pi)
    ctx.restore()
    fill(ctx, '#5c5a55')
    # clothesline
    ctx.set_source_rgba(0.3, 0.3, 0.3, 1)
    ctx.set_line_width(4)
    ctx.move_to(660, 430)
    ctx.curve_to(820, 470, 960, 470, 1120, 430)
    ctx.stroke()
    for i, c in enumerate(p['clothes']):
        rect(ctx, 720 + i * 120, 455, 80, 110, c)
    rect(ctx, 650, 420, 14, 320, '#6b5440')
    rect(ctx, 1114, 420, 14, 320, '#6b5440')


PALETTES = {
    'red-light': dict(wall='#efe3cf', wall2='#e4d4ba', floor='#b98a5e', floor2='#9c6f47', skirting='#7b5a3c', curtain='#c4583b', frame='#6b4a31',
                      sheet='#3c6e8f', door='#7a5338', ground='#c9a57a', ground2='#b38d61', house='#e9dcc2', fence='#d7c7a8', gate='#2f4f3e',
                      tile='#d6e6ea', tile2='#c4d8dd', bucket='#3a7bd5', clothes=['#e94f37', '#f6c445', '#3c6e8f']),
    'duport': dict(wall='#dfe9e1', wall2='#cfded3', floor='#cfc6b8', floor2='#b8ad9c', skirting='#8a8070', curtain='#2f6b4f', frame='#504538',
                   sheet='#d98c3a', door='#5a4636', ground='#b9a283', ground2='#a38b6a', house='#f1ead8', fence='#c9c0a8', gate='#7a2e2e',
                   tile='#ece6da', tile2='#ddd4c4', bucket='#2e9c6a', clothes=['#2f6b4f', '#ffffff', '#d98c3a']),
    'elwa': dict(wall='#f2ead8', wall2='#e8dcc4', floor='#a77b55', floor2='#8c6443', skirting='#6e5038', curtain='#6a4c93', frame='#5c4330',
                 sheet='#e2b33c', door='#6f4b33', ground='#d0b48c', ground2='#bb9c71', house='#e3d3b5', fence='#cdbd9c', gate='#1f3c5a',
                 tile='#e3ecef', tile2='#d2dfe3', bucket='#d64545', clothes=['#6a4c93', '#e2b33c', '#1f3c5a']),
}

SCENES = [('1-room', bedroom), ('2-outside', exterior), ('3-bathroom', bathroom), ('4-compound', yard)]


def main():
    for key, palette in PALETTES.items():
        for name, draw in SCENES:
            surface = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
            ctx = cairo.Context(surface)
            ctx.set_antialias(cairo.ANTIALIAS_BEST)
            draw(ctx, palette, sum(map(ord, key + name)))
            label(ctx)
            png = io.BytesIO()
            surface.write_to_png(png)
            png.seek(0)
            path = os.path.join(HERE, f'{key}-{name}.jpg')
            Image.open(png).convert('RGB').save(path, 'JPEG', quality=82)
            print('wrote', os.path.relpath(path))


if __name__ == '__main__':
    main()
