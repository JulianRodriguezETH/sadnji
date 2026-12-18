// Saving tokens. Two agents cost more than one, so nothing is sent twice and
// nothing is sent that a reviewer would not read.

const NOISE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|composer\.lock|go\.sum|Podfile\.lock)$|\.(min\.(js|css)|map|snap|svg)$|(^|\/)(dist|build|vendor|node_modules|__generated__)\//;
const LONG = 400; // lines of one file before its middle is left out
export const tokens = (chars) => Math.round(chars / 4); // a rough rule, only used for estimates

/** Splits a git diff into files, drops generated ones, shortens huge ones. */
export function slim(diff) {
  const parts = diff.split(/^(?=diff --git )/m).filter((p) => p.startsWith('diff --git '));
  const left = [];
  const kept = parts.map((p) => {
    const file = p.match(/^diff --git a\/.* b\/(.*)$/m)?.[1] ?? '';
    if (NOISE.test(file) || /^(Binary files|GIT binary patch)/m.test(p)) { left.push(file); return ''; }
    const lines = p.split('\n');
    if (lines.length > LONG) return [...lines.slice(0, LONG - 60), `[${lines.length - LONG} lines left out, read ${file} if they matter]`, ...lines.slice(-60)].join('\n');
    return p;
  }).join('');
  const text = kept + (left.length ? `[generated files changed but not shown: ${left.join(', ')}]\n` : '');
  return { text, saved: Math.max(0, diff.length - text.length) };
}

/** Test logs repeat themselves. Keep failures, with a little around them, and the end. */
export function slimLog(log, max = 5000) {
  if (log.length <= max) return { text: log, saved: 0 };
  const lines = log.split('\n'); const keep = new Set();
  lines.forEach((l, i) => { if (/\b(not ok|fail(ed|ure)?|error|assert\w*|expected|panic|traceback|✕|✖)\b/i.test(l)) for (let k = i - 1; k <= i + 4; k++) keep.add(k); });
  const head = lines.filter((_, i) => keep.has(i)).join('\n').slice(0, max * 0.6); const tail = log.slice(-(max - head.length));
  const text = `${head}\n[…]\n${tail}`;
  return { text, saved: Math.max(0, log.length - text.length) };
}
