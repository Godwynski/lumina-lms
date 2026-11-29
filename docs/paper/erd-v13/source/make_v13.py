"""FINAL -> v13, every document.xml edit tracked (author Claude).
Usage: python -I -X utf8 make_v13.py FINAL.docx v13.docx erd_dir [pages.json]"""
import sys, re, json, copy, zipfile, difflib, os
from lxml import etree

src, dst, erd = sys.argv[1:4]
assert not os.path.exists(dst), dst
PG = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
RN = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
XS = '{http://www.w3.org/XML/1998/namespace}space'
z = zipfile.ZipFile(src)
root = etree.fromstring(z.read('word/document.xml'))
P = list(root.find(W + 'body').iter(W + 'p'))
_id = [900000]


def nid():
    _id[0] += 1
    return str(_id[0])


def tr(tag):
    e = etree.Element(W + tag)
    e.set(W + 'id', nid()); e.set(W + 'author', 'Claude'); e.set(W + 'date', '2026-11-29T19:00:00Z')
    return e


def txt(p):
    return ''.join(t.text or '' for t in p.iter(W + 't'))


def ck(i, starts):
    assert txt(P[i]).strip().startswith(starts), (i, txt(P[i])[:80])
    return P[i]


def mkrun(rpr, *parts):
    r = etree.Element(W + 'r')
    if rpr is not None: r.append(copy.deepcopy(rpr))
    for x in parts:
        if x == '\t': etree.SubElement(r, W + 'tab')
        elif x == '\f': etree.SubElement(r, W + 'br').set(W + 'type', 'page')
        else:
            t = etree.SubElement(r, W + 't'); t.text = x; t.set(XS, 'preserve')
    return r


def split_runs(p):  # one child per run; renders the same
    for r in list(p.iter(W + 'r')):
        rpr = r.find(W + 'rPr')
        kids = [c for c in r if c.tag != W + 'rPr']
        if len(kids) < 2: continue
        for c in kids:
            n = etree.Element(W + 'r')
            if rpr is not None: n.append(copy.deepcopy(rpr))
            n.append(c); r.addprevious(n)
        r.getparent().remove(r)


def live(p):
    return [r for r in p.iter(W + 'r') if r.find(W + 't') is not None and r.getparent().tag != W + 'del']


def ltxt(p):
    return ''.join(r.find(W + 't').text or '' for r in live(p))


def isolate_at(p, a, b):
    out, pos = [], 0
    for r in live(p):
        t = r.find(W + 't').text or ''
        lo, hi = max(a - pos, 0), min(b - pos, len(t)); pos += len(t)
        if lo >= hi: continue
        for k, x in enumerate((t[:lo], t[lo:hi], t[hi:])):
            if not x: continue
            n = mkrun(r.find(W + 'rPr'), x); r.addprevious(n)
            if k == 1: out.append(n)
        r.getparent().remove(r)
    return out


def isolate(p, s, nth=0):
    split_runs(p); full = ltxt(p); a = -1
    for _ in range(nth + 1):
        a = full.find(s, a + 1); assert a >= 0, (s, full[:120])
    return isolate_at(p, a, a + len(s))


def delete(runs):
    for r in runs:
        if r.getparent().tag == W + 'ins': r.getparent().remove(r); continue
        for t in r.findall(W + 't'): t.tag = W + 'delText'
        d = tr('del'); r.addprevious(d); d.append(r)


def insert_after(e, run):
    if e.getparent().tag in (W + 'del', W + 'ins'): e = e.getparent()
    i = tr('ins'); e.addnext(i); i.append(run)


def swap(rs, new):
    rpr = rs[0].find(W + 'rPr'); delete(rs)
    if new: insert_after(rs[-1], mkrun(rpr, new))


def sub(p, old, new, nth=0):
    swap(isolate(p, old, nth), new)


def wsub(p, old, new):  # word-level replacement, right to left so offsets stay valid
    split_runs(p); base = ltxt(p).find(old); assert base >= 0, old
    a, b = re.findall(r'\S+|\s+', old), re.findall(r'\S+|\s+', new)
    for tag, i, j, k, l in reversed(difflib.SequenceMatcher(None, a, b, False).get_opcodes()):
        if tag == 'equal': continue
        s = base + len(''.join(a[:i])); seg = ''.join(a[i:j]); assert seg
        swap(isolate_at(p, s, s + len(seg)), ''.join(b[k:l]))


def ppr(p):
    e = p.find(W + 'pPr')
    if e is None: e = etree.Element(W + 'pPr'); p.insert(0, e)
    return e


def restyle(p, style):  # tracked paragraph formatting change; direct formatting dropped
    e = ppr(p); old = etree.Element(W + 'pPr')
    for c in list(e):
        if c.tag in (W + 'rPr', W + 'sectPr'): continue
        old.append(c)  # moves it
    s = etree.Element(W + 'pStyle'); s.set(W + 'val', style); e.insert(0, s)
    ch = tr('pPrChange'); ch.append(old); e.append(ch)


def add_ppr(p, **kw):
    e = ppr(p); old = etree.Element(W + 'pPr')
    for c in e:
        if c.tag not in (W + 'rPr', W + 'sectPr'): old.append(copy.deepcopy(c))
    at = 1 if e.find(W + 'pStyle') is not None else 0
    for k in ('spacing', 'ind', 'jc'):
        n = etree.Element(W + k)
        for a, v in kw[k].items(): n.set(W + a, v)
        e.insert(at, n); at += 1
    ch = tr('pPrChange'); ch.append(old); e.append(ch)


RORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps']


def rfmt(r, tag):
    e = r.find(W + 'rPr')
    if e is None: e = etree.Element(W + 'rPr'); r.insert(0, e)
    old = copy.deepcopy(e)
    at = sum(1 for c in e if c.tag.replace(W, '') in RORDER[:RORDER.index(tag)])
    e.insert(at, etree.Element(W + tag))
    if r.getparent().tag != W + 'ins':
        ch = tr('rPrChange'); o = etree.SubElement(ch, W + 'rPr')
        for c in list(old): o.append(c)
        e.append(ch)


def italic(p, s):
    for r in isolate(p, s): rfmt(r, 'i')


def caps(p):
    split_runs(p)
    for r in live(p): rfmt(r, 'caps')


def mark_par(p, kind):
    e = ppr(p); rp = e.find(W + 'rPr')
    if rp is None:
        rp = etree.Element(W + 'rPr')
        nx = [c for c in e if c.tag in (W + 'sectPr', W + 'pPrChange')]
        if nx: nx[0].addprevious(rp)
        else: e.append(rp)
    rp.insert(0, tr(kind))


def del_par(p):
    delete(list(p.iter(W + 'r'))); mark_par(p, 'del')


BM = {}


def bookmark(key, p, at=None):
    BM[key] = '_Lum' + key
    s = etree.Element(W + 'bookmarkStart'); s.set(W + 'id', nid()); s.set(W + 'name', BM[key])
    e = etree.Element(W + 'bookmarkEnd'); e.set(W + 'id', s.get(W + 'id'))
    if at is None: p.append(s); p.append(e)
    else: p.insert(at, s); p.insert(at + 1, e)


def fld(rpr, instr, res):
    out = []
    for kind in ('begin', 'instr', 'separate', 'res', 'end'):
        r = etree.Element(W + 'r')
        if rpr is not None: r.append(copy.deepcopy(rpr))
        if kind == 'instr':
            t = etree.SubElement(r, W + 'instrText'); t.text = instr; t.set(XS, 'preserve')
        elif kind == 'res': etree.SubElement(r, W + 't').text = res
        else: etree.SubElement(r, W + 'fldChar').set(W + 'fldCharType', kind)
        out.append(r)
    return out


def pageref(rpr, key):
    return fld(rpr, f' PAGEREF {BM[key]} \\h ', str(PG.get(BM[key], '0')))


def ins_of(runs):
    i = tr('ins')
    for r in runs: i.append(r)
    return i


# ---------- Letter is 50 pt shorter than A4: drop blank lines so the title page and endorsement form stay on one page each
for i in (1, 2, 15, 16, 17, 33, 42, 49, 53, 57):
    assert not txt(P[i]).strip() and not list(P[i].iter(W + 'br')), i
    del_par(P[i])

# ---------- names, labels, typos
N = {'Dadea, Jerico B.': 'Jerico B. Dadea', 'Floriano, Kayle Andrew P.': 'Kayle Andrew P. Floriano',
     'Neri, Godwyn O.': 'Godwyn O. Neri', 'Neri, Godwyn O': 'Godwyn O. Neri', 'Resurreccion, Rhed R.': 'Rhed R. Resurreccion',
     'Tolentino, Kenneth James B.': 'Kenneth James B. Tolentino', 'Tolentino, Kenneth James B': 'Kenneth James B. Tolentino'}
for i in (11, 12, 13, 14, 27, 28, 29, 30, 31, 96, 97, 98, 99, 100):
    n = 0; split_runs(P[i])
    for o in sorted(N, key=len, reverse=True):
        if o in ltxt(P[i]): sub(P[i], o, N[o]); n += 1
    assert n, i
for i, o in ((1489, 'Dadea, Jerico B.'), (1569, 'Floriano, Kayle Andrew P.'), (1718, 'Resurreccion, Rhed R.'), (1795, 'Tolentino, Kenneth James B.')):
    sub(P[i], o, N[o].upper())
sub(P[1648], 'Godwyn Neri', 'GODWYN O. NERI')
sub(ck(21, 'ENDORSEMENT'), 'PROPOSAL', 'ORAL')
sub(P[24], 'TITLE OF RESEARCH: ', '', 1)
sub(P[94], 'TITLE OF RESEARCH: ', '')
sub(P[88], 'renaund l.', 'Renaund L.')
sub(P[1650], 'gmai.com', 'gmail.com')
for i in (2018, 2042): sub(P[i], 'RESSURRECION', 'RESURRECCION')
sub(P[2043], 'JAMES B', 'JAMES B.')
sub(P[1023], 'manual recording', 'manual recording.')
sub(P[1039], 'Queueing', 'Offline Queueing')
sub(P[583], 'Fazla', 'Fazal Fazla')
rs = isolate(ck(1874, 'TRANSCRIPT'), 'TRANSCRIPT')
rs[0].addprevious(ins_of([mkrun(rs[0].find(W + 'rPr'), 'APPENDIX G. ')]))

# ---------- headings
for i, s in ((86, 'Acknowledgements'), (93, 'Abstract'), (111, 'Table of Contents'), (206, 'List of Figures'), (252, 'Introduction'), (1028, 'Conclusion'), (1042, 'References')):
    caps(ck(i, s))
sub(ck(369, 'Objective'), 'Objective', 'Objectives')
for i, s in ((369, 'Objective'), (468, 'Scope and Lim'), (577, 'Review of Related'), (642, 'Technical Back'), (729, 'Requirements A'), (758, 'Requirements D'), (916, 'Design of'), (1032, 'Recommendation')):
    if i != 369: ck(i, s)
    restyle(P[i], 'Heading2')
for i, s in ((622, 'Beyond'), (1023, 'The implementation'), (1029, 'The development'), (1030, 'Through')):
    restyle(ck(i, s), 'BodyofResearch')
del_par(ck(576, 'Review of related'))
hl = [r for r in P[577].iter(W + 'r') if r.find(f'{W}rPr/{W}highlight') is not None]; assert len(hl) == 1; delete(hl)
assert not txt(P[1031]).strip(); del_par(P[1031])

# ---------- references
idx = {txt(P[i]).split(',')[0]: i for i in range(1043, 1064) if txt(P[i]).strip()}
AA = 'Ascendens Asia Singapore – Bestlink College of the Philippines Journal of Multidisciplinary Research, 7'
IJ = 'International Journal of Advanced Trends in Computer Science and Engineering, 13'
T = [('Abdullah', 'libraries: a web-based', 'libraries: A web-based', 'IASL Annual Conference Proceedings'),
     ('Aliyu', None, None, 'International Journal of Innovative Science and Research Technology, 9'),
     ('Din', 'Integration of Web-Based and Mobile Application with QR Code implementation', 'Integration of web-based and mobile application with QR code implementation', 'Journal of Physics: Conference Series'),
     ('Distanont', 'Library Trends and', 'Library trends and', 'European Conference on Innovation and Entrepreneurship'),
     ('Facunla', 'a Web application', 'a web application', IJ),
     ('Gargoles', None, None, AA),
     ('Gito', 'Library Management System. Global', 'library management system. Global', 'Global Scientific Journal, 11'),
     ('Kasahara', 'Our Design and Implementation of Multi-Factor Authentication Deployment for', 'Our design and implementation of multi-factor authentication deployment for', 'Proceedings of the 2022 ACM SIGUCCS Annual Conference'),
     ('Koya', None, None, 'International Journal of Research and Innovation in Applied Science, 10'),
     ('Kurnia', None, None, 'Journal of Hypermedia & Technology-Enhanced Learning, 3'),
     ('Lampaza', None, None, 'International Journal of Computer Science and Mobile Computing, 14'),
     ('Mendiola', None, None, AA),
     ('Mulya', 'Web-Based Library Information System Application with QR Code support (Case Study at', 'Web-based library information system application with QR code support (case study at', 'Jukoti-Journal of Computer and Technology, 1'),
     ('Paul', None, None, 'Journal of Emerging Technologies and Innovative Research (JETIR), 11'),
     ('Pebrian', 'Implementation of a Web-Based E-Library System for Optimizing Library Services: A Case Study of', 'Implementation of a web-based e-library system for optimizing library services: A case study of', 'Jurnal Ilmiah Multidisiplin Indonesia (JIM-ID), 4'),
     ('Rajee', 'Online Library Management System', 'Online library management system', 'Library Hi Tech News'),
     ('Seno-Sanoria', None, None, 'Journal of Interdisciplinary Perspectives, 3'),
     ('Villoga', None, None, 'Technologique: A Global Journal on Technological Developments and Scientific Innovations, 6'),
     ('Wayal', None, None, 'International Journal of Research and Scientific Innovation, 12')]
assert len(T) == len(idx), (len(T), sorted(idx))
for k, o, n, it in T:
    p = P[idx[k]]
    if o: wsub(p, o, n)
    if k == 'Facunla': sub(p, 'International Journal, 13', IJ)
    italic(p, it)
    h = p.find(W + 'hyperlink')
    if h is not None and 'doi.org' not in txt(h) and 'Retrieved from' not in txt(p):
        h.addprevious(ins_of([mkrun(None, 'Retrieved from ')]))
    add_ppr(p, spacing={'before': '0', 'after': '0', 'line': '480', 'lineRule': 'auto'}, ind={'left': '720', 'hanging': '720'}, jc={'val': 'left'})
for i in (1051, 1060): assert not txt(P[i]); del_par(P[i])

# ---------- ERD images (Figures 2, 2.1, 2.3)
rel = z.read('word/_rels/document.xml.rels').decode(); extra = {}
for i, f in ((925, '2'), (927, '2.1'), (931, '2.3')):
    r = P[i].find(W + 'r'); n = copy.deepcopy(r)
    slug = f.replace('.', ''); rid = 'rIdErd' + slug; nm = f'media/erd-v13-{slug}.png'
    extra['word/' + nm] = open(os.path.join(erd, f'Figure {f}.png'), 'rb').read()
    rel = rel.replace('</Relationships>', f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="{nm}"/></Relationships>')
    for e in n.iter():
        if e.tag.endswith('}blip'): e.set(RN + 'embed', rid)
        if e.tag.endswith('}docPr'): e.set('id', nid()); e.set('name', 'Figure ' + f)
    delete([r]); insert_after(r, n)


# ---------- sections
def sect(p, fn):
    s = p.find(f'{W}pPr/{W}sectPr'); old = etree.Element(W + 'sectPr')
    for c in s:
        if c.tag != W + 'footerReference': old.append(copy.deepcopy(c))
    fn(s); ch = tr('sectPrChange'); ch.append(old); s.append(ch)


def letter(s):
    e = s.find(W + 'pgSz'); e.set(W + 'w', '12240'); e.set(W + 'h', '15840'); e.set(W + 'code', '1')


def start1(s):
    n = etree.Element(W + 'pgNumType'); n.set(W + 'start', '1'); s.find(W + 'pgMar').addnext(n)


sect(P[251], letter); sect(P[932], start1); sect(P[1068], lambda s: s.remove(s.find(W + 'titlePg')))
ft1 = etree.fromstring(z.read('word/footer1.xml'))
cell = ft1.findall(f'.//{W}tr')[0].findall(W + 'tc')[1].find(W + 'p')
rp = etree.Element(W + 'rPr'); etree.SubElement(rp, W + 'b').set(W + 'val', '0'); etree.SubElement(rp, W + 'sz').set(W + 'val', '20')
cell.append(ins_of(fld(rp, ' PAGE   \\* MERGEFORMAT ', '1')))
ft3 = etree.fromstring(z.read('word/footer3.xml'))  # 9 in table on a 6 in text area pushed the number off the page
for g in ft3.iter(W + 'gridCol'): g.set(W + 'w', '4315')
for c in list(ft3.iter(W + 'tcW')):
    tp = c.getparent(); old = copy.deepcopy(tp); c.set(W + 'w', '4315'); ch = tr('tcPrChange'); ch.append(old); tp.append(ch)

# ---------- bookmarks
for k, i in dict(Title=0, Endorse=21, Approval=63, Ack=86, Abstract=93, TOC=111, LOF=206, Intro=252, PC=253, PD=270, Obj=369, Scope=468, RRL=577, Meth=625, TB=642, RA=729, RD=758, Design=916, Dev=919,
                 Res=1015, Test=1016, Proto=1019, IPlan=1022, IRes=1024, Concl=1028, Refs=1042, App=1068, AppA=1070, AppB=1077, AppC=1079, AppD=1081, AppE=1264, AppF=1487, AppG=1874).items():
    tail = i in (1070, 1077, 1079, 1081, 1264)  # these end with a page break, so mark the start
    bookmark(k, P[i], 1 if tail else None)
    if tail: assert P[i][0].tag == W + 'pPr'
tbls = [i for i, p in enumerate(P) if re.match(r'Table \d+[\s\xa0]{2}', ltxt(p)) and len(ltxt(p)) < 90]
assert len(tbls) == 13, tbls
for i in tbls: bookmark('Tbl' + re.match(r'Table (\d+)', ltxt(P[i]))[1], P[i])
figs = [p for p in P if p.find(f'{W}pPr/{W}pStyle') is not None and p.find(f'{W}pPr/{W}pStyle').get(W + 'val') == 'FigureCaption' and txt(p).startswith('Figure')]
figkey = lambda t: 'Fig' + re.match(r'Figure ([\d.]+)', t)[1].replace('.', '_')
for p in figs: bookmark(figkey(txt(p)), p)

# ---------- List of Tables (new page)
def newpar(after, pp, runs):
    p = etree.Element(W + 'p'); p.append(copy.deepcopy(pp)); mark_par(p, 'ins'); p.append(ins_of(runs)); after.addnext(p)
    return p


cr = etree.Element(W + 'rPr'); etree.SubElement(cr, W + 'caps')
lotpp = copy.deepcopy(P[208].find(W + 'pPr')); lotpp.find(f'{W}tabs/{W}tab').set(W + 'pos', '8630')
last = newpar(P[249], P[206].find(W + 'pPr'), [mkrun(None, '\f'), mkrun(cr, 'List of Tables')]); bookmark('LOT', last)
for i in tbls:
    t = ltxt(P[i])
    last = newpar(last, lotpp, [mkrun(None, t), mkrun(None, '\t')] + pageref(None, 'Tbl' + re.match(r'Table (\d+)', t)[1]))

# ---------- Table of Contents
rows = P[112].getparent().getparent().getparent().findall(W + 'tr')
CELL = lambda r, j: r.findall(W + 'tc')[j].findall(W + 'p')
NB = etree.Element(W + 'rPr'); etree.SubElement(NB, W + 'b').set(W + 'val', '0')


def setpage(p, key, bold=False):
    delete(live(p)); p.append(ins_of(pageref(None if bold else NB, key)))


ROW = [None, 'Title', 'Endorse', 'Approval', 'Ack', 'Abstract', 'TOC', 'LOF', 'LOT', None, 'Intro', 'PC', 'PD', 'Obj', None, 'Meth', 'TB', 'RA', 'RD', 'Design', 'Dev', 'Res', 'Test', 'Proto', 'IPlan', 'IRes', 'Concl', 'Refs', 'App',
       'AppA', 'AppB', 'AppC', 'AppD', 'AppE', 'AppF', None]
assert len(ROW) == len(rows), len(rows)
tmpl = copy.deepcopy(rows[34])
sub(CELL(rows[3], 0)[0], 'Abstract', 'Approval Sheet')
sub(CELL(rows[4], 0)[0], 'Approval Sheet', 'Acknowledgements')
sub(CELL(rows[5], 0)[0], 'Acknowledgments', 'Abstract')
for r, key in zip(rows, ROW):
    if key: setpage(CELL(r, -1)[0], key, key in ('Intro', 'Meth', 'Res', 'Concl', 'Refs', 'App'))
c = CELL(rows[14], -1); assert len(CELL(rows[14], 1)) == 2  # Scope and RRL share one row
setpage(c[0], 'Scope')
if len(c) == 1:
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(c[0].find(W + 'pPr'))); mark_par(c[0], 'ins'); c[0].addnext(q)
else: q = c[1]
setpage(q, 'RRL')


def mark_row(r, kind):
    tp = r.find(W + 'trPr')
    if tp is None:
        tp = etree.Element(W + 'trPr'); ex = r.find(W + 'tblPrEx')
        if ex is not None: ex.addnext(tp)
        else: r.insert(0, tp)
    tp.append(tr(kind))


mark_row(rows[9], 'del')  # no List of Notations page exists
for p in list(rows[9].iter(W + 'p')): delete(live(p)); mark_par(p, 'del')
for e in tmpl.iter():
    for a in [a for a in e.attrib if 'paraId' in a or 'textId' in a]: del e.attrib[a]
pars = [tc.find(W + 'p') for tc in tmpl.findall(W + 'tc')]
r0 = live(pars[1]); rp0 = copy.deepcopy(r0[0].find(W + 'rPr'))
for r in r0: r.getparent().remove(r)
pars[1].append(ins_of([mkrun(rp0, 'Transcript of Interview')])); pars[2].append(ins_of(pageref(NB, 'AppG')))
for p in pars: mark_par(p, 'ins')
mark_row(tmpl, 'ins'); rows[34].addnext(tmpl)

# ---------- List of Figures page numbers (result of Word's TOC field)
lof = P[207:250]; assert len(lof) == len(figs), (len(lof), len(figs))
for p in lof:
    split_runs(p); k = BM[figkey(txt(p))]; n = live(p)[-1]; o = n.find(W + 't').text; assert o.isdigit(), o
    if str(PG.get(k, o)) != o: swap([n], str(PG[k]))

names = [e.get(W + 'name') for e in root.iter(W + 'bookmarkStart')]; assert len(names) == len(set(names))
ser = lambda e: etree.tostring(e, xml_declaration=True, encoding='UTF-8', standalone=True)
new = {'word/document.xml': ser(root), 'word/footer1.xml': ser(ft1), 'word/footer3.xml': ser(ft3), 'word/_rels/document.xml.rels': rel.encode()}
# updateFields makes Word refresh PAGEREFs before it has paginated, which turns every TOC number into 1
new['word/settings.xml'] = z.read('word/settings.xml').replace(b'<w:updateFields w:val="true"/>', b'')
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist(): out.writestr(it, new.get(it.filename, z.read(it.filename)))
for k, v in extra.items(): out.writestr(k, v)
out.close()
print('ok', len(list(root.iter(W + 'ins'))), 'ins', len(list(root.iter(W + 'del'))), 'del')
