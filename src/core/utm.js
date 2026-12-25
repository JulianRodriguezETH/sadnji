// Where UTM keeps a machine, and what sadnji needs to know to run it without UTM: its disk and its network card.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const plain = (s) => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
const after = (t, key) => { const m = t.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`)); return m ? plain(m[1]) : null; };

/** Reads the settings of a machine. Only what runs on an Apple chip, with one disk of its own, can leave UTM. */
export function readConfig(t) {
  if (!/<plist/.test(t)) throw new Error('The settings of that machine could not be read.'); const chip = after(t, 'Architecture'); if (chip && chip !== 'aarch64') throw new Error('That machine is not for an Apple chip, so it stays in UTM.');
  const drives = (t.match(/<key>Drive<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1] ?? '').split('</dict>').filter((d) => after(d, 'ImageName') && (after(d, 'ImageType') ?? 'Disk') === 'Disk').map((d) => after(d, 'ImageName')); if (drives.length !== 1 || path.basename(drives[0]) !== drives[0]) throw new Error('Only a machine with one disk can leave UTM.');
  const mac = after(t, 'MacAddress'); return { id: after(t, 'UUID'), disk: drives[0], mac: /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac ?? '') ? mac.toLowerCase() : null };
}

/** The folder where UTM keeps everything. It belongs to another app, and macOS may not let sadnji look in it. */
export const utmFolder = (home) => path.join(home, 'Library/Containers/com.utmapp.UTM/Data/Documents');
const shut = (e) => ['EPERM', 'EACCES'].includes(e.code);
const same = (a, b) => String(a).toUpperCase() === String(b).toUpperCase();

/** What sadnji needs from one machine of UTM, given its folder. */
export function readMachine(folder, id) {
  let t; try { t = readFileSync(path.join(folder, 'config.plist'), 'utf8'); } catch (e) { throw shut(e) ? e : new Error('That is not a machine of UTM.', { cause: e }); }
  const c = readConfig(t); if (!same(c.id, id)) throw new Error('That is another machine. Choose the one you want to bring.'); const disk = path.join(folder, 'Data', c.disk); let bytes; try { bytes = statSync(disk).size; } catch (e) { throw shut(e) ? e : new Error('Its disk is not where UTM says.', { cause: e }); } return { ...c, disk, bytes };
}

/** Looks for the machine with that number. If macOS does not let it, or it is somewhere else, the person chooses it: `pick` gives the folder, or nothing. */
export async function findInUtm(home, id, pick) {
  const root = utmFolder(home);
  try { for (const n of readdirSync(root).filter((x) => x.endsWith('.utm'))) { let t; try { t = readFileSync(path.join(root, n, 'config.plist'), 'utf8'); } catch (e) { if (shut(e)) throw e; continue; } if (t.toUpperCase().includes(id.toUpperCase()) && same(after(t, 'UUID'), id)) return readMachine(path.join(root, n), id); } } catch (e) { if (!shut(e) && e.code !== 'ENOENT') throw e; }
  const f = await pick?.(root); if (!f) throw new Error('Nothing was chosen, so it stays in UTM.'); try { return readMachine(f, id); } catch (x) { throw shut(x) ? new Error('macOS did not let sadnji read it, so it stays in UTM.', { cause: x }) : x; }
}
