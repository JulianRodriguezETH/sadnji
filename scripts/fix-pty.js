// The prebuilt node-pty helper for macOS can lose its executable bit on install,
// which makes every terminal fail with "posix_spawnp failed".
import { chmodSync, existsSync } from 'node:fs';
for (const a of ['arm64', 'x64']) { const f = `node_modules/node-pty/prebuilds/darwin-${a}/spawn-helper`; if (existsSync(f)) chmodSync(f, 0o755); }
