import os, subprocess, sys
import level0, level1
from drawio import to_drawio
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
s0 = level0.main(None)
b = level1.build(); h = level1.layout(b); s1 = level1.draw(b, h)
for name, svg, fsl, fsb, scale in [("Figure 2 - DFD Level 0 (Context Diagram)", s0, level0.FS, level0.NFS, 4.1667),
                                   ("Figure 2.1 - DFD Level 1", s1, level1.FS, level1.NFS, 8.3333)]:
    p = os.path.join(out, name)
    open(p + ".svg", "w").write(svg.render())
    open(p + ".drawio", "w").write(to_drawio(svg, name, fsl, fsb))
    subprocess.run(["node", "topng.js", p + ".svg", p + ".png", str(scale)], check=True)
    print(name, svg.w, svg.h)
# manuscript version of Level 1 without the in-image legend (the note goes under the figure in Word)
s1n = level1.draw(b, h, legend=False)
p = os.path.join(out, "Figure 2.1 - DFD Level 1 (no legend, for manuscript)")
open(p + ".svg", "w").write(s1n.render())
subprocess.run(["node", "topng.js", p + ".svg", p + ".png", "8.3333"], check=True)
print("no-legend", s1n.w, s1n.h)
