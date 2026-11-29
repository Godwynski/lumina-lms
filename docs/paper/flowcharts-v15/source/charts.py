"""The 36 flowcharts. Keys and "Figure N" text below keep the v12 numbers (4-10); up1() raises them to Figures 5-11 on output (v15).
Usage: python charts.py OUTDIR"""
import sys
from layout import *
def P(l,*k,**a): return N('proc',l,*k,**a)
def IO(l,*k,**a): return N('io',l,*k,**a)
def D(l,*k,**a): return N('dec',l,*k,**a)
def DOC(l,*k,**a): return N('doc',l,*k,**a)
def SUB(l,*k,**a): return N('sub',l,*k,**a)
def T(l,*k,**a): return N('term',l,*k,**a)
def O(l,*k,**a): return N('off',l,*k,**a)
FIN=('D','',END)
def p(l): return P(l,FIN)
def seq(*ns):
    ns[-1]['kids'].append(FIN); return chain(*ns)
NAME={'B':'Super Administrator Dashboard (Figure 5)','C':'Librarian Dashboard (Figure 6)','D':'Library Staff Dashboard (Figure 7)','E':'Patron Dashboard (Figure 8)'}
C={}
def fig(n,r,*ns): C[n]=(chain(O(r),*ns),r,f'Connector {r}: {NAME[r]}. Every path %sends by returning there.'%('except Log Out ' if n in '5678' else ''))
def dash(menu): return [P('Dashboard: live feed, Action Center & 4 KPIs'),D('Select action?',('L','Sidebar / Menu',SUB(menu,FIN)),
    ('D','Widgets',SUB('Inventory, Circulation Desk, Logs, Users, Book or Card',FIN)),('R','Log Out',T('Log Out')))]
def inv():
    edit=D('Edit or QR?',('L','Back',END),('D','Edit / Copies',p('Edit book, copies or disposal')),('R','Print QR',DOC('Print QR labels',FIN)))
    return [P('Inventory: search & filter titles'),D('Action?',('L','Add / Batch',seq(P('Add via ISBN or batch import'),P('Auto-generate accession nos.'))),
        ('D','Book Details',chain(P('View book, copies & queue'),edit)),('R','Export',DOC('Export catalog (Excel, CSV, JSON, ZIP)',FIN)))]
def ret():
    u=P('Return & update queue',FIN,id='upd')
    return chain(IO('Scan copy / accession'),D('Overdue?',('D','Yes',P('Paid, Receivable or Condoned (remarks)',('D','',u))),('R','No',J('upd'))))
def desk(staff):
    valid=D('Copy valid & limit OK?',('D','Yes',p('Confirm checkout')),('R','No',J('err')))
    scan=IO('Scan copy / accession',('D','',valid),id='scan')
    if staff: over=('R','Yes (no override)',J('err'))
    else: over=('R','Yes',D('Override with reason (10-300 chars)?',('D','Yes',J('scan')),('R','No',J('err'))))
    od=D('Overdue, lost or fines?',('D','No',scan),over)
    act=D('Active & not self?',('D','Yes',od),('R','No',P('Show error / cancel',FIN,id='err')))
    return D('Desk mode?',('D','Checkout',chain(IO('Scan card / ID'),act)),('L','Return',ret()))
def blog(): return [IO('Search or filter Borrowing Logs'),D('Select action?',('L','Details',p('View borrower, book & penalty')),('D','Return / Settle',D('Resolution?',
    ('L','Condoned',seq(IO('Enter remarks (min 5 chars)'),P('(Return &) mark Condoned'))),('D','Paid',p('(Return &) mark Paid')),('R','Receivable',p('Return only; keep Receivable')))))]
def ana(): return [IO('Analytics: select date range'),P('View KPIs, 3 charts & top books'),D('Select action?',
    ('L','Report Builder',seq(P('Report Builder: datasets & sections'),DOC('Export PDF, Excel or CSV'))),
    ('D','Overview',D('Drill down or export?',('D','Export / Print',DOC('Export Excel or print',FIN)),('R','Drill Down',p('Inspect chart slice or book')))))]
def visit():
    v=D('Valid In/Out state?',('D','Yes',p('Record visit (close stale)')),('R','No',J('aerr')))
    return chain(IO('Choose In/Out; scan or enter ID'),D('Card & account Active?',('D','Yes',v),('R','No',P('Show attendance error',FIN,id='aerr'))))
def filt(): return seq(IO('Search patron or date range'),P('View logs & status badges'))
def att(): return [D('Select action?',('L','Filter Logs',filt()),('D','Log Visit',visit()))]
def aud(x): return [P(x),D('Select action?',('L','Inspect',p('Expand old/new diff & reason')),('D','Export',seq(IO('Pick columns & format'),DOC('Export CSV, JSON or Excel'))))]
def prof(x):
    v=D('Valid image?',('D','Yes',p('Crop and save photo')),('R','No',p('Show error')))
    return [P(x),D('Select action?',('L','Remove Photo',p('Confirm & remove photo')),('D','Upload / Change',chain(IO('Select photo (max 5 MB)'),v)))]
def sett(): return seq(IO('Edit loan, fine, hold, hours, reminder, program & FAQ settings'),IO('Enter reason (min 10 chars)'),P('Commit settings & log audit'))
def myb():
    q=D('Export or print records?',('D','No',END),('R','Yes',J('exp')))
    f=chain(IO('Search or filter status / Settlements (Paid/Condoned)'),P('View filtered records or open book details'),q)
    return [P('Open My Borrowing'),P('Display own loans, status, and penalty column'),D('Filter or export?',('D','Filter / Search',f),('R','Export / Print',DOC('Export Excel (.xlsx) or print',FIN,id='exp')))]
def mya(): return [P('Open My Attendance'),P('View own logs (Still in library / No Log Out)'),D('Next action?',
    ('D','Filter / Sort',seq(IO('Select date range or sort order'),P('Display filtered attendance history'))),('R','Return',END))]
VP='View read-only profile & Access note'

# Figure 4
onb=D('Onboarded?',('D','Yes',O('E',id='E')),('R','No',IO('Complete profile',('D','',J('E')))))
staff=D('Library Staff?',('R','Yes',O('D')),('D','No',onb))
lib=D('Librarian?',('L','Yes',O('C')),('D','No',staff))
roles=D('Super Administrator?',('R','Yes',O('B')),('D','No',lib))
status=D('Account status?',('L','Blocked',J('so')),('D','Pending',IO('Edit Info & await approval',('D','',T('Sign Out',id='so')))),('R','Active',roles))
staff['gap']=34; status['gap']=56
C['4']=(chain(T('Start'),IO('Microsoft O365 sign-in'),D('School O365?',('L','No',T('End (sign-in error)')),('D','Yes',status))),None,
    'Connectors: B = Super Administrator Dashboard (Figure 5); C = Librarian Dashboard (Figure 6); D = Library Staff Dashboard (Figure 7); E = Patron Dashboard (Figure 8).')

# Figures 5 and 6
for k,r in (('5','B'),('6','C')):
    fig(k,r,*dash('Catalog, Analytics, System Policies, %sAudit Logs & My Profile'%('' if r=='B' else 'Filtered ')))
    fig(k+'.4',r,*inv()); fig(k+'.1',r,desk(False)); fig(k+'.2',r,*blog()); fig(k+'.6',r,*ana())
    fig(k+'.3',r,*att()); fig(k+'.9',r,*prof(VP))
adm=D('Admin action?',('L','Transfer',P('Set role to Super Administrator',('D','',J('save')))),
    ('D','Edit / Permissions',IO('Edit role, status or permissions',('D','',P('Save, sync card & log audit',FIN,id='save')))))
fig('5.5','B',IO('User Directory: search or filter; select user'),D('Pending?',('L','Yes',p('Verify ID & approve account')),('D','No',adm)))
pend=D('Pending?',('L','Yes',p('Verify ID & approve account')),('D','No',seq(IO('Edit details or Active/Pending/Inactive'),P('Save, sync card & log audit'))))
fig('6.5','C',IO('User Directory (Super Administrator hidden): select user'),D('Patron or Library Staff?',('R','No',p('View Librarian read-only')),('D','Yes',pend)))
arch=D('Archive records?',('D','Yes',seq(P('Pick cutoff date (at least 1 year old)'),P('Preview record counts'),DOC('Download Excel backup'),P('Archive old logs'))),('R','No',p('Annual reset, maintenance or test email')))
fig('5.7','B',P('Open System Policies'),D('Select section?',('L','Lifecycle',arch),('D','Settings',sett()),('R','Categories / Broadcast',p('Edit categories or broadcast'))))
fig('6.7','C',P('Open System Policies (no lifecycle tools)'),D('Select section?',('L','Categories / Broadcast',p('Edit categories or broadcast')),('D','Settings',sett())))
fig('5.8','B',*aud('Audit Logs: search & filter records'))
fig('6.8','C',*aud('Audit Logs: search & filter (Super Administrator actions hidden)'))

# Figure 7
def cancel(): return D('Cancel a reservation?',('D','Yes',p('Cancel reservation and update queue')),('R','No',END))
fig('7','D',P('Open Library Staff Dashboard'),P('View Digital Card, announcements, and FAQs'),D('Select dashboard section?',('L','Log Out',T('Log Out')),
    ('D','Desk Shortcuts',D('Active with desk permissions?',('D','Yes',p('Open Circulation Desk, Attendance Logs, or Catalog')),('R','No',END))),
    ('R','My Activity',chain(P('View Current Borrows (with fines), Reservations, Attendance'),cancel()))))
fig('7.1','D',D('manage_circulation & Active?',('R','No',p('Redirect to Dashboard')),('D','Yes',desk(True))))
fig('7.2','D',*myb())
fine=D('Fine resolution?',('L','Paid',p('(Return &) mark Paid')),('D','Receivable',p('Return only; keep Receivable')),('R','Condoned',seq(IO('Enter remarks (min 5 chars)'),P('(Return &) mark Condoned'))))
fig('7.3','D',D('Active & manage_circulation?',('R','No',SUB('My Borrowing (Figure 7.2)',('D','',N('pt','',FIN,id='done')))),('D','Yes',chain(IO('Search or filter Borrowing Logs'),
    D('Select action?',('L','Details',p('View loan & borrower details')),('R','Done',J('done')),('D','Return / Settle',fine))))))
fig('7.4','D',*mya())
fig('7.5','D',D('Active & manage_attendance?',('R','No',SUB('My Attendance (Figure 7.4)',FIN)),('D','Yes',D('Log visit or filter logs?',('L','Filter Logs',filt()),('D','Log Visit',visit())))))
qr=D('Print QR labels?',('D','Yes',DOC('Print QR labels',FIN)),('R','No',J('nx')))
bd=D('Open book details?',('R','No',N('pt','',FIN,id='nx')),('D','Yes',chain(P('View details, copies, holds'),qr)))
fig('7.6','D',D('Active & manage_inventory?',('R','No',p('Redirect to Dashboard')),('D','Yes',chain(IO('Search or filter Inventory'),bd))))
fig('7.7','D',*prof(VP))

# Figure 8
faq=D('View Support & FAQs or Log Out?',('D','Support & FAQs',p('View Support & FAQs')),('R','Log Out',T('Log Out')))
fig('8','E',P('Open Patron Dashboard'),P('View Digital Library Card and announcements'),D('Select dashboard section?',('L','FAQs / Log Out',faq),
    ('D','Borrows & Attendance',p('View Current Borrows (with fines) and Attendance')),('R','Reservations',chain(P('View holds (Ready for Pickup or queued)'),cancel()))))
av=D('Copy available?',('D','Yes',p('Hold Ready for Pickup')),('R','No',p('Join waitlist queue')))
fig('8.1','E',IO('Search Catalog & open book'),D('Reserve or cancel hold?',('L','Back',END),('R','Cancel Hold',p('Cancel reservation')),
    ('D','Reserve',D('Unblocked & under limit?',('R','No',p('Show block or limit error')),('D','Yes',av)))))
fig('8.2','E',*myb()); fig('8.3','E',*mya()); fig('8.4','E',*prof('View read-only profile (program if student)'))

# Figures 9 and 10 end in a single "Return to dashboard"
av=D('Copy available?',('D','Yes',p('Reserve for Pickup: hold Ready for Pickup')),('R','No',p('Join Waitlist: added to queue')))
hold=D('Hold action?',('L','Cancel hold',p('Cancel hold & update queue')),('D','Reserve',D('Active, unblocked & under hold limit?',('R','No',p('Show block or limit message')),('D','Yes',av))))
C['9']=(chain(T('Open Catalog'),P('Search title, author or ISBN; filter by category & availability; sort'),D('Open a book?',('R','No',END),('D','Yes',chain(P('View book details & available / total copies'),hold)))),'RET',
    'Used by every role from its dashboard (Figures 5 to 8). Super Administrator, Librarian, Library Staff and Patron follow the same steps.')
act=D('Action?',('L','Clear read',p('Clear read notifications')),('D','Open alert',p('Open alert & mark as read')),('R','Mark all read',p('Mark all as read')))
C['10']=(chain(T('Click bell icon'),P('View recent alerts in bell dialog'),D('View all?',('R','No',END),('D','Yes',chain(P('Open Notifications page'),
    P('Choose tab (All, Unread, History); search or filter (Circulation, Reservation, System)'),act)))),'RET','Used by every role from the header bell (Figures 5 to 8). Each role sees only its own notifications.')

import re
def up1(s): return re.sub(r'Figures? \d+(\.\d+)?( to \d+)?',lambda m:re.sub(r'(?<![.\d])\d+',lambda d:str(int(d[0])+1),m[0]),s)
def walk(n,seen):
    if not isinstance(n,dict) or id(n) in seen: return
    seen.add(id(n)); n['l']=up1(n['l'])
    for _,_,c in n['kids']: walk(c,seen)
if __name__=='__main__':
    bad=0; seen=set()
    for k in sorted(C,key=float):
        r,e,note=C[k]; walk(r,seen); f=up1('Figure '+k)
        x,iss,dim=build(f,r,e,up1(note)); open(f'{sys.argv[1]}/{f}.drawio','w',encoding='utf8').write(x)
        bad+=len(iss); print(f,dim,iss or 'clean')
    print(len(C),'charts,',bad,'issues')
