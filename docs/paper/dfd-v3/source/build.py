"""Builds Figure 3 (Level 0) and Figure 3.1 (Level 1) as SVG, 300 dpi PNG and draw.io."""
import os, subprocess, sys
import level0, level1
from drawio import to_drawio
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
s0 = level0.main(None)
b = level1.build(); h = level1.layout(b); s1 = level1.draw(b, h, legend=False)
for name, svg, fsl, fsb in [("Figure 3 - DFD Level 0 (Context Diagram)", s0, level0.FS, level0.NFS),
                            ("Figure 3.1 - DFD Level 1", s1, level1.FS, level1.NFS)]:
    p = os.path.join(out, name)
    PAD = 14
    txt = svg.render().replace(f'width="{svg.w}pt" height="{svg.h}pt" viewBox="0 0 {svg.w} {svg.h}"',
        f'width="{svg.w + 2 * PAD}pt" height="{svg.h + 2 * PAD}pt" viewBox="{-PAD} {-PAD} {svg.w + 2 * PAD} {svg.h + 2 * PAD}"', 1)
    txt = txt.replace(f'<rect x="0" y="0" width="{svg.w}" height="{svg.h}" fill="#fff"/>', f'<rect x="{-PAD}" y="{-PAD}" width="{svg.w + 2 * PAD}" height="{svg.h + 2 * PAD}" fill="#fff"/>', 1)
    assert 'viewBox="-14' in txt
    open(p + ".svg", "w", encoding="utf8").write(txt)
    open(p + ".drawio", "w", encoding="utf8").write(to_drawio(svg, name, fsl, fsb))
    subprocess.run(["node", "topng.js", p + ".svg", p + ".png", "4.1667"], check=True)
    print(name, svg.w, svg.h)
