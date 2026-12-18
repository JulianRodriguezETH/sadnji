// two strands braid into one over black water, toward an eclipse
#include <stdio.h>
#include <math.h>
#include <stdlib.h>
typedef struct{float x,y,z;}V;static V v(float x,float y,float z){V a={x,y,z};return a;}
static V A(V a,V b){return v(a.x+b.x,a.y+b.y,a.z+b.z);}static V S(V a,float k){return v(a.x*k,a.y*k,a.z*k);}
static float D(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}static V N(V a){return S(a,1/sqrtf(D(a,a)));}
static float cl(float x,float a,float b){return x<a?a:x>b?b:x;}static float ss(float a,float b,float x){x=cl((x-a)/(b-a),0,1);return x*x*(3-2*x);}
static float hs(float n){float s=sinf(n)*43758.5453f;return s-floorf(s);}
static float ns(float x,float y){float i=floorf(x),j=floorf(y),f=x-i,g=y-j;f=f*f*(3-2*f);g=g*g*(3-2*g);float n=i+j*57;
 return (hs(n)*(1-f)+hs(n+1)*f)*(1-g)+(hs(n+57)*(1-f)+hs(n+58)*f)*g;}
static float fb(float x,float y){float s=0,a=.5;for(int i=0;i<5;i++){s+=a*ns(x,y);x=x*2.03f+3.1f;y=y*2.01f+1.7f;a*=.5f;}return s;}
static int mat;
#define NS 320
#define GR 10
static V P[2][NS+1];static float BC[2][NS/GR][4];static float PI2=6.2831853f;
static V lp(V a,V b,float t){return A(S(a,1-t),S(b,t));}
static V bez(V a,V b,V c,V d,float t){V e=lp(a,b,t),f=lp(b,c,t),g=lp(c,d,t);return lp(lp(e,f,t),lp(f,g,t),t);}
static float RAD=.50f;
static void build(){for(int s=0;s<2;s++){for(int i=0;i<=NS;i++){float t=i/(float)NS;
  float z=5.5f+powf(t,1.7f)*95;float ph=(s?3.14159f:0)+ (z-5.5f)*.62f+1.2f;float cx=-.2f+3.0f*sinf((z-9)*.12f)*(1-ss(22,75,z)),cy=2.1f+.9f*sinf(z*.13f+.2f)*(1-ss(25,60,z));
  float r=.56f;V h=v(cx+r*cosf(ph),cy+r*sinf(ph),z);
  float k=ss(.0f,.36f,t);V f=s?bez(v(9.5f,9,2.5f),v(6.5f,5.5f,4),v(5,.2f,7.5f),v(cx,cy,13),cl(t/.36f,0,1)):bez(v(-9,8.5f,3),v(-6.5f,2.5f,4.2f),v(-3.2f,-.6f,6.6f),v(cx,cy,13),cl(t/.36f,0,1));
  P[s][i]=t<.36f?lp(f,h,k*k):h;}
 for(int g=0;g<NS/GR;g++){V c=v(0,0,0);for(int i=0;i<=GR;i++)c=A(c,S(P[s][g*GR+i],1.f/(GR+1)));float r=0;for(int i=0;i<=GR;i++){V d=A(P[s][g*GR+i],S(c,-1));float q=sqrtf(D(d,d));if(q>r)r=q;}BC[s][g][0]=c.x;BC[s][g][1]=c.y;BC[s][g][2]=c.z;BC[s][g][3]=r+RAD+.03f;}}}
static float strand(V p,int s,float lim){float best=lim;int hit=-1;float ht=0;for(int g=0;g<NS/GR;g++){V d=v(p.x-BC[s][g][0],p.y-BC[s][g][1],p.z-BC[s][g][2]);float q=sqrtf(D(d,d))-BC[s][g][3];if(q>best)continue;if(q>1.2f){best=fminf(best,q+.15f);hit=-1;continue;}
  for(int i=g*GR;i<(g+1)*GR;i++){V a=P[s][i],b=A(P[s][i+1],S(a,-1)),w=A(p,S(a,-1));float t=cl(D(w,b)/D(b,b),0,1);V e=A(w,S(b,-t));float m=sqrtf(D(e,e))-RAD;if(m<best){best=m;hit=i;ht=t;}}}
 if(hit>=0&&best<.12f){float l=0;V c=A(P[s][hit],S(A(P[s][hit+1],S(P[s][hit],-1)),ht));l=(s?c.x*-.35f:c.x*.35f)+c.z*1.0f-c.y*.45f;float w=sinf(l*15);best+=.020f*w*w*w*w;}
 return best;}
static float mp(V p){float a=strand(p,0,1e3f),b=strand(p,1,a<.2f?1e3f:a+.01f),c=1e3f;mat=1;float d=a;if(b<d){d=b;mat=2;}if(c<d){d=c;mat=3;}return d;}
static V nrm(V p){float e=.0035f,d=mp(p);return N(v(mp(v(p.x+e,p.y,p.z))-d,mp(v(p.x,p.y+e,p.z))-d,mp(v(p.x,p.y,p.z+e))-d));}
static V L;
static __thread int ND;static float sky(V d){float c=D(d,L);float ang=acosf(cl(c,-1,1));float R=.135f;if(ND&&ang<R+.07f)ang=R+.07f;float disc=ss(R+.002f,R-.002f,ang);
 float cor=2.4f*expf(-fabsf(ang-R)*60)+.62f*expf(-fmaxf(ang-R,0)*8)+.10f*expf(-ang*2.2f);
 float cloud=fb(d.x*3/(d.y+.35f)+3,1.3f/(d.y+.28f)*2.2f);float s=.016f+.20f*ss(.44f,.80f,cloud)*(.35f+1.9f*expf(-ang*2.6f));s+=.10f*expf(-fabsf(d.y)*13);
 s+=cor*(.75f+.5f*cloud);return s*(1-disc)+.012f*disc;}
static float march(V o,V d,float mx,int*m){float t=.05f;for(int i=0;i<200;i++){float h=mp(A(o,S(d,t)));if(h<.0012f*(1+t*.25f)){*m=mat;return t;}t+=h*.9f;if(t>mx)break;}*m=0;return mx;}
static float shade(V o,V d,float t,int m){V p=A(o,S(d,t));V n=nrm(p);float u;float alb=m==1?1.25f:m==2?.10f:.045f;
 int k;float sh=1;{float tt=.08f;for(int i=0;i<36;i++){float h=mp(A(p,S(L,tt)));sh=fminf(sh,14*h/tt);if(h<.001f){sh=0;break;}tt+=cl(h,.03f,.6f);if(tt>14)break;}sh=cl(sh,0,1);}
 float ao=1;for(int i=1;i<5;i++){float h=.11f*i;ao-=(h-mp(A(p,S(n,h))))*.8f/(i*1.0f);}ao=cl(ao,.08f,1);
 V key=N(v(-.55f,.75f,-.45f));float df=cl(D(n,key),0,1),rim=powf(1-cl(-D(n,d),0,1),3);V h=N(A(key,S(d,-1)));float sp=powf(cl(D(n,h),0,1),46);
 float bl=cl(D(n,L),0,1)*sh;float c=alb*(.06f+.62f*df)*ao+alb*1.5f*bl+(1.1f*sp*(m==3?0:1))*ao+rim*(.30f+1.05f*cl(D(n,L)+.35f,0,1))*ao*(m==3?1.15f:1);
 V r=A(d,S(n,-2*D(d,n)));if(r.y>0)c+=.12f*sky(r)*ao;(void)k;(void)u;return c;}
static float scene(V o,V d){int m;float tp=d.y<0?-o.y/d.y:1e9f;float mx=fminf(tp,130);float t=march(o,d,mx,&m);float c,dist;
 if(m){c=shade(o,d,t,m);dist=t;}
 else if(tp<130){V p=A(o,S(d,tp));float f=1/(1+tp*.05f);float nx=(fb(p.x*1.1f,p.z*.55f)-.5f)*.10f*f+(fb(p.x*5,p.z*2.4f)-.5f)*.035f*f,nz=(fb(p.x*1.2f+9,p.z*.6f+4)-.5f)*.13f*f;V n=N(v(nx,1,nz));V r=A(d,S(n,-2*D(d,n)));if(r.y<.01f)r.y=.01f;r=N(r);
  float fr=.10f+.9f*powf(1-cl(-D(d,n),0,1),4);int mm;p.y=.01f;float tt=march(p,r,60,&mm);float rc=mm?shade(p,r,tt,mm)*expf(-tt*.012f)+.0f:sky(r);c=.006f+fr*rc*.95f;dist=tp;}
 else return sky(d);
 float fg=1-expf(-dist*.009f-dist*dist*.00016f);V fd=d;if(fd.y<0)fd.y=0;ND=1;float fk=sky(N(fd));ND=0;return c*(1-fg)+fk*.7f*fg;}
int main(int c,char**a){build();float X0=0,X1=1,Y0=0,Y1=1;if(c>7){X0=atof(a[4]);X1=atof(a[5]);Y0=atof(a[6]);Y1=atof(a[7]);}int W=atoi(a[1]),H=atoi(a[2]),AA=atoi(a[3]);L=N(v(.0f,.135f,1));unsigned char*o=malloc(W*H*3);
 #pragma omp parallel for schedule(dynamic,4)
 for(int y=0;y<H;y++)for(int x=0;x<W;x++){float s=0;for(int i=0;i<AA;i++)for(int j=0;j<AA;j++){float px=(x+(i+.5f)/AA-W*.5f)/H*1.25f,py=-(y+(j+.5f)/AA-H*.5f)/H*1.25f;V d=N(v(px,py+.235f,1.15f));float q=scene(v(0,1.35f,-3.2f),d);s+=1-expf(-q*1.7f);}
  s/=AA*AA;float vx=(x/(float)W-.5f),vy=(y/(float)H-.5f);s*=1-.55f*(vx*vx+vy*vy);s=s*s*(3-2*s)*.55f+s*.5f;s=powf(s,.84f);float g=(hs(x*12.9898f+y*78.233f)-.5f)*.016f;
  float r=s+g;o[(y*W+x)*3]=255*cl(r*1.03f,0,1);o[(y*W+x)*3+1]=255*cl(r*.985f,0,1);o[(y*W+x)*3+2]=255*cl(r*.945f+.006f,0,1);}
 printf("P6 %d %d 255\n",W,H);fwrite(o,3,W*H,stdout);}
