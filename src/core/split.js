/** One task, or a list pasted from somewhere else: "- one", "1. two", "[ ] three". Lines that hang below one belong to it. */
export function split(text) {
  const lines = String(text).replace(/\r/g, '').split('\n'); const dot = /^\s{0,3}(?:[-*•]\s+(?:\[[ x]?\]\s*)?|\d{1,3}[.)]\s+|\[[ x]?\]\s*)(?=\S)/i; const at = lines.findIndex((l) => l.trim());
  if (at < 0) return []; if (!dot.test(lines[at]) || lines.filter((l) => dot.test(l)).length < 2) return [text.trim()];
  const out = []; for (const l of lines.slice(at)) { if (dot.test(l)) out.push(l.replace(dot, '')); else out[out.length - 1] += `\n${l}`; } return out.map((x) => x.trim()).filter(Boolean);
}
