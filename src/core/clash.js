// Reads the names of the tests that failed, and finds each one in its file.
const COLOR = /\x1b\[[0-9;]*m/g; const FILE = /\.(m|c)?[jt]sx?$|\.py$|\.go$/;
const SAYS = [
  /^\s*not ok \d+ - (.+)$/, /^\s*✖ (.+?)(?: \([\d.]+ ?m?s\))?$/, /^\s*[✕×] (.+?)(?: \(?[\d.]+ ?m?s\)?)?$/, // node, jest, vitest
  /^FAILED \S+?::(\S+)/, /^\s*--- FAIL: (\S+)/, /^test (\S+) \.\.\. FAILED/, // pytest, go, cargo
];
export function failed(output) {
  const out = new Set();
  for (const l of String(output).replace(COLOR, '').split('\n')) for (const r of SAYS) { const n = l.match(r)?.[1].replace(/ # .*$/, '').trim(); if (n && !FILE.test(n) && !/^failing tests:?$/i.test(n)) { out.add(n); break; } }
  return [...out];
}

/** The lines of one test, up to where its indentation closes. */
export function around(text, name) {
  const last = name.split(/ > |::|\//).pop().replace(/\[.*\]$/, ''); const lines = text.split('\n'); const at = lines.findIndex((l) => l.includes(last)); if (at < 0) return '';
  const pad = lines[at].match(/^\s*/)[0].length; let end = at + 1; while (end < lines.length && end - at < 14) { const l = lines[end]; if (l.trim() && l.match(/^\s*/)[0].length <= pad) { if (/^\s*[})\]]/.test(l)) end++; break; } end++; }
  return lines.slice(at, end).map((l) => l.slice(pad)).join('\n').trimEnd();
}
