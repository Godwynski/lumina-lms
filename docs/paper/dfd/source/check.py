from model import *
from collections import Counter,defaultdict
errs=[]
print("L1 flows:",len(F))
for p in PROCESSES:
    ins=[x for x in F if x['dst']==p]; outs=[x for x in F if x['src']==p]
    print(p,len(ins),len(outs),len(ins)+len(outs))
    if not ins or not outs: errs.append(f"{p} black hole/miracle")
for x in F:
    ks={kind(x['src']),kind(x['dst'])}
    if 'process' not in ks: errs.append(f"no process: {x}")
    ext = x['src'] if x['src'] in ENTITIES else x['dst'] if x['dst'] in ENTITIES else None
    if ext:
        d='in' if x['src']==ext else 'out'
        m=[l for l in L0 if l[0]==x['l0']]
        if not m or m[0][1]!=ext or m[0][2]!=d: errs.append(f"bad l0 map {x}")
    elif x['l0']: errs.append(f"internal flow mapped to L0 {x}")
for l in L0:
    if not [x for x in F if x['l0']==l[0]]: errs.append(f"L0 {l[0]} unbalanced")
for s in STORES:
    r=[x for x in F if x['src']==s]; w=[x for x in F if x['dst']==s]
    print(s,'reads',len(r),'writes',len(w))
    if not r or not w: errs.append(f"{s} read/write only")
# duplicate pair same direction
c=Counter((x['src'],x['dst']) for x in F)
for k,v in c.items():
    if v>1: errs.append(f"duplicate {k}")
print("ERRORS",errs)
