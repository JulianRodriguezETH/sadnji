// What the files that describe a project say, as one text. Claude reads CLAUDE.md and Codex reads AGENTS.md, and
// often one only points to the other with a line such as @AGENTS.md, so those lines are followed.
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

const POINT = /^[ \t]*@((?:\.\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:md|markdown|txt))[ \t]*$/gim;

/** list: [{ name, file, dir }], where dir is the folder it came from, if it is known. */
export async function brief(list) {
  const seen = new Set(list.map((x) => x.name)); const out = [];
  for (const { name, file, dir } of list) {
    let text = (await readFile(file, 'utf8')).trim(); const home = dir && (await realpath(dir).catch(() => null));
    if (home) for (const [line, to] of [...text.matchAll(POINT)].slice(0, 8)) { // only files of that folder, and only one step
      const at = await realpath(path.join(home, to)).catch(() => null); if (!at || !at.startsWith(home + path.sep)) continue; const more = seen.has(to) ? '' : (await readFile(at, 'utf8').catch(() => '')).trim(); seen.add(to); text = text.replace(line, () => more);
    }
    if (text.trim() && !out.some((x) => x.text === text.trim())) out.push({ name, text: text.trim() });
  }
  return { name: out.map((x) => x.name).join(' and ') || list[0].name, text: out.length > 1 ? out.map((x) => `# ${x.name}\n\n${x.text}`).join('\n\n') : out[0]?.text ?? '' };
}
