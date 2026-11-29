"""Storyboard wireframes (Figure 2 to 2.25). Usage: python storyboard.py OUTDIR  -> writes editable .drawio files.
Each entry: number, caption title, drawing function, text, requirement numbers, next screen. (n) in the text matches the black callouts."""
import html, os, sys

BASE = 'html=1;whiteSpace=wrap;fontFamily=Arial;'
BLK, DRK, MID, LGT, PALE = '#000000', '#595959', '#A6A6A6', '#D9D9D9', '#F2F2F2'
W, H, SB, HD = 720, 396, 124, 34   # canvas, sidebar width, header height


class S:
    def __init__(s): s.c = []; s.n = 1

    def cell(s, style, x, y, w, h, text=''):
        s.n += 1; v = html.escape(html.escape(text, quote=False).replace('\n', '<br>'), quote=True)
        s.c.append(f'<mxCell id="c{s.n}" value="{v}" style="{BASE}{style}" vertex="1" parent="1"><mxGeometry x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" as="geometry"/></mxCell>')

    def box(s, x, y, w, h, text='', fill='#FFFFFF', stroke=MID, size=11, bold=0, align='center', color=BLK, arc=4, va='middle', sw=1):
        s.cell(f'rounded=1;absoluteArcSize=1;arcSize={arc*2};fillColor={fill};strokeColor={stroke};strokeWidth={sw};fontSize={size};fontStyle={bold};align={align};verticalAlign={va};fontColor={color};spacingLeft={6 if align=="left" else 0};', x, y, w, h, text)

    def txt(s, x, y, w, text, size=11, bold=0, align='left', color=BLK, h=16):
        s.cell(f'text;fillColor=none;strokeColor=none;fontSize={size};fontStyle={bold};align={align};verticalAlign=middle;fontColor={color};spacing=0;spacingLeft=0;', x, y, w, h, text)

    def line(s, x1, y1, x2, y2, color=MID, dash=0):
        s.n += 1
        s.c.append(f'<mxCell id="c{s.n}" style="endArrow=none;html=1;strokeColor={color};strokeWidth=1;dashed={dash};" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="{x1:g}" y="{y1:g}" as="sourcePoint"/><mxPoint x="{x2:g}" y="{y2:g}" as="targetPoint"/></mxGeometry></mxCell>')

    def img(s, x, y, w, h, text=''):
        s.box(x, y, w, h, fill=LGT, arc=2); s.line(x, y, x + w, y + h); s.line(x, y + h, x + w, y)
        if text: s.box(x + w / 2 - len(text) * 3.6 - 4, y + h / 2 - 8, len(text) * 7.2 + 8, 16, text, fill=LGT, stroke='none')

    def qr(s, x, y, d, text='QR'): s.box(x, y, d, d, text, fill='#FFFFFF', stroke=BLK, bold=1, arc=1, sw=2)
    def circ(s, x, y, d, text='', fill=LGT): s.cell(f'ellipse;fillColor={fill};strokeColor={MID};fontSize=10;', x, y, d, d, text)
    def call(s, n, x, y): s.cell('ellipse;fillColor=#000000;strokeColor=#FFFFFF;fontColor=#FFFFFF;fontSize=11;fontStyle=1;spacing=0;', x - 5, y, 18, 18, str(n))
    def btn(s, x, y, w, text, pri=1, h=24): s.box(x, y, w, h, text, fill=DRK if pri else '#FFFFFF', stroke=DRK, bold=1, color='#FFFFFF' if pri else BLK)
    def field(s, x, y, w, text='', h=24): s.box(x, y, w, h, text, align='left', color=DRK)

    def sel(s, x, y, w, text, h=24): s.field(x, y, w, text, h); s.cell('triangle;direction=south;fillColor=#595959;strokeColor=none;', x + w - 14, y + h / 2 - 3, 8, 6)

    def lab(s, x, y, w, label, text, sel=0): s.txt(x, y, w, label); (s.sel if sel else s.field)(x, y + 17, w, text)

    def tabs(s, x, y, names, on=0, gap=4):
        for i, t in enumerate(names):
            w = len(t) * 6.2 + 18; s.box(x, y, w, 24, t, fill=LGT if i == on else '#FFFFFF', bold=int(i == on)); x += w + gap
        return x

    def badge(s, x, y, text, w=None): s.box(x, y, w or len(text) * 6 + 14, 16, text, fill=LGT, stroke='none', size=10, arc=8)

    def table(s, x, y, cols, rows, rh=24, size=11):
        """cols = [(title, width)]; a cell starting with '#' is a badge, '>' a button."""
        w = sum(c[1] for c in cols); s.box(x, y, w, 22 + rh * len(rows), arc=2); s.box(x, y, w, 22, fill=LGT, arc=2)
        cx = x
        for t, cw in cols: s.txt(cx + 6, y + 3, cw - 8, t, bold=1, size=10.5); cx += cw
        for i, r in enumerate(rows):
            ry = y + 22 + rh * i; cx = x
            if i: s.line(x, ry, x + w, ry, LGT)
            for v, (t, cw) in zip(r, cols):
                if v.startswith('#'): s.badge(cx + 5, ry + rh / 2 - 8, v[1:], min(cw - 8, len(v) * 6 + 8))
                elif v.startswith('>'): s.btn(cx + 4, ry + rh / 2 - 9, cw - 10, v[1:], 0, 18)
                elif v == '[]': s.img(cx + 6, ry + 3, (rh - 6) * .75, rh - 6)
                elif v: s.txt(cx + 6, ry + rh / 2 - 8, cw - 8, v, size=size)
                cx += cw

    def frame(s, active=None, title='', role='admin'):
        s.box(0, 0, W, H, stroke=DRK, arc=1, sw=1.5)
        if active is None: return
        s.box(0, 0, SB, H, fill=PALE, stroke=MID, arc=1); s.circ(8, 7, 20, '', DRK); s.txt(34, 4, 88, 'Lumina', 13, 1); s.txt(34, 17, 88, 'LMS Platform', 9.5, color=DRK)
        nav = {'admin': ['DAILY', 'Dashboard', 'Catalog', 'Circulation Desk', 'RECORDS', 'Borrowing Logs', 'Attendance Logs', 'MANAGE', 'Inventory', 'User Directory', 'ADMIN', 'Analytics', 'System Policies', 'Audit Logs'],
               'patron': ['DAILY', 'Dashboard', 'Catalog', 'RECORDS', 'My Borrowing', 'My Attendance']}[role]
        y = 40
        for t in nav:
            if t.isupper(): s.txt(10, y + 3, 110, t, 9.5, 1, color=DRK); y += 19; continue
            if t == active: s.box(5, y, SB - 10, 22, fill=LGT, stroke='none')
            s.box(11, y + 6, 10, 10, fill='#FFFFFF' if t != active else DRK, stroke=DRK, arc=2); s.txt(27, y + 3, 95, t, 11, int(t == active)); y += 23
        s.line(0, H - 40, SB, H - 40); s.circ(8, H - 32, 22); s.txt(36, H - 36, 86, 'User Name', 11, 1); s.txt(36, H - 22, 86, {'admin': 'Role', 'patron': 'Patron'}[role], 10, color=DRK)
        s.line(SB, HD, W, HD); s.txt(SB + 14, 9, 400, title, 13, 1); s.box(W - 60, 8, 18, 18, '', fill='#FFFFFF', arc=9); s.circ(W - 48, 6, 8, '', DRK); s.circ(W - 32, 7, 20)

    def modal(s, x, y, w, h, title):
        s.box(x + 4, y + 4, w, h, fill=LGT, stroke='none'); s.box(x, y, w, h, stroke=DRK, sw=1.5); s.txt(x + 12, y + 8, w - 40, title, 12, 1); s.txt(x + w - 24, y + 8, 14, '×', 14, 1, 'center'); s.line(x, y + 30, x + w, y + 30)

    def xml(s, name):
        return (f'<mxfile host="app.diagrams.net"><diagram name="{html.escape(name)}"><mxGraphModel grid="0" page="0" background="#FFFFFF"><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
                + ''.join(s.c) + '</root></mxGraphModel></diagram></mxfile>')


L = SB + 14; R = W - 14; CW = R - L     # content area


# ---------------------------------------------------------------- sign-in and onboarding
def login(s):
    s.frame(); s.txt(24, 14, 200, 'Lumina LMS', 15, 1); s.line(0, 44, W, 44)
    s.img(24, 64, 380, 240, 'Featured library books'); s.txt(24, 316, 380, 'STI College Alabang Library', 16, 1, h=24)
    s.txt(24, 342, 380, 'Reserve, borrow, and track library books with one library card.', 11, color=DRK)
    s.box(436, 90, 260, 200, stroke=MID); s.txt(456, 106, 220, 'Sign in', 15, 1, h=22); s.txt(456, 132, 220, 'Use your STI College Alabang\nMicrosoft account.', 11, color=DRK, h=34)
    s.btn(456, 182, 220, 'Sign in with Microsoft', h=32); s.call(1, 446, 174)
    s.box(456, 230, 220, 44, 'Only institutional Microsoft O365\naccounts are accepted.', fill=PALE, stroke='none', size=10.5); s.call(2, 446, 222)


def onboard(s):
    s.frame(); s.box(170, 14, 380, 368, stroke=MID); s.circ(345, 24, 28, '', LGT); s.txt(170, 56, 380, 'Complete Your Profile', 15, 1, 'center', h=20)
    s.txt(170, 77, 380, 'Provide your details to enable your digital library card.', 11, 0, 'center', DRK)
    for i, (a, b, d) in enumerate([('Home Address', 'House No., Street, Brgy, City', 0), ('Contact Number', 'e.g. 09123456789', 0), ('Patron Type', 'Student or Faculty', 1), ('Academic Program (students only)', 'Select your program', 1)]):
        s.lab(194, 100 + i * 50, 332, a, b, d)
    s.call(1, 180, 114); s.call(2, 180, 214); s.call(3, 180, 264)
    s.btn(194, 310, 332, 'Submit for Approval', h=28); s.call(4, 180, 306); s.txt(194, 348, 332, 'Return to Landing Page', 11, 0, 'center', DRK)


def pending(s):
    s.frame(); s.box(150, 16, 420, 364, stroke=MID); s.circ(345, 28, 30, '', LGT); s.txt(150, 64, 420, 'Activation Required', 15, 1, 'center', h=20)
    s.txt(150, 86, 420, 'Your account is currently pending approval.', 11, 0, 'center', DRK)
    s.txt(178, 112, 200, 'Verification Protocol', 12, 1)
    for i, (a, b) in enumerate([('Present your ID', 'Show your valid School ID to the Librarian for verification.'), ('Library Desk', 'Visit the main Library Circulation Desk during school hours.'), ('Instant Activation', 'Once verified, the librarian will activate your access immediately.')]):
        y = 134 + i * 50; s.box(178, y, 364, 44, fill=PALE, stroke='none'); s.circ(188, y + 11, 22, str(i + 1), '#FFFFFF'); s.txt(220, y + 5, 320, a, 11, 1); s.txt(220, y + 22, 320, b, 10.5, color=DRK)
    s.call(1, 164, 126); s.box(178, 290, 364, 26, 'Status: PENDING', fill=LGT, stroke='none', bold=1); s.call(2, 164, 284)
    s.btn(178, 328, 176, 'Edit Info', 0, 28); s.call(3, 164, 322); s.btn(366, 328, 176, 'Return to Landing Page', 0, 28)


# ---------------------------------------------------------------- patron
def pdash(s):
    s.frame('Dashboard', 'Dashboard', 'patron')
    s.box(L, 42, 300, 150, fill=PALE); s.txt(L + 10, 47, 200, 'STI ALABANG  |  LIBRARY CARD', 10.5, 1); s.img(L + 10, 70, 60, 74, 'Photo')
    for i, t in enumerate(['Name: Patron Name', 'Program: BS Information Technology', 'Academic Year: 2026–2027', 'Card No.: LIB-000001']): s.txt(L + 80, 70 + i * 18, 160, t, 10)
    s.qr(L + 240, 108, 50); s.btn(L + 80, 163, 70, 'Flip card', 0, 20); s.btn(L + 156, 163, 70, 'Export', 0, 20); s.call(1, L - 8, 38)
    s.box(L + 312, 42, CW - 312, 70); s.txt(L + 322, 47, 240, 'Assistant Desk Shortcuts (Library Staff)', 11, 1)
    for i, t in enumerate(['Circulation', 'Attendance', 'Catalog']): s.btn(L + 322 + i * 82, 74, 76, t, 0)
    s.call(2, L + 304, 38); s.box(L + 312, 120, CW - 312, 72, fill=PALE); s.txt(L + 322, 126, 200, 'Announcement', 11, 1); s.txt(L + 322, 146, 240, 'Library notice for Patrons and Library Staff', 11, color=DRK); s.txt(R - 22, 125, 12, '×', 13, 1)
    cw = (CW - 20) / 3
    for i, (t, rows) in enumerate([('Current Borrows', ['Book Title A|Due Dec 05', 'Book Title B|Fine PHP 10']), ('Reservations', ['Book Title C|Ready', 'Book Title D|Queue #2']), ('Recent Attendance', ['Nov 28|In 9:02 AM', 'Nov 27|In 1:15 PM'])]):
        x = L + i * (cw + 10); s.box(x, 202, cw, 118); s.txt(x + 8, 206, cw - 60, t, 11, 1)
        for j, r in enumerate(rows):
            a, b = r.split('|'); s.txt(x + 8, 230 + j * 40, 100, a, 10.5); s.txt(x + 8, 245 + j * 40, 100, b, 10, color=DRK)
            if i == 1: s.btn(x + cw - 56, 233 + j * 40, 48, 'Cancel', 0, 20)
            if i == 2: s.txt(x + cw - 78, 237 + j * 40, 72, ['Out 11:30 AM', 'Out 3:40 PM'][j], 10, 0, 'right', DRK)
    s.call(3, L - 8, 198); s.call(4, L + cw + 4, 198)
    s.box(L, 328, CW, 58); s.txt(L + 8, 332, 200, 'Support & FAQs', 11, 1); s.sel(L + 8, 353, 268, 'How do I borrow a book?'); s.sel(L + 284, 353, CW - 292, 'What happens if a book is overdue?'); s.call(5, L - 8, 324)


def catalog(s):
    s.frame('Catalog', 'Catalog', 'patron'); s.field(L, 44, 250, 'Search by title, author, or ISBN...'); s.sel(L + 258, 44, 112, 'All Categories'); s.box(L + 378, 49, 26, 14, fill=DRK, arc=7); s.circ(L + 391, 50, 12, '', '#FFFFFF'); s.txt(L + 409, 48, 60, 'Available'); s.sel(R - 92, 44, 92, 'Sort books')
    s.call(1, L - 8, 38); s.call(2, L + 250, 38); s.call(3, L + 370, 38)
    cw = (CW - 30) / 4
    for i in range(4):
        x = L + i * (cw + 10); s.box(x, 82, cw, 264); s.img(x + 10, 92, cw - 20, 132, 'Cover'); s.txt(x + 10, 230, cw - 20, f'Book Title {"ABCD"[i]}', 12, 1); s.txt(x + 10, 247, cw - 20, 'Author', 11, color=DRK); s.txt(x + 10, 264, cw - 20, 'Category', 10.5, color=DRK)
        s.badge(x + 10, 284, ['2 / 3 available', '1 / 1 available', '0 / 2 available', '4 / 5 available'][i], cw - 20); s.btn(x + 10, 310, cw - 20, ['Reserve for Pickup', 'Reserve for Pickup', 'Join Waitlist', 'Reserve for Pickup'][i], i != 2, 26)
    s.call(4, L + 2, 278); s.call(5, L + 2, 304); s.call(6, L + 2 * cw + 22, 304); s.txt(L, 356, 200, 'Page 1 of 8', 11, color=DRK); s.btn(R - 116, 354, 54, 'Previous', 0); s.btn(R - 56, 354, 56, 'Next', 0)


def book(s):
    s.frame('Catalog', 'Catalog  ›  Book Details', 'patron'); s.box(L, 44, CW, 200); s.img(L + 12, 56, 126, 176, 'Cover'); x = L + 154
    s.txt(x, 56, 380, 'Book Title', 17, 1, h=24); s.txt(x, 82, 380, 'Author', 12, color=DRK); s.badge(x, 106, 'Available on shelf', 120); s.txt(x + 132, 106, 200, '2 of 3 copies available', 11); s.call(1, x - 14, 98)
    for i, (a, b) in enumerate([('Shelf location', 'Shelf A-5'), ('Section', 'CS Reference')]): s.txt(x + i * 150, 138, 140, a, 10.5, color=DRK); s.txt(x + i * 150, 154, 140, b, 12, 1)
    s.call(2, x - 14, 130); s.btn(x, 190, 160, 'Reserve for Pickup', h=30); s.btn(x + 170, 190, 130, 'Join Waitlist', 0, 30); s.call(3, x - 10, 182); s.txt(x + 308, 188, 110, 'Shown when no\ncopy is free', 10, color=DRK, h=34); s.call(4, x + 160, 182)
    s.txt(L, 254, 200, 'Description', 12, 1); s.box(L, 274, 340, 106, 'Book summary or description', fill=PALE, stroke='none', color=DRK)
    for i, (a, b) in enumerate([('ISBN', '9780132350884'), ('DDC', '005.1'), ('Category', 'Computer Science'), ('Published year', '2008')]):
        s.box(L + 352 + (i % 2) * 112, 274 + (i // 2) * 56, 104, 50); s.txt(L + 359 + (i % 2) * 112, 279 + (i // 2) * 56, 94, a, 10, color=DRK); s.txt(L + 359 + (i % 2) * 112, 297 + (i // 2) * 56, 98, b, 10.5, 1)
    s.call(5, L + 344, 266)


def myborrow(s):
    s.frame('My Borrowing', 'My Borrowing', 'patron'); s.tabs(L, 44, ['All', 'Active', 'Overdue', 'Returned', 'Settlements']); s.call(1, L - 8, 38)
    s.btn(R - 134, 44, 74, 'Export', 0); s.btn(R - 54, 44, 54, 'Print', 0); s.call(3, R - 144, 38)
    s.field(L, 78, 388, 'Search timeline, book, barcode...'); s.sel(R - 170, 78, 170, 'Sort: Borrowed – Newest'); s.call(2, L - 8, 72)
    s.table(L, 116, [('Resource', 180), ('Borrowed', 90), ('Timeline', 120), ('Status', 90), ('Penalty', CW - 480)], [['Book Title A', 'Nov 21', 'Due Dec 05', '#Active', '—'], ['Book Title B', 'Nov 01', 'Due Nov 15', '#Overdue', 'PHP 70'], ['Book Title C', 'Oct 10', 'Returned Oct 20', '#Returned', '—'], ['Book Title D', 'Sep 02', 'Returned Sep 18', '#Returned', 'PHP 10 Receivable'], ['Book Title E', 'Aug 11', 'Returned Aug 27', '#Returned', 'PHP 10 Paid']], 44)
    s.call(4, L + 384, 112); s.call(5, L + 474, 112)


def myattend(s):
    s.frame('My Attendance', 'My Attendance', 'patron'); s.lab(L, 42, 140, 'From', 'Select date', 1); s.lab(L + 150, 42, 140, 'To', 'Select date', 1); s.btn(L + 300, 59, 64, 'Apply'); s.btn(L + 370, 59, 90, 'Clear dates', 0); s.call(1, L - 8, 52)
    s.table(L, 100, [('Date', 150), ('Check In', 130), ('Check Out', CW - 280)], [['Nov 29, 2026', '8:45 AM', '#Still in library'], ['Nov 28, 2026', '9:02 AM', '11:30 AM'], ['Nov 27, 2026', '1:15 PM', '3:40 PM'], ['Nov 26, 2026', '10:20 AM', '#No Log Out'], ['Nov 25, 2026', '2:05 PM', '4:10 PM']], 44); s.call(2, L + 142, 96); s.call(3, L + 272, 96)
    s.txt(L, 356, 200, 'Page 1 of 3', 11, color=DRK); s.btn(R - 116, 354, 54, 'Previous', 0); s.btn(R - 56, 354, 56, 'Next', 0)


def notif(s):
    s.frame('', 'Notifications', 'patron'); s.tabs(L, 44, ['All', 'Unread', 'History']); s.call(2, L - 8, 38); s.sel(L + 200, 44, 130, 'All types')
    s.call(3, L + 192, 38); s.field(L, 78, 330, 'Search all notifications'); s.call(4, L - 8, 72)
    for i, (a, b) in enumerate([('Hold ready for pickup', 'Reservation'), ('Book due soon', 'Circulation'), ('Book returned', 'Circulation'), ('Library notice', 'System'), ('Reservation queued', 'Reservation')]):
        y = 112 + i * 46; s.box(L, y, 330, 40, fill=PALE if i < 2 else '#FFFFFF'); s.circ(L + 10, y + 14, 10, '', DRK if i < 2 else '#FFFFFF'); s.txt(L + 30, y + 4, 200, a, 11, 1); s.txt(L + 30, y + 20, 200, 'Short message and time', 10, color=DRK); s.badge(L + 246, y + 12, b, 76)
    s.btn(L, 350, 110, 'Clear unread', 0); s.btn(L + 118, 350, 100, 'Clear read', 0); s.call(5, L - 8, 344)
    s.modal(W - 232, 40, 222, 250, 'Notifications'); s.line(W - 51, 26, W - 51, 40, DRK); s.call(1, W - 240, 34)
    s.btn(W - 222, 78, 202, 'Mark all read', 0)
    for i in range(3): s.box(W - 222, 110 + i * 44, 202, 38, fill=PALE if i == 0 else '#FFFFFF'); s.txt(W - 212, 113 + i * 44, 180, ['Hold ready for pickup', 'Book due soon', 'Book returned'][i], 11, 1); s.txt(W - 212, 129 + i * 44, 180, 'Short message and time', 10, color=DRK)
    s.btn(W - 222, 252, 202, 'Expand Activity Log')


def profile(s):
    s.frame('', 'My Profile', 'patron'); s.box(L, 44, 180, 220); s.circ(L + 40, 58, 100, 'Photo'); s.btn(L + 20, 172, 140, 'Change photo', 0); s.btn(L + 20, 202, 140, 'Remove photo', 0); s.txt(L + 20, 234, 140, 'Upload and crop', 10.5, 0, 'center', DRK); s.call(1, L - 8, 38)
    for i, (a, b) in enumerate([('Full Name', 'Patron Name'), ('Patron ID', '02000000000'), ('Official Email', 'name@alabang.sti.edu.ph'), ('Contact Number', '09XXXXXXXXX'), ('Residential Address', 'House No., Street, Brgy, City'), ('Academic Program', 'BS Information Technology')]):
        x = L + 194 + (i % 2) * 192; y = 44 + (i // 2) * 50; s.txt(x, y, 180, a); s.box(x, y + 17, 182, 24, b, fill=PALE, align='left')
    s.call(2, L + 186, 54); s.txt(L + 194, 196, 180, 'Account Status'); s.badge(L + 194, 216, 'Active', 70); s.call(3, L + 180, 215)
    s.box(L, 276, 270, 100); s.txt(L + 12, 284, 240, 'Current Membership', 12, 1); s.txt(L + 12, 306, 240, 'Patron', 12); s.txt(L + 12, 326, 240, 'Role shown for the signed-in account', 10.5, color=DRK); s.call(4, L - 8, 270)
    s.box(L + 282, 276, CW - 282, 100); s.txt(L + 294, 284, 240, 'Account Access', 12, 1); s.txt(L + 294, 304, 270, 'Account credentials are managed by the school\nsystem. Contact the administrator for security\nconcerns.', 10.5, color=DRK, h=48); s.call(5, L + 274, 270)


# ---------------------------------------------------------------- circulation
def adash(s):
    s.frame('Dashboard', 'Dashboard'); s.box(L, 42, CW, 20, 'Live activity feed: latest library events', fill=PALE, stroke='none', align='left', size=10.5); s.call(1, L - 10, 36)
    cw = (CW - 30) / 4
    s.txt(L, 68, 200, 'Action Center', 12, 1); w3 = (CW - 20) / 3
    for i, (a, b) in enumerate([('Card Applications', '4'), ('Overdue Borrows', '6'), ('Holds Ready', '3')]): s.box(L + i * (w3 + 10), 88, w3, 36); s.txt(L + i * (w3 + 10) + 12, 98, 120, a, 11, 1); s.badge(L + i * (w3 + 10) + w3 - 40, 98, b, 28)
    s.call(2, L - 8, 82)
    for i, (a, b) in enumerate([("Today's Visitors", '128'), ('Active Borrows', '57'), ('Inventory', '2,340'), ('User Directory', '815')]): s.box(L + i * (cw + 10), 134, cw, 58, fill=PALE); s.txt(L + i * (cw + 10) + 12, 140, 120, a, 11, color=DRK); s.txt(L + i * (cw + 10) + 12, 160, 100, b, 18, 1, h=24)
    s.call(3, L - 8, 128); s.txt(L, 200, 300, 'Recently Cataloged Books', 12, 1); c6 = (CW - 50) / 6
    for i in range(6): s.img(L + i * (c6 + 10), 220, c6, 72); s.txt(L + i * (c6 + 10), 294, c6, 'Book Title', 10.5, 1); s.txt(L + i * (c6 + 10), 308, c6, 'Author', 10, color=DRK)
    s.call(4, L - 8, 214); s.box(L, 336, CW, 44); s.txt(L + 12, 350, 200, 'My Library Card', 12, 1); s.btn(R - 92, 346, 80, 'Show card', 0); s.call(5, L - 8, 330)


def step(s, names, on):
    x = L; w = CW / len(names)
    for i, t in enumerate(names):
        s.circ(x + w * i + 4, 80, 20, str(i + 1), LGT if i != on else MID); s.txt(x + w * i + 30, 82, w - 34, t, 11, int(i == on))


def checkout(s):
    s.frame('Circulation Desk', 'Circulation Desk'); s.tabs(L, 44, ['Checkout', 'Return']); s.call(1, L - 8, 38); step(s, ['Library card', 'Book / Item', 'Review checkout'], 2)
    s.box(L, 110, 250, 272); s.txt(L + 12, 116, 220, 'Scan library card / Scan item', 12, 1); s.txt(L + 12, 140, 220, 'Card or Patron ID'); s.field(L + 12, 158, 160, 'Scan or type'); s.btn(L + 178, 158, 60, 'Process'); s.call(2, L - 8, 134)
    s.txt(L + 12, 192, 220, 'Item QR code'); s.field(L + 12, 210, 160, 'Scan or type'); s.btn(L + 178, 210, 60, 'Verify'); s.call(3, L - 8, 186); s.txt(L + 12, 246, 220, 'Camera QR scanner (optional)', 11, 1); s.img(L + 12, 266, 226, 76, 'Camera view'); s.btn(L + 12, 350, 226, 'Start camera', 0); s.call(4, L - 8, 244)
    x = L + 262; w = CW - 262; s.box(x, 110, w, 148); s.txt(x + 12, 116, w, 'Review Checkout', 12, 1)
    for i, (a, b) in enumerate([('Borrower', 'Patron Name'), ('Patron ID', '02000000000'), ('Book / Item', 'Book Title A'), ('Item ID', 'ACC-00001'), ('Due date', 'Dec 13, 2026')]): s.txt(x + 12, 138 + i * 22, 100, a, 11, color=DRK); s.txt(x + 120, 138 + i * 22, 180, b, 11, 1); s.line(x + 12, 157 + i * 22, x + w - 12, 157 + i * 22, LGT)
    s.call(5, x - 8, 104); s.box(x, 266, w, 80, fill=PALE); s.txt(x + 12, 270, w - 20, 'Borrowing restrictions', 11, 1); s.txt(x + 12, 286, w - 20, 'Overdue books: 1     Receivable fines: PHP 10', 10.5); s.field(x + 12, 308, w - 112, 'Override reason'); s.btn(x + w - 92, 308, 80, 'Override', 0); s.call(6, x - 8, 260)
    s.btn(x, 354, 70, 'Back', 0, 28); s.btn(x + 80, 354, w - 80, 'Confirm Checkout', h=28); s.call(7, x + 72, 346)


def ret(s):
    s.frame('Circulation Desk', 'Circulation Desk'); s.tabs(L, 44, ['Checkout', 'Return'], 1); s.call(1, L - 8, 38); step(s, ['Book / Item', 'Review return'], 1)
    s.box(L, 110, 250, 120); s.txt(L + 12, 116, 220, 'Scan item', 12, 1); s.txt(L + 12, 140, 220, 'Item QR code'); s.field(L + 12, 158, 160, 'Scan or type'); s.btn(L + 178, 158, 60, 'Process'); s.txt(L + 12, 194, 220, 'No library card is needed for a return.', 10.5, color=DRK); s.call(2, L - 8, 134)
    s.box(L, 240, 250, 142); s.txt(L + 12, 246, 220, 'Review Return', 12, 1)
    for i, (a, b) in enumerate([('Borrower', 'Patron Name'), ('Book / Item', 'Book Title A'), ('Due date', 'Nov 15, 2026')]): s.txt(L + 12, 268 + i * 22, 80, a, 11, color=DRK); s.txt(L + 96, 268 + i * 22, 150, b, 11, 1)
    s.btn(L + 12, 344, 226, 'Confirm Return', h=28); s.call(3, L - 8, 234)
    x = L + 262; w = CW - 262; s.modal(x, 110, w, 178, 'Overdue Penalty Settlement'); s.txt(x + 12, 146, 180, 'Fine amount'); s.txt(x + 120, 144, 160, 'PHP 70.00', 15, 1, h=20); s.txt(x + 12, 170, 100, 'Remarks'); s.box(x + 12, 188, w - 24, 30, 'Required when a fine is condoned', align='left', color=DRK); s.call(4, x - 8, 104)
    s.btn(x + 12, 226, w - 24, 'Mark as Paid (PHP 70.00)', h=24); s.btn(x + 12, 256, 136, 'Return Only (Pay Later)', 0); s.btn(x + 156, 256, w - 168, 'Mark as Condoned', 0); s.call(5, x + 2, 220)
    s.box(x, 300, w, 82, fill=PALE); s.txt(x + 12, 306, 250, 'Return Complete', 12, 1); s.txt(x + 12, 326, 280, 'Hold Fulfillment: Place on Hold Shelf', 11); s.txt(x + 12, 342, 280, 'Reserved Patron: next in the queue', 11, color=DRK); s.btn(x + w - 104, 352, 92, 'New return', 0); s.call(6, x - 8, 294)


def logs(s):
    s.frame('Borrowing Logs', 'Borrowing Logs'); s.tabs(L, 44, ['All', 'Active', 'Overdue', 'Returned', 'Settlements']); s.call(1, L - 8, 38)
    s.field(L, 78, 388, 'Search timeline, borrower, book, barcode...'); s.sel(R - 170, 78, 170, 'Sort: Priority order'); s.call(2, L - 8, 72)
    s.table(L, 116, [('Borrower', 108), ('Resource', 104), ('Borrowed', 66), ('Timeline', 104), ('Status', 72), ('Penalty', CW - 454)], [['Patron Name\n02000000000', 'Book Title A\nAuthor', 'Nov 21', 'Due Dec 05', '#Active', ''], ['Patron Name\n02000000001', 'Book Title B\nAuthor', 'Nov 01', 'Due Nov 15', '#Overdue', ''], ['Patron Name\n02000000002', 'Book Title C\nAuthor', 'Oct 10', 'Returned Oct 20', '#Returned', '—'], ['Patron Name\n02000000003', 'Book Title D\nAuthor', 'Sep 02', 'Returned Sep 18', '#Returned', ''], ['Patron Name\n02000000004', 'Book Title E\nAuthor', 'Aug 11', 'Returned Aug 27', '#Returned', 'PHP 10 Paid']], 46, 10.5)
    x = L + 458; s.btn(x, 151, 100, 'Return / Settle', 0, 20); s.txt(x + 2, 187, 100, 'PHP 70 Receivable', 10); s.btn(x, 205, 100, 'Return / Settle', 0, 20); s.txt(x + 2, 279, 100, 'PHP 10 Receivable', 10); s.btn(x, 297, 100, 'Settle', 0, 20)
    s.call(3, L + 376, 112); s.call(4, L + 450, 112); s.call(5, x - 10, 196)


def attend(s):
    s.frame('Attendance Logs', 'Attendance Logs'); s.box(L, 42, CW, 110, fill=PALE); s.txt(L + 12, 47, 200, 'Gate Attendance Scanner', 12, 1); s.tabs(L + 12, 70, ['Check-In', 'Check-Out']); s.call(1, L - 8, 38); s.tabs(L + 190, 70, ['Scan QR', 'Enter ID']); s.call(2, L + 182, 62)
    s.field(L + 12, 104, 190, 'Card or patron ID'); s.btn(L + 210, 104, 120, 'Log attendance'); s.txt(L + 12, 131, 340, 'Card ready: LIB-000001', 10.5, color=DRK); s.img(R - 198, 52, 186, 64, 'Camera'); s.btn(R - 198, 122, 186, 'Check in', h=22); s.call(3, R - 208, 116)
    s.field(L, 162, 180, 'Search patron name or ID')
    s.sel(L + 188, 162, 100, 'From'); s.sel(L + 294, 162, 100, 'To'); s.sel(R - 170, 162, 170, 'Sort: Check-in (newest)'); s.call(4, L - 8, 156)
    s.table(L, 196, [('User', 190), ('Date', 110), ('Check In', 120), ('Check Out', CW - 420)], [['Patron Name   02000000000', 'Nov 29, 2026', '9:10 AM', '#Still in library'], ['Patron Name   02000000001', 'Nov 29, 2026', '8:45 AM', '10:05 AM'], ['Patron Name   02000000002', 'Nov 28, 2026', '1:15 PM', '3:40 PM'], ['Patron Name   02000000003', 'Nov 28, 2026', '4:30 PM', '#No Log Out']], 40, 10.5); s.call(5, L + 412, 192)


# ---------------------------------------------------------------- administration
def inv(s):
    s.frame('Inventory', 'Inventory'); s.field(L, 44, 210, 'Search books'); s.call(1, L - 8, 38); s.sel(L + 218, 44, 84, 'Filters'); s.call(2, L + 210, 38); s.btn(R - 238, 44, 130, 'Batch Operations', 0); s.call(3, R - 248, 38); s.btn(R - 100, 44, 100, '+ Add Book'); s.call(4, R - 108, 38)
    s.table(L, 82, [('', 36), ('Title', 118), ('Author', 92), ('ISBN', 100), ('Category', 84), ('Copies', 54), ('Status', CW - 484)], [['[]', f'Book Title {c}', 'Author', '9780132350884', 'Category', v, b] for c, v, b in [('A', '2 / 3', '#Available'), ('B', '1 / 1', '#Available'), ('C', '0 / 2', '#Out of Stock'), ('D', '4 / 5', '#Available'), ('E', '1 / 2', '#Available')]], 48, 10.5); s.call(5, L + 422, 78)
    s.txt(L, 358, 200, 'Page 1 of 24', 11, color=DRK); s.btn(R - 116, 356, 54, 'Previous', 0); s.btn(R - 56, 356, 56, 'Next', 0)


def addbook(s):
    s.frame('Inventory', 'Inventory  ›  Add Book'); s.box(L, 42, CW, 38, fill=PALE); s.txt(L + 10, 53, 110, 'ISBN Quick Lookup', 11, 1); s.field(L + 124, 49, 330, 'Enter ISBN-10 or ISBN-13'); s.btn(R - 104, 49, 92, 'Look up'); s.call(1, L - 8, 38)
    s.box(L, 88, 132, 186); s.txt(L + 10, 92, 110, 'Book Cover', 11, 1); s.img(L + 18, 112, 96, 124, 'Cover'); s.btn(L + 10, 244, 112, 'Upload File', 0); s.call(2, L - 8, 84)
    x = L + 144; w = CW - 144; h2 = (w - 10) / 2
    s.lab(x, 86, h2, 'Book Title *', 'From lookup'); s.lab(x + h2 + 10, 86, h2, 'Author *', 'From lookup'); s.lab(x, 130, h2, 'Publication Year', 'From lookup'); s.lab(x + h2 + 10, 130, h2, 'ISBN Reference', '9780132350884'); s.lab(x, 174, h2, 'Category', 'Select a category', 1); s.lab(x + h2 + 10, 174, h2, 'Dewey Decimal (DDC)', 'e.g. 621.389')
    s.call(3, x - 8, 97); s.call(4, x - 8, 185); s.lab(x, 218, h2, 'Physical Section', 'e.g. CS Reference'); s.lab(x + h2 + 10, 218, h2, 'Exact Location', 'e.g. Shelf A-5')
    q = (CW - 30) / 4; s.txt(L, 282, 300, 'Initial Copies and Acquisition', 11, 1)
    for i, (a, b, d) in enumerate([('Initial Copies', '1', 0), ('Acquisition method', 'Bought / Donated', 1), ('Acquisition date', 'Select date', 1), ('Price per copy', 'PHP', 0)]): s.lab(L + i * (q + 10), 300, q, a, b, d)
    s.call(5, L - 8, 311); s.btn(R - 230, 356, 90, 'Cancel', 0, 28); s.btn(R - 132, 356, 132, 'Save to Catalog', h=28); s.call(6, R - 140, 348)


def batch(s):
    s.frame('Inventory', 'Inventory'); s.modal(L, 42, CW, 344, 'Batch Catalog Operations'); s.tabs(L + 12, 80, ['Import Sheet', 'ISBN Fallback', 'Export Data']); c = (CW - 44) / 3; s.call(1, L + 4, 74)
    X = [L + 12 + i * (c + 10) for i in range(3)]
    for x, t in zip(X, ['Import Sheet', 'ISBN Fallback', 'Export Data']): s.box(x, 114, c, 260); s.txt(x + 8, 118, c - 16, t, 11, 1)
    x = X[0]; s.btn(x + 8, 138, c - 16, 'Download Template', 0); s.box(x + 8, 170, c - 16, 66, 'Drag and drop or click\nto browse (JSON, CSV,\nor Excel file)', fill=PALE, stroke=DRK, size=10.5); s.call(2, x, 162); s.box(x + 8, 244, c - 16, 62, 'Dry-Run Preview Summary\nCreated: 40   Duplicates: 2', size=10.5); s.call(3, x, 238); s.btn(x + 8, 340, c - 16, 'Import', h=26)
    x = X[1]; s.txt(x + 8, 138, c - 16, 'Paste ISBN List (up to 500)', 10.5); s.box(x + 8, 156, c - 16, 92, '9780743273565\n9780451524935\n9780061120084', align='left', va='top', color=DRK); s.call(4, x, 148); s.box(x + 8, 258, c - 16, 14, '', fill=LGT, arc=7); s.box(x + 8, 258, (c - 16) * .6, 14, '', fill=DRK, arc=7); s.txt(x + 8, 276, c - 16, 'Background import: 60%', 10.5, color=DRK); s.btn(x + 8, 340, c - 16, 'Start Import', h=26); s.call(5, x, 250)
    x = X[2]; s.txt(x + 8, 138, c - 16, 'Export Catalog Elements', 10.5)
    for i, t in enumerate(['Title', 'Author', 'ISBN', 'Category', 'Location', 'Copies']): s.box(x + 8 + (i % 2) * 82, 158 + (i // 2) * 22, 12, 12, '', fill=DRK, arc=1); s.txt(x + 26 + (i % 2) * 82, 156 + (i // 2) * 22, 62, t, 10.5)
    s.call(6, x - 4, 137)
    for i, t in enumerate(['Spreadsheet', 'Text CSV', 'JSON Data', 'Covers ZIP']): s.btn(x + 8 + (i % 2) * ((c - 10) / 2), 234 + (i // 2) * 32, (c - 22) / 2, t, 0)
    s.call(7, x, 226); s.btn(x + 8, 340, c - 16, 'View Report', 0, 26)


def copies(s):
    s.frame('Inventory', 'Inventory  ›  Book Details'); s.box(L, 42, CW, 108); s.img(L + 10, 50, 66, 92, 'Cover'); s.txt(L + 90, 50, 280, 'Book Title A', 15, 1, h=20); s.txt(L + 90, 70, 260, 'Author', 11, color=DRK)
    for i, t in enumerate(['ISBN: 9780132350884', 'DDC: 005.1', 'Section: CS Reference', 'Shelf location: Shelf A-5']): s.txt(L + 90 + (i % 2) * 160, 94 + (i // 2) * 20, 156, t, 11)
    s.btn(R - 92, 52, 80, 'Edit', 0); s.btn(R - 92, 84, 80, 'Archive', 0); s.call(1, R - 102, 46)
    s.txt(L, 160, 120, 'Physical copies', 12, 1); s.sel(L + 120, 156, 110, 'All Statuses'); s.btn(R - 208, 156, 98, 'Print all QR', 0); s.btn(R - 102, 156, 102, 'Add Copies'); s.call(2, R - 112, 148)
    s.table(L, 190, [('Accession No.', 92), ('Status', 96), ('Acquisition', 130), ('QR label', 104), ('Copy actions', CW - 422)], [['ACC-00001', '#Available', 'Bought, Jun 2026', '>View / Print', '>Change status'], ['ACC-00002', '#Borrowed', 'Bought, Jun 2026', '>View / Print', '>Change status'], ['ACC-00003', '#Sold', 'Donated, Jul 2026', '>View / Print', '>View details']], 40, 10.5)
    s.call(3, L - 8, 186); s.call(4, L + 310, 186)
    s.box(L, 342, 270, 44, fill=PALE); s.txt(L + 10, 346, 250, 'Record status change', 11, 1); s.txt(L + 10, 364, 255, 'Lost, Maintenance, Sold, or Donated out, with date', 10.5, color=DRK); s.call(5, L - 8, 336)
    s.box(L + 280, 342, CW - 280, 44, fill=PALE); s.txt(L + 290, 346, 250, 'Reservation queue', 11, 1); s.txt(L + 290, 364, 260, '#1 Patron Name     #2 Patron Name', 10.5, color=DRK)


def users(s):
    s.frame('User Directory', 'User Directory'); s.field(L, 44, 250, 'Search by name, email, or student ID'); s.call(1, L - 8, 38); s.sel(L + 258, 44, 84, 'Filters'); s.sel(R - 150, 44, 150, 'Sort: Newest users'); s.call(2, L + 250, 38)
    s.table(L, 82, [('User', 176), ('ID', 92), ('Role', 104), ('Status', 82), ('Academic Program', CW - 454)], [['User Name\nname@alabang.sti.edu.ph', '02000000000', r, b, p] for r, b, p in [('Patron', '#Pending', 'BSIT'), ('Patron', '#Active', 'BSCS'), ('Library Staff', '#Active', 'BSIT'), ('Librarian', '#Active', '—'), ('Patron', '#Suspended', 'BSBA')]], 50, 10.5)
    s.call(3, L - 8, 100); s.call(4, L + 364, 78); s.txt(L, 366, 200, 'Page 1 of 33', 11, color=DRK); s.btn(R - 116, 362, 54, 'Previous', 0); s.btn(R - 56, 362, 56, 'Next', 0)


def user(s):
    s.frame('User Directory', 'User Directory  ›  User Profile'); s.box(L, 42, CW, 32, fill=PALE); s.txt(L + 10, 50, 340, 'Pending identity verification', 11, 1); s.btn(R - 128, 46, 118, 'Verify & Approve'); s.call(1, L - 8, 38)
    s.circ(L + 10, 86, 66, 'Photo'); s.txt(L, 156, 90, '02000000000', 10.5, 0, 'center'); x = L + 100; w = (CW - 110) / 2
    for i, (a, b, d) in enumerate([('Display Name', 'User Name', 0), ('Department / Program', 'BS Information Technology', 0), ('Phone Number', '09XXXXXXXXX', 0), ('Home Address', 'Street, City', 0), ('System Role', 'Library Staff', 1), ('Account Status', 'Active', 1)]): s.lab(x + (i % 2) * (w + 10), 82 + (i // 2) * 44, w, a, b, d)
    s.call(2, x - 8, 93); s.call(3, x - 8, 181); s.call(4, x + w + 4, 181)
    s.box(L, 222, 270, 124); s.txt(L + 10, 228, 250, 'Library Staff Access Control', 12, 1)
    for i, t in enumerate(['Circulation Desk Access', 'Attendance Desk & Scanner', 'Inventory']): s.txt(L + 10, 254 + i * 28, 190, t); s.box(L + 224, 255 + i * 28, 30, 15, '', fill=DRK if i < 2 else LGT, arc=7); s.circ(L + (240 if i < 2 else 225), 256 + i * 28, 13, '', '#FFFFFF')
    s.call(5, L - 8, 216); s.txt(L + 282, 224, 200, 'Borrowing History', 12, 1); s.table(L + 282, 244, [('Title', 110), ('Due', 70), ('Status', CW - 462)], [['Book Title A', 'Dec 05', '#Active'], ['Book Title B', 'Oct 20', '#Returned'], ['Book Title C', 'Sep 18', '#Returned']], 26.6, 10.5); s.call(6, L + 266, 223)
    s.txt(L, 360, 200, 'Pending Changes', 11, 1); s.btn(R - 130, 356, 130, 'Save Changes', h=28); s.call(7, R - 138, 348)


def analytics(s):
    s.frame('Analytics', 'Analytics'); s.tabs(L, 44, ['7 Days', '30 Days', '1 Year', 'Custom'], 1); s.call(1, L - 8, 38); s.btn(R - 258, 44, 92, 'Export (.xlsx)', 0); s.btn(R - 160, 44, 52, 'Print', 0); s.btn(R - 102, 44, 102, 'Build report'); s.call(2, R - 266, 38)
    q = (CW - 30) / 4
    for i, (a, b) in enumerate([('Visits', '1,204'), ('Loans issued', '318'), ('Inventory', '2,340'), ('Active loans', '57')]): s.box(L + i * (q + 10), 78, q, 48, fill=PALE); s.txt(L + i * (q + 10) + 10, 81, 120, a, 11, color=DRK); s.txt(L + i * (q + 10) + 10, 100, 100, b, 16, 1, h=22)
    s.call(3, L - 8, 72); h = (CW - 10) / 2; x2 = L + h + 10
    s.box(L, 136, h, 120); s.txt(L + 10, 139, 200, 'Peak Visiting Hours', 11, 1)
    for i, v in enumerate([20, 38, 60, 72, 50, 64, 44, 30, 18]): s.box(L + 18 + i * 28, 248 - v, 18, v, '', fill=MID, stroke='none', arc=1)
    s.line(L + 12, 248, L + h - 12, 248, DRK); s.call(4, L - 8, 132); s.box(x2, 136, h, 120); s.txt(x2 + 10, 139, 200, 'Circulation Trends', 11, 1)
    pts = [215, 200, 208, 180, 190, 168, 176]
    for i in range(6): s.line(x2 + 18 + i * 41, pts[i], x2 + 59 + i * 41, pts[i + 1], BLK)
    s.line(x2 + 12, 248, x2 + h - 12, 248, DRK); s.call(5, x2 - 8, 132)
    s.box(L, 266, h, 118); s.txt(L + 10, 269, 200, 'Genre Popularity', 11, 1); 
    for a, b, f in ((0, .45, DRK), (.45, .78, MID), (.78, 1, LGT)): s.cell(f'shape=mxgraph.basic.partConcEllipse;startAngle={a};endAngle={b};arcWidth=0.5;fillColor={f};strokeColor=#FFFFFF;', L + 24, 292, 80, 80)
    for i, t in enumerate(['Computer Science', 'Literature', 'Business']): s.box(L + 124, 302 + i * 22, 10, 10, '', fill=[DRK, MID, LGT][i], arc=1); s.txt(L + 142, 299 + i * 22, 130, t, 11)
    s.call(6, L - 8, 262); s.box(x2, 266, h, 118); s.txt(x2 + 10, 269, 200, 'High Demand Catalog', 11, 1)
    for i, t in enumerate(['1   Book Title A', '2   Book Title B', '3   Book Title C', '4   Book Title D']): s.txt(x2 + 14, 289 + i * 23, 180, t, 11); s.txt(x2 + h - 80, 289 + i * 23, 66, f'{24 - i * 4} loans', 11, 0, 'right', DRK)
    s.call(7, x2 - 8, 262)


def report(s):
    s.frame('Analytics', 'Analytics  ›  Report Builder'); s.lab(L, 40, 180, 'Report title', 'Library Report'); s.lab(L + 188, 40, 92, 'From', 'Date', 1); s.lab(L + 288, 40, 92, 'To', 'Date', 1); s.lab(L + 388, 40, 90, 'Export format', 'PDF', 1); s.btn(R - 82, 57, 82, 'Download'); s.call(1, L - 8, 51); s.call(5, L + 380, 51)
    s.box(L, 92, 136, 294); s.txt(L + 10, 96, 120, 'Report sections', 11, 1)
    for i, t in enumerate(['1 Attendance', '2 Borrowing', '3 Inventory', '4 Users']): s.box(L + 8, 118 + i * 34, 120, 28, t, fill=LGT if i == 1 else '#FFFFFF', align='left')
    s.btn(L + 8, 258, 120, '+ Add section', 0); s.txt(L + 8, 284, 122, 'Up to 8 sections', 10.5, 0, 'center', DRK); s.txt(L + 10, 312, 120, 'Saved templates', 11, 1); s.sel(L + 8, 332, 120, 'Choose'); s.btn(L + 8, 358, 120, 'Save template', 0, 22); s.call(2, L - 8, 88); s.call(6, L - 8, 308)
    x = L + 146; s.box(x, 92, 168, 294); s.txt(x + 10, 96, 150, 'Section settings', 11, 1)
    for i, (a, b) in enumerate([('Dataset', 'Borrowing'), ('Metric', 'Loans issued'), ('Group by', 'Month'), ('Display', 'Line / Bar / Table'), ('Status', 'All'), ]): s.lab(x + 10, 116 + i * 44, 148, a, b, 1)
    s.lab(x + 10, 336, 148, 'Search', 'Keyword'); s.call(3, x - 8, 88); x += 178; w = R - x; s.box(x, 92, w, 294, fill=PALE); s.txt(x + 10, 96, 150, 'Live preview', 11, 1); s.box(x + 12, 118, w - 24, 258); s.txt(x + 12, 124, w - 24, 'Library Report', 12, 1, 'center')
    for i, v in enumerate([30, 52, 40, 66, 58]): s.box(x + 34 + i * 34, 226 - v, 22, v, '', fill=MID, stroke='none', arc=1)
    s.line(x + 24, 226, x + w - 24, 226, DRK); s.table(x + 22, 240, [('Month', 80), ('Loans', w - 124)], [['Sep', '84'], ['Oct', '112'], ['Nov', '96']], 30); s.call(4, x - 8, 88)


def pol_nav(s, on):
    G = ['Circulation', 'Reservations', 'Identity', 'Categories', 'Broadcasts', 'Support', 'Lifecycle']
    x = L
    for i, t in enumerate(G): w = len(t) * 5.9 + 14; s.box(x, 44, w, 24, t, fill=LGT if i in on else '#FFFFFF', bold=int(i in on), size=10.5); x += w + 4.5
    s.call(1, L - 8, 38)


def policies(s):
    s.frame('System Policies', 'System Policies'); pol_nav(s, [0]); c = (CW - 20) / 3; X = [L, L + c + 10, L + 2 * c + 20]
    for x, t, h in zip(X, ['Circulation and Reservations', 'Identity and Categories', 'Broadcasts and Support'], [1, 1, 1]): s.box(x, 78, c, 226); s.txt(x + 8, 82, c - 10, t, 11, 1)
    for i, (a, b) in enumerate([('Borrowing Duration', '14 days'), ('Maximum Books Allowed', '5'), ('Daily Overdue Fine', 'PHP 5'), ('Pickup Hold Window', '3 days'), ('Maximum Active Holds', '3'), ('Due Date Reminder Timing', 'Days'), ('Library Closing Time', 'HH:MM')]): s.txt(X[0] + 7, 106 + i * 27, 126, a, 10); s.field(X[0] + c - 52, 103 + i * 27, 47, b, 22)
    s.call(2, X[0] - 8, 74); x = X[1]; s.txt(x + 8, 104, 150, 'Academic Programs', 10.5, 1)
    for i, t in enumerate(['BS Information Technology', 'BS Computer Science']): s.field(x + 8, 122 + i * 28, c - 16, t)
    s.btn(x + 8, 178, c - 16, 'Add Program', 0, 22); s.txt(x + 8, 208, 150, 'Book Categories', 10.5, 1); s.field(x + 8, 226, c - 16, 'Category name'); s.btn(x + 8, 256, c - 16, 'Add Category', 0, 22); s.call(3, x - 8, 74)
    x = X[2]; s.txt(x + 8, 104, 150, 'Target Audience', 10.5); s.sel(x + 8, 121, c - 16, 'Patrons & Library Staff'); s.field(x + 8, 150, c - 16, 'Subject'); s.box(x + 8, 179, c - 16, 30, 'Announcement Message', align='left', color=DRK); s.btn(x + 8, 214, c - 16, 'Send Announcement', h=22); s.call(4, x - 8, 74)
    s.txt(x + 8, 242, 150, 'Knowledge Base (FAQs)', 10.5, 1); s.field(x + 8, 259, c - 16, 'How do I borrow a book?', 18); s.btn(x + 8, 280, c - 16, 'Add Entry', 0, 20); s.call(5, x - 8, 238)
    s.box(L, 312, CW, 74, fill=PALE); s.txt(L + 10, 317, 300, 'Review Updates: Audit Protocol Reason', 11, 1); s.box(L + 10, 338, CW - 160, 38, 'Detailed reason for the change (required)', align='left', color=DRK); s.btn(R - 140, 338, 60, 'Cancel', 0, 38); s.btn(R - 74, 338, 64, 'Commit', h=38); s.call(6, L - 8, 306)


def lifecycle(s):
    s.frame('System Policies', 'System Policies'); pol_nav(s, [6]); h = (CW - 10) / 2; x2 = L + h + 10
    s.box(L, 80, h, 110); s.txt(L + 10, 85, 240, 'Batch Account Reset', 12, 1); s.txt(L + 10, 106, h - 20, 'Annual reset that suspends all Patrons\n(students and faculty).', 11, color=DRK, h=34); s.btn(L + 10, 154, h - 20, 'Start reset', h=26); s.call(2, L - 8, 74)
    s.box(L, 200, h, 186); s.txt(L + 10, 205, 240, 'Archive Old Records', 12, 1); s.lab(L + 10, 226, h - 20, 'Cutoff date (at least one year old)', 'Select date', 1); s.txt(L + 10, 274, h - 20, 'Eligible borrowing records: 1,120', 11); s.txt(L + 10, 292, h - 20, 'Eligible attendance records: 4,860', 11); s.btn(L + 10, 316, h - 20, 'Download Excel backup', 0, 26); s.btn(L + 10, 350, h - 20, 'Archive', h=26); s.call(3, L - 8, 194); s.call(4, L + 2, 310)
    s.box(x2, 80, h, 110); s.txt(x2 + 10, 85, 240, 'Email Dispatch', 12, 1); s.txt(x2 + 10, 106, h - 20, 'Scan borrowing records and send pending\noverdue notifications.', 11, color=DRK, h=34); s.btn(x2 + 10, 154, h - 20, 'Run dispatch', h=26); s.call(5, x2 - 8, 74)
    s.box(x2, 200, h, 186); s.txt(x2 + 10, 205, 240, 'Email Configuration Test', 12, 1); s.lab(x2 + 10, 226, h - 20, 'Recipient email address', 'name@alabang.sti.edu.ph'); s.lab(x2 + 10, 276, h - 20, 'Email Type', 'Due Soon Notice Template', 1); s.btn(x2 + 10, 350, h - 20, 'Send test email', 0, 26); s.call(6, x2 - 8, 194)


def audit(s):
    s.frame('Audit Logs', 'Audit Logs'); s.field(L, 44, 250, 'Search records, names, or actions…'); s.call(1, L - 8, 38); s.sel(L + 258, 44, 84, 'Filters'); s.call(2, L + 250, 38); s.btn(R - 84, 44, 84, 'Export', 0); s.call(3, R - 92, 38)
    for i, t in enumerate(['Entity: All', 'Action: All', 'Subject', 'Date range']): s.sel(L + i * 112, 76, 104, t, 22)
    s.table(L, 106, [('Timestamp', 92), ('Performed by', 96), ('Action', 78), ('Book / student / copy', 130), ('Reason', 106), ('Diff', CW - 502)], [['Nov 29, 9:10 AM', 'User Name', 'Update', 'Book Title A', 'Policy revision', '>View'], ['Nov 28, 3:02 PM', 'User Name', 'Checkout', 'ACC-00001', '—', '>View'], ['Nov 28, 1:45 PM', 'User Name', 'Create', 'Book Title B', 'New acquisition', '>View']], 34, 10.5); s.call(4, L - 8, 102); s.call(5, L + 496, 102)
    s.box(L, 240, 280, 144, fill=PALE); s.txt(L + 10, 245, 250, 'Recorded differences', 12, 1)
    for i, (a, b) in enumerate([('Value Changes', 'Borrowing Duration: 7 → 14'), ('Added Elements', 'Section: CS Reference'), ('Removed Elements', '—')]): s.txt(L + 10, 268 + i * 37, 250, a, 10.5, 1); s.box(L + 10, 284 + i * 37, 260, 18, b, align='left', size=10.5)
    s.call(6, L - 8, 234); x = L + 292; s.modal(x, 240, CW - 296, 140, 'Export Audit Logs'); s.txt(x + 12, 276, 240, 'File Output Format', 10.5, 1)
    for i, t in enumerate(['CSV', 'JSON', 'Excel XLSX']): s.btn(x + 12 + i * 86, 294, 80, t, 0)
    s.box(x + 12, 326, CW - 320, 14, '', fill='#FFFFFF', stroke='none'); s.btn(x + 12, 338, 80, 'Cancel', 0, 28); s.btn(x + 98, 338, 158, 'Download Backup File', h=28); s.call(7, x - 8, 234)


def rq(*a):
    out = []
    for v in a: out += range(v[0], v[1] + 1) if isinstance(v, tuple) else [v]
    return out


FLOWS = [
    ('4.3.1. Sign-in and Onboarding Flow', 'This flow shows how every user enters the system and how a new Patron becomes an approved library member.', [
        ('Log In Screen', login, 'All users select Sign in with Microsoft (1) and use an institutional Microsoft O365 account (2). The system opens only the tools allowed by the role, status, and permissions of the account.', rq(1, 2, 41, 55, 71), 'Figure 2.1 for a new Patron, Figure 2.3 for a Patron or Library Staff, and Figure 2.10 for a Librarian or Super Administrator'),
        ('Profile Completion Screen', onboard, 'A new Patron enters a home address and contact number (1), chooses Student or Faculty (2), selects an academic program if a student (3), and submits the form (4).', rq(72), 'Figure 2.2'),
        ('Pending Approval Screen', pending, 'The Patron reads the verification steps (1), sees the Pending status (2), and may use Edit Info (3) until a Librarian or Super Administrator approves the account.', rq(73), 'Figure 2.3 after approval')]),
    ('4.3.2. Patron Flow', 'This flow shows the screens used by Patrons. Library Staff use the same screens for their personal records.', [
        ('Dashboard Screen (Patron and Library Staff)', pdash, 'The user views, flips, or exports the Library Card (1), checks current borrows and recent attendance (3), cancels a hold under Reservations (4), and opens Support & FAQs (5). Only Library Staff see the shortcuts for granted permissions (2), and administrative metrics are not shown.', rq((56, 58), (74, 76)), 'Figure 2.4'),
        ('Catalog Screen (All Roles)', catalog, 'The user searches by title, author, or ISBN (1), applies category filters (2) and the availability toggle (3), sorts the results, and reads the available and total copies (4). The user then selects Reserve for Pickup (5) or Join Waitlist (6).', rq(6, 44, (59, 61), 77), 'Figure 2.5 when a book is opened'),
        ('Book Details Screen (All Roles)', book, 'The user checks availability (1), shelf location (2), and catalog details (5) before selecting Reserve for Pickup (3) or Join Waitlist (4). The system marks a free copy as Ready or places the user in the queue.', rq(6, 61, 77, 83), 'Figure 2.6'),
        ('My Borrowing Screen (Patron and Library Staff)', myborrow, 'The user selects a status tab (1), searches personal records (2), and reads the status (4) and penalty (5) of each loan. The records may be exported to Excel or printed (3).', rq(63, 78), 'Figure 2.7'),
        ('My Attendance Screen (Patron and Library Staff)', myattend, 'The user filters visits by date range (1) and reads the check-in (2) and check-out times (3), including the Still in library and No Log Out badges.', rq(65, 79), 'Figure 2.8'),
        ('Notifications Screen (All Roles)', notif, 'The bell icon opens the dialog of recent alerts (1). On the full page, the user switches tabs (2), filters by type (3), searches (4), and clears unread or read alerts (5).', rq(38, 39, 53, 69, 80), 'Figure 2.9'),
        ('My Profile Screen (All Roles)', profile, 'The user uploads, crops, changes, or removes a photo (1) and views read-only personal details (2), account status (3), membership role (4), and the Account Access note (5). The academic program is shown for students.', rq(40, 54, 70, 81), 'Figure 2.3 or Figure 2.10, depending on the role')]),
    ('4.3.3. Circulation Flow', 'This flow shows the daily work of library personnel. Library Staff see a module only when the related permission is granted and the account is Active.', [
        ('Dashboard Screen (Super Administrator and Librarian)', adash, 'The user reads the live activity feed (1), opens pending tasks in the Action Center (2), checks the summary counters (3), views recently cataloged books (4), and shows the Library Card (5). Other modules are opened from the sidebar.', rq((3, 5), 42, 43), 'Figure 2.11'),
        ('Circulation Desk Screen: Checkout', checkout, 'The user selects Checkout (1), scans or types the library card (2) and the copy (3), or uses the optional camera (4), then reviews the details (5) and confirms (7). Self-checkout is blocked, and only a Librarian or Super Administrator may override a restriction with a reason (6).', rq(7, 8, 45, 62), 'Figure 2.12 when the book is returned'),
        ('Circulation Desk Screen: Return', ret, 'The user selects Return (1), scans only the copy (2), and confirms the return (3). An overdue fine (4) is marked as paid, condoned with remarks, or left for later (5), and a copy with a waiting reservation is set aside for the next Patron (6).', rq((7, 9), 45, 62, 83), 'Figure 2.13'),
        ('Borrowing Logs Screen (Library Personnel)', logs, 'The user selects a status tab (1), searches records (2), and reads the timeline, status (3), and penalty (4) of each loan. Return / Settle or Settle (5) records the return or the in-person payment or condoning of a fine.', rq((9, 12), 46, 64, 82), 'Figure 2.14'),
        ('Attendance Logs Screen (Library Personnel)', attend, 'The user selects Check-In or Check-Out (1), scans a card or types an ID (2), and confirms the entry (3). The list is searched and filtered by date (4), and open visits are closed at closing time as No Log Out (5).', rq(13, 14, 47, 66, 84), 'Figure 2.15')]),
    ('4.3.4. Administration Flow', 'This flow shows how the collection, accounts, reports, and rules are managed. Differences in access are stated under each screen.', [
        ('Inventory Screen (Library Personnel)', inv, 'The user searches (1) and filters titles (2), opens Batch Operations (3) or Add Book (4), and reads the available and total copies of each title (5). Library Staff with inventory permission have a read-only table without the two buttons.', rq(48, 67, 68), 'Figure 2.16 to add a book, Figure 2.17 for batch work, or Figure 2.18 to open a title'),
        ('Add Book Screen (Super Administrator and Librarian)', addbook, 'The user looks up an ISBN (1) to fill in the cover (2) and book details (3), enters missing details such as category and Dewey Decimal number (4), records the copies and acquisition (5), and saves the book (6).', rq(15, 16, 48), 'Figure 2.18'),
        ('Batch Catalog Operations Screen (Super Administrator and Librarian)', batch, 'The user chooses a tool (1). A sheet is dropped (2) and checked in a preview (3) before import, a list of up to 500 ISBNs (4) is imported in the background (5), or selected columns (6) are exported in a chosen format (7). The three tabs are shown side by side for illustration.', rq((17, 19), 48), 'Figure 2.18'),
        ('Inventory Book Details Screen (Library Personnel)', copies, 'The user edits or archives a title (1) and adds copies (2). Each copy receives an accession number (3) and a QR label that can be viewed or printed (4), and its acquisition or disposal is recorded (5). Library Staff may only view details and print QR codes.', rq(16, 48, 67, 86), 'Figure 2.19'),
        ('User Directory Screen (Super Administrator and Librarian)', users, 'The user searches accounts (1), applies filters (2), selects a user entry (3), and reads roles, statuses, and programs (4). Super Administrator accounts are hidden from Librarians.', rq(20, 21, 49), 'Figure 2.20'),
        ('User Profile Screen (Super Administrator and Librarian)', user, 'The user approves a pending account (1), views contact details (2), changes the role (3) and status (4), grants Library Staff permissions (5), reviews borrowing history (6), and saves (7). Role changes, permissions, and the Suspended status belong to the Super Administrator.', rq(22, 23, 49), 'Figure 2.21'),
        ('Analytics Screen (Super Administrator and Librarian)', analytics, 'The user selects a period (1), exports, prints, or builds a report (2), and reads the counters (3), visiting hours (4), circulation trends (5), genres (6), and most borrowed books (7).', rq((24, 28), 50), 'Figure 2.22'),
        ('Report Builder Screen (Super Administrator and Librarian)', report, 'The user names the report and sets its dates (1), adds up to eight sections (2), sets each section (3), checks the live preview (4), and downloads a PDF, Excel, or CSV file (5). Layouts may be saved as templates (6).', rq(28, 50), 'Figure 2.23'),
        ('System Policies Screen (Super Administrator and Librarian)', policies, 'The user selects a category (1) and sets loan, hold, fine, closing time, and reminder rules (2), programs and book categories (3), announcements (4), and FAQs (5). Each change requires a recorded reason (6). The categories are shown together for illustration.', rq((29, 32), 51), 'Figure 2.24'),
        ('System Policies Screen: Lifecycle (Super Administrator)', lifecycle, 'In the Lifecycle category (1), the user runs the annual reset (2), archives old records (3) after downloading the required backup (4), dispatches pending notices (5), and sends test emails (6). Due-soon and overdue emails are also sent by a daily scheduled job.', rq(33, 51, 85), 'Figure 2.25'),
        ('Audit Logs Screen (Super Administrator and Librarian)', audit, 'The user searches (1), filters (2), and reads the recorded actions (4), opens the differences of an entry (5 and 6), and exports the records (3) as CSV, JSON, or Excel (7). Actions of the Super Administrator are hidden from Librarians.', rq((34, 37), 52), None)]),
]
SCREENS = [x for f in FLOWS for x in f[2]]
num = lambda i: '2' if i == 0 else f'2.{i}'
cov = {r for x in SCREENS for r in x[3]}
assert cov == set(range(1, 87)), sorted(set(range(1, 87)) ^ cov)


def reqtext(n):
    """[1,2,3,5] -> 'REQ001 to REQ003 and REQ005'"""
    g = []
    for v in sorted(n):
        if g and v == g[-1][-1] + 1: g[-1].append(v)
        else: g.append([v])
    parts = []
    for x in g:
        if len(x) > 2: parts.append(f'REQ{x[0]:03d} to REQ{x[-1]:03d}')
        else: parts += [f'REQ{v:03d}' for v in x]
    return parts[0] if len(parts) == 1 else ' and '.join(parts) if len(parts) == 2 else ', '.join(parts[:-1]) + ', and ' + parts[-1]


if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for i, x in enumerate(SCREENS):
        s = S(); x[1](s); open(os.path.join(sys.argv[1], f'Figure {num(i)}.drawio'), 'w', encoding='utf8').write(s.xml(x[0]))
    print(len(SCREENS), 'wireframes')
