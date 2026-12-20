// The patcher: a hooded figure drawn in letters, live, on the graphics card.
// figure.png holds how bright each point is what it is made
// of, and how freely it moves. The shader bends it with the wind, then picks a
// letter for every cell by brightness and by the direction of the nearest edge.
//   R brightness   G material (silver, Claude, Codex, cream)   B freedom
import png from './figure.png';

const RAMP = ['.,`\'', ':-;~', '+=ci', '7xo?', 'vzs1', 'XZ0O', '8$&0', '@#B%']; // dim to bright
const EDGE = ['/', '\\', '|', '-'];
const VS = '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `#version 300 es
precision highp float;
uniform sampler2D map,font;uniform vec2 res,cell,org;uniform vec4 box,reg;uniform float t,wind,ph,ground,fade;uniform vec3 glow;uniform float flash,veil,gain;out vec4 o;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
const vec3 silver=vec3(.93,.96,1.),leaf=vec3(.36,1.,.42),sky=vec3(1.,.78,.08),cream=vec3(1.,.90,.64);
vec3 look(vec2 u){ // u: 0..1 inside the picture, y down
  if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return vec3(0);
  vec3 m=texture(map,u).rgb;float a=wind*(.35+m.b)*.5;
  // the wind is a wave that runs right and down through the cloth
  for(int i=0;i<2;i++){float f=texture(map,u).b;float w=6.283*(1.5*u.x+.9*u.y)-ph;vec2 d=f*wind*vec2(.011*sin(w)+.006*sin(2.1*w+1.3),.020*sin(w+1.9)+.008*sin(2.7*w));u-=d*.5;}
  return (u.x<0.||u.x>1.||u.y<0.||u.y>1.)?vec3(0):texture(map,u).rgb;}
vec3 tint(float g){g*=5.1;return g<1.5?silver:g<2.5?leaf:g<3.5?sky:cream;}
vec4 glyph(float row,float col,vec2 q){return texture(font,vec2((col+q.x)/4.,(row+q.y)/9.));}
void main(){
  vec2 px=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)+org;vec2 id=floor(px/cell),q=fract(px/cell);vec2 c=(id+.5)*cell;
  vec2 u=(c-box.xy)/box.zw;float floorY=box.y+box.w*.985;bool wet=c.y>floorY;float dim=1.;
  if(wet){float k=(c.y-floorY)/box.w;u=vec2(u.x+sin(k*70.-t*2.2)*.006*(1.+k*9.)+sin(k*23.+t)*.004,.985-k*1.55);dim=.42*exp(-k*2.6);}
  vec3 m=look(u);vec2 e=cell/box.zw;float b=m.r*dim;vec3 col=tint(m.g);float isC=step(1.5,m.g*5.1)*step(m.g*5.1,2.5),isX=step(2.5,m.g*5.1)*step(m.g*5.1,3.5);
  float row=-1.,k=0.;vec3 ink=vec3(0);float n=h(id);float tick=floor(t*6.+n*40.);
  if(m.g>.1){
    float l=look(u-vec2(e.x,0)).r*dim,r=look(u+vec2(e.x,0)).r*dim,up=look(u-vec2(0,e.y)).r*dim,dn=look(u+vec2(0,e.y)).r*dim;vec2 g=vec2(r-l,dn-up);float s=length(g);
    b*=1.+isC*glow.x*.75+isX*glow.y*.75+flash*.5;
    // a gleam that climbs the cables and the cloth while that agent works
    float run=fract(t*.45);float gle=exp(-pow((u.x*.7+(1.-u.y)*.5-run*1.5)*14.,2.));b+=gle*(isC*glow.x+isX*glow.y)*.8;
    if(s>.30&&!wet){float a=atan(g.y,g.x);a=mod(a+3.1416,3.1416);row=8.;k=a<.39||a>2.75?2.:a<1.18?0.:a<1.96?3.:1.;b=max(b,.35);}
    else{row=clamp(floor(pow(b,.72)*8.),0.,7.);k=floor(h(vec2(n*91.,n>.93?tick:1.))*4.);}
    ink=col*clamp(pow(b,.8)*1.25+.05,0.,1.5);ink=mix(ink,vec3(1),smoothstep(1.05,1.5,b)*.6);
  }else{
    if(wet&&ground>.5){float y=id.y;float w=sin(id.x*.11+y*1.7+t*(.7+h(vec2(y,3.))))+sin(id.x*.043-t*.5+y*2.1);float far=(c.y-floorY)/max(1.,res.y-floorY);if(w>1.05-.35*far*0.){row=1.;k=w>1.5?3.:1.;ink=vec3(.55,.66,.70)*(.16+.22*(w-1.05))*(1.-far*.75);}}
    // sparks from the cables, carried off by the wind
    for(int i=0;i<3;i++){float L=float(i);vec2 sp=vec2(3.+L*2.5,.6-L*.5)*(.35+wind);vec2 g=c/cell-vec2(ph*sp.x*1.6+L*37.,ph*sp.y+L*11.+sin(t*.8+L+id.x*.05)*2.);vec2 a=floor(g/vec2(15.,11.));float z=h(a+L*7.);vec2 at=floor(vec2(h(a+.3),h(a+.7))*vec2(14.,10.));vec2 rel=floor(mod(g,vec2(15.,11.)));if(z>.80&&rel==at&&!wet){float tw=.5+.5*sin(t*(2.+z*5.)+z*60.);row=z>.95?2.:z>.88?1.:0.;k=floor(z*97.-4.*floor(z*97./4.));ink=(z>.92?sky:z>.86?leaf:cream)*(.18+.5*tw);}}
  }
  float a=row<0.?0.:glyph(row,k,q).r;
  // soft light around the letters, as on an old screen
  vec3 halo=vec3(0);for(int i=0;i<6;i++){float A=float(i)*1.047;vec3 s=look(u+vec2(cos(A),sin(A))*e*2.6);halo+=tint(s.g)*s.r*step(.1,s.g);}halo*=.030*dim*(1.+glow.z);
  vec3 f=min(ink*a*1.25*gain,vec3(1.15))+halo;float al=clamp(max(a*step(.02,max(ink.r,max(ink.g,ink.b))),max(halo.r,max(halo.g,halo.b))),0.,1.);
  if(m.g>.1&&!wet)al=max(al,m.g*5.1>3.5?.35:.90); // the body is solid, so the scene does not shine through it
  // it arrives as noise and settles from the ground up
  float on=smoothstep(0.,.25,fade*1.5-(1.-(c.y-org.y)/res.y)*.45-n*.35);f*=on;al*=on;if(on<.98&&on>.02&&m.g>.1){f=leaf*glyph(floor(h(id+tick)*8.),floor(h(id-tick)*4.),q).r;al=max(al,f.g);}
  float ed=smoothstep(reg.x,reg.x+60.,px.x)*smoothstep(reg.z,reg.z-60.,px.x)*smoothstep(reg.y,reg.y+30.,px.y)*smoothstep(reg.w,reg.w-40.,px.y);if(m.g<.1||wet){f*=ed;al*=ed;}
  o=vec4(f,al)*(1.-veil);
}`;

let atlas; let picture;
function letters(w, h) { // the font texture: 8 rows of brightness, 1 of edges
  const c = document.createElement('canvas'); const s = 4; c.width = 4 * w * s; c.height = 9 * h * s; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${h * s * 0.98}px JBMono, Menlo, monospace`;
  [...RAMP, EDGE].forEach((r, y) => [...r].forEach((ch, x) => g.fillText(ch, (x + 0.5) * w * s, (y + 0.54) * h * s))); return c;
}

export class Figure {
  constructor(canvas) {
    Object.assign(this, { canvas, cell: [5, 8], at: null, to: null, vel: [0, 0, 0], veil: 1, hide: true, ground: 0 }); this.wind = 0.35; this.gust = 0; this.glow = [0, 0, 0]; this.want = [0, 0, 0]; this.flash = 0; this.ph = 0; this.fade = 0; this.t = 0; this.calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    // The graphics card can drop everything it holds. Nothing broken is shown meanwhile, and it is made again when it is back.
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.loaded = false; if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; this.cap = null; canvas.style.visibility = 'hidden'; }); canvas.addEventListener('webglcontextrestored', () => { this.frame = null; this.setup(); });
    this.setup(); addEventListener('resize', () => this.size()); this.size();
  }

  setup() {
    const { canvas } = this; const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!gl) return; this.gl = gl;
    const sh = (k, s) => { const x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); gl.useProgram(p); this.u = new Proxy({}, { get: (c, k) => (c[k] ??= gl.getUniformLocation(p, k)) });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'p'), 2, gl.FLOAT, false, 0, 0);
    this.ready = Promise.all([document.fonts.load('700 20px JBMono').catch(() => {}), picture ??= new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = png; })]).then(([, img]) => {
      atlas ??= letters(5, 8); const tex = (unit, src, filter) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); if (unit) gl.generateMipmap(gl.TEXTURE_2D); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, unit ? gl.LINEAR_MIPMAP_LINEAR : filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); };
      tex(0, img, gl.NEAREST); tex(1, atlas, gl.LINEAR); gl.uniform1i(this.u.map, 0); gl.uniform1i(this.u.font, 1); this.loaded = true; if (this.on) this.start();
    }).catch(() => {});
  }

  size() { this.d = Math.min(devicePixelRatio || 1, 2); this.w = innerWidth; this.h = innerHeight; this.frame = null; if (this.calm && this.loaded) this.draw(); }

  // The canvas is only as big as the figure needs, so nothing else on screen has to be painted again. Giving it another
  // size stops everything for a moment, so it only grows: the figure is drawn in its lower left corner and the rest is empty.
  fit(r) {
    const n = [Math.max(0, Math.floor(r[0] - 4)), Math.max(0, Math.floor(r[1] - 4)), Math.min(this.w, Math.ceil(r[2] + 4)), Math.min(this.h, Math.ceil(r[3] + 4))]; const w = n[2] - n[0]; const h = n[3] - n[1]; if (w < 2 || h < 2) return; this.frame = n; const { d, canvas: c } = this; const k = this.cap ?? [0, 0];
    if (w > k[0] || h > k[1] || k[2] !== d) { const up = (a, b) => Math.max(a, Math.ceil((b * 1.12) / 64) * 64); this.cap = k[2] === d ? [up(k[0], w), up(k[1], h), d] : [up(0, w), up(0, h), d]; c.width = this.cap[0] * d; c.height = this.cap[1] * d; c.style.visibility = 'visible'; c.style.width = `${this.cap[0]}px`; c.style.height = `${this.cap[1]}px`; }
    c.style.transform = `translate(${n[0]}px,${n[3] - this.cap[1]}px)`; this.gl.viewport(0, 0, w * d, h * d);
  }

  /** Walk to a place: centre x, floor y, height, all in pixels. */
  go(x, floor, height, { cell = [5, 8], ground = 0, jump = false } = {}) {
    this.hide = false; this.to = [x, floor, height]; if (!this.at || jump || this.calm || this.veil > 0.95) { this.at = [...this.to]; this.vel = [0, 0, 0]; } this.cell = cell; this.ground = ground; if (!this.calm) this.stir(0.6); if (this.on !== true) this.start(); else if (this.calm) this.start();
  }
  away() { this.hide = true; if (this.calm) { this.veil = 1; this.draw(); } }

  /** Something happened: the wind picks up for a moment. */
  stir(n = 0.25) { this.gust = Math.min(1, this.gust + n); }
  burst() { this.flash = 1.4; this.gust = 1; }

  start() { this.on = true; if (!this.loaded || this.raf) return; if (this.calm) { this.fade = 1; this.veil = this.hide ? 1 : 0; this.draw(); return; } let last = 0; const loop = (n) => { this.raf = this.on ? requestAnimationFrame(loop) : 0; if (document.hidden || n - last < 15) return; const dt = Math.min(0.1, (n - last) / 1000 || 0.033); last = n; this.step(dt); if (this.veil > 0.995) { if (!this.blank) this.draw(); this.blank = true; return; } this.blank = false; this.draw(); }; this.raf = requestAnimationFrame(loop); }
  stop() { this.on = false; if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }

  step(dt) {
    this.t += dt; this.gust *= Math.exp(-dt * 0.55); this.flash *= Math.exp(-dt * 1.6); this.fade = Math.min(1, this.fade + dt / 1.7);
    const breeze = 0.30 + 0.12 * Math.sin(this.t * 0.5) + 0.08 * Math.sin(this.t * 1.31 + 1); this.wind += (Math.min(1.15, breeze + this.gust * 0.85) - this.wind) * Math.min(1, dt * 2.4); this.ph += dt * (1.6 + this.wind * 3.6); // phase is summed, so a change of wind never jumps
    this.veil += ((this.hide ? 1 : 0) - this.veil) * Math.min(1, dt * 7);
    if (this.to) for (let k = 0; k < 4; k++) this.at = this.at.map((a, i) => { const h = dt / 4; this.vel[i] += ((this.to[i] - a) * 60 - this.vel[i] * 13) * h; return a + this.vel[i] * h; });
    this.glow = this.glow.map((g, i) => g + (this.want[i] - g) * Math.min(1, dt * 4));
  }

  draw() {
    const { gl, u, d } = this; if (!gl || !this.w || !this.at) return; const [cx, floor, H] = this.at; const W = (H * 900) / 840; const x = cx - W * 0.42; const y = floor - H * 0.985;
    // only the part of the screen around the figure is worked out
    const q = [x - H * 0.34, y - H * 0.06, x + W + H * 0.22, floor + H * 0.34].map((v, i) => Math.max(0, Math.min(i % 2 ? this.h : this.w, v))); this.fit(q); if (!this.frame) return; const r = q.map((v) => v * d); const ox = this.frame[0] * d; const oy = this.frame[1] * d; const fw = this.frame[2] * d - ox; const fh = this.frame[3] * d - oy;
    gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); if (this.veil > 0.995) return; gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, r[0] - ox), Math.max(0, fh - (r[3] - oy)), Math.max(0, r[2] - r[0]), Math.max(0, r[3] - r[1]));
    gl.uniform2f(u.res, fw, fh); gl.uniform2f(u.org, ox, oy); gl.uniform2f(u.cell, this.cell[0] * d, this.cell[1] * d); gl.uniform4f(u.box, x * d, y * d, W * d, H * d); gl.uniform4f(u.reg, ...r); gl.uniform1f(u.veil, this.veil); gl.uniform1f(u.gain, this.cell[1] < 8 ? 1.75 : 1.15); gl.uniform1f(u.t, this.t); gl.uniform1f(u.ph, this.ph); gl.uniform1f(u.wind, this.wind); gl.uniform1f(u.ground, this.ground); gl.uniform1f(u.fade, this.fade); gl.uniform3f(u.glow, ...this.glow); gl.uniform1f(u.flash, this.flash); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
