import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { testCommand } from '../src/core/tests.js';

test('finds how each project runs its tests', async () => {
  const at = async (files) => { const d = mkdtempSync(path.join(os.tmpdir(), 'cmd-')); for (const [f, t] of Object.entries(files)) writeFileSync(path.join(d, f), t); return testCommand(d); };
  assert.equal(await at({ 'package.json': '{"scripts":{"test":"node --test"}}' }), 'npm test'); assert.equal(await at({ 'package.json': '{"scripts":{"test":"vitest"}}', 'pnpm-lock.yaml': '' }), 'pnpm test');
  assert.equal(await at({ 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' }), ''); assert.equal(await at({ 'package.json': 'broken' }), ''); assert.equal(await at({}), '');
  assert.equal(await at({ 'pyproject.toml': '[tool.pytest.ini_options]' }), 'pytest'); assert.equal(await at({ 'go.mod': '' }), 'go test ./...'); assert.equal(await at({ Makefile: 'build:\n\ttrue\ntest: build\n' }), 'make test');
});
