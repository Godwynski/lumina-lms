"""v15 -> v16: Prototype screenshots (Figures 12 to 12.25) under Description of Prototype. Every edit tracked.
Usage: python -I -X utf8 make_v16.py v15.docx v16.docx PAPER_DIR [pages.json]"""
import sys, re, copy, zipfile, os, json, importlib.util
from lxml import etree
from PIL import Image

src, dst, D = sys.argv[1:4]
PG = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
assert not os.path.exists(dst), dst
h = open(D + '/erd-v13/source/make_v13.py', encoding='utf8').read()  # edit helpers
exec('\n'.join(l for l in h.splitlines() if re.match(r'(W|RN|XS) = ', l)))
exec(h[h.index('_id = ['):h.index('BM = {}')])
_mk = mkrun


def mkrun(rpr, *parts):  # never copy an old formatting revision into new runs
    if rpr is not None:
        rpr = copy.deepcopy(rpr)
        for c in rpr.findall(W + 'rPrChange'): rpr.remove(c)
    return _mk(rpr, *parts)


def isolate_at(p, a, b):  # split pieces keep their rPrChange
    out, pos = [], 0
    for r in live(p):
        t = r.find(W + 't').text or ''
        lo, hi = max(a - pos, 0), min(b - pos, len(t)); pos += len(t)
        if lo >= hi: continue
        for k, x in enumerate((t[:lo], t[lo:hi], t[hi:])):
            if not x: continue
            n = _mk(r.find(W + 'rPr'), x); r.addprevious(n)
            if k == 1: out.append(n)
        r.getparent().remove(r)
    return out


_id[0] = 970000
sp = importlib.util.spec_from_file_location('prototype', D + '/prototype-v16/source/prototype.py'); PRO = importlib.util.module_from_spec(sp); sp.loader.exec_module(PRO)
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'; WP = '{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'
EMB = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'
z = zipfile.ZipFile(src); root = etree.fromstring(z.read('word/document.xml')); body = root.find(W + 'body')
rels = z.read('word/_rels/document.xml.rels').decode(); media = {}
ltx = lambda p: ''.join(t.text or '' for t in p.iter(W + 't'))
ALL = list(body.iter(W + 'p'))
style = lambda p: (p.find(W + 'pPr/' + W + 'pStyle').get(W + 'val') if p.find(W + 'pPr/' + W + 'pStyle') is not None else '')


def find(s, pre=False):
    m = [p for p in ALL if (ltx(p).startswith(s) if pre else s in ltx(p))]; assert len(m) == 1, (s, len(m)); return m[0]


def add_media(path, name):
    global rels
    rid = 'rId16' + re.sub(r'\W', '', name); media[f'word/media/{name}.png'] = open(path, 'rb').read(); assert f'"{rid}"' not in rels
    rels = rels.replace('</Relationships>', f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{name}.png"/></Relationships>')
    return rid


def ins_of(rs):
    i = tr('ins')
    for r in rs: i.append(r)
    return i


def del_par(p):
    delete([r for r in p.iter(W + 'r') if r.getparent().tag != W + 'del']); mark_par(p, 'del')


def para(like, text, rp=None, keep=False):
    global cur
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(like))); e = ppr(q)
    for c in e.findall(W + 'pPrChange'): e.remove(c)
    for c in e.findall(W + 'rPr'):
        for x in c.findall(W + 'ins') + c.findall(W + 'del') + c.findall(W + 'rPrChange'): c.remove(x)
    if keep and e.find(W + 'keepNext') is None: e.insert(1 if e.find(W + 'pStyle') is not None else 0, etree.Element(W + 'keepNext'))
    mark_par(q, 'ins'); q.append(ins_of([mkrun(rp if rp is not None else live(like)[0].find(W + 'rPr'), text)])); cur.addnext(q); cur = q; return q


IMG = '''<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:rPr><w:noProof/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="{id}" name="Figure {n}" descr="{alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Figure {n}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="6350"><a:solidFill><a:srgbClr val="A6A6A6"/></a:solidFill></a:ln></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'''
CX = int(5.4 * 914400)


def picture(path, name, n, title):
    global cur
    w, hh = Image.open(path).size; q = etree.Element(W + 'p'); e = ppr(q); etree.SubElement(e, W + 'keepNext')
    s = etree.SubElement(e, W + 'spacing'); s.set(W + 'before', '120'); s.set(W + 'after', '0'); etree.SubElement(e, W + 'jc').set(W + 'val', 'center')
    mark_par(q, 'ins'); r = etree.fromstring(IMG.format(cx=CX, cy=round(CX * hh / w), id=nid(), n=n, alt=title.replace('&', 'and'), rid=add_media(path, name)))
    q.append(ins_of([r])); cur.addnext(q); cur = q


# ---------- prototype screens under Description of Prototype
intro = find('The prototype is a web-based library management system designed', True); cur = intro
capP = [p for p in ALL if style(p) == 'FigureCaption' and ltxt(p).startswith('Figure 11')][0]; bodyrp = live(intro)[0].find(W + 'rPr')
para(intro, PRO.INTRO, bodyrp)
new_lof = []
for i, (key, title, text, wire) in enumerate(PRO.FIGS):
    n, title = PRO.num(i), 'Prototype: ' + title
    picture(f'{D}/prototype-v16/Figure {n}.png', 'proto-v16-' + n, n, title)
    q = para(capP, f'Figure {n}\xa0 {title}'); e = ppr(q)
    bk = etree.SubElement(q, W + 'bookmarkStart'); bk.set(W + 'id', nid()); bk.set(W + 'name', '_LumFig' + n.replace('.', '_'))
    etree.SubElement(q, W + 'bookmarkEnd').set(W + 'id', bk.get(W + 'id'))
    if e.find(W + 'keepNext') is None: e.insert(1, etree.Element(W + 'keepNext'))
    q = para(intro, f'{text} This screen carries out the wireframe in Figure {wire}.', bodyrp)
    e = ppr(q).find(W + 'spacing')  # single spacing, so two screens fit on a page
    for a, v in (('before', '60'), ('after', '60'), ('line', '240')): e.set(W + a, v)
    ppr(q).insert(0, etree.Element(W + 'keepLines'))
    new_lof.append((n, title))
assert len(new_lof) == 26

# ---------- list of figures: the old last entry holds the end of the field, so it becomes the last new entry and the others are inserted before it
last = [p for p in ALL if style(p) != 'FigureCaption' and ltxt(p).startswith('Figure 11\xa0') and p.find('.//' + W + 'tab') is not None]; assert len(last) == 1; last = last[0]
n_, title_ = new_lof[-1]
for txt in [re.sub(r'\d+$', '', ltxt(last))] + [f'Figure {n}\xa0 {t}' for n, t in new_lof[:-1]]:
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(last))); mark_par(q, 'ins')
    q.append(ins_of([mkrun(None, txt), mkrun(None, '\t'), mkrun(None, '0')])); last.addprevious(q)
old = [r for r in live(last) if r.find(W + 't') is not None][:-1]
swap(old, f'Figure {n_}\xa0 {title_}')
assert re.match(r'Figure 12.25\xa0 .*\d$', ltxt(last)), ltxt(last)

# ---------- page numbers
exec(open(D + '/v14/source/make_v14.py', encoding='utf8').read().split('# ---------- page numbers in the contents pages and lists (PAGEREF results)')[1].split('\n', 2)[2].split("for p in ALL:\n    m = re.match")[0])
for p in body.iter(W + 'p'):
    if style(p) == 'FigureCaption' or p.find('.//' + W + 'tab') is None: continue
    m = re.match(r'Figure ([\d.]+)  .*?(\d+)$', ltxt(p)); key = m and '_LumFig' + m[1].replace('.', '_')
    if not m or key not in PG: continue
    r = live(p)[-1]
    if r.find(W + 't').text != str(PG[key]):
        assert r.find(W + 't').text.isdigit(), ltxt(p)
        if r.getparent().tag == W + 'ins': r.find(W + 't').text = str(PG[key])
        else: swap([r], str(PG[key]))
        done += 1
print('page numbers', done)

ids = [e.get(W + 'id') for e in root.iter(W + 'ins', W + 'del') if int(e.get(W + 'id')) >= 970000]; assert len(ids) == len(set(ids))
bms = [e.get(W + 'name') for e in root.iter(W + 'bookmarkStart')]; assert len(bms) == len(set(bms))
new = {'word/document.xml': etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True), 'word/_rels/document.xml.rels': rels.encode()}
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist(): out.writestr(it, new.get(it.filename, z.read(it.filename)))
for f, d in media.items(): out.writestr(f, d)
out.close(); print('ok', len(ids))
