// The moving picture at the top of the README: the figure in the wind, in a loop without a seam.
//   node art/banner.js frames/    writes one PNG per frame (needs Chrome: CHROME=/path/to/chrome)
//   ffmpeg -framerate 12.5 -i frames/%03d.png -vf "split[a][b];[a]palettegen=max_colors=80:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" docs/banner.gif
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { mkdir, readFile } from 'node:fs/promises';
const out = process.argv[2] ?? 'frames'; await mkdir(out, { recursive: true }); const W = 1400, H = 700, N = 78;
// Every wave in the shader gets a whole number of turns per loop, so the last frame meets the first one
const whole = [['sin(2.1*w+1.3)', 'sin(2.*w+1.3)'], ['sin(2.7*w)', 'sin(3.*w)'], ['k*70.-t*2.2', 'k*70.-t*2.'], ['t*(.7+h(vec2(y,3.)))', 't+6.28*h(vec2(y,3.))'], ['id.x*.043-t*.5', 'id.x*.043-t']];
const steady = { name: 'steady', setup(b) { b.onLoad({ filter: /figure\.js$/ }, async (a) => { let s = await readFile(a.path, 'utf8'); for (const [x, y] of whole) { if (!s.includes(x)) throw new Error(`The shader changed: ${x}`); s = s.replace(x, y); } return { contents: s, loader: 'js' }; }); } };
const r = await build({ stdin: { resolveDir: 'src/ui', contents: `import { Figure } from './figure.js'; import wall from './wall.jpg'; import './style.css';
  document.body.innerHTML = '<div id="b"><canvas id="f"></canvas><h1>sadnjiqnd</h1></div>'; document.querySelector('#b').style.backgroundImage = 'linear-gradient(rgba(0,0,0,.58),rgba(0,0,0,.58)),url(' + wall + ')';
  const f = new Figure(document.querySelector('#f')); window.ready = Promise.all([f.ready, document.fonts.load('200 80px Turret')]).then(() => { f.stop(); f.go(690, 566, 528, { jump: true }); f.stop(); f.fade = 1; f.veil = 0; });
  window.at = (k) => { const a = k * 6.283185; f.t = a; f.ph = a * 3; f.wind = 0.44 + 0.11 * Math.sin(a) + 0.05 * Math.sin(2 * a + 1); f.glow = [0.18 + 0.12 * Math.sin(a), 0.18 + 0.12 * Math.sin(a + 2), 0]; f.draw(); };` },
bundle: true, write: false, outdir: 'x', format: 'iife', plugins: [steady], loader: { '.png': 'dataurl', '.jpg': 'dataurl', '.woff2': 'dataurl' } });
const get = (e) => r.outputFiles.find((o) => o.path.endsWith(e)).text;
const b = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage({ viewport: { width: W, height: H } });
await p.setContent(`<style>${get('.css')}</style><style>html,body{margin:0;background:#000;overflow:hidden}#b{position:fixed;inset:0;background-size:cover;background-position:50% 42%}#f{position:fixed;left:0;top:0}h1{position:absolute;left:0;right:0;bottom:34px;margin:0;text-align:center;font:200 130px/1 Turret,sans-serif;letter-spacing:.07em;text-indent:.07em;color:#fff;text-shadow:0 0 50px #000,0 4px 26px #000}</style><body></body>`);
await p.addScriptTag({ content: get('.js') }); await p.evaluate(() => window.ready);
for (let i = 0; i < N; i++) { await p.evaluate((k) => { window.at(k); return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); }, i / N); await p.screenshot({ path: `${out}/${String(i).padStart(3, '0')}.png` }); }
await b.close();
