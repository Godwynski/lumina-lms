"""v14 -> v15: storyboard (Figure 2 to 2.25) under Requirements Documentation, old Figures 2-10 renumbered 3-11. Every edit tracked.
Usage: python -I -X utf8 make_v15.py v14.docx v15.docx PAPER_DIR [pages.json]"""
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


_id[0] = 960000
sp = importlib.util.spec_from_file_location('storyboard', D + '/wireframes-v15/source/storyboard.py'); SBD = importlib.util.module_from_spec(sp); sp.loader.exec_module(SBD)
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
    rid = 'rId15' + re.sub(r'\W', '', name); media[f'word/media/{name}.png'] = open(path, 'rb').read(); assert f'"{rid}"' not in rels
    rels = rels.replace('</Relationships>', f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{name}.png"/></Relationships>')
    return rid


def ins_of(rs):
    i = tr('ins')
    for r in rs: i.append(r)
    return i


def del_par(p):
    delete([r for r in p.iter(W + 'r') if r.getparent().tag != W + 'del']); mark_par(p, 'del')


up = lambda n: str(int(n.split('.')[0]) + 1) + n[len(n.split('.')[0]):]


def renum(p, pos):
    n = re.match(r'[\d.]+', ltxt(p)[pos:])[0]
    before = ltxt(p); split_runs(p); swap(isolate_at(p, pos, pos + len(n.split('.')[0])), up(n).split('.')[0])
    assert ltxt(p) == before[:pos] + up(n) + before[pos + len(n):], (before, ltxt(p)); return up(n)


# ---------- renumber captions, list entries, references, bookmarks
caps_ = [p for p in ALL if style(p) == 'FigureCaption' and re.match(r'Figure \d', ltxt(p))]
lof = [p for p in ALL if style(p) != 'FigureCaption' and re.match(r'Figure [\d.]+  ', ltxt(p)) and p.find('.//' + W + 'tab') is not None]
assert len(caps_) == len(lof) == 43, (len(caps_), len(lof))
for bm in root.iter(W + 'bookmarkStart'):
    m = re.match(r'_LumFig(\d+)(_\d+)?$', bm.get(W + 'name'))
    if m and int(m[1]) >= 2: bm.set(W + 'name', f'_LumFig{int(m[1]) + 1}{m[2] or ""}')
capnum = {}
for group in (caps_, lof):
    for p in group:
        if ltxt(p).startswith('Figure 1 '): continue
        n = renum(p, 7)
        if group is caps_: capnum[n] = p
sub(find('Figures 2 to 3.1'), 'Figures 2 to 3.1', 'Figures 3 to 4.1'); sub(find('Figures 4 to 10'), 'Figures 4 to 10', 'Figures 5 to 11')
assert len(capnum) == 42 and [p for p in ALL if re.search(r'Figures? \d', ltxt(p)) and p not in caps_ and p not in lof and not re.search('Figures 3 to 4.1|Figures 5 to 11', ltxt(p))] == []

# ---------- images that show figure numbers
blips = {}
for n, p in capnum.items():
    q = p.getprevious()
    if not list(q.iter(A + 'blip')): q = q.getprevious()
    b = [x for x in q.iter(A + 'blip') if not any(a.tag == W + 'del' for a in x.iterancestors())]; assert len(b) == 1, n; blips[n] = b[0]
for n in ('3', '3.1', '3.3'):  # still pending insertions from v13: point them at the new image
    blips[n].set(EMB, add_media(f'{D}/erd-v15/Figure {n}.png', 'erd-v15-' + n))
n_img = 0
for n, b in blips.items():
    if int(n.split('.')[0]) < 5: continue
    run = [a for a in b.iterancestors(W + 'r')][0]; assert run.getparent().tag == W + 'p', n
    new = copy.deepcopy(run); delete([run]); path = f'{D}/flowcharts-v15/Figure {n}.png'
    new.find('.//' + A + 'blip').set(EMB, add_media(path, 'flow-v15-' + n)); w, hh = Image.open(path).size
    for e in (new.find('.//' + WP + 'extent'), new.find('.//' + A + 'ext')): e.set('cx', str(round(int(e.get('cy')) * w / hh)))
    new.find('.//' + WP + 'docPr').set('id', nid()); new.find('.//' + WP + 'docPr').set('name', 'Figure ' + n); run.getparent().addnext(ins_of([new])); n_img += 1
assert n_img == 36

# ---------- storyboard after REQ100
req100 = find('REQ100.', True); sec = find('4.2. Non-Functional', True); subh = find('4.2.6. Portability', True); intro = find('This specific part defines the software features', True)
capP = caps_[1]; bodyrp = live(intro)[0].find(W + 'rPr'); cur = req100


def para(like, text, rp=None, keep=False):
    global cur
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(like))); e = ppr(q)
    for c in e.findall(W + 'pPrChange'): e.remove(c)
    for c in e.findall(W + 'rPr'):
        for x in c.findall(W + 'ins') + c.findall(W + 'del') + c.findall(W + 'rPrChange'): c.remove(x)
    if keep and e.find(W + 'keepNext') is None: e.insert(1 if e.find(W + 'pStyle') is not None else 0, etree.Element(W + 'keepNext'))
    mark_par(q, 'ins'); q.append(ins_of([mkrun(rp if rp is not None else live(like)[0].find(W + 'rPr'), text)])); cur.addnext(q); cur = q; return q


IMG = '''<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:rPr><w:noProof/></w:rPr><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="{id}" name="Figure {n}" descr="{alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Figure {n}"/><pic:cNvPicPr><a:picLocks noChangeAspect="1"/></pic:cNvPicPr></pic:nvPicPr><pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'''
CX = int(5.4 * 914400)


def picture(path, name, n, title):
    global cur
    w, hh = Image.open(path).size; q = etree.Element(W + 'p'); e = ppr(q); etree.SubElement(e, W + 'keepNext')
    s = etree.SubElement(e, W + 'spacing'); s.set(W + 'before', '120'); s.set(W + 'after', '0'); etree.SubElement(e, W + 'jc').set(W + 'val', 'center')
    mark_par(q, 'ins'); r = etree.fromstring(IMG.format(cx=CX, cy=round(CX * hh / w), id=nid(), n=n, alt=title.replace('&', 'and'), rid=add_media(path, name)))
    q.append(ins_of([r])); cur.addnext(q); cur = q


wsub_tail = ' Section 4.3 presents the storyboard, which shows how the software would look if the same were already designed and coded.'
split_runs(intro); insert_after(live(intro)[-1], mkrun(bodyrp, wsub_tail))
para(sec, '4.3. Storyboard', keep=True)
para(intro, 'The storyboard presents gray wireframes of the screens that carry out the functional requirements in Section 4.1. The screens are arranged into four flows and follow the order of use. The black numbers in each wireframe match the numbers in the text below it, and each text lists the requirements covered and the screen that comes next. A screen used by several roles is shown once, and the differences between roles are stated in its text. Names, numbers, and dates in the wireframes are samples only.', bodyrp)
new_lof, k = [], 0
for head, lead, screens in SBD.FLOWS:
    para(subh, head, keep=True); para(intro, lead, bodyrp, keep=True)
    for title, _, text, rq, nxt in screens:
        n = SBD.num(k); k += 1
        picture(f'{D}/wireframes-v15/Figure {n}.png', 'wire-v15-' + n, n, title)
        q = para(capP, f'Figure {n}  {title}')
        e = ppr(q)
        bk = etree.SubElement(q, W + 'bookmarkStart'); bk.set(W + 'id', nid()); bk.set(W + 'name', '_LumFig' + n.replace('.', '_'))
        etree.SubElement(q, W + 'bookmarkEnd').set(W + 'id', bk.get(W + 'id'))
        kn = etree.Element(W + 'keepNext'); e.insert(1, kn)
        q = para(intro, f'{text} Requirements covered: {SBD.reqtext(rq)}.' + (f' Next screen: {nxt}.' if nxt else ''), bodyrp)
        e = ppr(q).find(W + 'spacing')  # single spacing, so two screens fit on a page
        for a, v in (('before', '60'), ('after', '60'), ('line', '240')): e.set(W + a, v)
        etree_k = etree.Element(W + 'keepLines'); ppr(q).insert(0, etree_k)
        new_lof.append((n, title))
assert k == 26

# ---------- list of figures entries
at = lof[0]; assert ltxt(at).startswith('Figure 1 ')
for n, t in new_lof:
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(lof[1]))); mark_par(q, 'ins')
    q.append(ins_of([mkrun(None, f'Figure {n}  {t}'), mkrun(None, '\t'), mkrun(None, '0')])); at.addnext(q); at = q

# ---------- empty Wireframe page
w = [p for p in ALL if ltx(p).strip() == 'Wireframe']; assert len(w) == 1
K = list(body); i = K.index(w[0]); brk, b1, b2, res = K[i - 1], K[i + 1], K[i + 2], K[i + 3]
assert brk.find('.//' + W + 'br') is not None and not ltx(brk) + ltx(b1) + ltx(b2) and ltx(res) == 'RESULTS AND DISCUSSION'
for p in (brk, w[0], b1, b2): del_par(p)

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

ids = [e.get(W + 'id') for e in root.iter(W + 'ins', W + 'del') if int(e.get(W + 'id')) >= 960000]; assert len(ids) == len(set(ids))
bms = [e.get(W + 'name') for e in root.iter(W + 'bookmarkStart')]; assert len(bms) == len(set(bms))
new = {'word/document.xml': etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True), 'word/_rels/document.xml.rels': rels.encode()}
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist(): out.writestr(it, new.get(it.filename, z.read(it.filename)))
for f, d in media.items(): out.writestr(f, d)
out.close(); print('ok', len(ids))
