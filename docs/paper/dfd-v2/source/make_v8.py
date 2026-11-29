"""Builds v8 from v6 (v7 + padded images): swaps the pending tracked Figure 2 / 2.1 images for the v2 DFDs and rewrites the tracked Note under Figure 2.1."""
import re, zipfile, os, sys
from PIL import Image
src, dst, L0, L1 = sys.argv[1:5]
z = zipfile.ZipFile(src); d = z.read('word/document.xml').decode('utf8')
E9 = 914400
def ext(png, maxw, maxh):
    w, h = Image.open(png).size; s = min(maxw / w, maxh / h); return int(w * s), int(h * s)
l0 = ext(L0, 9.3 * E9, 5.5 * E9); l1 = ext(L1, 6.3 * E9, 7.75 * E9)
def fix(doc, rid, cx, cy):
    i = doc.index(f'r:embed="{rid}"'); a = doc.rfind('<wp:inline', 0, i); b = doc.index('</wp:inline>', i)
    seg = doc[a:b]
    seg = re.sub(r'<wp:extent cx="\d+" cy="\d+"/>', f'<wp:extent cx="{cx}" cy="{cy}"/>', seg, count=1)
    seg = re.sub(r'<a:ext cx="\d+" cy="\d+"/>', f'<a:ext cx="{cx}" cy="{cy}"/>', seg)
    return doc[:a] + seg + doc[b:]
d = fix(d, 'rId84', *l0); d = fix(d, 'rId85', *l1)
note = ("Note. Gane and Sarson notation: rectangle = external entity; rounded rectangle = process; rectangle with a D-number compartment = data store. "
        "An entity or data store drawn more than once carries a duplicate mark (a diagonal corner line or an extra bar). Arrows show the direction of data. "
        "Each flow is drawn from the lowest role permitted to perform it, and higher roles inherit the flows of lower roles: the Super Administrator may perform all Librarian flows, and the Librarian may perform all Library Staff flows. "
        "Patron refers to any account holder acting as a borrower. "
        "A daily schedule (a temporal event, not an external entity) triggers reservation expiry in 3.0, automatic time-out in 5.0, and due-soon and overdue reminders in 6.0.")
m = re.search(r'(<w:t xml:space="preserve">)Note\. Gane and Sarson[^<]*(</w:t>)', d)
assert m and d.count('Note. Gane and Sarson') == 1
d = d[:m.start()] + m.group(1) + note + m.group(2) + d[m.end():]
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist():
    data = z.read(it.filename)
    if it.filename == 'word/document.xml': data = d.encode('utf8')
    elif it.filename == 'word/media/image53.png': data = open(L0, 'rb').read()
    elif it.filename == 'word/media/image54.png': data = open(L1, 'rb').read()
    out.writestr(it, data)
out.close(); print(os.path.getsize(dst), [round(x / E9, 2) for x in l0], [round(x / E9, 2) for x in l1])
