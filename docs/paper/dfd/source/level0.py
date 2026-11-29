"""Level 0 (context diagram) generator."""
import sys
from model import L0, ENTITIES
from common import SVG, wrap, entity, process, arrow

FS, NFS = 8.2, 8.6
LH = FS * 1.18
M = 6
EW = 96             # entity width
LLANE = 300         # left label lane
PW = 118            # process width
RLANE = 150
X_E = M
X_P = X_E + EW + LLANE
X_R = X_P + PW + RLANE
W = X_R + EW + M
LEFT = ["PAT", "PER"]
RIGHT = ["MS", "META", "SMTP"]


def flows(e):
    fin = [l for l in L0 if l[1] == e and l[2] == "in"][0]
    fout = [l for l in L0 if l[1] == e and l[2] == "out"][0]
    return fin, fout


def slot(e, lane):
    fin, fout = flows(e)
    a = wrap(fin[3], FS, lane - 14)
    b = wrap(fout[3], FS, lane - 14)
    return a, b


def main(out):
    gap_l = 16
    # measure left
    left = []
    for e in LEFT:
        a, b = slot(e, LLANE)
        h = len(a) * LH + len(b) * LH + 22
        left.append((e, a, b, max(h, 46)))
    right = []
    for e in RIGHT:
        a, b = slot(e, RLANE)
        h = len(a) * LH + len(b) * LH + 22
        right.append((e, a, b, max(h, 46)))
    H_left = sum(s[3] for s in left) + gap_l * (len(left) - 1)
    H = H_left + 2 * M + 22
    svg = SVG(W, H)
    top = M
    process(svg, X_P, top, PW, H_left, "0", "Lumina Library Management System", 10, hdr=17)

    def put(items, x_box, lane_x0, lane_x1, side, total):
        gap = (H_left - sum(s[3] for s in items)) / (len(items) - 1) if len(items) > 1 else 0
        y = top
        if side == "R":
            gap = min(gap, 40)
            y = top + (H_left - sum(s[3] for s in items) - gap * (len(items) - 1)) / 2
        for e, a, b, h in items:
            bh = 40
            # arrows are separated by the label blocks; the entity box is centred between them
            y_in = y + len(a) * LH + 6
            y_out = y_in + 10
            cy = (y_in + y_out) / 2
            entity(svg, x_box, cy - bh / 2, EW, bh, ENTITIES[e], NFS)
            fin, fout = flows(e)
            lx = (lane_x0 + lane_x1) / 2
            if side == "L":
                arrow(svg, lane_x0, y_in, lane_x1, y_in, a, FS, lx=lx, ly=y + FS * 0.95)
                arrow(svg, lane_x1, y_out, lane_x0, y_out, b, FS, lx=lx, ly=y_out + FS * 1.25)
            else:
                # fin is "in" (entity -> system): arrow points left
                arrow(svg, lane_x0, y_in, lane_x1, y_in, a, FS, lx=lx, ly=y + FS * 0.95)
                arrow(svg, lane_x1, y_out, lane_x0, y_out, b, FS, lx=lx, ly=y_out + FS * 1.25)
            y += h + gap

    # left: label above = into system, label below = out of system
    put(left, X_E, X_E + EW, X_P, "L", H_left)
    # right: show the outbound (system -> service) flow on top for readability
    right2 = []
    for e, a, b, h in right:
        fin, fout = flows(e)
        right2.append((e, wrap(fout[3], FS, RLANE - 14), wrap(fin[3], FS, RLANE - 14), h))
    put(right2, X_R, X_P + PW, X_R, "R", H_left)
    svg.text(M, H - 8, ["Gane and Sarson notation. Rectangle = external entity; rounded rectangle = process 0 (the whole system). Arrows show the direction of data."], 6.8, anchor="start", italic=True)
    if out:
        open(out, "w").write(svg.render())
    return svg


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "level0.svg")
