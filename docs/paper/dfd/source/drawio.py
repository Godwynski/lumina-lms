"""Turn the recorded shapes into an editable draw.io (mxGraph) file with the same geometry."""
from xml.sax.saxutils import escape, quoteattr

FONT = "fontFamily=Arial;fontColor=#000000;"


def to_drawio(svg, title, fs_label, fs_box):
    cells = []
    nid = [2]

    def new_id():
        nid[0] += 1
        return f"c{nid[0]}"

    def vertex(value, style, x, y, w, h):
        cells.append(
            f'<mxCell id="{new_id()}" value={quoteattr(value)} style={quoteattr(style)} vertex="1" parent="1">'
            f'<mxGeometry x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" as="geometry"/></mxCell>'
        )

    def line(x1, y1, x2, y2, extra=""):
        cells.append(
            f'<mxCell id="{new_id()}" value="" style="endArrow=none;html=1;strokeColor=#000000;strokeWidth=1;{extra}" edge="1" parent="1">'
            f'<mxGeometry relative="1" as="geometry"><mxPoint x="{x1:.2f}" y="{y1:.2f}" as="sourcePoint"/>'
            f'<mxPoint x="{x2:.2f}" y="{y2:.2f}" as="targetPoint"/></mxGeometry></mxCell>'
        )

    for kind, d in svg.cells:
        if kind == "entity":
            vertex(d["label"], f"rounded=0;whiteSpace=wrap;html=1;strokeColor=#000000;fillColor=#FFFFFF;fontSize={fs_box};{FONT}",
                   d["x"], d["y"], d["w"], d["h"])
            if d["dup"]:
                dd = min(10, d["h"] * 0.5)
                line(d["x"] + d["w"] - dd, d["y"] + d["h"], d["x"] + d["w"], d["y"] + d["h"] - dd)
        elif kind == "process":
            vertex(d["label"], f"rounded=1;arcSize=8;absoluteArcSize=1;whiteSpace=wrap;html=1;strokeColor=#000000;strokeWidth=1.3;fillColor=#FFFFFF;fontSize={fs_box};spacingTop={d['hdr']};{FONT}",
                   d["x"], d["y"], d["w"], d["h"])
            vertex(f"<b>{escape(d['pid'])}</b>", f"text;html=1;align=center;verticalAlign=middle;fontSize={fs_box};{FONT}",
                   d["x"], d["y"], d["w"], d["hdr"])
            line(d["x"], d["y"] + d["hdr"], d["x"] + d["w"], d["y"] + d["hdr"])
        elif kind == "store":
            x, y, w, h, idw = d["x"], d["y"], d["w"], d["h"], d["idw"]
            right = d["side"] != "left"
            vertex("", "shape=partialRectangle;whiteSpace=wrap;html=1;" + ("left=0;" if right else "right=0;") + "fillColor=#FFFFFF;strokeColor=#000000;",
                   x, y, w, h)
            ix = x + w - idw if right else x + idw
            line(ix, y, ix, y + h)
            dupx = x + w - 4.6 if right else x + 4.6
            if d["dup"]:
                line(dupx, y, dupx, y + h)
            idx0 = (x + w - idw) if right else x
            pad = 4.6 if d["dup"] else 0
            vertex(f"<b>{escape(d['sid'])}</b>", f"text;html=1;align=center;verticalAlign=middle;fontSize={fs_box};{FONT}",
                   idx0 + (0 if right else pad), y, idw - pad, h)
            vertex(d["label"], f"text;html=1;whiteSpace=wrap;align=center;verticalAlign=middle;fontSize={fs_box};{FONT}",
                   x if right else x + idw, y, w - idw, h)
        elif kind == "edge":
            (x1, y1), (x2, y2) = d["pts"][0], d["pts"][-1]
            label = "<br>".join(escape(l) for l in d["label"].split("\n")) if d["label"] else ""
            n = len(d["label"].split("\n")) if d["label"] else 0
            # label block centre relative to the line (labels sit above the arrow in the source drawing)
            if label:
                lines_h = n * fs_label * 1.15
                cy = d["ly"] - fs_label * 0.8 + lines_h / 2
                off = cy - y1
            else:
                off = 0
            cells.append(
                f'<mxCell id="{new_id()}" value={quoteattr(label)} style="endArrow=block;endFill=1;html=1;strokeColor=#000000;strokeWidth=1;'
                f'fontSize={fs_label};labelBackgroundColor=none;{FONT}" edge="1" parent="1">'
                f'<mxGeometry relative="1" as="geometry"><mxPoint x="{x1:.2f}" y="{y1:.2f}" as="sourcePoint"/>'
                f'<mxPoint x="{x2:.2f}" y="{y2:.2f}" as="targetPoint"/><mxPoint x="0" y="{off:.2f}" as="offset"/></mxGeometry></mxCell>'
            )
    body = "".join(cells)
    return (
        f'<mxfile host="Lumina DFD generator"><diagram name={quoteattr(title)} id="d1">'
        f'<mxGraphModel dx="800" dy="800" grid="0" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" '
        f'pageScale="1" pageWidth="{int(svg.w) + 1}" pageHeight="{int(svg.h) + 1}" background="#FFFFFF" math="0" shadow="0">'
        f'<root><mxCell id="0"/><mxCell id="1" parent="0"/>{body}</root></mxGraphModel></diagram></mxfile>\n'
    )
