import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applySafeRepairs, createSnapshot, defaultConfig, formatReport, restoreSnapshot, type AuditReport } from '../saniyor/core';

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'saniyor-'));
  temporaryRoots.push(root);
  await writeFile(join(root, 'app.config.ts'), 'export default { version: "4.4.13", androidVersionCode: 141 };\n');
  await mkdir(join(root, 'android/app'), { recursive: true });
  await mkdir(join(root, 'app'), { recursive: true });
  await writeFile(join(root, 'android/app/build.gradle'), 'versionCode 140\nversionName "4.4.12"\n');
  await writeFile(join(root, 'app/about.tsx'), 'Version 4.4.12 · Build 140\n');
  const config = defaultConfig(root);
  config.snapshotDir = join(root, '.saniyor/snapshots');
  config.reportDir = join(root, '.saniyor/reports');
  return { root, config };
}

describe('Saniyor safe repair engine', () => {
  it('repairs multiple high-confidence release findings from one snapshot', async () => {
    const { root, config } = await fixture();
    const report: AuditReport = {
      bot: 'Saniyor', startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), mode: 'fix-safe',
      findings: [
        { id: 'release-version-drift', kind: 'release', severity: 'high', title: 'version', detail: 'drift', file: 'android.gradle', autoFixable: true, confidence: 0.99, status: 'open' },
        { id: 'release-code-drift', kind: 'release', severity: 'high', title: 'code', detail: 'drift', file: 'android.gradle', autoFixable: true, confidence: 0.99, status: 'open' },
        { id: 'about-build-drift', kind: 'release', severity: 'medium', title: 'about', detail: 'stale', file: 'about.tsx', autoFixable: true, confidence: 0.98, status: 'open' },
      ],
      checks: [], summary: { total: 3, critical: 0, high: 2, medium: 1, low: 0, autoFixable: 3 },
    };
    const result = await applySafeRepairs(config, report);
    expect(result.fixed).toEqual(['release-version-drift', 'release-code-drift', 'about-build-drift']);
    expect(result.snapshotId).toBeTruthy();
    expect(await readFile(join(root, 'android/app/build.gradle'), 'utf8')).toContain('versionName "4.4.13"');
    expect(await readFile(join(root, 'android/app/build.gradle'), 'utf8')).toContain('versionCode 141');
    expect(await readFile(join(root, 'app/about.tsx'), 'utf8')).toContain('Build 141');
  });

  it('restores a snapshot after a destructive test change', async () => {
    const { root, config } = await fixture();
    const snapshot = await createSnapshot(config, 'rollback-test');
    await writeFile(join(root, 'app.config.ts'), 'CORRUPTED\n');
    await restoreSnapshot(config, snapshot);
    expect(await readFile(join(root, 'app.config.ts'), 'utf8')).toContain('4.4.13');
  });

  it('formats a multi-item report instead of stopping at one finding', () => {
    const report = { bot: 'Saniyor', startedAt: '', finishedAt: '', mode: 'audit', findings: [{ id: 'a', kind: 'quality', severity: 'low', title: 'First', detail: 'One', autoFixable: false, confidence: 1, status: 'open' }, { id: 'b', kind: 'layout', severity: 'medium', title: 'Second', detail: 'Two', autoFixable: false, confidence: 1, status: 'open' }], checks: [], summary: { total: 2, critical: 0, high: 0, medium: 1, low: 1, autoFixable: 0 } } as AuditReport;
    const output = formatReport(report);
    expect(output).toContain('First');
    expect(output).toContain('Second');
  });
});
