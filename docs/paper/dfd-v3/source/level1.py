"""Level 1 DFD generator: one horizontal band per process, entities on the left,
data stores and external services on the right, straight orthogonal arrows only
(so nothing crosses). Adjacent bands share a box when they talk to the same item."""
import sys
from collections import defaultdict, Counter
from model import F, PROCESSES, ENTITIES, STORES, kind, name
from common import SVG, wrap, entity, process, store, arrow

FS = 9.0          # label font size (pt)
NFS = 9.0         # box font size
LH = FS * 1.12
BW, LW, PW = 74, 102, 64
M = 6             # outer margin
BPAD = 3
GAP = 7           # vertical gap between bands
ROWPAD = 5.0      # extra height per arrow row
MINBOX = {"entity": 17, "store": 17}
EXT_RIGHT = {"MS", "META", "SMTP"}

X_LBOX = M
X_LLANE = X_LBOX + BW
X_PROC = X_LLANE + LW
X_RLANE = X_PROC + PW
X_RBOX = X_RLANE + LW
W = X_RBOX + BW + M + 10

# Manual overrides: counterparts drawn on the left side for balance (stores are fine on either side).
LEFT_STORES = {}
BAND_ORDER = ["1.0", "2.0", "4.0", "3.0", "6.0", "5.0", "7.0"]
PP_GAP = 18
# Preferred top-to-bottom order of counterparts on each side (others follow in model order).
ORDER = ["MS", "META", "SMTP", "PAT", "LS", "LIB", "SA", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8"]


def side_of(p, c):
    if c in ENTITIES:
        return "R" if c in EXT_RIGHT else "L"
    return "L" if c in LEFT_STORES.get(p, set()) else "R"


def build():
    bands = []
    for p in BAND_ORDER:
        groups = {"L": defaultdict(list), "R": defaultdict(list)}
        for fl in F:
            if (fl["src"] == p or fl["dst"] == p) and not (fl["src"] in PROCESSES and fl["dst"] in PROCESSES):
                c = fl["dst"] if fl["src"] == p else fl["src"]
                s0 = "R" if (c in STORES or c in EXT_RIGHT) else "L"
                groups[s0][c].append(fl)
        # greedy balancing: move store groups to the left while it lowers the band height
        def hh(g):
            return sum(group_h(c, g[c]) for c in g)
        while True:
            best = None
            cur = max(hh(groups["L"]), hh(groups["R"]))
            for a, b2 in (("R", "L"), ("L", "R")):
                for c in list(groups[a]):
                    gh = group_h(c, groups[a][c])
                    new_h = max(hh(groups[b2]) + gh, hh(groups[a]) - gh)
                    if new_h < cur - 0.1 and (best is None or new_h < best[0]):
                        best = (new_h, c, a, b2)
            if not best:
                break
            _, c, a, b2 = best
            groups[b2][c] = groups[a].pop(c)
        bands.append(dict(p=p, groups=groups))

    # choose shared boxes at each boundary
    for s in "LR":
        for i in range(len(bands) - 1):
            a, b = bands[i]["groups"][s], bands[i + 1]["groups"][s]
            used_first = bands[i].get("first_" + s)
            cand = [c for c in a if c in b and c != used_first]
            if cand:
                c = max(cand, key=lambda c: len(a[c]) + len(b[c]))
                bands[i]["last_" + s] = c
                bands[i + 1]["first_" + s] = c

    for bd in bands:
        bd["order"] = {}
        for s in "LR":
            g = bd["groups"][s]
            keys = sorted(g, key=lambda c: ORDER.index(c))
            first, last = bd.get("first_" + s), bd.get("last_" + s)
            if first:
                keys.remove(first)
                keys.insert(0, first)
            if last and last != first:
                keys.remove(last)
                keys.append(last)
            bd["order"][s] = keys
            for c in keys:  # arrows into the process first, then out
                g[c].sort(key=lambda fl: 0 if fl["dst"] == bd["p"] else 1)
    return bands


def label_lines(fl):
    return wrap(fl["label"], FS, LW - 12)


def row_h(fl):
    return len(label_lines(fl)) * LH + ROWPAD


def box_min(c):
    if kind(c) == "store":
        n = len(wrap(STORES[c], NFS, BW - 20 - 7))
    else:
        n = len(wrap(ENTITIES[c], NFS, BW - 8))
    return n * NFS * 1.15 + 6


def group_h(c, fls):
    return max(sum(row_h(f) for f in fls), box_min(c))


def layout(bands):
    y = M
    for bd in bands:
        p = bd["p"]
        hs = {s: sum(group_h(c, bd["groups"][s][c]) for c in bd["order"][s]) for s in "LR"}
        name_lines = wrap(PROCESSES[p], NFS, PW - 8)
        pmin = 13 + len(name_lines) * NFS * 1.15 + 12
        bd["h"] = max(hs["L"], hs["R"], pmin) + BPAD
        bd["y"] = y
        # place groups
        bd["boxes"] = {}
        for s in "LR":
            slack = bd["h"] - BPAD - hs[s]
            keys = bd["order"][s]
            has_first = bool(bd.get("first_" + s))
            has_last = bool(bd.get("last_" + s))
            if has_last and not has_first:
                cy = y + slack
            elif has_first and has_last:
                cy = y
            elif has_first:
                cy = y
            else:
                cy = y + slack / 2
            for k, c in enumerate(keys):
                if has_first and has_last and k == len(keys) - 1 and len(keys) > 1:
                    cy = y + bd["h"] - BPAD - group_h(c, bd["groups"][s][c])
                gh = group_h(c, bd["groups"][s][c])
                bd["boxes"][(s, c)] = (cy, gh)
                cy += gh
        y += bd["h"] + GAP
        bd["after_gap"] = GAP
        nxt = BAND_ORDER.index(p) + 1
        if nxt < len(BAND_ORDER) and any(f["src"] == p and f["dst"] == BAND_ORDER[nxt] for f in F):
            y += PP_GAP - GAP
    return y - GAP + M


def draw(bands, total_h, legend=True):
    leg_h = 34 if legend else 0
    svg = SVG(W, total_h + leg_h)
    # merge boxes across boundaries
    boxes = []  # (side, c, y0, y1)
    for i, bd in enumerate(bands):
        for s in "LR":
            for c in bd["order"][s]:
                gy, gh = bd["boxes"][(s, c)]
                y0, y1 = gy + 1.5, gy + gh - 1.5
                if bd.get("first_" + s) == c and i > 0:
                    # extend previous box
                    prev = boxes[-1] if False else None
                    for j in range(len(boxes) - 1, -1, -1):
                        if boxes[j][0] == s and boxes[j][1] == c and boxes[j][4] == i - 1:
                            boxes[j] = (s, c, boxes[j][2], y1, i)
                            break
                    continue
                boxes.append((s, c, y0, y1, i))
    counts = Counter(b[1] for b in boxes)
    for s, c, y0, y1, _ in boxes:
        x = X_LBOX if s == "L" else X_RBOX
        dup = counts[c] > 1
        if kind(c) == "entity":
            entity(svg, x, y0, BW, y1 - y0, ENTITIES[c], NFS, dup=dup)
        else:
            store(svg, x, y0, BW, y1 - y0, c, STORES[c], NFS, dup=dup, side="left" if s == "R" else "right")

    for bd in bands:
        p = bd["p"]
        process(svg, X_PROC, bd["y"], PW, bd["h"], p, PROCESSES[p], NFS)
        for s in "LR":
            for c in bd["order"][s]:
                gy, gh = bd["boxes"][(s, c)]
                fls = bd["groups"][s][c]
                tot = sum(row_h(f) for f in fls)
                ry = gy + (gh - tot) / 2
                for fl in fls:
                    rh = row_h(fl)
                    lines = label_lines(fl)
                    ay = ry + rh - 2.4  # arrow line near the bottom of its row
                    if s == "L":
                        xa, xb = X_LLANE, X_PROC
                    else:
                        xa, xb = X_RLANE, X_RBOX
                    into = fl["dst"] == p
                    if s == "L":
                        x1, x2 = (xa, xb) if into else (xb, xa)
                    else:
                        x1, x2 = (xb, xa) if into else (xa, xb)
                    lx = (xa + xb) / 2
                    ly = ry + FS * 0.95
                    arrow(svg, x1, ay, x2, ay, lines, FS, lx=lx, ly=ly)
                    fl["_geom"] = (x1, ay, x2, ay)
                    ry += rh
    for i in range(len(bands) - 1):
        a, b = bands[i], bands[i + 1]
        for fl in F:
            if fl["src"] == a["p"] and fl["dst"] == b["p"]:
                x = X_PROC + PW / 2
                y1, y2 = a["y"] + a["h"], b["y"]
                arrow(svg, x, y1, x, y2, [fl["label"]], FS, lx=x + 4 + __import__("common").tw(fl["label"], FS) / 2, ly=(y1 + y2) / 2 + FS * 0.35)
                fl["_geom"] = (x, y1, x, y2)
    if legend:
        ly = total_h + 8
        svg.text(M, ly + 4, [
            "Gane and Sarson notation: rectangle = external entity; rounded rectangle = process; open-ended rectangle = data store; duplicate mark = item drawn again.",
            "Library Personnel = Library Staff, Librarian and Super Administrator (role limits are access rules, listed in the balancing matrix).",
            "D6 Library Policies also supplies rules to 1.0, 3.0, 4.0, 5.0, 7.0 and 8.0 (lines omitted). A daily schedule triggers expiry (3.0), auto time-out (5.0) and reminders (7.0).",
], 6.4, anchor="start", italic=True, lh=8)
    return svg


if __name__ == "__main__":
    bands = build()
    h = layout(bands)
    svg = draw(bands, h)
    out = sys.argv[1] if len(sys.argv) > 1 else "level1.svg"
    open(out, "w").write(svg.render())
    print("size", W, svg.h, "ratio", svg.h / W, "fits 6x9 at width scale", 432 / W, "height", svg.h * 432 / W)
