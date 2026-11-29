"""Builds v9 from v8: swaps the pending (tracked-insertion) flowchart images, Figures 3-9. Usage: python make_v9.py v8.docx v9.docx PNGDIR"""
import re, zipfile, sys, os
from PIL import Image
src, dst, png = sys.argv[1:4]
assert not os.path.exists(dst), 'never overwrite a version'
z = zipfile.ZipFile(src); d = z.read('word/document.xml').decode('utf8')
rels = {re.search(r'Id="([^"]+)"', t)[1]: re.search(r'Target="([^"]+)"', t)[1] for t in re.findall(r'<Relationship [^>]*>', z.read('word/_rels/document.xml.rels').decode())}
live = re.sub(r'<w:del .*?</w:del>', '', d, flags=re.S)
todo = {}; last = []
for p in re.findall(r'<w:p[ >].*?</w:p>', live, re.S):
    last += re.findall(r'r:embed="(rId\w+)"', p)
    m = re.match(r'\s*Figure\s*(\d+(?:\.\d+)?)\s', ''.join(re.findall(r'<w:t(?: [^>]*)?>([^<]*)', p)))
    if m:
        if last and float(m[1]) >= 3: todo[m[1]] = last[-1]
        last = []
assert len(todo) == 36, len(todo)
new = {}
for n, rid in todo.items():
    f = f'{png}/Figure {n}.png'; w, h = Image.open(f).size
    assert d.count(f'r:embed="{rid}"') == 1 and list(rels.values()).count(rels[rid]) == 1
    i = d.index(f'r:embed="{rid}"')
    assert d.rfind('<w:ins ', 0, i) > d.rfind('</w:ins>', 0, i), f'{n} not a tracked insertion'
    s = min(1, 5486400 / (w / 4 * 9525), 7936992 / (h / 4 * 9525)); cx, cy = int(w / 4 * 9525 * s), int(h / 4 * 9525 * s)
    a = d.rfind('<wp:inline', 0, i); b = d.index('</wp:inline>', i); seg = d[a:b]
    seg = re.sub(r'<wp:extent cx="\d+" cy="\d+"/>', f'<wp:extent cx="{cx}" cy="{cy}"/>', seg, count=1)
    seg = re.sub(r'<a:ext cx="\d+" cy="\d+"/>', f'<a:ext cx="{cx}" cy="{cy}"/>', seg)
    d = d[:a] + seg + d[b:]; new['word/' + rels[rid]] = open(f, 'rb').read()
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist():
    out.writestr(it, d.encode('utf8') if it.filename == 'word/document.xml' else new.get(it.filename, z.read(it.filename)))
out.close(); print('swapped', len(new), os.path.getsize(dst))
