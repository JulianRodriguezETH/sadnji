// What the crossfader means. Pure, shared by the engine, the app and the demo.

/** Where every choice starts: what one side of the fader means for one file. */
export function defaults(stems, x) {
  // Left of the middle Codex's files come in one by one, right of it Claude's go out.
  const code = stems.filter((s) => !s.test);
  const cx = code.filter((s) => s.by !== 'claude').sort((a, b) => a.size - b.size); const cl = code.filter((s) => s.by !== 'codex').sort((a, b) => a.size - b.size);
  const inCx = x >= 0.5 ? cx.length : Math.round(x * 2 * cx.length); const outCl = x <= 0.5 ? 0 : Math.round((x - 0.5) * 2 * cl.length);
  const pick = {};
  for (const s of code) pick[s.file] = 'claude';
  cx.slice(0, inCx).forEach((s) => { pick[s.file] = s.by === 'codex' ? 'codex' : s.both ? 'both' : x >= 0.5 ? 'codex' : 'claude'; });
  cl.slice(0, outCl).forEach((s) => { pick[s.file] = 'codex'; });
  return pick;
}

/** The choices that really differ for one file. */
export const options = (s) => (s.by === 'both' ? (s.both ? ['claude', 'both', 'codex'] : ['claude', 'codex']) : ['claude', 'codex']);
