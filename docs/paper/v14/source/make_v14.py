"""v13 -> v14, every document.xml edit tracked (author Claude).
Usage: python -I -X utf8 make_v14.py v13.docx v14.docx make_v13.py gantt.xlsx"""
import sys, re, copy, zipfile, os, difflib
from functools import reduce
from lxml import etree

src, dst, helpers, xlsx = sys.argv[1:5]
assert not os.path.exists(dst), dst
h = open(helpers, encoding='utf8').read()  # edit helpers come from make_v13.py
exec('\n'.join(l for l in h.splitlines() if re.match(r'(W|RN|XS) = ', l)))
exec(h[h.index('_id = ['):h.index('BM = {}')])
exec(h[h.index('def mark_row'):h.index('\nmark_row(rows[9]')])
_id[0] = 950000
z = zipfile.ZipFile(src)
root = etree.fromstring(z.read('word/document.xml'))
body = root.find(W + 'body')


def ins_of(rs):
    i = tr('ins')
    for r in rs: i.append(r)
    return i


_mk = mkrun


def mkrun(rpr, *parts):  # never copy an old formatting revision into new runs
    if rpr is not None:
        rpr = copy.deepcopy(rpr)
        for c in rpr.findall(W + 'rPrChange'): rpr.remove(c)
    return _mk(rpr, *parts)


def isolate_at(p, a, b):  # as in v13, but split pieces keep their rPrChange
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


def wsub(p, old, new):  # as in v13, plus pure insertions
    split_runs(p); base = ltxt(p).find(old); assert base >= 0, old
    a, b = re.findall(r'\S+|\s+', old), re.findall(r'\S+|\s+', new)
    for tag, i, j, k, l in reversed(difflib.SequenceMatcher(None, a, b, False).get_opcodes()):
        if tag == 'equal': continue
        x = ''.join(b[k:l]); s = base + len(''.join(a[:i]))
        if tag == 'insert':
            q = isolate_at(p, s - 1, s)[-1]; insert_after(q, mkrun(q.find(W + 'rPr'), x)); continue
        swap(isolate_at(p, s, s + len(''.join(a[i:j]))), x)


def del_par(p):
    delete([r for r in p.iter(W + 'r') if r.getparent().tag != W + 'del']); mark_par(p, 'del')


ltx = lambda p: ''.join(t.text or '' for t in p.iter(W + 't'))
ALL = list(body.iter(W + 'p'))


def find(s, pre=False, n=1):
    m = [p for p in ALL if (ltx(p).startswith(s) if pre else s in ltx(p))]
    assert len(m) == n, (s, len(m))
    return m[0] if n == 1 else m


# ---------- names
sub(find('Mr. Ricson M Ricardo'), 'Ricson M Ricardo', 'Ricson M. Ricardo')
sub(find('Mr. Ricardo M. Ricson'), 'Ricardo M. Ricson', 'Ricson M. Ricardo')

# ---------- related literature, checked against the sources
wsub(find('further supported by Wijaya'), 'relying on manual bookkeeping face', 'relying on manual systems face')
p = find('as seen in the study of Mulya')
wsub(p, 'Mulya and Sari (2024)', 'Rahmat et al. (2024)')
wsub(p, 'This technology minimizes manual effort and reduces data-entry errors by automating the link between the identity of the borrower and the library asset',
     'Automated web-based transactions likewise minimize manual effort and reduce data-entry errors, and barcode scanning links the identity of the borrower to the library asset')
p = find('such as JavaScript, Tailwind')
wsub(p, 'are increasingly built on robust web technologies, such as JavaScript, Tailwind CSS, TypeScript, or PostgreSQL, to ensure structured and secure development (Rajee et al., 2022; Wijaya et al., 2025).',
     'are increasingly built as web applications (Rajee et al., 2022) on robust technologies, such as PHP, MySQL, JavaScript, or the Laravel framework, to ensure structured and secure development (Pebrian & Gunanto, 2025; Wijaya et al., 2025). Lumina follows the same web-based approach using TypeScript, Tailwind CSS, and PostgreSQL.')
wsub(p, 'which comprises registration and circulation within the university, is the most effective way to meet the needs of diverse users',
     'which comprises modules such as registration, cataloging, and circulation, is an effective way to meet the needs of diverse users in school libraries')
wsub(find('Guided by the Technology Acceptance'), 'Guided by the Technology Acceptance Model (TAM), the researchers found that tailored web applications can achieve effectiveness rates as high as 97.48% when they focus on usability and reliability.',
     'Guided by the Technological Acceptance Theory and the Diffusion of Innovation Theory, the researchers reported that their web application achieved a 97.48% effectiveness rate, with high scores in usability, reliability, and security.')
wsub(find('Library automation and its impact on services: a case study', True), 'a case study of the central library (2025)',
     'A case study of the Central Library, Sido Kanhu Murmu University (SKMU), Dumka, Jharkhand (2025)')
wsub(find('(Sujana & Putu, 2025)'), '(Sujana & Putu, 2025)', '(Nag, 2025)')
for p in find('monitoring: Patron information in', n=2): sub(p, 'Patron information', 'Student information')

# ---------- references
p = find('Gito, J., et al.', True)
sub(p, 'Gito, J., et al.', 'Gito, E. G., Adra, J. B., Delos Santos, M. N., Ramos, A. P. L., & Sarmiento, J. R.')
sub(p, '1648-1651', '1645-1654')
sub(find('Facunla, H. L.', True), '(3). ', '(3), 124-130. ')
p = find('Rajee, A.', True)
sub(p, 'Nushera Islam, M. S.', 'Tajrin, N., Akter, S., Islam, M. S.')
t = isolate(p, 'Library Hi Tech News'); delete(t); insert_after(t[-1], mkrun(None, '(Technical report). Comilla University'))
k = ltxt(p).index('system. ') + 6
delete(isolate_at(p, k, k + 1))  # "system (Technical report). Comilla University."
mulya, wayal = find('Mulya, N.', True), find('Wayal, R. S.', True)
rels = z.read('word/_rels/document.xml.rels').decode()
_r = [900]


def newref(after, *parts, url):
    global rels
    _r[0] += 1; rid = f'rId{_r[0]}'; assert f'"{rid}"' not in rels
    rels = rels.replace('</Relationships>', f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="{url}" TargetMode="External"/></Relationships>')
    q = etree.Element(W + 'p'); q.append(copy.deepcopy(ppr(wayal))); e = ppr(q)
    for c in e.findall(W + 'pPrChange'): e.remove(c)
    mark_par(q, 'ins'); it = etree.Element(W + 'rPr'); etree.SubElement(it, W + 'i')
    q.append(ins_of([mkrun(it if n % 2 else None, x) for n, x in enumerate(parts)]))
    hl = copy.deepcopy(wayal.find(W + 'hyperlink')); hl.set(RN + 'id', rid)
    r = hl.find(W + 'r'); r.find(W + 't').text = url; hl.remove(r); hl.append(ins_of([r])); q.append(hl)
    after.addnext(q)


newref(find('Mendiola, V. J.', True), 'Nag, D. S. (2025). Library automation and its impact on services: A case study of the Central Library, Sido Kanhu Murmu University (SKMU), Dumka, Jharkhand. ',
       'International Journal of Research in Library Science, 11', '(4), 191-205. ', url='https://doi.org/10.26761/IJRLS.11.4.2025.1987')
newref(find('Pebrian, R.', True), 'Rahmat, Mulya, N., & Sari, I. W. (2024). Web-based library information system application with QR code support (case study at SMK Negeri 1 Tambusai). ',
       'Jukoti-Journal of Computer and Technology, 1', '(1), 15-23. ', url='https://doi.org/10.68468/jukoti.v1i1.3')
newref(wayal, 'Wijaya, R. D., Rais, N. A. R., & Rokhmah, S. (2025). The implementation of a web-based library management information system using barcodes at Al-Islam Vocational High School Surakarta: A research and development (R&D) approach. ',
       'Journal of Artificial Intelligence and Engineering Applications, 4', '(3), 2488-2501. ', url='https://doi.org/10.59934/jaiea.v4i3.1199')
del_par(mulya)

# ---------- technical vitae: one SAP row and one JAVA row per proponent
cells = lambda r: [ltx(c) for c in r.findall(W + 'tc')]
rows = lambda t: t.findall(W + 'tr')
T = [t for t in body.iter(W + 'tbl') if 'Level of Competency' in ltx(t)]; assert len(T) == 5


def del_row(r):
    mark_row(r, 'del')
    for p in r.iter(W + 'p'): delete(live(p)); mark_par(p, 'del')


def cell(r, n, old, new): sub(r.findall(W + 'tc')[n].find(W + 'p'), old, new)


def add_row(after, vals):
    n = copy.deepcopy(after)
    for e in n.iter():
        for a in [a for a in e.attrib if 'paraId' in a or 'textId' in a]: del e.attrib[a]
    for e in n.findall(W + 'trPr/' + W + 'ins'): e.getparent().remove(e)
    for c, v in zip(n.findall(W + 'tc'), vals):
        p = c.find(W + 'p'); rp = live(p)[0].find(W + 'rPr')
        for e in list(p):
            if e.tag != W + 'pPr': p.remove(e)
        for e in p.iter(W + 'ins'): e.getparent().remove(e)
        p.append(ins_of([mkrun(rp, v)])); mark_par(p, 'ins')
    mark_row(n, 'ins'); after.addnext(n); return n


for t in (T[0], T[4]):  # Dadea, Tolentino
    a, b = rows(t)[1:3]; assert cells(a) == ['SAP', 'Beginner', '2025'] and cells(b) == ['SAP', 'Advance', '2025']
    cell(b, 1, 'Advance', 'Advanced'); del_row(a)
r = rows(T[2])[1]; assert cells(r)[0].startswith('ESP32')  # Neri
add_row(add_row(r, ['SAP', 'Beginner', '2025']), ['JAVA', 'Beginner', '2023'])
K = list(body); j = K.index(T[2])  # two blank lines go so the two new rows stay on the page
for q in (K[j + 2], K[j - 7]):
    assert q.tag == W + 'p' and not ltx(q).strip(); del_par(q)
r = rows(T[3])[1]; assert cells(r) == cells(rows(T[3])[2]) == ['JAVA', 'Beginner', '2023']  # Resurreccion
cell(r, 0, 'JAVA', 'SAP'); cell(r, 2, '2023', '2025')

# ---------- Gantt chart, native table on a landscape page
N = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
x = zipfile.ZipFile(xlsx); X = lambda f: etree.fromstring(x.read('xl/' + f))
ss = [''.join(t.text or '' for t in si.iter(N + 't')) for si in X('sharedStrings.xml')]
st = X('styles.xml')
fills = [f.find(N + 'patternFill/' + N + 'fgColor') for f in st.find(N + 'fills')]
xfs = [int(e.get('fillId')) for e in st.find(N + 'cellXfs')]
col = lambda ref: reduce(lambda a, c: a * 26 + ord(c) - 64, re.match('[A-Z]+', ref)[0], 0)
G, lab = {}, {}
for c in X('worksheets/sheet1.xml').iter(N + 'c'):
    rw = int(re.search(r'\d+', c.get('r'))[0]); v = c.find(N + 'v')
    if v is not None and v.text: lab[rw, col(c.get('r'))] = ss[int(v.text)].strip()
    f = fills[xfs[int(c.get('s', 0))]]
    if f is not None and f.get('rgb') in ('FFFFFF00', 'FF1E16B6'): G[rw, col(c.get('r'))] = f.get('rgb')[2:]
E, F, L = col('E'), col('F'), col('AW'); assert L - F + 1 == 44
fix = lambda t: t.replace('system,product, nd/or', 'system, product, and/or')
LW, CW = 2652, 234; TW = LW + 44 * CW


def el(tag, **kw):
    e = etree.Element(W + tag)
    for k, v in kw.items(): e.set(W + k, str(v))
    return e


def gcell(w, span=1, fill=None, text='', size=16):
    c = el('tc'); pr = el('tcPr'); c.append(pr); pr.append(el('tcW', w=w, type='dxa'))
    if span > 1: pr.append(el('gridSpan', val=span))
    if fill: pr.append(el('shd', val='clear', color='auto', fill=fill))
    pr.append(el('vAlign', val='center'))
    p = el('p'); e = ppr(p); e.append(el('spacing', before=0, after=0, line=240, lineRule='auto')); e.append(el('jc', val='center'))
    m = el('rPr'); m.append(tr('ins')); m.append(el('sz', val=size if text else 4)); e.append(m)
    if text:
        rp = el('rPr')
        for q in (el('b'), el('sz', val=size), el('szCs', val=size)): rp.append(q)
        p.append(ins_of([mkrun(rp, text)]))
    c.append(p); return c


def grow(height, cs):
    r = el('tr'); tp = el('trPr'); tp.append(el('cantSplit')); tp.append(el('trHeight', val=height)); tp.append(tr('ins')); r.append(tp)
    for c in cs: r.append(c)
    return r


tb = el('tbl'); pr = el('tblPr'); tb.append(pr); pr.append(el('tblW', w=TW, type='dxa')); pr.append(el('jc', val='center'))
bd = el('tblBorders'); pr.append(bd)
for s in ('top', 'left', 'bottom', 'right', 'insideH', 'insideV'): bd.append(el(s, val='single', sz=4, space=0, color='000000'))
pr.append(el('tblLayout', type='fixed')); mr = el('tblCellMar'); pr.append(mr)
for s in ('left', 'right'): mr.append(el(s, w=15, type='dxa'))
gr = el('tblGrid'); tb.append(gr)
for w in [LW] + [CW] * 44: gr.append(el('gridCol', w=w))
tb.append(grow(340, [gcell(LW, text='MONTH')] + [gcell(4 * CW, 4, text=lab[7, F + 4 * m], size=13) for m in range(11)]))
tb.append(grow(300, [gcell(LW, text=lab[8, E]), gcell(44 * CW, 44)]))
n = 0
for rw in range(9, 26):
    if (rw, E) not in lab: continue
    t = fix(lab[rw, E]); n += 1
    if rw in (9, 14): tb.append(grow(340, [gcell(LW, text=t), gcell(44 * CW, 44)])); continue
    tb.append(grow(430, [gcell(LW, text=t)] + [gcell(CW, fill=G.get((rw, c))) for c in range(F, L + 1)]))
assert n == 12, n
K = list(body); i = [j for j, e in enumerate(K) if ltx(e).strip() == 'Gantt Chart']; assert len(i) == 1; i = i[0]
brk, head, blank, res = K[i - 1], K[i], K[i + 1], K[i + 2]
assert brk.find('.//' + W + 'br') is not None and not ltx(brk) and not ltx(blank) and ltx(res) == 'Resources'
main = [s for s in body.iter(W + 'sectPr') if s.find(W + 'pgNumType') is not None and s.find(W + 'pgNumType').get(W + 'start') == '1']; assert len(main) == 1
main = main[0]
land = [s for s in body.iter(W + 'sectPr') if s.find(W + 'pgSz').get(W + 'orient') == 'landscape'][0]


def sect(s):
    q = el('p'); e = ppr(q); e.append(el('spacing', before=0, after=0, line=240, lineRule='auto'))
    m = el('rPr'); m.append(tr('ins')); m.append(el('sz', val=4)); e.append(m)
    s = copy.deepcopy(s)
    for c in s.findall(W + 'sectPrChange'): s.remove(c)
    for a in list(s.attrib): del s.attrib[a]
    e.append(s); return q


del_par(brk); brk.addnext(sect(main)); main.remove(main.find(W + 'pgNumType'))
head.addnext(tb); tb.addnext(sect(land))
mark_par(blank, 'del'); split_runs(res); delete([r for r in res.iter(W + 'r') if r.find(W + 'br') is not None])

# ---------- page numbers in the contents pages and lists (PAGEREF results)
PG = __import__('json').load(open(sys.argv[5])) if len(sys.argv) > 5 else {}
done = 0
for p in ALL:
    key = None; res = []; on = False
    for r in p.iter(W + 'r'):
        it = r.find(W + 'instrText'); fc = r.find(W + 'fldChar')
        if it is not None and 'PAGEREF' in (it.text or ''): key = re.search(r'PAGEREF (\S+)', it.text)[1]
        elif fc is not None and fc.get(W + 'fldCharType') == 'separate' and key: on = True
        elif fc is not None and fc.get(W + 'fldCharType') == 'end':
            if on and key in PG and res and res[0].find(W + 't').text.isdigit():
                assert len(res) == 1, key
                if res[0].find(W + 't').text != str(PG[key]):
                    if res[0].getparent().tag == W + 'ins': res[0].find(W + 't').text = str(PG[key])
                    else: swap(res, str(PG[key]))
                    done += 1
            key, on, res = None, False, []
        elif on and r.find(W + 't') is not None and r.getparent().tag != W + 'del': res.append(r)
for p in ALL:
    m = re.match(r'(Figure|Table) ([\d.]+)  .*?(\d+)$', ltx(p))
    if not m or m[1] != 'Figure' or not PG or p.find('.//' + W + 'tab') is None or ltx(p).startswith('Figure ' + m[2] + '  ') is False: continue
    if '_LumFig' + m[2].replace('.', '_') not in PG: continue
    v = str(PG['_LumFig' + m[2].replace('.', '_')]); n = live(p)[-1]
    if n.find(W + 't').text != v:
        assert n.find(W + 't').text.isdigit(), ltx(p)
        if n.getparent().tag == W + 'ins': n.find(W + 't').text = v
        else: swap([n], v)
        done += 1
print('page numbers', done)

ser = lambda e: etree.tostring(e, xml_declaration=True, encoding='UTF-8', standalone=True)
ids = [e.get(W + 'id') for e in root.iter(W + 'ins', W + 'del') if int(e.get(W + 'id')) >= 950000]; assert len(ids) == len(set(ids))
new = {'word/document.xml': ser(root), 'word/_rels/document.xml.rels': rels.encode()}
out = zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED)
for it in z.infolist(): out.writestr(it, new.get(it.filename, z.read(it.filename)))
out.close(); print('ok', len(ids))
