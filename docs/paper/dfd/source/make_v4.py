import re, zipfile, os, sys
from PIL import Image
src, dst, L0, L1 = sys.argv[1:5]
z=zipfile.ZipFile(src)
d=z.read('word/document.xml').decode('utf8')
E9=914400
def ext(png, maxw, maxh):
    w,h=Image.open(png).size; s=min(maxw/w, maxh/h); return int(w*s), int(h*s)
l0=ext(L0, 9*E9, 6*E9); l1=ext(L1, 6*E9, 8.15*E9)
def fix(doc, rid, cx, cy):
    i=doc.index(f'r:embed="{rid}"'); a=doc.rfind('<wp:inline',0,i); b=doc.index('</wp:inline>',i)
    seg=doc[a:b]
    seg=re.sub(r'<wp:extent cx="\d+" cy="\d+"/>',f'<wp:extent cx="{cx}" cy="{cy}"/>',seg,count=1)
    seg=re.sub(r'<a:ext cx="\d+" cy="\d+"/>',f'<a:ext cx="{cx}" cy="{cy}"/>',seg)
    return doc[:a]+seg+doc[b:]
d=fix(d,'rId84',*l0); d=fix(d,'rId85',*l1)
cap='Figure 2.1\xa0 Data Flow Diagram Level 1</w:t></w:r></w:ins></w:p>'
anchor=cap+'<w:p w14:paraId="7C2E710A"'
assert d.count(anchor)==1
mx=max(int(x) for x in re.findall(r'w:id="(\d+)"',d))
note=("Note. Gane and Sarson notation: rectangle = external entity; rounded rectangle = process; open-ended rectangle with a D number = data store. "
      "An entity or data store drawn more than once carries a duplicate mark (a diagonal corner line or an extra bar). Arrows show the direction of data. "
      "A daily schedule (a temporal event, not an external entity) also triggers reservation expiry in 3.0, the closing of forgotten time-ins in 5.0, and reminders in 7.0. "
      "Patron stands for any account holder acting as a borrower.")
T='2026-11-29T15:30:00Z'
np=(f'<w:p><w:pPr><w:spacing w:before="60" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="both"/><w:rPr><w:ins w:id="{mx+1}" w:author="Claude" w:date="{T}"/><w:i/><w:sz w:val="16"/></w:rPr></w:pPr>'
    f'<w:ins w:id="{mx+2}" w:author="Claude" w:date="{T}"><w:r><w:rPr><w:i/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr><w:t xml:space="preserve">{note}</w:t></w:r></w:ins></w:p>')
d=d.replace(anchor, cap+np+'<w:p w14:paraId="7C2E710A"')
out=zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED)
for it in z.infolist():
    data=z.read(it.filename)
    if it.filename=='word/document.xml': data=d.encode('utf8')
    elif it.filename=='word/media/image53.png': data=open(L0,'rb').read()
    elif it.filename=='word/media/image54.png': data=open(L1,'rb').read()
    out.writestr(it, data)
out.close(); print(os.path.getsize(dst), [x/E9 for x in l0], [x/E9 for x in l1])
