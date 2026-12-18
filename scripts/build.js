// node scripts/build.js        -> dist/ for the app
// node scripts/build.js --web  -> web/index.html, one file, demo only
import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
const web = process.argv.includes('--web'); const out = web ? 'web' : 'dist';
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
const r = await build({ entryPoints: { app: 'src/ui/app.js' }, bundle: true, define: { MEASURE: String(!!process.env.MEASURE) }, outdir: out, format: 'iife', target: 'chrome130', minify: web, write: !web, loader: { '.png': 'dataurl', '.woff2': 'dataurl', '.jpg': web ? 'dataurl' : 'file' }, external: web ? [] : ['./wall.jpg'], logLevel: 'warning' });
if (!web) { await cp('src/ui/index.html', 'dist/index.html'); await cp('src/ui/wall.jpg', 'dist/wall.jpg'); } else {
  const file = (e) => r.outputFiles.find((f) => f.path.endsWith(e)).text; const wall = process.env.WALL ?? 'src/ui/wall.jpg';
  const css = file('.css').replace(/url\("?data:image\/jpeg[^)]*\)/, `url(data:image/jpeg;base64,${(await readFile(wall)).toString('base64')})`);
  await writeFile('web/index.html', `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>sadnjiqnd</title>\n<meta name="claude:search" content="Playable preview of sadnjiqnd, a mixing desk for Claude Code and Codex. Both build the same change, then a crossfader blends the two versions file by file while each is checked against the other’s tests, and the beat drops when a mix passes. Pixel art controls and colored cables over liquid glass and a black and white eclipse. The agents are invented.">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<style>${css}</style>\n</head>\n<body>\n<div id="app"></div>\n<script>${file('.js').replace(/<\/script/gi, '<\\/script')}</script>\n</body>\n</html>\n`);
}
