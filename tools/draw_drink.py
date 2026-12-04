#!/usr/bin/env python3
"""Draw 32x32 pixel pictures of drinks for The Flat Bar: Shake & Tell.

Each drink has a small JSON recipe in sprites/specs/<id>.json (see sprites/HOW-TO-DRAW.md).
This script turns every recipe into sprites/<id>.svg and rewrites sprites/manifest.json,
which the site reads to swap the plain glass icon for the drink's own picture.

    python3 tools/draw_drink.py            # draw every recipe
    python3 tools/draw_drink.py --check    # validate recipes only
"""
import hashlib
import json
import math
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPECS = os.path.join(ROOT, "sprites", "specs")
OUT = os.path.join(ROOT, "sprites")
N = 32

GLASS_LINE = "#E9DCEF"
GLASS_SHINE = "#FFFFFF"
EMPTY = ("#E9DCEF", 0.16)
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
ID = re.compile(r"^[a-z0-9-]{3,40}$")
GLASSES = ("coupe", "old fashioned", "martini")
GARNISHES = ("cherry", "citrus_wheel", "wedge", "pineapple", "mint", "olive", "coffee_beans",
             "umbrella", "twist", "straw", "berries", "cucumber", "sparkle")


def mix(a, b, t):
    a = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#%02X%02X%02X" % tuple(round(x + (y - x) * t) for x, y in zip(a, b))


class Canvas:
    def __init__(self):
        self.px = [[None] * N for _ in range(N)]

    def set(self, x, y, c):
        if 0 <= x < N and 0 <= y < N and c:
            self.px[y][x] = c

    def get(self, x, y):
        return self.px[y][x] if 0 <= x < N and 0 <= y < N else None

    def disc(self, cx, cy, r, c):
        for y in range(N):
            for x in range(N):
                if (x - cx) ** 2 + (y - cy) ** 2 <= r * r:
                    self.set(x, y, c)

    def svg(self, title):
        rects = []
        for y, row in enumerate(self.px):
            x = 0
            while x < N:
                c = row[x]
                if c is None:
                    x += 1
                    continue
                start = x
                while x < N and row[x] == c:
                    x += 1
                fill, op = c if isinstance(c, tuple) else (c, 1)
                extra = ' fill-opacity="%s"' % op if op != 1 else ""
                rects.append('<rect x="%d" y="%d" width="%d" height="1" fill="%s"%s/>' % (start, y, x - start, fill, extra))
        return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" '
                'shape-rendering="crispEdges" role="img"><title>%s</title>%s</svg>\n'
                % (title.replace("&", "&amp;").replace("<", "&lt;"), "".join(rects)))


# ---------- glass shapes ----------
# Each returns: interior cells, solid glass cells (stem, base), rim y, rim left x, rim right x, liquid top y.

def coupe():
    widths = {11: 12, 12: 12, 13: 12, 14: 11, 15: 10, 16: 8, 17: 5, 18: 2}
    inside = {(x, y) for y, w in widths.items() for x in range(16 - w, 16 + w)}
    solid = {(x, y) for y in range(20, 27) for x in (15, 16)}
    solid |= {(x, 27) for x in range(10, 22)} | {(x, 28) for x in range(8, 24)}
    return inside, solid, 10, 3, 28, 11


def martini():
    inside = set()
    for y in range(8, 21):
        w = max(1, round(12 - (y - 8) * 11 / 12))
        inside |= {(x, y) for x in range(16 - w, 16 + w)}
    solid = {(x, y) for y in range(22, 27) for x in (15, 16)}
    solid |= {(x, 27) for x in range(10, 22)} | {(x, 28) for x in range(8, 24)}
    return inside, solid, 7, 3, 28, 9


def old_fashioned():
    inside = {(x, y) for y in range(9, 26) for x in range(7, 25)}
    solid = {(x, y) for y in (26, 27) for x in range(6, 26)}
    return inside, solid, 8, 6, 25, 12


SHAPES = {"coupe": coupe, "martini": martini, "old fashioned": old_fashioned}


# ---------- garnishes ----------

def g_cherry(c, x, y, s):
    c.set(x + 1 * s, y - 4, "#6B8E23"); c.set(x + 2 * s, y - 5, "#6B8E23"); c.set(x + 2 * s, y - 6, "#6B8E23")
    c.disc(x, y - 2, 1.6, "#C8102E")
    c.set(x - 1, y - 3, "#FF6B81"); c.set(x + 1, y - 1, "#8B0A1E")


def wheel(c, x, y, rind, flesh):
    c.disc(x, y - 1, 3.6, rind)
    c.disc(x, y - 1, 2.6, flesh)
    pale = mix(flesh, "#FFFFFF", .55)
    for dx, dy in ((0, 0), (0, -2), (0, 2), (-2, 0), (2, 0)):
        c.set(x + dx, y - 1 + dy, pale)


def g_citrus_wheel(c, x, y, s, color="#9ACD32"):
    wheel(c, x, y, mix(color, "#000000", .25), color)


def g_cucumber(c, x, y, s, color="#2F7D32"):
    wheel(c, x, y, color, "#D7F2B3")


def g_wedge(c, x, y, s, color="#9ACD32"):
    rind = mix(color, "#000000", .3)
    for i, w in enumerate((5, 4, 3, 2)):
        for k in range(w):
            c.set(x - s * k, y - 1 - i, color if k else rind)
    c.set(x, y, rind)


def g_pineapple(c, x, y, s, color="#F6C73B"):
    for i, w in enumerate((6, 5, 4, 3, 2)):
        for k in range(w):
            col = mix(color, "#B5651D", .35) if (k + i) % 3 == 0 else color
            c.set(x - s * k + s * 2, y - i, col)
    for dx, dy in ((0, -6), (1, -7), (-1, -7), (0, -8), (2, -8), (-2, -8)):
        c.set(x + s * 1 + dx, y + dy, "#3E9B3E" if dy > -8 else "#7BCB7F")


def g_mint(c, x, y, s, color="#3E9B3E"):
    light = mix(color, "#FFFFFF", .35)
    for dx, dy, col in ((0, -1, color), (1, -2, light), (-1, -2, color), (0, -3, light), (2, -3, color),
                        (-2, -3, light), (1, -4, color), (-1, -4, color), (0, -5, light)):
        c.set(x + dx, y + dy, col)


def g_olive(c, x, y, s, color="#7A9A2E"):
    for i in range(9):
        c.set(x + s * (i // 2) + 2 * s, y - 6 + i, "#C9A36B")
    c.disc(x + 4 * s, y + 2, 1.5, color)
    c.set(x + 4 * s, y + 2, "#C8102E")


def g_coffee_beans(c, x, y, s, color="#4A2C1A"):
    for bx in (12, 15, 18):
        for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
            c.set(bx + dx, y + 1 + dy, color)
        c.set(bx, y + 1, mix(color, "#FFFFFF", .3))


def g_umbrella(c, x, y, s, color="#FF4F6D"):
    for i in range(7):
        c.set(x + s * i, y - 1 - i, "#C9A36B")
    tx, ty = x + s * 6, y - 8
    for row, w in enumerate((1, 3, 5, 7)):
        for k in range(-(w // 2), w // 2 + 1):
            c.set(tx + k, ty + row, color if (k + 8) % 2 else "#FFF1DE")


def g_twist(c, x, y, s, color="#FFAA33"):
    for i, (dx, dy) in enumerate(((0, 0), (1, 1), (0, 2), (-1, 3), (0, 4), (1, 5), (0, 6))):
        c.set(x + s * dx, y + dy - 3, color if i % 2 == 0 else mix(color, "#000000", .25))


def g_straw(c, x, y, s, color="#FF4F6D"):
    for i in range(10):
        for w in (0, 1):
            c.set(x - s * 2 + s * i + w, y + 4 - i, color if (i // 2) % 2 else "#FFF1DE")


def g_berries(c, x, y, s, color="#7A1F5C"):
    for bx, by in ((0, -2), (2, -1), (-2, -1)):
        c.disc(x + bx, y + by, 1.2, color)
        c.set(x + bx - 1, y + by - 1, mix(color, "#FFFFFF", .4))


def g_sparkle(c, x, y, s, color="#FFF1DE"):
    for cx, cy, r in ((x, y - 5, 2), (x - 4 * s, y - 8, 1)):
        for k in range(-r, r + 1):
            c.set(cx + k, cy, color)
            c.set(cx, cy + k, color)
        c.set(cx, cy, "#FFD166")


DRAW = {name: globals()["g_" + name] for name in GARNISHES}


# ---------- whole drink ----------

def draw(spec):
    c = Canvas()
    inside, solid, rim, left, right, top = SHAPES[spec["glass"]]()
    rng = int(hashlib.sha1(spec["drink"].lower().encode()).hexdigest(), 16)

    light, main, dark = spec["liquid"]
    level = top + int(spec.get("lower", 0))
    rows = sorted({y for _, y in inside if y >= level})
    span = max(len(rows), 1)
    for x, y in inside:
        if y < level:
            c.set(x, y, EMPTY)
            continue
        t = rows.index(y) / span
        col = light if t < .22 else main if t < .7 else dark
        if spec.get("bottom") and t >= .55:
            col = spec["bottom"] if t >= .75 or (x + y) % 2 else main
        elif t < .3 and .22 <= t and (x + y) % 2:
            col = light
        elif .62 <= t < .78 and (x + y) % 2:
            col = dark if col == main else main
        c.set(x, y, col)

    if spec.get("foam"):
        foam = spec["foam"]
        for x, y in inside:
            if level <= y < level + 2:
                c.set(x, y, mix(foam, "#FFFFFF", .5) if y == level else foam)

    if spec.get("bubbles"):
        cells = sorted((x, y) for x, y in inside if y > level + 2)
        for i in range(min(9, len(cells) // 6)):
            x, y = cells[(rng >> (i * 7)) % len(cells)]
            c.set(x, y, mix(light, "#FFFFFF", .6))

    if spec.get("ice") and spec["glass"] == "old fashioned":
        for bx, by in ((9, level), (15, level + 3), (18, level - 1)):
            for x in range(bx, bx + 5):
                for y in range(by, by + 5):
                    if (x, y) in inside:
                        edge = x in (bx, bx + 4) or y in (by, by + 4)
                        shine = (x, y) in ((bx + 1, by + 1), (bx + 2, by + 1), (bx + 1, by + 2))
                        c.set(x, y, "#FFFFFF" if shine else mix(main, "#FFFFFF", .75 if edge else .45))

    # glass outline, rim and shine
    for x, y in inside:
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y + 1), (x, y - 1)):
            if (nx, ny) not in inside and ny >= rim:
                c.set(nx, ny, GLASS_LINE)
    for x, y in solid:
        c.set(x, y, GLASS_LINE)
    for x, y in sorted(inside):
        if (x - 1, y) not in inside and y >= top and (x, y) in inside:
            c.set(x + 1, y, (GLASS_SHINE, .45)) if y % 3 else None

    if spec.get("rim"):
        rc = "#FFFFFF" if spec["rim"] == "salt" else "#FFE9B0"
        for x in range(left, right + 1):
            c.set(x, rim, rc if x % 2 else mix(rc, GLASS_LINE, .5))
            if x % 3 == 0:
                c.set(x, rim - 1, rc)

    for g in spec.get("garnish", []):
        side = g.get("side", "right")
        s = -1 if side == "left" else 1
        x = left + 1 if side == "left" else right - 1 if side == "right" else 16
        kwargs = {"color": g["color"]} if g.get("color") else {}
        DRAW[g["type"]](c, x, rim, s, **kwargs)
    return c


def check(spec, name):
    errs = []
    if not ID.match(str(spec.get("id", ""))):
        errs.append("id must be lower-case letters, digits or dashes")
    if spec.get("glass") not in GLASSES:
        errs.append("glass must be one of %s" % ", ".join(GLASSES))
    if not str(spec.get("drink", "")).strip():
        errs.append("drink name is missing")
    liq = spec.get("liquid")
    if not (isinstance(liq, list) and len(liq) == 3 and all(HEX.match(str(v)) for v in liq)):
        errs.append("liquid must be three colours like #F6E3A1 (light, main, dark)")
    for key in ("foam", "bottom"):
        if spec.get(key) and not HEX.match(str(spec[key])):
            errs.append("%s must be a colour like #FFFFFF" % key)
    if spec.get("rim") not in (None, "salt", "sugar"):
        errs.append("rim must be salt, sugar or left out")
    for g in spec.get("garnish", []):
        if g.get("type") not in GARNISHES:
            errs.append("unknown garnish %r" % g.get("type"))
        if g.get("side", "right") not in ("left", "right", "centre"):
            errs.append("garnish side must be left, right or centre")
        if g.get("color") and not HEX.match(str(g["color"])):
            errs.append("garnish colour must be like #FFAA33")
    if len(spec.get("garnish", [])) > 3:
        errs.append("use at most three garnishes")
    return ["%s: %s" % (name, e) for e in errs]


def main():
    only_check = "--check" in sys.argv
    specs, errors = [], []
    for name in sorted(os.listdir(SPECS)):
        if not name.endswith(".json"):
            continue
        with open(os.path.join(SPECS, name)) as f:
            spec = json.load(f)
        errs = check(spec, name)
        if not errs and name != spec["id"] + ".json":
            errs.append("%s: file name must be %s.json" % (name, spec["id"]))
        errors += errs
        specs.append(spec)
    if errors:
        print("\n".join(errors))
        sys.exit(1)
    if only_check:
        print("%d recipes OK" % len(specs))
        return
    manifest = {}
    for spec in specs:
        path = os.path.join(OUT, spec["id"] + ".svg")
        with open(path, "w") as f:
            f.write(draw(spec).svg("Pixel picture of " + spec["drink"]))
        manifest[spec["id"]] = {"drink": spec["drink"], "file": "sprites/%s.svg" % spec["id"]}
    with open(os.path.join(OUT, "manifest.json"), "w") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
        f.write("\n")
    print("Drew %d pictures" % len(specs))


if __name__ == "__main__":
    main()
