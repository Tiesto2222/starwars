"""
Saját tervezésű, procedurálisan épített kitbash modellek (GLB) generátora.
Minden geometria ebben a fájlban születik – nincs benne külső modell, így a
licenc a tiéd (a repóban CC0-ként terjeszthető).

Futtatás:  python tools/generate_models.py   ->  assets/models/*.glb
Minden GLB-ben a gyökér node alatt 'LOD0', 'LOD1' (és nagy modelleknél 'LOD2')
gyerek-node van. Egység: méter, Y felfelé, a talppont az origóban.
Egyedi vertex attribútum: _EMIT (0..1) – a világító ablakok/csíkok jelölése.
"""
import json, struct, math, os, random
import numpy as np

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'models')
UVS = 1/4.0  # 1 UV egység = 4 m

HULL   = (0.42, 0.43, 0.45)
HULL2  = (0.30, 0.31, 0.33)
DARK   = (0.08, 0.085, 0.09)
ACCENT = (0.22, 0.23, 0.25)
WARM   = (1.00, 0.72, 0.42)
COOL   = (0.55, 0.80, 1.00)
RED    = (1.00, 0.15, 0.10)

def rot_y(a):
    c,s=math.cos(a),math.sin(a); return np.array([[c,0,s],[0,1,0],[-s,0,c]])
def rot_x(a):
    c,s=math.cos(a),math.sin(a); return np.array([[1,0,0],[0,c,-s],[0,s,c]])
def rot_z(a):
    c,s=math.cos(a),math.sin(a); return np.array([[c,-s,0],[s,c,0],[0,0,1]])

class MB:
    def __init__(self):
        self.p=[];self.n=[];self.uv=[];self.c=[];self.e=[];self.i=[]
    def _tri_list(self, P, N, UV, col, emit, idx):
        b=len(self.p)
        self.p+=P; self.n+=N; self.uv+=UV; self.c+=[col]*len(P); self.e+=[emit]*len(P)
        self.i+=[b+k for k in idx]
    def quad(self, a,b,c,d, col, emit=0.0):
        a,b,c,d=[np.array(x,float) for x in (a,b,c,d)]
        n=np.cross(b-a,d-a); n/=np.linalg.norm(n)+1e-12
        # síkbeli UV méterben
        t=(b-a)/(np.linalg.norm(b-a)+1e-12); bt=np.cross(n,t)
        uv=[(float(np.dot(q,t))*UVS,float(np.dot(q,bt))*UVS) for q in (a,b,c,d)]
        self._tri_list([tuple(a),tuple(b),tuple(c),tuple(d)],[tuple(n)]*4,uv,col,emit,[0,1,2,0,2,3])
    def box(self, c, s, col, emit=0.0, R=None, faces='all'):
        cx,cy,cz=c; sx,sy,sz=s[0]/2,s[1]/2,s[2]/2
        R=np.eye(3) if R is None else R
        C=np.array(c,float)
        def T(x,y,z): return tuple(C+R@np.array([x,y,z]))
        f=[((-sx,-sy,sz),(sx,-sy,sz),(sx,sy,sz),(-sx,sy,sz),'pz'),
           ((sx,-sy,-sz),(-sx,-sy,-sz),(-sx,sy,-sz),(sx,sy,-sz),'nz'),
           ((sx,-sy,sz),(sx,-sy,-sz),(sx,sy,-sz),(sx,sy,sz),'px'),
           ((-sx,-sy,-sz),(-sx,-sy,sz),(-sx,sy,sz),(-sx,sy,-sz),'nx'),
           ((-sx,sy,sz),(sx,sy,sz),(sx,sy,-sz),(-sx,sy,-sz),'py'),
           ((-sx,-sy,-sz),(sx,-sy,-sz),(sx,-sy,sz),(-sx,-sy,sz),'ny')]
        for a,b,cc,d,name in f:
            if faces!='all' and name not in faces: continue
            self.quad(T(*a),T(*b),T(*cc),T(*d),col,emit)
    def cyl(self, c, r, h, seg, col, R=None, r2=None, caps=True, emit=0.0, smooth=True):
        """henger/kúp: tengely a lokális Y, alja c-ben"""
        r2=r if r2 is None else r2
        R=np.eye(3) if R is None else R; C=np.array(c,float)
        T=lambda v: tuple(C+R@np.array(v,float))
        for k in range(seg):
            a0=2*math.pi*k/seg; a1=2*math.pi*(k+1)/seg
            p=[T((r*math.cos(a0),0,r*math.sin(a0))),T((r*math.cos(a1),0,r*math.sin(a1))),
               T((r2*math.cos(a1),h,r2*math.sin(a1))),T((r2*math.cos(a0),h,r2*math.sin(a0)))]
            slope=(r-r2)/h if h else 0
            if smooth:
                n0=R@np.array([math.cos(a0),slope,math.sin(a0)]); n1=R@np.array([math.cos(a1),slope,math.sin(a1)])
                n0/=np.linalg.norm(n0); n1/=np.linalg.norm(n1)
                N=[tuple(n0),tuple(n1),tuple(n1),tuple(n0)]
            else:
                am=(a0+a1)/2; nn=R@np.array([math.cos(am),slope,math.sin(am)]); nn/=np.linalg.norm(nn); N=[tuple(nn)]*4
            u0=a0*max(r,r2)*UVS; u1=a1*max(r,r2)*UVS
            UV=[(u0,0),(u1,0),(u1,h*UVS),(u0,h*UVS)]
            # oldalfal a kifelé néző sorrenddel
            self._tri_list([p[0],p[3],p[2],p[1]],[N[0],N[3],N[2],N[1]],[UV[0],UV[3],UV[2],UV[1]],col,emit,[0,1,2,0,2,3])
        if caps:
            for y,rr,sgn in ((h,r2,1),(0,r,-1)):
                if rr<=0: continue
                ctr=T((0,y,0)); nn=tuple(R@np.array([0,sgn,0.0]))
                for k in range(seg):
                    a0=2*math.pi*k/seg; a1=2*math.pi*(k+1)/seg
                    q0=T((rr*math.cos(a0),y,rr*math.sin(a0))); q1=T((rr*math.cos(a1),y,rr*math.sin(a1)))
                    tri=[ctr,q1,q0] if sgn>0 else [ctr,q0,q1]
                    uv=[(0.5,0.5),(math.cos(a1)*rr*UVS,math.sin(a1)*rr*UVS),(math.cos(a0)*rr*UVS,math.sin(a0)*rr*UVS)]
                    self._tri_list(tri,[nn]*3,uv,col,emit,[0,1,2])
    def dome(self, c, r, seg, rings, col, emit=0.0):
        C=np.array(c,float)
        for j in range(rings):
            t0=(math.pi/2)*j/rings; t1=(math.pi/2)*(j+1)/rings
            for k in range(seg):
                a0=2*math.pi*k/seg; a1=2*math.pi*(k+1)/seg
                def P(t,a): return np.array([math.cos(t)*math.cos(a),math.sin(t),math.cos(t)*math.sin(a)])
                vs=[P(t0,a0),P(t1,a0),P(t1,a1),P(t0,a1)]
                pts=[tuple(C+v*r) for v in vs]; ns=[tuple(v) for v in vs]
                uv=[(a0*r*UVS,t0*r*UVS),(a0*r*UVS,t1*r*UVS),(a1*r*UVS,t1*r*UVS),(a1*r*UVS,t0*r*UVS)]
                self._tri_list(pts,ns,uv,col,emit,[0,1,2,0,2,3])
    def pipe(self, a, b, r, seg, col, caps=False):
        a=np.array(a,float); b=np.array(b,float); d=b-a; L=np.linalg.norm(d); y=d/L
        x=np.cross(y,[0,0,1.0]) if abs(y[2])<0.9 else np.cross(y,[1.0,0,0]); x/=np.linalg.norm(x); z=np.cross(x,y)
        self.cyl(tuple(a),r,L,seg,col,R=np.column_stack([x,y,z]),caps=caps)
    def windows_on_face(self, origin, u, v, n, W, H, rows, cols, rng, lit=0.35, ww=0.9, wh=1.3, col=WARM, cool=0.2):
        """ablakok egy fal síkján: origin = bal alsó sarok, u/v egységvektorok"""
        origin=np.array(origin,float);u=np.array(u,float);v=np.array(v,float);n=np.array(n,float)
        for r_ in range(rows):
            for c_ in range(cols):
                if rng.random()>lit: continue
                cx=(c_+0.5)*W/cols; cy=(r_+0.5)*H/rows
                p=origin+u*cx+v*cy+n*0.06
                a=p-u*ww/2-v*wh/2; b=p+u*ww/2-v*wh/2; c=p+u*ww/2+v*wh/2; d=p-u*ww/2+v*wh/2
                self.quad(a,b,c,d, COOL if rng.random()<cool else col, 1.0)
    def tris(self): return len(self.i)//3

def box_windows(mb, c, s, rng, floor_h=4.0, spacing=3.2, lit=0.33, skip_faces=()):
    cx,cy,cz=c; sx,sy,sz=s
    y0=cy-sy/2; rows=max(1,int(sy/floor_h)); 
    faces=[('pz',(cx-sx/2,y0,cz+sz/2),(1,0,0),(0,0,1),sx),
           ('nz',(cx+sx/2,y0,cz-sz/2),(-1,0,0),(0,0,-1),sx),
           ('px',(cx+sx/2,y0,cz+sz/2),(0,0,-1),(1,0,0),sz),
           ('nx',(cx-sx/2,y0,cz-sz/2),(0,0,1),(-1,0,0),sz)]
    for name,o,u,n,W in faces:
        if name in skip_faces: continue
        mb.windows_on_face(o,u,(0,1,0),n,W,sy,rows,max(1,int(W/spacing)),rng,lit=lit)

def floor_bands(mb, c, s, every=8.0, col=DARK):
    cx,cy,cz=c; sx,sy,sz=s; y=cy-sy/2+every
    while y<cy+sy/2-1:
        mb.box((cx,y,cz),(sx+0.6,0.5,sz+0.6),col); y+=every

def band_strips(mb, c, s, rng, every=8.0, prob=0.4):
    """LOD1: ablaksorok helyett vékony, gyengén világító csíkok"""
    cx,cy,cz=c; sx,sy,sz=s; y=cy-sy/2+every/2
    while y<cy+sy/2-1:
        for (o,u,n,W) in [((cx-sx/2,y,cz+sz/2+0.08),(1,0,0),(0,0,1),sx),((cx+sx/2,y,cz-sz/2-0.08),(-1,0,0),(0,0,-1),sx),
                          ((cx+sx/2+0.08,y,cz+sz/2),(0,0,-1),(1,0,0),sz),((cx-sx/2-0.08,y,cz-sz/2),(0,0,1),(-1,0,0),sz)]:
            if rng.random()<prob:
                o=np.array(o);u=np.array(u);a0=rng.uniform(0.05,0.4)*W;a1=rng.uniform(0.6,0.95)*W
                v=np.array((0,1,0))
                mb.quad(o+u*a0-v*0.6,o+u*a1-v*0.6,o+u*a1+v*0.6,o+u*a0+v*0.6,WARM,0.45)
        y+=every

# ---------------------------------------------------------------- NAGY
def tower_hab():
    rng=random.Random(11); L0,L1,L2=MB(),MB(),MB()
    tiers=[((0,5,0),(46,10,46)),((0,35,0),(36,50,36)),((0,80,0),(28,40,28)),((0,115,0),(18,30,18))]
    for i,(c,s) in enumerate(tiers):
        col=HULL if i%2==0 else HULL2
        L0.box(c,s,col); L1.box(c,s,col)
        if i>0: L2.box(c,s,col)
        if i>0:
            floor_bands(L0,c,s); box_windows(L0,c,s,rng,lit=0.3)
            band_strips(L1,c,s,rng)
    # setback-gépészet, csövek, antennák
    for (c,s) in tiers[:-1]:
        top=c[1]+s[1]/2
        for k in range(6):
            L0.box((rng.uniform(-s[0]/2+3,s[0]/2-3),top+1.2,rng.uniform(-s[2]/2+3,s[2]/2-3)),(rng.uniform(2,5),2.4,rng.uniform(2,5)),ACCENT)
    for sx in (-1,1):
        L0.pipe((sx*18.6,10,18.6),(sx*18.6,60,18.6),0.9,8,DARK)
        L0.pipe((sx*14.6,60,-14.6),(sx*14.6,100,-14.6),0.7,8,DARK)
    for k,(x,z,h) in enumerate([(4,3,22),(-5,-2,16),(2,-6,12)]):
        L0.cyl((x,130,z),0.45,h,6,DARK); L0.box((x,130+h,z),(0.8,0.8,0.8),RED,1.0)
    L1.cyl((4,130,3),0.6,22,4,DARK,caps=False)
    L0.box((0,131,0),(8,2,8),ACCENT)
    return 'tower_hab',[L0,L1,L2]

def hangar_block():
    rng=random.Random(12); L0,L1,L2=MB(),MB(),MB()
    W,H,D=150,30,56
    for m in (L0,L1,L2): m.box((0,H/2,0),(W,H,D),HULL2)
    # tetőbordák
    for x in np.arange(-W/2+5,W/2,10):
        L0.box((x,H+1.0,0),(2.2,2.0,D+1),ACCENT)
        if int(x)%30==0: L1.box((x,H+0.8,0),(2.5,1.6,D+0.6),ACCENT)
    # hangárkapu (sötét bemélyedés + kék keret)
    L0.box((0,11,D/2+0.2),(60,18,0.6),DARK); L1.box((0,11,D/2+0.2),(60,18,0.6),DARK)
    for m,e in ((L0,1.0),(L1,0.8)):
        m.box((0,20.5,D/2+0.6),(62,0.6,0.4),COOL,e); m.box((0,1.5,D/2+0.6),(62,0.6,0.4),COOL,e)
    for sx in (-1,1): L0.box((sx*30.5,11,D/2+0.6),(0.6,19,0.4),COOL,1.0)
    # támpillérek, tetőszellőzők, csövek, ablaksorok
    for x in np.arange(-W/2+8,W/2,16):
        for sz in (-1,1): L0.box((x,H/2,sz*(D/2+1.5)),(3,H,3),ACCENT)
    for k in range(10):
        L0.cyl((rng.uniform(-W/2+6,W/2-6),H,rng.uniform(-D/2+6,D/2-6)),rng.uniform(1.5,3),rng.uniform(2,5),10,DARK)
    for y in (4,6.5):
        L0.pipe((-W/2,y,-D/2-0.9),(W/2,y,-D/2-0.9),0.55,8,DARK)
    for sz,n in ((1,(0,0,1)),(-1,(0,0,-1))):
        for yy in (24,):
            L0.windows_on_face((-W/2+4 if sz>0 else W/2-4,yy,sz*(D/2)),(1 if sz>0 else -1,0,0),(0,1,0),n,W-8,3,1,40,rng,lit=0.55)
    return 'hangar_block',[L0,L1,L2]

def reactor_stack():
    rng=random.Random(13); L0,L1,L2=MB(),MB(),MB()
    stacks=[((0,0,-14),13,95),((-15,0,12),11,75),((15,0,12),10,62)]
    L0.box((0,3,0),(62,6,58),HULL2); L1.box((0,3,0),(62,6,58),HULL2); L2.box((0,3,0),(62,6,58),HULL2)
    for (c,r,h) in stacks:
        L0.cyl(c,r,h,28,HULL,r2=r*0.82); L1.cyl(c,r,h,12,HULL,r2=r*0.82); L2.cyl(c,r,h,6,HULL,r2=r*0.82,smooth=False)
        for y in np.arange(12,h-4,14):
            rr=r-(r-r*0.82)*y/h
            L0.cyl((c[0],y,c[2]),rr+0.8,1.6,28,DARK)
        top=r*0.82
        L0.cyl((c[0],h,c[2]),top+0.3,0.8,28,COOL,emit=1.0,caps=False)
        L0.cyl((c[0],h-0.2,c[2]),top-1.2,0.3,28,COOL,emit=0.6)
        L1.cyl((c[0],h,c[2]),top+0.3,0.8,12,COOL,emit=1.0,caps=False)
        for k in range(8):
            a=rng.uniform(0,2*math.pi); y=rng.uniform(8,h-8)
            L0.box((c[0]+math.cos(a)*(r*0.95),y,c[2]+math.sin(a)*(r*0.95)),(1.2,1.6,1.2),WARM,1.0)
    for (a,b) in ((0,1),(0,2),(1,2)):
        pa=np.array(stacks[a][0]);pb=np.array(stacks[b][0]); y=30+a*8
        L0.pipe(pa+[0,y,0],pb+[0,y,0],1.5,10,ACCENT); L0.pipe(pa+[0,y+4,0],pb+[0,y+4,0],0.8,8,DARK)
    return 'reactor_stack',[L0,L1,L2]

# ---------------------------------------------------------------- KÖZEPES
def vent_array():
    rng=random.Random(21); L0,L1=MB(),MB()
    L0.box((0,1.5,0),(24,3,14),HULL2); L1.box((0,1.5,0),(24,3,14),HULL2)
    for x in np.arange(-11,11.5,1.1):
        L0.box((x,4.2,0),(0.25,2.4,12.5),ACCENT)
    L0.box((0,3.1,0),(23,0.2,12),WARM,0.6)   # izzó hőcserélő a bordák alatt
    L1.box((0,4.2,0),(23,2.4,12.5),ACCENT); L1.box((0,5.45,0),(22,0.1,11),WARM,0.25)
    for sz in (-1,1): L0.pipe((-12,1.2,sz*7.6),(12,1.2,sz*7.6),0.6,8,DARK)
    L0.box((12.8,2,0),(1.6,4,5),DARK)
    return 'vent_array',[L0,L1]

def turret_mount():
    L0,L1=MB(),MB()
    L0.cyl((0,0,0),8,3,12,HULL2,r2=7,smooth=False); L1.cyl((0,0,0),8,3,6,HULL2,r2=7,smooth=False)
    L0.cyl((0,3,0),6,1.2,24,DARK); L0.dome((0,4.2,0),5.2,20,6,ACCENT); L1.dome((0,3,0),5.4,8,2,ACCENT)
    Rb=rot_x(-0.6)
    for sx in (-1,1):
        L0.cyl((sx*1.4,6.5,1.0),0.45,9,8,DARK,R=Rb); L0.cyl((sx*1.4,6.5,1.0),0.7,2.0,8,ACCENT,R=Rb)
        L0.box((sx*1.4,6.5,1.0)+Rb@np.array([0,9.05,0]),(0.5,0.1,0.5),(1,0.45,0.2),1.0)
    L0.box((0,9,-3.5),(2.2,1.2,1.6),DARK); L0.box((0,9.7,-3.5),(0.4,0.4,0.4),RED,1.0)
    return 'turret_mount',[L0,L1]

def sensor_mast():
    L0,L1=MB(),MB(); H=45
    L0.box((0,1,0),(8,2,8),HULL2); L1.box((0,1,0),(8,2,8),HULL2)
    for sx,sz in ((-1,-1),(1,-1),(1,1),(-1,1)):
        L0.pipe((sx*3,2,sz*3),(sx*0.8,H,sz*0.8),0.22,5,DARK)
    for y in np.arange(5,H,4.5):
        w=3-(3-0.8)*(y-2)/(H-2)
        for (a,b) in (((-w,y,-w),(w,y+4.5,-w)),((w,y,-w),(w,y+4.5,w)),((w,y,w),(-w,y+4.5,w)),((-w,y,w),(-w,y+4.5,-w))):
            L0.pipe(a,b,0.12,4,DARK)
    L1.cyl((0,2,0),2.5,H-2,4,DARK,r2=0.8,smooth=False)
    Rd=rot_x(0.9)
    L0.cyl((0,H-8,0),0.3,5.5,12,ACCENT,R=Rd,r2=5,caps=False); L0.cyl((0,H-8,0)+Rd@np.array([0,5.5,0]),0.15,2,6,DARK,R=Rd)
    L1.cyl((0,H-8,0),0.3,5.5,6,ACCENT,R=Rd,r2=5,caps=False)
    L0.box((0,H+0.5,0),(0.9,0.9,0.9),RED,1.0); L1.box((0,H+0.5,0),(1.2,1.2,1.2),RED,1.0)
    return 'sensor_mast',[L0,L1]

def pipe_manifold():
    rng=random.Random(24); L0,L1=MB(),MB()
    L0.box((0,1,0),(22,2,10),HULL2); L1.box((0,1,0),(22,2,10),HULL2)
    for k,z in enumerate((-3,0,3)):
        L0.pipe((-11,4+k*0.4,z),(11,4+k*0.4,z),1.2,14,ACCENT)
        for x in (-8,0,8): L0.cyl((x,4+k*0.4-1.4,z),1.45,0.4,14,DARK,R=rot_z(math.pi/2) if False else None)
    L1.pipe((-11,4,-2),(11,4,-2),1.4,6,ACCENT); L1.pipe((-11,4,2),(11,4,2),1.4,6,ACCENT)
    for x in (-6,2,7):
        L0.pipe((x,2,-4.5),(x,9,-4.5),0.8,10,DARK); L0.box((x,9.5,-4.5),(2,1.2,2),HULL2)
    for x in (-9,9):
        L0.box((x,6.5,4.5),(2.5,3,1.5),HULL2); L0.box((x,7.2,5.3),(0.6,0.3,0.1),(0.3,1,0.4),1.0)
    return 'pipe_manifold',[L0,L1]

# ---------------------------------------------------------------- APRÓ
def pipe_run():
    L0=MB(); Lx=32
    for (z,y,r) in ((-1.2,1.4,0.35),(0,1.6,0.6),(1.4,1.3,0.45)):
        L0.pipe((-Lx/2,y,z),(Lx/2,y,z),r,8,ACCENT if r>0.5 else DARK)
        for x in np.arange(-Lx/2+2,Lx/2,8): L0.cyl((x-0.2,y,z),r+0.15,0.4,8,DARK,R=rot_z(-math.pi/2))
    for x in np.arange(-Lx/2+1,Lx/2,4): L0.box((x,0.7,0),(0.4,1.4,3.8),HULL2)
    return 'pipe_run',[L0]

def window_wall():
    rng=random.Random(31); L0=MB()
    L0.box((0,2.5,0),(16,5,2.4),HULL2)
    L0.windows_on_face((-8,0.6,1.2),(1,0,0),(0,1,0),(0,0,1),16,3.6,2,10,rng,lit=0.6,ww=0.8,wh=1.0)
    L0.windows_on_face((8,0.6,-1.2),(-1,0,0),(0,1,0),(0,0,-1),16,3.6,2,10,rng,lit=0.6,ww=0.8,wh=1.0)
    L0.box((0,5.15,0),(16.4,0.3,2.8),ACCENT); L0.box((6,1.2,1.25),(1.4,2.4,0.1),DARK)
    L0.box((0,5.4,1.3),(12,0.12,0.12),COOL,1.0)
    return 'window_wall',[L0]

def hatch_set():
    rng=random.Random(32); L0=MB()
    L0.box((0,0.25,0),(8,0.5,8),HULL2)
    for k in range(7):
        s=rng.uniform(0.8,2.4); L0.box((rng.uniform(-3,3),0.5+s/4,rng.uniform(-3,3)),(s,s/2,s*rng.uniform(0.7,1.4)),rng.choice([HULL,ACCENT,DARK]))
    L0.cyl((2.5,0.5,-2.5),1.2,0.3,12,DARK)
    for k in range(4): L0.box((rng.uniform(-3.6,3.6),0.6,rng.uniform(-3.6,3.6)),(0.25,0.2,0.25),rng.choice([(1,0.6,0.2),RED,COOL]),1.0)
    return 'hatch_set',[L0]

# ---------------------------------------------------------------- GLB író
def write_glb(name, lods, path):
    bin_=bytearray(); bufferViews=[]; accessors=[]; meshes=[]; nodes=[]
    def add(arr, comp, typ, target=None, minmax=False):
        nonlocal bin_
        while len(bin_)%4: bin_+=b'\0'
        data=arr.tobytes(); bv={'buffer':0,'byteOffset':len(bin_),'byteLength':len(data)}
        if target: bv['target']=target
        bufferViews.append(bv); bin_+=data
        acc={'bufferView':len(bufferViews)-1,'componentType':comp,'count':int(arr.shape[0]),'type':typ}
        if minmax: acc['min']=[float(x) for x in arr.min(0)]; acc['max']=[float(x) for x in arr.max(0)]
        accessors.append(acc); return len(accessors)-1
    children=[]
    for li,m in enumerate(lods):
        P=np.array(m.p,np.float32); N=np.array(m.n,np.float32); UV=np.array(m.uv,np.float32)
        C=np.array(m.c,np.float32); E=np.array(m.e,np.float32).reshape(-1,1); I=np.array(m.i,np.uint32)
        attrs={'POSITION':add(P,5126,'VEC3',34962,True),'NORMAL':add(N,5126,'VEC3',34962),
               'TEXCOORD_0':add(UV,5126,'VEC2',34962),'COLOR_0':add(C,5126,'VEC3',34962),'_EMIT':add(E,5126,'SCALAR',34962)}
        ind=add(I,5125,'SCALAR',34963)
        meshes.append({'name':f'{name}_LOD{li}','primitives':[{'attributes':attrs,'indices':ind,'material':0,'mode':4}]})
        nodes.append({'name':f'LOD{li}','mesh':len(meshes)-1}); children.append(len(nodes)-1)
    nodes.append({'name':name,'children':children})
    gltf={'asset':{'version':'2.0','generator':'citadella-vr generate_models.py','copyright':'CC0 – saját, procedurális modell'},
          'scene':0,'scenes':[{'nodes':[len(nodes)-1]}],'nodes':nodes,'meshes':meshes,
          'materials':[{'name':'kit','pbrMetallicRoughness':{'baseColorFactor':[1,1,1,1],'metallicFactor':0.6,'roughnessFactor':0.55}}],
          'accessors':accessors,'bufferViews':bufferViews,'buffers':[{'byteLength':len(bin_)}]}
    js=json.dumps(gltf,separators=(',',':')).encode()
    while len(js)%4: js+=b' '
    while len(bin_)%4: bin_+=b'\0'
    total=12+8+len(js)+8+len(bin_)
    with open(path,'wb') as f:
        f.write(struct.pack('<III',0x46546C67,2,total))
        f.write(struct.pack('<II',len(js),0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II',len(bin_),0x004E4942)); f.write(bin_)

if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True)
    for fn in (tower_hab,hangar_block,reactor_stack,vent_array,turret_mount,sensor_mast,pipe_manifold,pipe_run,window_wall,hatch_set):
        name,lods=fn(); p=os.path.join(OUT,name+'.glb'); write_glb(name,lods,p)
        print(f'{name:15s}', ' / '.join(f'LOD{i}: {m.tris():6d} háromszög' for i,m in enumerate(lods)), f'  {os.path.getsize(p)/1024:7.1f} KB')
