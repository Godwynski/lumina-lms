"""Drawing primitives shared by the Level 0 and Level 1 generators (units: points)."""
from PIL import ImageFont
from xml.sax.saxutils import escape

FONT_FILE = "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"
FAMILY = "Arial, 'Liberation Sans', Helvetica, sans-serif"
_cache = {}


def tw(text, size, bold=False):
    key = (size, bold)
    if key not in _cache:
        _cache[key] = ImageFont.truetype(FONT_BOLD if bold else FONT_FILE, 100)
    return _cache[key].getlength(text) * size / 100.0


def wrap(text, size, width, bold=False):
    words = text.split()
    lines, cur = [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if tw(t, size, bold) <= width or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


class SVG:
    """Collects shapes; also records them for the draw.io export."""

    def __init__(self, w, h):
        self.w, self.h = w, h
        self.parts = []
        self.cells = []  # (kind, dict) for draw.io

    def add(self, s):
        self.parts.append(s)

    def text(self, x, y, lines, size, anchor="middle", bold=False, italic=False, lh=None):
        lh = lh or size * 1.15
        fw = ' font-weight="bold"' if bold else ""
        fs = ' font-style="italic"' if italic else ""
        out = []
        for i, ln in enumerate(lines):
            out.append(
                f'<text x="{x:.2f}" y="{y + i * lh:.2f}" font-size="{size}" text-anchor="{anchor}"{fw}{fs}>{escape(ln)}</text>'
            )
        self.add("\n".join(out))

    def block_text(self, cx, cy, lines, size, bold=False, lh=None):
        """Vertically centred multi-line text."""
        lh = lh or size * 1.15
        total = lh * (len(lines) - 1)
        base = cy - total / 2 + size * 0.35
        self.text(cx, base, lines, size, bold=bold, lh=lh)

    def render(self):
        head = (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}pt" height="{self.h}pt" '
            f'viewBox="0 0 {self.w} {self.h}" font-family="{FAMILY}">\n'
            '<defs><marker id="ah" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" '
            'markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>\n'
            f'<rect x="0" y="0" width="{self.w}" height="{self.h}" fill="#fff"/>\n'
            '<g fill="none" stroke="#000" stroke-width="0.9">\n</g>\n'
        )
        return head + "\n".join(self.parts) + "\n</svg>\n"


SW = 0.9  # stroke width


def entity(svg, x, y, w, h, label, size, dup=False):
    svg.add(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="#fff" stroke="#000" stroke-width="{SW}"/>')
    lines = wrap(label, size, w - 8)
    svg.block_text(x + w / 2, y + h / 2, lines, size)
    if dup:
        d = min(10, h * 0.5)
        svg.add(f'<line x1="{x + w - d:.2f}" y1="{y + h:.2f}" x2="{x + w:.2f}" y2="{y + h - d:.2f}" stroke="#000" stroke-width="{SW}"/>')
    svg.cells.append(("entity", dict(x=x, y=y, w=w, h=h, label=label, dup=dup)))


def process(svg, x, y, w, h, pid, label, size, hdr=13):
    svg.add(f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" rx="6" ry="6" fill="#fff" stroke="#000" stroke-width="{SW * 1.3}"/>')
    svg.add(f'<line x1="{x:.2f}" y1="{y + hdr:.2f}" x2="{x + w:.2f}" y2="{y + hdr:.2f}" stroke="#000" stroke-width="{SW}"/>')
    svg.text(x + w / 2, y + hdr / 2 + size * 0.36, [pid], size, bold=True)
    lines = wrap(label, size, w - 8)
    svg.block_text(x + w / 2, y + hdr + (h - hdr) / 2, lines, size)
    svg.cells.append(("process", dict(x=x, y=y, w=w, h=h, pid=pid, label=label, hdr=hdr)))


def store(svg, x, y, w, h, sid, label, size, dup=False, idw=20, side="left"):
    """Gane & Sarson data store: closed on the ID side, open on the far side."""
    s = SW
    if side == "left":  # ID compartment on the left, open on the right
        svg.add(f'<path d="M{x + w:.2f},{y:.2f} H{x:.2f} V{y + h:.2f} H{x + w:.2f}" fill="#fff" stroke="#000" stroke-width="{s}"/>')
        svg.add(f'<line x1="{x + idw:.2f}" y1="{y:.2f}" x2="{x + idw:.2f}" y2="{y + h:.2f}" stroke="#000" stroke-width="{s}"/>')
        if dup:
            svg.add(f'<line x1="{x + 4.6:.2f}" y1="{y:.2f}" x2="{x + 4.6:.2f}" y2="{y + h:.2f}" stroke="#000" stroke-width="{s}"/>')
        idx = x + idw / 2 + (2.3 if dup else 0)
        tx0, tw_ = x + idw, w - idw
    else:  # mirrored: ID compartment on the right, open on the left
        svg.add(f'<path d="M{x:.2f},{y:.2f} H{x + w:.2f} V{y + h:.2f} H{x:.2f}" fill="#fff" stroke="#000" stroke-width="{s}"/>')
        svg.add(f'<line x1="{x + w - idw:.2f}" y1="{y:.2f}" x2="{x + w - idw:.2f}" y2="{y + h:.2f}" stroke="#000" stroke-width="{s}"/>')
        if dup:
            svg.add(f'<line x1="{x + w - 4.6:.2f}" y1="{y:.2f}" x2="{x + w - 4.6:.2f}" y2="{y + h:.2f}" stroke="#000" stroke-width="{s}"/>')
        idx = x + w - idw / 2 - (2.3 if dup else 0)
        tx0, tw_ = x, w - idw
    svg.block_text(idx, y + h / 2, [sid], size, bold=True)
    lines = wrap(label, size, tw_ - 7)
    svg.block_text(tx0 + tw_ / 2, y + h / 2, lines, size)
    svg.cells.append(("store", dict(x=x, y=y, w=w, h=h, sid=sid, label=label, dup=dup, idw=idw, side=side)))


def arrow(svg, x1, y1, x2, y2, label_lines, size, lx=None, ly=None, pts=None):
    if pts:
        d = "M" + " L".join(f"{px:.2f},{py:.2f}" for px, py in pts)
    else:
        d = f"M{x1:.2f},{y1:.2f} L{x2:.2f},{y2:.2f}"
        pts = [(x1, y1), (x2, y2)]
    svg.add(f'<path d="{d}" fill="none" stroke="#000" stroke-width="{SW}" marker-end="url(#ah)"/>')
    if label_lines:
        svg.text(lx, ly, label_lines, size)
    svg.cells.append(("edge", dict(pts=pts, label="\n".join(label_lines), lx=lx, ly=ly)))
