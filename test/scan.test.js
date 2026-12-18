import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tidy, fresh, ownTarget, scan } from '../src/core/scan.js';

test('four report formats, one list', () => {
  const d = path.join(path.sep, 'w'); const at = (f) => path.join(d, f);
  assert.deepEqual(tidy('semgrep', { results: [{ check_id: 'js.lang.sqli', path: at('a.js'), start: { line: 4 }, extra: { severity: 'ERROR', message: 'SQL built from input. Use parameters.', lines: 'q(x)' } }] }, d)[0], { tool: 'semgrep', sev: 'high', file: 'a.js', line: 4, title: 'SQL built from input.', id: 'sqli', key: tidy('semgrep', { results: [{ check_id: 'js.lang.sqli', path: at('a.js'), start: { line: 99 }, extra: { severity: 'ERROR', message: '', lines: 'q(x)' } }] }, d)[0].key });
  const g = tidy('gitleaks', [{ RuleID: 'stripe', Description: 'Stripe key', StartLine: 7, File: at('b.js'), Secret: 'sk_live_REAL', Match: 'k=sk_live_REAL' }], d); assert.equal(g[0].file, 'b.js'); assert.doesNotMatch(JSON.stringify(g), /sk_live/, 'a secret never gets in');
  const o = tidy('osv-scanner', { results: [{ source: { path: at('package-lock.json') }, packages: [{ package: { name: 'lodash', version: '4.17.15' }, groups: [{ ids: ['GHSA-1'], max_severity: '7.2' }], vulnerabilities: [{ id: 'GHSA-1', summary: 'Command injection' }] }] }] }, d); assert.deepEqual([o[0].sev, o[0].title, o[0].file], ['high', 'lodash 4.17.15: Command injection', 'package-lock.json']);
  const t = tidy('trivy', { Results: [{ Target: 'Dockerfile', Misconfigurations: [{ ID: 'DS002', Title: 'Runs as root', Severity: 'HIGH', CauseMetadata: { StartLine: 1 } }] }, { Target: 'go.sum', Vulnerabilities: [{ VulnerabilityID: 'CVE-1', PkgName: 'x', InstalledVersion: '1', Severity: 'MEDIUM', Title: 'Bad' }] }] }, d); assert.deepEqual(t.map((f) => [f.sev, f.file]), [['high', 'Dockerfile'], ['medium', 'go.sum']]);
  assert.deepEqual(fresh({ findings: g }, { findings: [...g, ...o] }), o); assert.deepEqual(tidy('gitleaks', null, d), []);
});
test('the pentester only gets apps on this computer', () => {
  assert.equal(ownTarget('http://localhost:3000/x'), 'http://host.docker.internal:3000/x'); assert.equal(ownTarget('http://shop.test:80/'), 'http://shop.test/');
  for (const bad of ['https://example.com', 'http://localhost.example.com', 'http://localhost@example.com', 'file:///etc/passwd', 'http://10.0.0.5', 'http://192.168.1.1', '-u x', '', 'http://a:b@localhost', 'http://x.test$(id)']) assert.throws(() => ownTarget(bad), undefined, bad);
});
test('a scanner that breaks is named, the others still count', { skip: process.platform === 'win32' }, async () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'sc-')); const bin = path.join(d, 'bin'); mkdirSync(bin); const put = (n, s) => { writeFileSync(path.join(bin, n), `#!/bin/sh\n${s}\n`); chmodSync(path.join(bin, n), 0o755); };
  put('gitleaks', 'while [ "$1" != --report-path ]; do shift; done; echo \'[{"RuleID":"r","Description":"Key","StartLine":1,"File":"a"}]\' > "$2"'); put('trivy', 'echo boom >&2; exit 3'); put('osv-scanner', 'exit 128');
  const r = await scan(d, { env: { PATH: `${bin}:/usr/bin:/bin` }, have: { gitleaks: true, trivy: true, 'osv-scanner': true } }); assert.deepEqual([r.findings.length, r.failed, r.ran], [1, { trivy: 'boom' }, ['gitleaks', 'osv-scanner']]);
});
const real = (() => { try { execFileSync('semgrep', ['--version']); return true; } catch { return false; } })();
test('real Semgrep finds a real bug', { skip: !real && 'Semgrep is not installed' }, async () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'sg-')); writeFileSync(path.join(d, 'a.js'), 'const x = req.query.x;\neval(x);\n'); const rules = path.join(d, 'r.yml'); writeFileSync(rules, 'rules:\n  - id: no-eval\n    languages: [javascript]\n    severity: ERROR\n    message: Runs user input as code. Remove it.\n    pattern: eval(...)\n');
  const r = await scan(d, { have: { semgrep: true }, semgrepRules: rules }); assert.deepEqual(r.failed, {}); assert.deepEqual(r.findings.map((f) => [f.file, f.line, f.sev, f.title]), [['a.js', 2, 'high', 'Runs user input as code.']]);
});
