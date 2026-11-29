"""Accepts every tracked change (images kept at full resolution). Usage: python accept_all.py tracked.docx final.docx [lof.txt: 'caption<TAB>page' lines]"""
import sys, os, re, zipfile
from lxml import etree
src, dst = sys.argv[1:3]; assert not os.path.exists(dst)
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
z = zipfile.ZipFile(src); root = etree.fromstring(z.read('word/document.xml'))
for t in ('pPrChange', 'rPrChange', 'sectPrChange', 'tblPrChange', 'tcPrChange', 'trPrChange'):
    for e in list(root.iter(W + t)): e.getparent().remove(e)
marked = [p for p in root.iter(W + 'p') if p.find(f'{W}pPr/{W}rPr/{W}del') is not None]
for e in list(root.iter(W + 'rPr')):
    if e.getparent().tag == W + 'pPr':
        for t in ('ins', 'del'):
            for k in e.findall(W + t): e.remove(k)
for e in list(root.iter(W + 'del')): 
    assert e.getparent().tag != W + 'trPr'; e.getparent().remove(e)
for e in list(root.iter(W + 'ins')):
    for c in list(e): e.addprevious(c)
    e.getparent().remove(e)
for p in marked:   # a deleted paragraph mark joins its content to the next paragraph
    nx = p.getnext(); body = [c for c in p if c.tag != W + 'pPr']
    real = [c for c in body if c.tag == W + 'r' or c.findall('.//' + W + 'r')]
    assert p.find(f'{W}pPr/{W}sectPr') is None
    if nx is None or nx.tag != W + 'p':
        if not real and p.getprevious() is not None and p.getprevious().tag == W + 'p' and nx is not None: p.getparent().remove(p)
        continue
    at = 1 if nx.find(W + 'pPr') is not None else 0
    for c in reversed(body): nx.insert(at, c)
    p.getparent().remove(p)
for t in ('commentRangeStart',): assert not list(root.iter(W + t))
fin = lambda p: ''.join(t.text or '' for t in p.iter(W + 't'))
if len(sys.argv) > 3:   # page numbers for the List of Figures until Word refreshes the field
    pg = dict(l.rstrip('\n').split('\t') for l in open(sys.argv[3], encoding='utf8') if l.strip()); n = 0
    for p in root.iter(W + 'p'):
        f = fin(p); st = p.find(f'{W}pPr/{W}pStyle')
        if f in pg and st is not None and st.get(W + 'val') == 'BodyofResearch':
            t = [x for x in p.iter(W + 't')][-1]; r = etree.Element(W + 'r'); etree.SubElement(r, W + 'tab'); etree.SubElement(r, W + 't').text = pg[f]
            t.getparent().addnext(r); n += 1
    assert n == len(pg), (n, len(pg))
for e in root.iter(W + 'fldChar'): e.attrib.pop(W + 'dirty', None)
used = set(re.findall(r'"(rId\w+)"', etree.tostring(root).decode()))
rel = z.read('word/_rels/document.xml.rels').decode(); drop = set()
for t in re.findall(r'<Relationship [^>]*/>', rel):
    i = re.search(r' Id="([^"]+)"', t)[1]; tg = re.search(r'Target="([^"]+)"', t)[1]
    if '/image"' in t and i not in used: rel = rel.replace(t, ''); drop.add('word/' + tg)
keep = {'word/' + m for m in re.findall(r'Target="(media/[^"]+)"', rel)}
for n in z.namelist():
    if n.startswith('word/_rels/') and 'document.xml' not in n: keep |= {'word/' + m for m in re.findall(r'Target="(media/[^"]+)"', z.read(n).decode())}
drop -= keep
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist():
    if it.filename in drop: continue
    d = z.read(it.filename)
    if it.filename == 'word/document.xml': d = etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)
    if it.filename == 'word/_rels/document.xml.rels': d = rel.encode()
    out.writestr(it, d)
out.close(); print('accepted; dropped', len(drop), 'unused images')
