import numpy as np, cv2
W,H=900,840
B=np.fromfile('body.bin',np.float32).reshape(H,W,3).copy()
X=lambda x:(x+.95)/2.25*W; Y=lambda y:(2.05-y)/2.1*H
bri=np.zeros((H,W),np.float32); mat=np.zeros((H,W),np.float32); free=np.zeros((H,W),np.float32)
def bez(P,t): 
    P=np.array(P,float); t=t[:,None]; return (1-t)**3*P[0]+3*(1-t)**2*t*P[1]+3*(1-t)*t*t*P[2]+t**3*P[3]
def cape(P,w0,w1,m,seed,gain,fr0=0.0):
    nv,ns=1700,900; vv=np.linspace(0,1,nv); s=np.linspace(-1,1,ns); C=bez(P,vv); d=np.gradient(C,axis=0); d/=np.linalg.norm(d,axis=1)[:,None]; n=np.stack([-d[:,1],d[:,0]],1)
    r=np.random.default_rng(seed); V_,S_=np.meshgrid(vv,s,indexing='ij')
    wd=w0+(w1-w0)*V_**.8*(1-.18*V_**4)
    h=np.zeros_like(V_); dh=np.zeros_like(V_)
    for k in range(7):
        f=r.uniform(3,17); ph=r.uniform(0,6.28); kv=r.uniform(-3.5,3.5); a=1/(1+f*.10)*r.uniform(.5,1); arg=f*S_*(1-.25*V_)+ph+kv*V_+.8*np.sin(3*V_+ph); h+=a*np.sin(arg); dh+=a*f*np.cos(arg)
    dh/=np.abs(dh).max(); h/=np.abs(h).max()
    lig=np.clip(.40+.95*dh+.22*h,0,1)**1.35; lig*=.34+.66*(1-V_)**.25*(.75+.25*np.sin(9*V_+3*S_))
    end=1-.10*np.abs(S_)**2-.07*np.abs(np.sin(S_*9+seed))-.05*np.abs(np.sin(S_*23+seed*2)); keep=V_<end
    px=C[:,0][:,None]+n[:,0][:,None]*wd*S_+.025*h*V_; py=C[:,1][:,None]+n[:,1][:,None]*wd*S_+.035*h*V_
    xi=np.round(X(px)).astype(int); yi=np.round(Y(py)).astype(int); ok=keep&(xi>=0)&(xi<W)&(yi>=0)&(yi<H)
    L=np.zeros((H,W),np.float32); M=np.zeros((H,W),np.float32); F=np.zeros((H,W),np.float32); o=np.argsort(h[ok]); a,b=yi[ok][o],xi[ok][o]
    L[a,b]=(lig[ok]*gain)[o]; M[a,b]=1; F[a,b]=(fr0+(1-fr0)*V_[ok]**1.1)[o]
    K=np.ones((3,3),np.uint8); M2=cv2.morphologyEx(M,cv2.MORPH_CLOSE,K,iterations=2); L2=cv2.dilate(L,K); F2=cv2.dilate(F,K); L=np.where(M>0,L,L2); F=np.where(M>0,F,F2); on=M2>0
    bri[on]=L[on]; mat[on]=m; free[on]=F[on]
# the halo, an eclipse ring
yy,xx=np.mgrid[0:H,0:W]; R=np.hypot((xx-X(0))/W*2.25,(yy-Y(1.69))/H*2.1); ring=np.exp(-((R-.335)/.0085)**2)+.35*np.exp(-((R-.375)/.005)**2)*(np.sin(np.arctan2(yy-Y(1.7),xx-X(0))*24)>0)
on=ring>.18; bri[on]=ring[on]*1.0; mat[on]=4
cape([(.00,1.30),(.40,1.22),(.55,.66),(1.14,.26)],.13,.27,3,5,1.1)      # blue, behind
cape([(-.02,1.46),(.36,1.60),(.62,1.06),(1.20,1.02)],.085,.36,2,23,1.15)   # green, above
on=B[...,1]>0; bri[on]=B[...,0][on]; mat[on]=B[...,1][on]; free[on]=B[...,2][on]
def wire(P,m,w=.017):
    t=np.linspace(0,1,2600); C=bez(P,t)
    for (a,b),q in zip(C,t):
        cx,cy=X(a),Y(b); r=w/2.25*W
        x0,x1,y0,y1=int(cx-r-1),int(cx+r+2),int(cy-r-1),int(cy+r+2)
        if x0<0 or y0<0 or x1>=W or y1>=H: continue
        yy,xx=np.mgrid[y0:y1,x0:x1]; dd=np.hypot(xx-cx,yy-cy)/r; k=dd<1; l=np.clip(1-.75*((xx-cx+r*.35)**2+(yy-cy+r*.35)**2)/(r*r*1.6),.18,1)*(1 if int(q*64)%2 else .62)
        bri[y0:y1,x0:x1][k]=l[k]; mat[y0:y1,x0:x1][k]=m; free[y0:y1,x0:x1][k]=0
wire([(-.402,.655),(-.43,.25),(-.60,.02),(-.95,.06)],2); wire([(.402,.655),(.43,.20),(.60,-.01),(1.30,.035)],3)
out=np.zeros((H,W,3),np.uint8); out[...,2]=np.clip(bri,0,1)*255; out[...,1]=mat*50; out[...,0]=np.clip(free,0,1)*255
cv2.imwrite('map.png',out)
col={0:(0,0,0),1:(240,245,250),2:(110,235,110),3:(245,190,90),4:(170,225,245)}
pv=np.zeros((H,W,3)); 
for k,c in col.items(): pv[mat==k]=np.array(c)
cv2.imwrite('pv.png',pv*np.clip(bri,0,1)[...,None])
