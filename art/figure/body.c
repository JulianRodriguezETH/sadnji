// The figure, modelled from scratch: hood, mantle, pleated robe, wide sleeves.
// Writes brightness, material and how freely each point moves in the wind.
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
typedef struct{float x,y,z;}V;static V v(float x,float y,float z){V a={x,y,z};return a;}static V A(V a,V b){return v(a.x+b.x,a.y+b.y,a.z+b.z);}static V S(V a,float k){return v(a.x*k,a.y*k,a.z*k);}static float D(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}static V N(V a){return S(a,1/sqrtf(D(a,a)));}
static float cl(float x,float a,float b){return x<a?a:x>b?b:x;}static float ss(float a,float b,float x){x=cl((x-a)/(b-a),0,1);return x*x*(3-2*x);}static float sm(float a,float b,float k){float h=cl(.5f+.5f*(b-a)/k,0,1);return b*(1-h)+a*h-k*h*(1-h);}static float sx(float a,float b,float k){return -sm(-a,-b,k);}
static float cone(V p,V a,V b,float r1,float r2){V d=A(b,S(a,-1)),w=A(p,S(a,-1));float t=cl(D(w,d)/D(d,d),0,1);V e=A(w,S(d,-t));return sqrtf(D(e,e))-(r1+(r2-r1)*t);}
static float ell(V p,V c,V r){V q=v((p.x-c.x)/r.x,(p.y-c.y)/r.y,(p.z-c.z)/r.z);float k=sqrtf(D(q,q));return (k-1)*fminf(r.x,fminf(r.y,r.z));}
static int mat;
static float mp(V p){float d=1e3f,e;mat=1;float ax=fabsf(p.x);
 {float y=cl(p.y,.015f,1.12f),dn=ss(1.06f,.0f,y);float lean=.075f*dn*dn;float cx=p.x-lean,rx=.118f+.170f*powf(dn,1.25f),rz=.09f+.13f*dn,an=atan2f(p.z/rz,cx/rx);float pl=(.020f*sinf(an*17+2.2f*sinf(y*3.1f)+y*2)+.012f*sinf(an*29-y*6))*dn*1.15f+.018f*dn*sinf(an*5+1);
  float q=sqrtf(cx*cx/(rx*rx)+p.z*p.z/(rz*rz));float hem=.02f+.022f*sinf(an*7);float r=fmaxf((q-1)*fminf(rx,rz)+pl,fmaxf(hem-p.y,p.y-1.12f));
  // an open front: the robe parts over the stride
  float ga=fabsf(cx+.055f+.10f*dn)-.004f-.075f*ss(.75f,.0f,y);if(p.z<0)r=sx(r,-ga,.02f);d=r*.5f;}
 {float l1=cone(p,v(-.045f,.95f,0),v(-.105f,.06f,-.06f),.050f,.040f),l2=cone(p,v(.045f,.95f,0),v(.09f,.06f,.03f),.050f,.040f);float b=fminf(ell(p,v(-.125f,.03f,-.115f),v(.05f,.04f,.11f)),ell(p,v(.105f,.03f,-.02f),v(.05f,.04f,.11f)));e=fminf(fminf(l1,l2),b);if(e<d){d=e;mat=2;}}
 {float y=cl(p.y,1.02f,1.42f),rx=.116f+.060f*ss(1.02f,1.36f,y),rz=.10f+.02f*ss(1.02f,1.3f,y);float q=sqrtf(p.x*p.x/(rx*rx)+p.z*p.z/(rz*rz));float seam=.010f*expf(-powf((ax-.03f-.10f*ss(1.05f,1.40f,y))*55,2));e=fmaxf((q-1)*fminf(rx,rz)+seam,fmaxf(1.02f-p.y,p.y-1.42f))*.7f;if(e<d){d=e;mat=1;}}
 for(int i=0;i<3;i++){float y0=1.045f+.036f*i;V q=v(p.x/1.14f,p.y-y0-.015f*p.x,p.z);float r=sqrtf(q.x*q.x+q.z*q.z)-.108f;e=sqrtf(r*r+q.y*q.y)-.018f;if(e<d){d=e;mat=3;}}
 {float y=cl(p.y,1.12f,1.60f),dn=ss(1.62f,1.14f,y);float rx=.062f+.205f*powf(dn,1.15f),rz=.065f+.105f*dn;float an=atan2f(p.z/rz,p.x/rx);float f=(.011f*sinf(an*9+y*16+1.5f*sinf(y*9))+.006f*sinf(an*19-y*12))*ss(0,.5f,dn);float cow=.012f*sinf(y*58-6*p.x*p.x*20)*ss(.75f,.1f,dn);float q=sqrtf(p.x*p.x/(rx*rx)+p.z*p.z/(rz*rz));float hem=1.205f-.11f*ss(-.2f,.28f,p.x)+.012f*sinf(an*7)+.08f*cosf(an*2+3.14f)*.5f;e=fmaxf((q-1)*fminf(rx,rz)+f+cow,fmaxf(hem-p.y,p.y-1.62f))*.5f;if(e<d){d=e;mat=1;}}
 for(int s=-1;s<=1;s+=2){V h=v(p.x*s,p.y,p.z);float fl=.0035f*sinf(h.y*60+h.x*35)+.004f*sinf(h.z*70+h.y*18);float a=sm(cone(h,v(.165f,1.385f,0),v(.262f,1.10f,-.02f),.052f,.050f),cone(h,v(.262f,1.10f,-.02f),v(.372f,.845f,-.07f),.050f,.088f),.03f)+fl;a=fmaxf(a,-cone(h,v(.372f,.82f,-.07f),v(.39f,.72f,-.08f),.070f,.084f));if(a*.75f<d){d=a*.75f;mat=1;}
  float hd=fminf(ell(h,v(.384f,.785f,-.075f),v(.026f,.056f,.030f)),cone(h,v(.380f,.75f,-.10f),v(.408f,.745f,-.095f),.020f,.018f));if(hd<d){d=hd;mat=2;}float pl=fmaxf(cone(h,v(.394f,.79f,-.10f),v(.402f,.655f,-.10f),.020f,.020f),-1);if(pl<d){d=pl;mat=3;}}
 {V q=v(p.x*(1+.9f*ss(1.72f,1.90f,p.y)),p.y,p.z-.13f*ss(1.66f,1.92f,p.y));float o=ell(q,v(0,1.685f,.012f),v(.102f,.200f,.128f));o=sm(o,cone(v(p.x,p.y,p.z),v(0,1.62f,.01f),v(0,1.47f,.0f),.098f,.150f),.05f);o+=.0035f*sinf(atan2f(p.x,-p.z)*13+p.y*22)+.003f*sinf(p.y*70+p.x*p.x*260);
  float in=ell(v(p.x*(1+.55f*ss(1.66f,1.80f,p.y)),p.y,p.z),v(0,1.655f,-.135f),v(.070f,.150f,.17f));float hood=sx(o,-in,.012f)*.7f;if(hood<d){d=hood;mat=1;}float fc=ell(p,v(0,1.655f,-.005f),v(.068f,.135f,.07f));if(fc<d){d=fc;mat=5;}}
 return d;}
static V nrm(V p){float e=.0016f,d=mp(p);return N(v(mp(v(p.x+e,p.y,p.z))-d,mp(v(p.x,p.y+e,p.z))-d,mp(v(p.x,p.y,p.z+e))-d));}
int main(){int W=900,H=840;float*o=malloc(W*H*3*4);
 #pragma omp parallel for schedule(dynamic,4)
 for(int y=0;y<H;y++)for(int x=0;x<W;x++){float wx=-.95f+2.25f*(x+.5f)/W,wy=2.05f-2.1f*(y+.5f)/H;V q=v(wx,wy,-1.2f),d=v(0,0,1);float t=0;int hit=0;for(int i=0;i<300;i++){float h=mp(A(q,S(d,t)));if(h<.0007f){hit=mat;break;}t+=h*.8f;if(t>2.4f)break;}
  float b=0,m=0,f=0;if(hit){V p=A(q,S(d,t)),n=nrm(p);int mm=hit;V k=N(v(-.80f,.50f,-.36f)),r=N(v(.85f,.25f,.30f));float df=cl(D(n,k),0,1),ri=cl(D(n,r),0,1);float ao=1;for(int i=1;i<6;i++){float h=.018f*i;ao-=(h-mp(A(p,S(n,h))))*(5.5f/i);}ao=cl(ao,0,1);
   float sh=1;{float s=.02f;for(int i=0;i<40;i++){float h=mp(A(p,S(k,s)));sh=fminf(sh,10*h/s);if(h<.001f){sh=0;break;}s+=cl(h,.01f,.08f);if(s>.9f)break;}sh=cl(sh,0,1);}
   float al=mm==1?1:mm==2?.75f:mm==3?1.15f:mm==5?.0f:1;b=al*(.035f+1.10f*powf(df,1.35f)*(.12f+.88f*sh)+.55f*powf(ri,2.f))*(.10f+.90f*ao);float edge=1-fabsf(n.z);b+=al*.16f*edge*edge*ao;b=powf(cl(b,0,1.2f),.92f);if(mm==5){b=.02f;if(fabsf(p.x)<.0055f&&p.y>1.600f&&p.y<1.715f)b=1.2f;}m=mm==3?4:1;f=mm==1?ss(.85f,.0f,p.y)*.42f:0;}
  o[(y*W+x)*3]=b;o[(y*W+x)*3+1]=hit?m:0;o[(y*W+x)*3+2]=f;}
 fwrite(o,4,W*H*3,stdout);}
