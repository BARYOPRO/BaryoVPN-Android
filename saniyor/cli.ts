#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  applySafeRepairs,
  auditProject,
  createSnapshot,
  defaultConfig,
  formatReport,
  restoreSnapshot,
  writeReport,
  type AuditReport,
  type SaniyorConfig,
} from './core';

type CliOptions = { mode?: 'audit' | 'fix-safe' | 'verify'; interval?: number; build?: boolean; json?: boolean; once?: boolean };

function optionsFromArgs(args: string[]): CliOptions {
  const options: CliOptions = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--json') options.json = true;
    if (arg === '--once') options.once = true;
    if (arg === '--build') options.build = true;
    if (arg === '--interval') options.interval = Math.max(1, Number(args[i + 1] ?? 30));
  }
  return options;
}

async function loadConfig(root: string): Promise<SaniyorConfig> {
  const config = defaultConfig(root);
  const configPath = join(root, '.saniyor.json');
  if (!existsSync(configPath)) return config;
  try {
    const parsed = JSON.parse(await readFile(configPath, 'utf8')) as Partial<SaniyorConfig>;
    return { ...config, ...parsed, projectRoot: root, reportDir: join(root, '.saniyor/reports'), snapshotDir: join(root, '.saniyor/snapshots') };
  } catch {
    return config;
  }
}

async function runOnce(config: SaniyorConfig, mode: 'audit' | 'fix-safe' | 'verify', json = false): Promise<{ report: AuditReport; repaired?: { snapshotId: string | null; fixed: string[]; skipped: string[] } }> {
  const first = await auditProject(config, mode);
  let repaired: { snapshotId: string | null; fixed: string[]; skipped: string[] } | undefined;
  let report = first;
  if (mode === 'fix-safe') {
    repaired = await applySafeRepairs(config, first);
    if (repaired.fixed.length) report = await auditProject(config, 'verify');
  }
  const reportPath = await writeReport(config, report);
  if (json) process.stdout.write(JSON.stringify({ report, reportPath, repaired }, null, 2) + '\n');
  else {
    process.stdout.write(formatReport(report) + `\nReport: ${reportPath}\n`);
    if (repaired) process.stdout.write(`Safe repairs: ${repaired.fixed.length ? repaired.fixed.join(', ') : 'none'}${repaired.snapshotId ? ` · Snapshot: ${repaired.snapshotId}` : ''}\n`);
  }
  return { report, repaired };
}

function help(): void {
  process.stdout.write(`\nSaniyor · Professional autonomous app repair bot\n\nCommands:\n  audit       Scan the whole project and write a multi-item report\n  fix-safe    Snapshot, apply only high-confidence safe repairs, then verify\n  verify      Run TypeScript, tests, and source quality checks\n  snapshot    Create a manual rollback snapshot\n  rollback ID Restore a named snapshot\n  daemon      Run quietly in the background at the configured interval\n\nOptions:\n  --json      Print machine-readable output\n  --interval N  Daemon interval in minutes (default 30)\n  --once       Run one daemon cycle and exit\n\nSafety:\n  Saniyor never deletes project data, never changes credentials, and never changes VPN/business logic automatically.\n`);
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'audit';
  const root = resolve(process.cwd());
  const options = optionsFromArgs(process.argv.slice(3));
  const config = await loadConfig(root);
  if (options.interval) config.intervalMinutes = options.interval;
  if (options.build) config.runBuild = true;
  if (command === 'help' || command === '--help') return help();
  if (command === 'snapshot') {
    const id = await createSnapshot(config, 'manual');
    process.stdout.write(`Snapshot created: ${id}\n`);
    return;
  }
  if (command === 'rollback') {
    const id = process.argv[3];
    if (!id) throw new Error('Usage: saniyor rollback <snapshot-id>');
    await restoreSnapshot(config, id);
    process.stdout.write(`Snapshot restored: ${id}\n`);
    return;
  }
  if (command === 'daemon') {
    const cycle = async () => { await runOnce(config, config.autoRepair ? 'fix-safe' : 'audit', false); };
    await cycle();
    if (options.once) return;
    process.stdout.write(`Saniyor is running quietly. Next cycle in ${config.intervalMinutes} minutes.\n`);
    const timer = setInterval(() => { void cycle().catch((error) => process.stderr.write(`Saniyor cycle failed: ${String(error)}\n`)); }, config.intervalMinutes * 60_000);
    const stop = () => { clearInterval(timer); process.stdout.write('Saniyor stopped safely.\n'); process.exit(0); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return;
  }
  if (!['audit', 'fix-safe', 'verify'].includes(command)) return help();
  await mkdir(config.reportDir, { recursive: true });
  await runOnce(config, command as 'audit' | 'fix-safe' | 'verify', Boolean(options.json));
}

void main().catch((error) => { process.stderr.write(`Saniyor failed safely: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
