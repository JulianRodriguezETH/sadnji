// Where UTM keeps a machine, and what sadnji needs to know to run it without UTM: its disk and its network card.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const plain = (s) => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', "'").replaceAll('&amp;', '&');
const after = (t, key) => { const m = t.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`)); return m ? plain(m[1]) : null; };
const NO = 'It could not be found where UTM keeps its machines.';

/** Reads the settings of a machine. Only what runs on an Apple chip, with one disk of its own, can leave UTM. */
export function readConfig(t) {
  if (!/<plist/.test(t)) throw new Error('The settings of that machine could not be read.'); const chip = after(t, 'Architecture'); if (chip && chip !== 'aarch64') throw new Error('That machine is not for an Apple chip, so it stays in UTM.');
  const drives = (t.match(/<key>Drive<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1] ?? '').split('</dict>').filter((d) => after(d, 'ImageName') && (after(d, 'ImageType') ?? 'Disk') === 'Disk').map((d) => after(d, 'ImageName')); if (drives.length !== 1 || path.basename(drives[0]) !== drives[0]) throw new Error('Only a machine with one disk can leave UTM.');
  const mac = after(t, 'MacAddress'); return { id: after(t, 'UUID'), disk: drives[0], mac: /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac ?? '') ? mac.toLowerCase() : null };
}

/** Looks for the machine with that number. macOS asks the person first: these files belong to another app. */
export function findInUtm(home, id) {
  const root = path.join(home, 'Library/Containers/com.utmapp.UTM/Data/Documents'); let names; try { names = readdirSync(root).filter((n) => n.endsWith('.utm')); } catch (e) { if (['EPERM', 'EACCES'].includes(e.code)) throw new Error('macOS did not let sadnji read the files of UTM. Try again and choose Allow.', { cause: e }); throw new Error(NO, { cause: e }); }
  for (const n of names) { const f = path.join(root, n, 'config.plist'); if (!existsSync(f)) continue; const t = readFileSync(f, 'utf8'); if (!t.toUpperCase().includes(id.toUpperCase())) continue; const c = readConfig(t); if (c.id?.toUpperCase() !== id.toUpperCase()) continue; const disk = path.join(root, n, 'Data', c.disk); if (!existsSync(disk)) throw new Error('Its disk is not where UTM says.'); return { ...c, disk, bytes: statSync(disk).size }; }
  throw new Error(NO);
}
