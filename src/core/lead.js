// Reads what the one in charge wrote: what it says to the user, and the tasks it hands out.
const HEAD = /^[ \t>*_#-]*TASK\s+(\d+)[*_]*\s*[:.)-]\s*(.+?)[*_ ]*$/gim;

/** { say, tasks: [{ title, body }] } */
export function orders(text, max = 6) {
  const t = String(text ?? ''); const heads = [...t.matchAll(HEAD)]; if (!heads.length) return { say: t.trim(), tasks: [] };
  const tasks = heads.map((h, i) => ({ title: h[2].replace(/[*_`]+/g, '').trim().slice(0, 120), body: t.slice(h.index + h[0].length, heads[i + 1]?.index).replace(/^\W*VERDICT:.*$/gim, '').trim() })).slice(0, max); return { say: t.slice(0, heads[0].index).trim(), tasks };
}

/** The review without its verdict, and the words that are for the user. */
export function words(text) {
  const t = String(text ?? ''); const cut = t.search(HEAD); HEAD.lastIndex = 0; const plain = (cut < 0 ? t : t.slice(0, cut)).replace(/^\W*VERDICT:.*$/gim, ''); const m = plain.match(/^\W*FOR THE USER:\W*\s*([\s\S]+)$/im);
  return { notes: plain.replace(/^\W*FOR THE USER:[\s\S]*$/im, '').trim(), user: m?.[1].trim() ?? '' };
}
