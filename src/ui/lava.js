// The bar is lava. It is drawn by the graphics card in one small pass, only while it is on screen,
// and it moves slower and grows a crust when nobody is working.
const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;uniform vec2 r;uniform float t,f,h;
float H(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float N(vec2 p){vec2 i=floor(p),q=fract(p);q=q*q*(3.-2.*q);return mix(mix(H(i),H(i+vec2(1,0)),q.x),mix(H(i+vec2(0,1)),H(i+vec2(1,1)),q.x),q.y);}
float F(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*N(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
vec3 C(float k){vec3 c=mix(vec3(.035,.008,.006),vec3(.42,.02,.005),smoothstep(.05,.34,k));c=mix(c,vec3(1.,.14,.04),smoothstep(.3,.55,k));c=mix(c,vec3(1.,.52,.05),smoothstep(.52,.74,k));c=mix(c,vec3(1.,.84,.28),smoothstep(.72,.9,k));return mix(c,vec3(1.,.97,.82),smoothstep(.9,1.1,k));}
void main(){vec2 p=gl_FragCoord.xy/r.y;float w=r.x/r.y;float y=p.y;
 float e=f*w+(F(vec2(y*2.3,t*.35))-.5)*.75*smoothstep(0.,.35,min(f*w,(1.001-f)*w))+sin(y*5.+t*1.3)*.03*step(f,.999);
 float d=e-p.x;
 vec2 q=vec2(p.x*1.5-t*.16,y*1.7);vec2 u=vec2(F(q+t*.05),F(q+vec2(5.2,1.3)-t*.07));float n=F(q+1.9*u);
 float vein=1.-abs(2.*F(q*1.05+2.*u+vec2(0.,t*.03))-1.);
 float k=pow(vein,2.6)*.86+n*.46-.1;k-=(1.-h)*.2;
 k+=.55*exp(-max(d,0.)*3.2)*(.45+.55*h);k+=.1*(1.-y);
 k*=.82+.18*smoothstep(0.,.16,y)*smoothstep(0.,.16,1.-y);
 vec3 c=C(clamp(k,0.,1.1));float a=smoothstep(-.012,.012,d);
 float g=exp(min(d,0.)*2.6)*(.34+.16*h)*step(.0005,f);float s=0.;
 for(int i=0;i<7;i++){float j=float(i);float l=fract(t*(.16+.05*H(vec2(j,2.)))+H(vec2(j,7.)));vec2 o=vec2(e+l*(.5+1.4*H(vec2(j,3.))),H(vec2(j,floor(t*.2+j)))*.8+.1+.12*sin(l*6.+j));s+=(1.-l)*smoothstep(.05,.0,length(p-o));}
 s*=h*step(.0005,f)*step(f,.999);
 vec3 o=c*a+(1.-a)*(vec3(1.,.16,.04)*g*.6+vec3(1.,.6,.18)*s);float z=max(a,clamp((g*.6+s)*(1.-a),0.,1.));gl_FragColor=vec4(o,z);}`;

export function lava(canvas, calm) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' }); let want = 0; let fill = null; let heat = 0; let hot = 0; let t = 40; let last = 0; let raf = 0; let on = false;
  if (!gl) { canvas.classList.add('flat'); return { set(v) { canvas.style.setProperty('--f', v); }, show() {}, warm() {} }; }
  const sh = (k, s) => { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); return x; }; const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const at = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0); const U = Object.fromEntries(['r', 't', 'f', 'h'].map((k) => [k, gl.getUniformLocation(pr, k)]));
  new ResizeObserver(() => { const w = canvas.clientWidth; const h = canvas.clientHeight; if (!w || !h) return; canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); paint(); }).observe(canvas);
  function paint() { if (!canvas.width || gl.isContextLost()) return; gl.uniform2f(U.r, canvas.width, canvas.height); gl.uniform1f(U.t, t); gl.uniform1f(U.f, fill ?? 0); gl.uniform1f(U.h, heat); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  function tick(now) { // thirty frames a second are enough for something this thick
    raf = 0; if (!on) return; raf = requestAnimationFrame(tick); if (now - last < 30) return; const dt = Math.min(0.1, (now - last) / 1000); last = now; fill += (want - fill) * (1 - Math.exp(-dt * 2.4)); if (Math.abs(want - fill) < 0.0004) fill = want; heat += (hot - heat) * (1 - Math.exp(-dt * 1.6)); t += dt * (0.16 + 0.84 * heat); paint();
  }
  const go = () => { if (on && !raf && !calm.matches && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else go(); });
  return {
    warm() { if (!canvas.width) return; paint(); }, // the graphics card gets it ready before it is seen
    set(v, working) { want = v; hot = working ? 1 : 0.12; if (fill === null || calm.matches) { fill = v; heat = hot; paint(); } },
    show(v) { on = v; if (v) { if (calm.matches) paint(); go(); } else { cancelAnimationFrame(raf); raf = 0; } },
  };
}
