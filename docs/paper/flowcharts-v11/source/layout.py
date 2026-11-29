"""Tree layout for flowcharts: each branch owns its columns; all ends meet one connector, so lines never cross."""
import textwrap, html
B='whiteSpace=wrap;html=1;strokeColor=#000000;fillColor=#FFFFFF;fontColor=#000000;strokeWidth=1.5;fontFamily=Arial;fontSize=12;'
ST={'term':'rounded=1;arcSize=50;'+B,'proc':'rounded=0;'+B,'sub':'shape=process;size=0.06;'+B,'dec':'rhombus;'+B,
 'io':'shape=parallelogram;perimeter=parallelogramPerimeter;size=18;fixedSize=1;'+B,'doc':'shape=document;size=0.2;boundedLbl=1;'+B,
 'off':'shape=offPageConnector;size=0.3;fontStyle=1;'+B}
EDGE='edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;endFill=1;strokeColor=#000000;strokeWidth=1.5;fontFamily=Arial;fontSize=12;labelBackgroundColor=none;'
CH={'dec':17,'io':18,'term':18,'sub':18}
GX=26; GY=30
def wr(n): return textwrap.wrap(n['l'],CH.get(n['t'],19),break_on_hyphens=False,break_long_words=False)
def lw(s): return len(s)*6.2+4
def size(n):
    t=n['t']
    if t=='off': return 40,46
    if t=='pt': return 4,0
    L=wr(n); m=max(map(len,L)); k=len(L)
    w=max(92,m*6.5+22); h=max(38,k*15+16)
    if t=='dec': w=max(112,m*6.3*1.45+26); h=max(58,k*15*1.7+26)
    if t=='io': w+=34
    if t=='sub': w+=18
    if t=='doc': h+=14
    if t=='term': w+=10; h=max(40,h)
    return 2*round(w/2),2*round(h/2)
END='END'
class J:
    """Arrow that joins an existing shape instead of drawing a second copy of it."""
    def __init__(s,id): s.id=id
def N(t,l='',*kids,id=None): return dict(t=t,l=l,kids=list(kids),id=id)
def chain(*ns):
    for a,b in zip(ns,ns[1:]): a['kids'].append(('D','',b))
    return ns[0]
def last(n):
    while True:
        d=[c for s,_,c in n['kids'] if s=='D' and isinstance(c,dict)]
        if not d: return n
        n=d[0]
def build(fig,root,end,note):
    nodes=[];byid={}
    def walk(n):
        n['w'],n['h']=size(n); n['uid']=n['id'] or f'n{len(nodes)}'; nodes.append(n); byid[n['uid']]=n
        for i,(s,l,c) in enumerate(n['kids']):
            if c is END and s!='D':
                c=N('pt','',('D','',END)); n['kids'][i]=(s,l,c)
            if isinstance(c,dict): walk(c)
    walk(root)
    def ext(n):
        own=n['w']/2; l=r=2; pos={n['uid']:0}   # side shapes sit below this one, so only clear what hangs under it
        for s,lab,c in n['kids']:
            if s=='D' and isinstance(c,dict):
                a,b,q=ext(c); l=max(l,a); r=max(r,b,lw(lab)-10 if lab else 0); pos.update(q)
        for s,lab,c in n['kids']:
            if s=='D' or c is END: continue
            need=n['w']/2+lw(lab)+10
            if isinstance(c,J):
                if c.id in pos:
                    if s=='R': n['bp']=max(r,need)+6; r=n['bp']+4
                    else: n['bp']=-max(l,need)-6; l=4-n['bp']
                elif s=='R': r=max(r,need)
                else: l=max(l,need)
                continue
            a,b,q=ext(c)
            if not end and c['t'] in('off','term'): o=max(need,n['w']/2+b+4)*(1 if s=='R' else -1); l=max(l,a-o); r=max(r,b+o)   # nothing drops below it, so stay close
            elif s=='R': o=max(r+GX+a,need); r=max(r,o+b)
            else: o=-max(l+GX+b,need); l=max(l,-o+a)
            pos.update({k:v+o for k,v in q.items()})
        return max(l,own),max(r,own),pos
    l,r,pos=ext(root)
    for n in nodes: n['x']=pos[n['uid']]+l; n['y']=0
    for _ in range(60):
        for n in nodes:
            for s,lab,c in n['kids']:
                if isinstance(c,J):
                    t=byid[c.id]; src=n['y']+(n['h'] if s=='D' else n['h']/2)
                    if t['t']!='pt': t['y']=max(t['y'],src+38)
                elif c is not END:
                    g=n['y']+n['h']+GY+(8 if lab else 0)+c.get('gap',0) if s=='D' else n['y']+n['h']/2+(0 if c['t']=='pt' else n['h']/2+16)
                    c['y']=max(c['y'],g)
    ends=[n for n in nodes if any(c is END for _,_,c in n['kids'])]
    bottom=max(n['y']+n['h'] for n in nodes)
    E=None; bus=0
    if end:
        bus=bottom+24
        E=dict(t='off',l=end,uid='end',x=root['x'],y=bus+24)
        if end=='RET': E.update(t='term',l='Return to dashboard')
        E['w'],E['h']=size(E); nodes.append(E); byid['end']=E; bottom=E['y']+E['h']
    paths=[]
    for n in nodes:
        if n is E or n['t']=='pt': continue
        for s,lab,c in n['kids']:
            x,y,w,h=n['x'],n['y'],n['w'],n['h']
            st=(x,y+h-(h*0.1 if n['t']=='doc' else 0)) if s=='D' else (x+w/2*(1 if s=='R' else -1),y+h/2)
            tail=lambda px:[(px,bus),(E['x'],bus),(E['x'],E['y'])]
            t=byid[c.id] if isinstance(c,J) else c
            if c is END: t=E; p=[st]+tail(x)
            elif t['t']=='pt': p=[st,(t['x'],st[1])]+tail(t['x']); t=E
            elif s=='D' and isinstance(c,J): yj=t['y']-18; p=[st,(x,yj),(t['x'],yj),(t['x'],t['y'])]
            elif s=='D': p=[st,(x,c['y'])]
            elif isinstance(c,J) and abs(t['x']-x)<1: yj=t['y']-18; bx=x+n['bp']; p=[st,(bx,st[1]),(bx,yj),(x,yj),(x,t['y'])]
            else: p=[st,(t['x'],st[1]),(t['x'],t['y'])]
            q=[p[0]]
            for a in p[1:]:
                if a==q[-1]: continue
                if len(q)>1 and (q[-1][0]==q[-2][0]==a[0] or q[-1][1]==q[-2][1]==a[1]): q[-1]=a
                else: q.append(a)
            paths.append(dict(src=n,lab=lab,pts=q,tgt=t))
    W=r+l; real=[n for n in nodes if n['t']!='pt']; issues=[]
    segs=[(a,b,p) for p in paths for a,b in zip(p['pts'],p['pts'][1:])]
    for a,b,p in segs:
        x1,x2=sorted((a[0],b[0])); y1,y2=sorted((a[1],b[1]))
        for n in real:
            if n is p['src'] and n['t']=='doc': continue
            if x2>n['x']-n['w']/2+2 and x1<n['x']+n['w']/2-2 and y2>n['y']+2 and y1<n['y']+n['h']-2:
                issues.append(f"line {p['src']['l']} -> {p['tgt']['l']} runs through {n['l']}")
        for c,d,q in segs:   # a horizontal crossing a vertical of another destination
            if a[1]==b[1] and c[0]==d[0] and x1+1<c[0]<x2-1 and min(c[1],d[1])+1<a[1]<max(c[1],d[1])-1 and p['tgt'] is not q['tgt']:
                issues.append(f"{p['src']['l']} crosses {q['src']['l']}")
    for i,n in enumerate(real):
        for m in real[i+1:]:
            if abs(n['x']-m['x'])<(n['w']+m['w'])/2+6 and n['y']<m['y']+m['h']+6 and m['y']<n['y']+n['h']+6: issues.append(f"too close: {n['l']} / {m['l']}")
    esc=lambda s: html.escape(s,quote=True)
    cells=[]
    for n in real:
        v=n['l'] if n['t']=='off' else '<br>'.join(html.escape(x) for x in wr(n))
        cells.append(f'<mxCell id="{n["uid"]}" value="{esc(v)}" style="{ST[n["t"]]}" vertex="1" parent="1"><mxGeometry x="{n["x"]-n["w"]/2:g}" y="{n["y"]:g}" width="{n["w"]}" height="{n["h"]}" as="geometry"/></mxCell>')
    for k,p in enumerate(paths):
        pts=p['pts']; L=sum(abs(a[0]-b[0])+abs(a[1]-b[1]) for a,b in zip(pts,pts[1:]))
        fr=lambda q,n:((q[0]-n['x']+n['w']/2)/n['w'],(q[1]-n['y'])/n['h'])
        a=fr(pts[0],p['src']); b=fr(pts[-1],p['tgt'])
        s=EDGE+f'exitX={a[0]:.3f};exitY={a[1]:.3f};exitDx=0;exitDy=0;exitPerimeter=0;entryX={b[0]:.3f};entryY={b[1]:.3f};entryDx=0;entryDy=0;entryPerimeter=0;'
        gx=off=''
        if p['lab']:
            hor=pts[0][1]==pts[1][1]; wl=lw(p['lab']); d=wl/2+3 if hor else 13
            gx=f' x="{2*d/L-1:.4f}"'; off=f'<mxPoint x="{0 if hor else wl/2+4:g}" y="{-9 if hor else 0}" as="offset"/>'
        arr=''.join(f'<mxPoint x="{x:g}" y="{y:g}"/>' for x,y in pts[1:-1])
        cells.append(f'<mxCell id="e{k}" value="{esc(html.escape(p["lab"]))}" style="{s}" edge="1" parent="1" source="{p["src"]["uid"]}" target="{p["tgt"]["uid"]}"><mxGeometry{gx} relative="1" as="geometry">'+(f'<Array as="points">{arr}</Array>' if arr else '')+off+'</mxGeometry></mxCell>')
    nw=max(300,min(W,480)); nh=32 if len(note)*5.6>nw else 18
    cells.append(f'<mxCell id="note" value="{esc(html.escape(note))}" style="text;html=1;align=center;verticalAlign=top;whiteSpace=wrap;fontStyle=2;fontFamily=Arial;fontSize=11;fontColor=#000000;strokeColor=none;fillColor=none;" vertex="1" parent="1"><mxGeometry x="{W/2-nw/2:g}" y="{bottom+12:g}" width="{nw:g}" height="{nh}" as="geometry"/></mxCell>')
    xml=f'<mxfile host="Lumina flowchart generator"><diagram name="{esc(fig)}"><mxGraphModel grid="1" gridSize="10" page="1" pageWidth="850" pageHeight="1100" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>\n'+'\n'.join(cells)+'\n</root></mxGraphModel></diagram></mxfile>'
    H=bottom+12+nh; sc=min(1,576/(W+24),830/(H+24))
    return xml,issues,(round(W),round(H),round(9*sc,1))
