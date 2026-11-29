"""Builds v11 from v10 (all edits tracked): sidebar module order, no Library Staff Inventory, renumbering, missing captions, new images.
Usage: python make_v11.py v10.docx v11.docx FLOWCHART_DIR DFD_DIR"""
import sys, os, re, copy, zipfile
from lxml import etree
from PIL import Image
src, dst, FC, DFD = sys.argv[1:5]
assert not os.path.exists(dst), 'never overwrite a version'
WN = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
W = '{%s}' % WN
XS = '{http://www.w3.org/XML/1998/namespace}space'
EMB = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'
WP = '{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
z = zipfile.ZipFile(src)
root = etree.fromstring(z.read('word/document.xml')); body = root.find(W + 'body'); B = list(body)
DATE = '2026-11-29T15:00:00Z'
_id = [max([int(e.get(W + 'id')) for e in root.iter() if isinstance(e.tag, str) and (e.get(W + 'id') or '').isdigit() and int(e.get(W + 'id')) < 900000] + [0]) + 1000]
def mk(tag):
    _id[0] += 1
    e = etree.Element(W + tag); e.set(W + 'id', str(_id[0])); e.set(W + 'author', 'Claude'); e.set(W + 'date', DATE); return e
up = lambda e, t: next((a for a in e.iterancestors(W + t)), None)
def finT(p): return [t for t in p.iter(W + 't') if up(t, 'del') is None]
def fin(p): return ''.join(t.text or '' for t in finT(p))
def settext(t, s): t.text = s; t.set(XS, 'preserve')

def replace(p, old, new, at=None):
    """Tracked replacement of one occurrence; text inside a pending insertion is edited in place (it stays a pending insertion)."""
    f = fin(p); i = f.find(old) if at is None else at
    assert i >= 0 and (at is not None or f.count(old) == 1), (old, f.count(old), f[:80])
    j = i + len(old); pos = 0; mid = []
    for t in finT(p):
        s = t.text or ''; a, b = max(i - pos, 0), min(j - pos, len(s)); n = len(s); pos += n
        if a >= b: continue
        r = t.getparent(); assert r.tag == W + 'r'
        others = [c for c in r if c is not t and c.tag != W + 'rPr']
        if a == 0 and b == n and not others: mid.append(r); continue
        assert not others, [c.tag for c in others]
        def clone(x): q = copy.deepcopy(r); settext(q.find(W + 't'), x); return q
        m = clone(s[a:b]); parts = ([clone(s[:a])] if a else []) + [m] + ([clone(s[b:])] if b < n else [])
        for q in parts: r.addprevious(q)
        r.getparent().remove(r); mid.append(m)
    nr = copy.deepcopy(mid[0]); settext(nr.find(W + 't'), new)
    if new:
        if up(mid[0], 'ins') is not None: mid[0].addprevious(nr)
        else:
            e = mk('ins'); e.append(nr); mid[-1].addnext(e) if up(mid[-1], 'ins') is None else mid[0].addprevious(e)
    for r in mid: delrun(r, drop=True)
    assert fin(p) == f[:i] + new + f[j:], (f[:120], fin(p)[:120])

def delrun(r, drop=False):
    """drop=True removes pending-insertion runs outright; otherwise a nested deletion keeps them visible."""
    ins = up(r, 'ins')
    if ins is not None and drop:
        par = r.getparent(); par.remove(r)
        if par.tag == W + 'ins' and not len(par): par.getparent().remove(par)
        return
    d = mk('del'); r.addprevious(d); d.append(r)
    for t in r.iter(W + 't'): t.tag = W + 'delText'; t.set(XS, 'preserve')

def ppr(p):
    e = p.find(W + 'pPr')
    if e is None: e = etree.Element(W + 'pPr'); p.insert(0, e)
    return e
def mark(p, tag):
    pp = ppr(p); rp = pp.find(W + 'rPr')
    if rp is None:
        rp = etree.Element(W + 'rPr'); k = pp.find(W + 'sectPr'); k = pp.find(W + 'pPrChange') if k is None else k
        pp.append(rp) if k is None else k.addprevious(rp)
    have = rp.find(W + 'ins')
    if rp.find(W + tag) is None: rp.insert(1 if tag == 'del' and have is not None else 0, mk(tag))
def delpar(p):
    for r in [r for r in p.iter(W + 'r') if up(r, 'del') is None and up(r, 'r') is None]: delrun(r)
    mark(p, 'del')
def pure_ins(p):
    rp = p.find(W + 'pPr/' + W + 'rPr')
    return rp is not None and rp.find(W + 'ins') is not None and all(up(r, 'ins') is not None for r in p.iter(W + 'r'))
def moveblock(ps, ref, where):
    """ref: element; where: 'before'/'after'. Pending insertions move as they are; other text becomes insertion here + deletion there."""
    new = []
    for p in ps:
        if pure_ins(p): new.append(p); continue
        q = copy.deepcopy(p); pp = ppr(q)
        for k in q.iter():
            if isinstance(k.tag, str):
                for a in list(k.attrib):
                    if a.endswith('}paraId') or a.endswith('}textId'): del k.attrib[a]
        for e in pp.findall(W + 'pPrChange'): pp.remove(e)
        for c in list(q):
            if c.tag == W + 'pPr': continue
            q.remove(c)
        rp = pp.find(W + 'rPr')
        if rp is not None:
            for t in ('ins', 'del', 'rPrChange'):
                for e in rp.findall(W + t): rp.remove(e)
        if fin(p).startswith('4.1.') and pp.find(W + 'keepNext') is None: pp.insert(1 if pp.find(W + 'pStyle') is not None else 0, etree.Element(W + 'keepNext'))
        mark(q, 'ins')
        e = mk('ins'); q.append(e)
        for r in p.iter(W + 'r'):
            if up(r, 'del') is None:
                c = copy.deepcopy(r)
                for l in c.findall(W + 'lastRenderedPageBreak'): c.remove(l)
                e.append(c)
        assert fin(q) == fin(p)
        delpar(p); new.append(q)
    for q in (new if where == 'before' else reversed(new)):
        ref.addprevious(q) if where == 'before' else ref.addnext(q)
    return new

# ---- 1. module order (body positions of v10; names asserted)
def blk(a, b, word):
    assert re.search(word, ' '.join(fin(B[i]) for i in range(a, b + 1)), re.I), (a, word, fin(B[a])); return B[a:b + 1]
before = lambda ps, i: moveblock(ps, B[i], 'before')
after = lambda ps, ref: moveblock(ps, ref, 'after')
# Super Administrator, Specific Problem (Attendance Logs sits after Analytics)
before(blk(201, 202, 'attendance logs'), 199); before(blk(186, 187, 'inventory'), 199); before(blk(197, 198, 'analytics'), 203)
def after_att(att_end, inv, usr, ana):
    assert 'attendance' in fin(B[att_end - 1]).lower(), fin(B[att_end - 1])
    ps = blk(inv, inv + 1, 'inventory') + blk(usr, usr + 1, 'user directory') + blk(ana, ana + 1, 'analytics')
    after(ps, B[att_end])
after_att(230, 218, 227, 225)      # Librarian, Specific Problem
after_att(309, 298, 306, 304)      # Super Administrator, Objectives
after_att(344, 333, 341, 339)      # Librarian, Objectives
after_att(427, 415, 424, 422)      # Super Administrator, Scope
after_att(464, 452, 460, 458)      # Librarian, Scope
# Functional Requirements
before(blk(713, 715, r'Attendance Logs \(Super'), 708); before(blk(686, 691, r'Inventory \(Super'), 708); before(blk(701, 706, r'Analytics \(Super'), 716)
before(blk(751, 752, r'Attendance Logs \(Lib'), 749); before(blk(740, 741, r'Inventory \(Lib'), 749); before(blk(747, 748, r'Analytics \(Lib'), 753)

# ---- 2. Library Staff Inventory removed
for a, b, w in ((252, 253, 'inventory'), (368, 369, 'inventory'), (488, 489, 'inventory'), (773, 775, r'Inventory \(Library Staff\)')):
    for p in blk(a, b, w): delpar(p)
assert fin(B[912]).endswith('Library Staff Inventory Flowchart')
delpar(B[911]); delpar(B[912])
def para(start):
    c = [p for p in body.iter(W + 'p') if fin(p).startswith(start)]; assert len(c) == 1, (start, len(c)); return c[0]
def sub(p, *pairs):
    for o, n in pairs: replace(p, o, n)
sub(para('In this module, Library Staff can access the system using their institutional accounts'), ('Inventory viewing, ', ''), ('Borrowing Logs, or Attendance', 'Borrowing Logs or Attendance'))
sub(para('This project brings digital library tools to STI College Alabang for Patrons'), ('manage_inventory for read-only Inventory, ', ''), ('Borrowing Logs, and manage', 'Borrowing Logs and manage'))
sub(para('This module provides a secure and standardized entry point for library staff using'), ('Inventory (view only), ', ''), ('Borrowing Logs, or Attendance', 'Borrowing Logs or Attendance'))
sub(para('REQ026.'), ('manage_inventory, ', ''))
q = [p for p in body.iter(W + 'p') if fin(p) == 'Super Administrator / Librarian / Active Library Staff with inventory permission']; assert len(q) == 1
sub(q[0], (' / Active Library Staff with inventory permission', ''))
sub(para('Library personnel and administrators manage library resources'), ('Inventory (view/QR print), ', ''), ('Borrowing Logs, and Attendance', 'Borrowing Logs and Attendance'))
sub(para('Open Inventory (/inventory).'), ('; Active Library Staff with Inventory permission can only view records and print QR labels', ''))
sub(para('Librarian: Catalog, Inventory, Circulation Desk'), ('manage_inventory grants read-only Inventory and copy QR view/print, ', ''), ('Borrowing Logs, and manage', 'Borrowing Logs and manage'))
sub(para('Give librarians and Library Staff who perform inventories'), ('librarians and Library Staff who', 'librarians who'))

# ---- 3. requirement numbers
on = False; h = n = 0; todo = []; mp = {}
for p in body.iter(W + 'p'):
    f = fin(p)
    if f.startswith('4.1. Functional'): on = True
    if not on: continue
    m = re.match(r'4\.1\.(\d+)\.', f)
    if m: h += 1; todo.append((p, m[0], f'4.1.{h}.')); continue
    m = re.match(r'REQ(\d{3})\.', f)
    if m: n += 1; todo.append((p, m[0], 'REQ%03d.' % n)); assert m[1] not in mp; mp[m[1]] = '%03d' % n
assert (h, n) == (44, 98), (h, n)
for p, o, nw in todo:
    if o != nw: replace(p, o, nw, at=0)
for p in [x[0] for x in todo]:
    for m in reversed(list(re.finditer(r'REQ(\d{3})', fin(p)))):
        if m.start() and mp[m[1]] != m[1]: replace(p, m[0], 'REQ' + mp[m[1]], at=m.start())

# ---- 4. figure captions and images
MODS = ['Circulation Desk', 'Borrowing Logs', 'Attendance Logs', 'Inventory', 'User Directory', 'Analytics', 'System Policies', 'Audit Logs', 'My Profile']
STAFF = ['Circulation Desk', 'My Borrowing', 'Borrowing Logs', 'My Attendance', 'Attendance Logs', 'My Profile']
cap = {}   # old caption number -> (new number, new title or None)
for k in ('', '.1', '.2', '.3'): cap['1' + k] = ('2' + k, None)
for k in ('', '.1'): cap['2' + k] = ('3' + k, None)
cap['3'] = ('4', None)
for o, r in ((4, 'Super Administrator'), (5, 'Librarian')):
    cap[str(o)] = (str(o + 1), None)
    for i, m in enumerate(MODS, 1): cap[f'{o}.{i}'] = (f'{o + 1}.{i}', f'{r} {m} Flowchart')
cap['6'] = ('7', None)
for i, m in enumerate(STAFF, 1): cap[f'6.{i + 1}'] = (f'7.{i}', f'Library Staff {m} Flowchart')
for k in ('', '.1', '.2', '.3', '.4'): cap['7' + k] = ('8' + k, None)
cap['8'] = ('9', None); cap['9'] = ('10', None)
rels = {re.search(r'Id="([^"]+)"', t)[1]: re.search(r'Target="([^"]+)"', t)[1] for t in re.findall(r'<Relationship [^>]*>', z.read('word/_rels/document.xml.rels').decode())}
media = {}; titles = []; E9 = 914400; img = None
rx = re.compile(r'Figure (\d+(?:\.\d)?)\xa0 (.*)$')
for p in list(body):
    if p.tag != W + 'p' or p.find(W + 'pPr/' + W + 'rPr/' + W + 'del') is not None and not fin(p): continue
    dr = [d for d in p.iter(W + 'drawing') if up(d, 'del') is None]
    if dr: img = dr[-1]
    st = p.find(W + 'pPr/' + W + 'pStyle')
    if st is None or st.get(W + 'val') != 'FigureCaption' or not fin(p): continue
    m = rx.match(fin(p)); assert m, fin(p)
    num, title = cap[m[1]]; old = m[2]
    if title and title != old: replace(p, old, title)
    replace(p, m[1], num, at=7); titles.append(fin(p))
    if float(m[1]) < 2: continue   # ERD images unchanged
    f = {'3': f'{DFD}/Figure 3 - DFD Level 0 (Context Diagram).png', '3.1': f'{DFD}/Figure 3.1 - DFD Level 1.png'}.get(num, f'{FC}/Figure {num}.png')
    w, hh = Image.open(f).size
    if num == '3': s = min(9.3 * E9 / w, 5.5 * E9 / hh)
    elif num == '3.1': s = min(6.3 * E9 / w, 7.75 * E9 / hh)
    else: s = min(1, 5486400 / (w / 4 * 9525), 7936992 / (hh / 4 * 9525)) * 9525 / 4
    cx, cy = str(int(w * s)), str(int(hh * s)); assert up(img, 'ins') is not None
    rid = next(img.iter(A + 'blip')).get(EMB); tgt = 'word/' + rels[rid]
    assert sum(1 for e in root.iter(A + 'blip') if e.get(EMB) == rid) == 1 and list(rels.values()).count(rels[rid]) == 1 and tgt not in media
    for e in [next(img.iter(WP + 'extent'))] + list(img.iter(A + 'ext')):
        if e.get('cx'): e.set('cx', cx); e.set('cy', cy)
    next(img.iter(WP + 'docPr')).set('name', 'Figure ' + num)
    media[tgt] = open(f, 'rb').read()
assert len(media) == 37 and len(titles) == 41, (len(media), len(titles))

# Figure 1: the Iterative Development diagram shares a paragraph with "Stage 1: Planning"; show it in its own line with a caption
p = B[583]; assert fin(p) == 'Stage 1: Planning'
dr = next(d for d in p.iter(W + 'drawing')); r = dr.getparent(); assert r.tag == W + 'r' and up(r, 'ins') is None
anc = dr[0]; assert anc.tag == WP + 'anchor'
inl = etree.Element(WP + 'inline', distT='0', distB='0', distL='0', distR='0')
for t in ('extent', 'effectExtent', 'docPr', 'cNvGraphicFramePr'): inl.append(copy.deepcopy(anc.find(WP + t)))
inl.append(copy.deepcopy(anc.find(A + 'graphic'))); inl.find(WP + 'docPr').set('id', '990043'); inl.find(WP + 'docPr').set('name', 'Figure 1')
def newpar(xml_ppr, content):
    q = etree.fromstring(f'<w:p xmlns:w="{WN}"><w:pPr>{xml_ppr}</w:pPr></w:p>'); mark(q, 'ins'); e = mk('ins'); q.append(e); e.append(content); return q
def run(text, rpr='<w:bCs/>'):
    x = etree.fromstring(f'<w:r xmlns:w="{WN}"><w:rPr>{rpr}</w:rPr><w:t/></w:r>'); settext(x.find(W + 't'), text); return x
nr = etree.fromstring(f'<w:r xmlns:w="{WN}"><w:rPr><w:noProof/></w:rPr><w:drawing/></w:r>'); nr[1].append(inl)
p.addprevious(newpar('<w:keepNext/><w:spacing w:before="120"/>', nr))
p.addprevious(newpar('<w:pStyle w:val="FigureCaption"/><w:keepLines/><w:spacing w:before="120" w:after="240"/>', run('Figure 1\xa0 Iterative Development Model')))
delrun(r)
titles.insert(0, 'Figure 1\xa0 Iterative Development Model')
# List of Figures: same 42 lines, all pending insertions
lof = [p for p in body.iter(W + 'p') if rx.match(fin(p)) and p.find(W + 'pPr/' + W + 'pStyle').get(W + 'val') == 'BodyofResearch']
assert len(lof) == len(titles) == 42, (len(lof), len(titles))
for p, t in zip(lof, titles):
    ts = finT(p); assert len(ts) == 1 and up(ts[0], 'ins') is not None; settext(ts[0], t)
for p in [q for q in body.iter(W + 'p')]:
    f = fin(p)
    if 'Figures 1 to 2.1' in f: replace(p, 'Figures 1 to 2.1', 'Figures 2 to 3.1')
    if 'Figures 3 to 9' in f: replace(p, 'Figures 3 to 9', 'Figures 4 to 10')

# ---- 5. table captions
for t in ('Table 3', 'Table 4'):
    p = para(t + ' Minimum'); replace(p, ' ', '\xa0 ', at=len(t))
for k, (i, t) in enumerate(((1014, 'Patron Information'), (1016, 'Book Information'), (1018, 'Reservation Information'), (1022, 'Borrowing and Return Information'),
        (1024, 'Inventory Information'), (1028, 'Output Table'), (1032, 'Report Specifications'), (1225, 'Troubleshooting and Support'), (1229, 'Quick Reference Table for Roles and Access')), 5):
    assert B[i].tag == W + 'tbl'
    B[i].addnext(newpar('<w:spacing w:before="60" w:after="100"/>', run(f'Table {k}\xa0 {t}', '<w:bCs/><w:lang w:eastAsia="en-PH"/>')))

# ---- 6. manual page breaks that the new order leaves behind mostly empty pages (tracked deletions)
for i in (188, 220, 254, 263, 273, 430, 437, 462, 695, 707, 730, 744, 757, 1020):
    assert not fin(B[i]) and [e.get(W + 'type') for e in B[i].iter(W + 'br')] == ['page']; delpar(B[i])

out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist():
    d = z.read(it.filename)
    if it.filename == 'word/document.xml': d = etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True)
    out.writestr(it, media.get(it.filename, d))
out.close(); print('built', dst, 'req map changes', sum(a != b for a, b in mp.items()))
