"""v18 with its tracked changes accepted -> v19: the adviser's notes, every edit tracked.
List of Notations row and page; figures start at the ERD; Iterative photo, Storyboard (Wireframe) and Prototype screens are no longer figures.
Usage: python -I -X utf8 make_v19.py v18-accepted.docx out.docx PAPER_DIR [pages.json]"""
import sys, re, copy, zipfile, os, json, importlib.util
from lxml import etree
from PIL import Image

src, dst, D = sys.argv[1:4]; PG = json.load(open(sys.argv[4])) if len(sys.argv) > 4 else {}
assert not os.path.exists(dst), dst
h = open(D + '/erd-v13/source/make_v13.py', encoding='utf8').read()  # edit helpers
exec('\n'.join(l for l in h.splitlines() if re.match(r'(W|RN|XS) = ', l)))
exec(h[h.index('_id = ['):h.index('BM = {}')])
_id[0] = 990000
_tr = tr


def tr(tag):  # dated after the accepted changes
    e = _tr(tag); e.set(W + 'date', '2026-11-30T09:00:00Z'); return e


sp = importlib.util.spec_from_file_location('storyboard', D + '/wireframes-v17/source/storyboard.py'); SBD = importlib.util.module_from_spec(sp); sp.loader.exec_module(SBD)
A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'; WP = '{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'
EMB = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'
z = zipfile.ZipFile(src); root = etree.fromstring(z.read('word/document.xml')); body = root.find(W + 'body')
assert not [e for e in root.iter() if e.get(W + 'author')]
rels = z.read('word/_rels/document.xml.rels').decode(); media = {}
ltx = lambda p: ''.join(t.text or '' for t in p.iter(W + 't'))
ALL = list(body.iter(W + 'p'))
style = lambda p: (p.find(W + 'pPr/' + W + 'pStyle').get(W + 'val') if p.find(W + 'pPr/' + W + 'pStyle') is not None else '')


def find(s, pre=False):
    m = [p for p in ALL if (ltx(p).startswith(s) if pre else s in ltx(p))]; assert len(m) == 1, (s, len(m)); return m[0]


def add_media(path, name):
    global rels
    rid = 'rId19' + re.sub(r'\W', '', name); media[f'word/media/{name}.png'] = open(path, 'rb').read(); assert f'"{rid}"' not in rels
    rels = rels.replace('</Relationships>', f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/{name}.png"/></Relationships>')
    return rid


def ins_of(rs):
    i = tr('ins')
    for r in rs: i.append(r)
    return i


def del_par(p):
    delete(list(p.iter(W + 'r'))); mark_par(p, 'del')


down = lambda n: str(int(n.split('.')[0]) - 1) + n[len(n.split('.')[0]):]


def renum(p):
    m = re.match(r'Figure (\d+)(\.\d+)?\xa0', ltxt(p)); n = m[1] + (m[2] or ''); before = ltxt(p)
    split_runs(p); swap(isolate_at(p, 7, 7 + len(m[1])), str(int(m[1]) - 1))
    assert ltxt(p) == before.replace('Figure ' + n, 'Figure ' + down(n), 1); return down(n)


# ---------- captions, list of figures, bookmarks
caps_ = [p for p in ALL if style(p) == 'FigureCaption' and re.match(r'Figure \d', ltxt(p))]
lof = [p for p in ALL if style(p) != 'FigureCaption' and re.match(r'Figure [\d.]+\xa0', ltxt(p)) and p.find('.//' + W + 'tab') is not None]
assert len(caps_) == len(lof) == 106, (len(caps_), len(lof))
num = lambda p: re.match(r'Figure (\d+)', ltx(p))[1]
for bm in list(root.iter(W + 'bookmarkStart')):
    m = re.match(r'_LumFig(\d+)(_\d+)?$', bm.get(W + 'name'))
    if not m: continue
    if 2 <= int(m[1]) <= 10: bm.set(W + 'name', f'_LumFig{int(m[1]) - 1}{m[2] or ""}'); continue
    for e in list(root.iter(W + 'bookmarkEnd')):
        if e.get(W + 'id') == bm.get(W + 'id'): e.getparent().remove(e)
    bm.getparent().remove(bm)
capnum, iter_cap = {}, caps_[0]; assert ltx(iter_cap).endswith('Iterative Development Model')
del_par(iter_cap)
for p in caps_[1:]:
    if int(num(p)) <= 10: capnum[renum(p)] = p; continue
    m = re.match(r'Figure 1[12][.\d]*\xa0 (Wireframe|Prototype): ', ltxt(p)); assert m, ltxt(p)
    split_runs(p); swap(isolate_at(p, 0, m.end()), None)
    e = ppr(p); old = etree.Element(W + 'pPr')  # plain centered bold title: the caption style would put it in the List of Figures
    for c in e:
        if c.tag not in (W + 'rPr', W + 'sectPr'): old.append(copy.deepcopy(c))
    e.remove(e.find(W + 'pStyle')); ch = tr('pPrChange'); ch.append(old); e.append(ch)
assert len(capnum) == 42
first, second, last = lof[0], lof[1], lof[-1]  # first and last hold the two ends of the field


def retitle(p, new):
    split_runs(p); rs = live(p)[:-1]; assert live(p)[-1].find(W + 't').text.isdigit(); swap(rs, new)


ent = lambda p: re.sub(r'\d+$', '', ltx(p))
t1, t9 = ent(second).replace('Figure 2', 'Figure 1'), ent([p for p in lof if num(p) == '10'][0]).replace('Figure 10', 'Figure 9')
retitle(first, t1); retitle(last, t9)
for p in lof[1:-1]:
    if p is second or int(num(p)) >= 10: del_par(p)
    else: renum(p)
sub(find('Figures 2 to 3.1'), 'Figures 2 to 3.1', 'Figures 1 to 2.1'); sub(find('Figures 4 to 10'), 'Figures 4 to 10', 'Figures 3 to 9')

# ---------- images that show figure numbers
n_img = 0
for n, p in capnum.items():
    k = int(n.split('.')[0])
    if k == 2 or n == '1.2': continue  # no number inside the DFDs and the users ERD
    q = p.getprevious()
    if not list(q.iter(A + 'blip')): q = q.getprevious()
    b = list(q.iter(A + 'blip')); assert len(b) == 1, n
    run = next(b[0].iterancestors(W + 'r')); new = copy.deepcopy(run); delete([run])
    fam = 'erd' if k == 1 else 'flowcharts'; path = f'{D}/{fam}-v19/Figure {n}.png'; w, hh = Image.open(path).size
    new.find('.//' + A + 'blip').set(EMB, add_media(path, f'{fam}-v19-{n}'.replace('.', '_'))); ex = new.find('.//' + WP + 'extent')
    cx = round(int(ex.get('cy')) * w / hh); assert k > 1 or abs(cx - int(ex.get('cx'))) < 20000, n
    for e in (ex, new.find('.//' + A + 'ext')): e.set('cx', str(cx))
    new.find('.//' + WP + 'docPr').set('id', nid()); new.find('.//' + WP + 'docPr').set('name', 'Figure ' + n)
    run.getparent().addnext(ins_of([new])); n_img += 1
assert n_img == 39, n_img

# ---------- storyboard texts: the next screen is named instead of numbered
T = {}; k = 0
for _, _, screens in SBD.FLOWS:
    for title, *_ in screens: T[SBD.num(k).replace('Figure ', '')] = re.sub(r' \(.*\)$', '', title); k += 1
OWN = {'Figure 11.1 for a new Patron, Figure 11.3 for a Patron or Library Staff, and Figure 11.10 for a Librarian or Super Administrator': 'Profile Completion Screen for a new Patron and the Dashboard Screen of the role for other users',
       'Figure 11.3 or Figure 11.10, depending on the role': 'Dashboard Screen of the role'}
k = 0
for p in ALL:
    m = re.search(r'Next screen: (Figure 11.*)\.$', ltxt(p))
    if not m: continue
    new = OWN.get(m[1]) or re.sub(r'Figure (11\.\d+)', lambda x: T[x[1]], m[1]); assert 'Figure' not in new
    split_runs(p); swap(isolate_at(p, m.start(1), m.end(1)), new); k += 1
assert k == 25, k
sub(find('is presented in Figures 11 to 11.25.'), 'Figures 11 to 11.25', 'the Storyboard (Wireframe) section')
sub(find('are presented in Figures 12 to 12.36.'), 'Figures 12 to 12.36', 'the Prototype section')

# ---------- List of Notations: contents row and page
NOT = '''ACID|Atomicity, Consistency, Isolation, and Durability
AI|Artificial Intelligence
API|Application Programming Interface
ARIA|Accessible Rich Internet Applications
BaaS|Backend-as-a-Service
CHEd|Commission on Higher Education
CI/CD|Continuous Integration and Continuous Deployment
CSS|Cascading Style Sheets
CSV|Comma-Separated Values
DFD|Data Flow Diagram
ERD|Entity Relationship Diagram
FAQ|Frequently Asked Question
FK|Foreign Key
HTML|HyperText Markup Language
ICT|Information and Communication Technology
IDE|Integrated Development Environment
IEC|International Electrotechnical Commission
ILMS|Integrated Library Management System
IoT|Internet of Things
ISBN|International Standard Book Number
ISO|International Organization for Standardization
JSON|JavaScript Object Notation
JSX|JavaScript XML
LMS|Library Management System
MARC|Machine-Readable Cataloging
MFA|Multi-Factor Authentication
MIS|Management Information System
O365|Microsoft Office 365
OAuth|Open Authorization
OPAC|Online Public Access Catalog
PAASCU|Philippine Accrediting Association of Schools, Colleges and Universities
PDF|Portable Document Format
PHP|Philippine Peso (fines); PHP: Hypertext Preprocessor (programming language)
PII|Personally Identifiable Information
PK|Primary Key
QR|Quick Response
RBAC|Role-Based Access Control
RFID|Radio Frequency Identification
RLS|Row-Level Security
SEO|Search Engine Optimization
SMTP|Simple Mail Transfer Protocol
SSG|Static Site Generation
SSL|Secure Sockets Layer
SSR|Server-Side Rendering
UI|User Interface
UK|Unique Key
UUID|Universally Unique Identifier
UX|User Experience
XLSX|Microsoft Excel Open XML Spreadsheet'''
NOT = [l.split('|') for l in NOT.splitlines()]; assert [a for a, _ in NOT] == sorted((a for a, _ in NOT), key=str.lower)
row = [p for p in ALL if ltxt(p) == 'List of Tables' and any(a.tag == W + 'tr' for a in p.iterancestors())]; assert len(row) == 1; row = next(row[0].iterancestors(W + 'tr'))
new = copy.deepcopy(row)
for e in new.iter():
    for a in list(e.attrib):
        if 'paraId' in a or 'textId' in a: del e.attrib[a]
pr = new.find(W + 'trPr')
if pr is None: pr = etree.Element(W + 'trPr'); new.insert(1 if new.find(W + 'tblPrEx') is not None else 0, pr)
pr.append(tr('ins'))
for t in new.iter(W + 't'):
    if t.text == 'List of Tables': t.text = 'List of Notations'
for t in new.iter(W + 'instrText'): t.text = t.text.replace('_LumLOT', '_LumLON')
for p in new.iter(W + 'p'):
    rs = p.findall(W + 'r'); i = ins_of([]); rs[0].addprevious(i)
    for r in rs: i.append(r)
    mark_par(p, 'ins')
row.addnext(new)
head = [p for p in ALL if style(p) == 'Heading1' and ltxt(p) == 'List of Tables']; assert len(head) == 1; head = head[0]
tail = [p for p in ALL if ltx(p).startswith('Table 13\xa0') and p.find('.//' + W + 'tab') is not None]; assert len(tail) == 1; cur = tail[0]
q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(head))); mark_par(q, 'ins'); rp = etree.Element(W + 'rPr'); etree.SubElement(rp, W + 'caps')
q.append(ins_of([mkrun(None, '\f'), mkrun(rp, 'List of Notations')])); bk = etree.SubElement(q, W + 'bookmarkStart'); bk.set(W + 'id', nid()); bk.set(W + 'name', '_LumLON')
etree.SubElement(q, W + 'bookmarkEnd').set(W + 'id', bk.get(W + 'id')); cur.addnext(q); cur = q
B = etree.Element(W + 'rPr'); etree.SubElement(B, W + 'b')
for a, t in NOT:
    q = etree.fromstring(f'<w:p xmlns:w="{W[1:-1]}"><w:pPr><w:pStyle w:val="BodyofResearch"/><w:tabs><w:tab w:val="left" w:pos="1800"/></w:tabs><w:spacing w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="1800" w:hanging="1800"/><w:jc w:val="left"/></w:pPr></w:p>')
    mark_par(q, 'ins'); q.append(ins_of([mkrun(B, a), mkrun(None, '\t', t)])); cur.addnext(q); cur = q


# ---------- page numbers
def roman(n):
    s = ''
    for v, c in ((10, 'x'), (9, 'ix'), (5, 'v'), (4, 'iv'), (1, 'i')):
        while n >= v: s += c; n -= v
    return s


def setnum(r, v):
    global done
    t = r.find(W + 't'); v = int(v); v = str(v) if t.text.isdigit() else roman(v)
    assert re.fullmatch(r'\d+|[ivx]+', t.text), t.text
    if t.text == v: return
    if r.getparent().tag == W + 'ins': t.text = v
    else: swap([r], v)
    done += 1


done = 0
for p in body.iter(W + 'p'):
    key, res, on = None, [], False
    for r in list(p.iter(W + 'r')):
        it = r.find(W + 'instrText'); fc = r.find(W + 'fldChar')
        if it is not None and 'PAGEREF' in (it.text or ''): key = re.search(r'PAGEREF (\S+)', it.text)[1]
        elif fc is not None and fc.get(W + 'fldCharType') == 'separate' and key: on = True
        elif fc is not None and fc.get(W + 'fldCharType') == 'end':
            if on and key in PG and res: assert len(res) == 1, key; setnum(res[0], PG[key])
            key, on, res = None, False, []
        elif on and r.find(W + 't') is not None and r.getparent().tag != W + 'del': res.append(r)
for p in lof:
    m = re.match(r'Figure ([\d.]+)\xa0 .*?\d+$', ltxt(p))
    if m and '_LumFig' + m[1].replace('.', '_') in PG: split_runs(p); setnum(live(p)[-1], PG['_LumFig' + m[1].replace('.', '_')])
print('page numbers', done)

ids = [e.get(W + 'id') for e in root.iter(W + 'ins', W + 'del', W + 'pPrChange')]; assert len(ids) == len(set(ids))
bms = [e.get(W + 'name') for e in root.iter(W + 'bookmarkStart')]; assert len(bms) == len(set(bms))
left = [ltxt(p) for p in body.iter(W + 'p') if re.search(r'Figures? (9\.\d|1\d)', ltxt(p))]; assert left == [], left
new = {'word/document.xml': etree.tostring(root, xml_declaration=True, encoding='UTF-8', standalone=True), 'word/_rels/document.xml.rels': rels.encode()}
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist(): out.writestr(it, new.get(it.filename, z.read(it.filename)))
for f, d in media.items(): out.writestr(f, d)
out.close(); print('ok', len(ids))
