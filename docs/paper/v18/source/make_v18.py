"""v14 -> v18 (v17 by role, plus the Storyboard heading and the two sentences that point to the figures): separate Wireframe and Prototype sections on the original Wireframe page, and Analytics export/print removed. Every edit tracked.
v15 and v16 (storyboard under 4.3, renumbered figures) are not used, so Figures 2 to 10 keep their numbers.
Usage: python -I -X utf8 make_v17.py v14.docx out.docx PAPER_DIR both|wireframe|prototype[-role] [pages.json]   (-role groups the prototype by user role)"""
import sys, re, copy, zipfile, os, json, importlib.util
from lxml import etree
from PIL import Image

src, dst, D, MODE = sys.argv[1:5]; ROLE = MODE.endswith('-role'); MODE = MODE.split('-')[0]; assert MODE in ('both', 'wireframe', 'prototype')
PG = json.load(open(sys.argv[5])) if len(sys.argv) > 5 else {}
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


_id[0] = 980000
def load(name, path):
    sp = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(sp); sp.loader.exec_module(m); return m


SBD = load('storyboard', D + '/wireframes-v17/source/storyboard.py'); PRO = load('prototype', D + f'/prototype-v{17 if ROLE else 16}/source/prototype.py')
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
    rid = 'rId17' + re.sub(r'\W', '', name); media[f'word/media/{name}.png'] = open(path, 'rb').read(); assert f'"{rid}"' not in rels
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


# ---------- Analytics has no Export (.xlsx) or Print of its own
for s in ('charts, a demand leaderboard, Excel export/print, ', 'demand leaderboard, Excel export/print, and Report Builder'):
    m = [p for p in ALL if s in ltxt(p)]; assert len(m) == 2, s
    for p in m: sub(p, 'Excel export/print, ', '')
m = [p for p in ALL if 'custom ranges, with Excel export and print.' in ltxt(p)]; assert len(m) == 2
for p in m: sub(p, ', with Excel export and print', '')
sub(find('REQ024.', True), ', and export to Excel or print', '')
sub(find('REQ050.', True), 'export to Excel or print; ', '')
p = find('and Analytics Excel/print'); sub(p, ', and Analytics Excel/print', ''); sub(p, 'personal borrowing', 'and personal borrowing')
i = [k for k, p in enumerate(ALL) if ltxt(p).strip() == 'Analytics & Metric Summaries']; assert len(i) == 1 and ltxt(ALL[i[0] + 2]).strip() == 'Export / Interactive View'
sub(ALL[i[0] + 2], 'Export / ', '')
for n in ('5.6', '6.6'):
    cap = [p for p in ALL if style(p) == 'FigureCaption' and ltxt(p).startswith(f'Figure {n}\xa0')]; assert len(cap) == 1
    bl = [x for x in cap[0].getprevious().iter(A + 'blip') if not any(a.tag == W + 'del' for a in x.iterancestors())]; assert len(bl) == 1
    run = [a for a in bl[0].iterancestors(W + 'r')][0]; assert run.getparent().tag == W + 'p'
    new = copy.deepcopy(run); delete([run]); w0, h0 = Image.open(f'{D}/flowcharts-v12/Figure {n}.png').size; path = f'{D}/flowcharts-v17/Figure {n}.png'; w, hh = Image.open(path).size
    new.find('.//' + A + 'blip').set(EMB, add_media(path, 'flow-v17-' + n))
    ex = new.find('.//' + WP + 'extent'); cx, cy = round(int(ex.get('cx')) * w / w0), round(int(ex.get('cy')) * hh / h0)
    for e in (ex, new.find('.//' + A + 'ext')): e.set('cx', str(cx)); e.set('cy', str(cy))
    new.find('.//' + WP + 'docPr').set('id', nid()); run.getparent().addnext(ins_of([new]))

# ---------- Wireframe and Prototype, each a section of its own
head = [p for p in ALL if ltxt(p).strip() == 'Wireframe']; assert len(head) == 1; head = head[0]; cur = head
body_like = find('This specific part defines the software features', True); bodyrp = live(body_like)[0].find(W + 'rPr'); subh = find('4.2.6. Portability', True)
capP = [p for p in ALL if style(p) == 'FigureCaption' and ltxt(p).startswith('Figure 10')][0]
new_lof = []


def figure(n, title, path, text):
    picture(path, 'v17-' + n, n, title)
    q = para(capP, f'Figure {n}\xa0 {title}'); e = ppr(q)
    bk = etree.SubElement(q, W + 'bookmarkStart'); bk.set(W + 'id', nid()); bk.set(W + 'name', '_LumFig' + n.replace('.', '_'))
    etree.SubElement(q, W + 'bookmarkEnd').set(W + 'id', bk.get(W + 'id'))
    if e.find(W + 'keepNext') is None: e.insert(1, etree.Element(W + 'keepNext'))
    q = para(body_like, text, bodyrp); e = ppr(q).find(W + 'spacing')  # single spacing, so two screens fit on a page
    for a, v in (('before', '60'), ('after', '60'), ('line', '240')): e.set(W + a, v)
    ppr(q).insert(0, etree.Element(W + 'keepLines')); new_lof.append((n, title))


if MODE != 'prototype':
    sub(head, 'Wireframe', 'Storyboard (Wireframe)')
    para(body_like, 'The storyboard presents wireframes that show how the software would look if the requirements in Section 4.1 were already designed and coded. The screens are arranged into four flows and follow the order of use. The black numbers in each wireframe match the numbers in the text below it, and each text lists the requirements covered and the screen that comes next. A screen used by several roles is shown once, and the differences between roles are stated in its text. Names, numbers, and dates in the wireframes are samples only.', bodyrp)
    k = 0
    for h_, lead, screens in SBD.FLOWS:
        para(subh, h_, keep=True); para(body_like, lead, bodyrp, keep=True)
        for title, _, text, rq, nxt in screens:
            n = SBD.num(k); k += 1
            figure(n, 'Wireframe: ' + title, f'{D}/wireframes-v17/Figure {n}.png', f'{text} Requirements covered: {SBD.reqtext(rq)}.' + (f' Next screen: {nxt}.' if nxt else ''))
    assert k == 26
if MODE == 'prototype': sub(head, 'Wireframe', 'Prototype')
if MODE == 'both':
    q = para(head, 'Prototype', keep=True); e = ppr(q); e.find(W + 'keepLines').addnext(etree.Element(W + 'pageBreakBefore'))
if MODE != 'wireframe':
    base = '12' if MODE == 'both' else '11'
    if ROLE:
        para(body_like, PRO.INTRO, bodyrp); i = 0
        for h_, lead, figs in PRO.ROLES:
            para(subh, h_, keep=True); para(body_like, lead, bodyrp, keep=True)
            for key, title, text in figs:
                figure(base + (f'.{i}' if i else ''), 'Prototype: ' + title, f'{D}/prototype-v17/Figure {PRO.num(i)}.png', text); i += 1
        assert i == len(PRO.FIGS)
    else:
        para(body_like, 'The prototype shows the actual screens of Lumina, captured from the deployed system. The screens follow the order of use, from the Patron to the Library Staff and the Super Administrator. All names, identification numbers, books, and dates in the screens are sample records prepared for testing, and no personal data of actual students or personnel are shown. The Profile Completion and Pending Approval screens, which appear only while a new account is being set up, are not included.', bodyrp)
        for i, (key, title, text, _) in enumerate(PRO.FIGS):
            figure(base + (f'.{i}' if i else ''), 'Prototype: ' + title, f'{D}/prototype-v16/Figure {PRO.num(i)}.png', text)

# ---------- sentences that point to the figures, so each section can be found from the part of the template that asks for it
def sentence(p, s):
    split_runs(p); rp = live(p)[-1]; end = '' if ltxt(p).endswith(' ') else ' '
    insert_after(rp, mkrun(rp.find(W + 'rPr'), end + s))


if MODE != 'prototype': sentence(body_like, 'The storyboard that shows these features is presented in Figures 11 to 11.25.')
if MODE != 'wireframe':
    sentence(find('The prototype is a web-based library management system designed', True), f'The screens of the prototype are presented in Figures {base} to {new_lof[-1][0]}.')

# ---------- list of figures: the old last entry holds the end of the field, so it becomes the last new entry and the others are inserted before it
last = [p for p in ALL if style(p) != 'FigureCaption' and ltxt(p).startswith('Figure 10\xa0') and p.find('.//' + W + 'tab') is not None]; assert len(last) == 1; last = last[0]
n_, title_ = new_lof[-1]
for txt_ in [re.sub(r'\d+$', '', ltxt(last))] + [f'Figure {n}\xa0 {t}' for n, t in new_lof[:-1]]:
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(last))); mark_par(q, 'ins')
    q.append(ins_of([mkrun(None, txt_), mkrun(None, '\t'), mkrun(None, '0')])); last.addprevious(q)
split_runs(last); swap(live(last)[:-1], f'Figure {n_}\xa0 {title_}')
assert re.match(re.escape(f'Figure {n_}') + r'\xa0 .*\d$', ltxt(last)), ltxt(last)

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

ids = [e.get(W + 'id') for e in root.iter(W + 'ins', W + 'del') if int(e.get(W + 'id')) >= 980000]; assert len(ids) == len(set(ids))
bms = [e.get(W + 'name') for e in root.iter(W + 'bookmarkStart')]; assert len(bms) == len(set(bms))
new = {'word/document.xml': etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True), 'word/_rels/document.xml.rels': rels.encode()}
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist(): out.writestr(it, new.get(it.filename, z.read(it.filename)))
for f, d in media.items(): out.writestr(f, d)
out.close(); print('ok', len(ids))
