// Fedora gives its cloud image as qcow2, and the Mac only runs plain disks. This writes one as the other, leaving the
// empty parts empty, so a 60 GB disk takes only what it holds.
import { open } from 'node:fs/promises';
import zlib from 'node:zlib';

/** How long a zstd frame is: what follows it in the file is not its own, and the decoder would trip on it. */
export function frameLength(b) {
  if (b.readUInt32LE(0) !== 0xfd2fb528) throw new Error('Bad frame'); const d = b[4]; const single = (d >> 5) & 1; const fcs = d >> 6; let at = 5 + (single ? 0 : 1) + [0, 1, 2, 4][d & 3] + (fcs === 0 ? single : [0, 2, 4, 8][fcs]);
  for (;;) { const h = b.readUIntLE(at, 3); at += 3 + (((h >> 1) & 3) === 1 ? 1 : h >> 3); if (h & 1) return at + ((d >> 2) & 1 ? 4 : 0); }
}

/** Writes `from` (qcow2) into `to` (raw), and makes it `size` bytes long if that is more. `tell` hears 0 to 1. */
export async function toRaw(from, to, size = 0, tell = () => {}) {
  const f = await open(from, 'r'); const o = await open(to, 'w');
  try {
    const get = async (at, n) => { const b = Buffer.alloc(n); await f.read(b, 0, n, at); return b; }; const h = await get(0, 112); if (h.readUInt32BE(0) !== 0x514649fb) throw new Error('That is not a qcow2 image.'); const version = h.readUInt32BE(4); const bits = h.readUInt32BE(20); const full = Number(h.readBigUInt64BE(24)); const need = version > 2 ? h.readBigUInt64BE(72) : 0n;
    if (h.readBigUInt64BE(8) !== 0n || h.readUInt32BE(32) !== 0 || (need & ~0b1001n) !== 0n || bits < 9 || bits > 21) throw new Error('This kind of image is not known.'); const zstd = (need & 8n) !== 0n && h[104] === 1; const cluster = 2 ** bits; const l1 = await get(Number(h.readBigUInt64BE(40)), h.readUInt32BE(36) * 8); const each = cluster / 8;
    await o.truncate(Math.max(size, full)); const wide = BigInt(62 - (bits - 8)); const MASK = 0x00fffffffffffe00n;
    for (let i = 0; i < l1.length / 8; i++) {
      const at = Number(l1.readBigUInt64BE(i * 8) & MASK); tell(i / (l1.length / 8)); if (!at) continue; const l2 = await get(at, cluster);
      for (let k = 0; k < each; k++) {
        const e = l2.readBigUInt64BE(k * 8); const where = (i * each + k) * cluster; if (where >= full) break; let data;
        if (e & (1n << 62n)) { const start = Number(e & ((1n << wide) - 1n)); const sectors = Number((e >> wide) & ((1n << BigInt(bits - 8)) - 1n)) + 1; const c = await get(start, sectors * 512 - (start % 512)); data = zstd ? zlib.zstdDecompressSync(c.subarray(0, frameLength(c))) : zlib.inflateRawSync(c, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: cluster * 2 }); } else { const start = Number(e & MASK); if (!start || (e & 1n)) continue; data = await get(start, cluster); }
        if (data.some((x) => x !== 0)) await o.write(data, 0, Math.min(cluster, full - where, data.length), where);
      }
    }
    tell(1);
  } finally { await f.close(); await o.close(); }
}
