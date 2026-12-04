import { execFile } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type FindingKind = 'tooling' | 'runtime' | 'performance' | 'layout' | 'release' | 'quality';
export type RepairMode = 'audit' | 'fix-safe' | 'verify';

export type Finding = {
  id: string;
  kind: FindingKind;
  severity: Severity;
  title: string;
  detail: string;
  file?: string;
  line?: number;
  autoFixable: boolean;
  confidence: number;
  status: 'open' | 'fixed' | 'skipped' | 'verified';
};

export type CommandResult = { command: string; exitCode: number; output: string; durationMs: number };
export type AuditReport = {
  bot: 'Saniyor';
  startedAt: string;
  finishedAt: string;
  mode: RepairMode;
  findings: Finding[];
  checks: CommandResult[];
  summary: { total: number; critical: number; high: number; medium: number; low: number; autoFixable: number };
};

export type SaniyorConfig = {
  projectRoot: string;
  reportDir: string;
  snapshotDir: string;
  intervalMinutes: number;
  autoRepair: boolean;
  maxAutoFixesPerRun: number;
  runBuild: boolean;
  excludedDirectories: string[];
};

const defaultExcluded = ['node_modules', '.git', '.expo', '.saniyor', 'android/.gradle', 'android/app/build', 'dist'];

export function defaultConfig(projectRoot: string): SaniyorConfig {
  return {
    projectRoot: resolve(projectRoot),
    reportDir: join(resolve(projectRoot), '.saniyor/reports'),
    snapshotDir: join(resolve(projectRoot), '.saniyor/snapshots'),
    intervalMinutes: 30,
    autoRepair: false,
    maxAutoFixesPerRun: 8,
    runBuild: false,
    excludedDirectories: defaultExcluded,
  };
}

async function walk(root: string, excluded: string[], current = root): Promise<string[]> {
  const entries = await readdir(current, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const absolute = join(current, entry.name);
    const rel = relative(root, absolute).replaceAll('\\', '/');
    if (excluded.some((item) => rel === item || rel.startsWith(`${item}/`))) continue;
    if (entry.isDirectory()) files.push(...await walk(root, excluded, absolute));
    else files.push(absolute);
  }
  return files;
}

function finding(partial: Omit<Finding, 'status'>): Finding {
  return { ...partial, status: 'open' };
}

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split('\n').length;
}

async function readIfExists(path: string): Promise<string | null> {
  try { return await readFile(path, 'utf8'); } catch { return null; }
}

async function runCommand(projectRoot: string, command: string, args: string[], timeout = 180_000): Promise<CommandResult> {
  const started = Date.now();
  try {
    const result = await execFileAsync(command, args, { cwd: projectRoot, timeout, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, CI: '1', NO_COLOR: '1' } });
    return { command: [command, ...args].join(' '), exitCode: 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(), durationMs: Date.now() - started };
  } catch (error) {
    const e = error as { code?: number | string; stdout?: string; stderr?: string; message?: string };
    return { command: [command, ...args].join(' '), exitCode: typeof e.code === 'number' ? e.code : 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}${e.message ?? ''}`.trim(), durationMs: Date.now() - started };
  }
}

export async function auditProject(config: SaniyorConfig, mode: RepairMode = 'audit'): Promise<AuditReport> {
  const startedAt = new Date().toISOString();
  const files = await walk(config.projectRoot, config.excludedDirectories);
  const findings: Finding[] = [];
  const add = (item: Omit<Finding, 'status'>) => findings.push(finding(item));

  const appConfigPath = join(config.projectRoot, 'app.config.ts');
  const gradlePath = join(config.projectRoot, 'android/app/build.gradle');
  const aboutPath = join(config.projectRoot, 'app/about.tsx');
  const appConfig = await readIfExists(appConfigPath);
  const gradle = await readIfExists(gradlePath);
  const about = await readIfExists(aboutPath);
  const appVersion = appConfig?.match(/version:\s*["']([^"']+)["']/)?.[1];
  const appCode = appConfig?.match(/androidVersionCode:\s*(\d+)/)?.[1];
  const gradleVersion = gradle?.match(/versionName\s+["']([^"']+)["']/)?.[1];
  const gradleCode = gradle?.match(/versionCode\s+(\d+)/)?.[1];
  const aboutVersion = about?.match(/Version \$\{version\}[^<]*Build (\d+)/)?.[1] ?? about?.match(/Build (\d+)/)?.[1];

  if (appVersion && gradleVersion && appVersion !== gradleVersion) add({ id: 'release-version-drift', kind: 'release', severity: 'high', title: 'Release version metadata is inconsistent', detail: `Expo declares ${appVersion}, while Android declares ${gradleVersion}.`, file: 'android/app/build.gradle', autoFixable: true, confidence: 0.99 });
  if (appCode && gradleCode && appCode !== gradleCode) add({ id: 'release-code-drift', kind: 'release', severity: 'high', title: 'Android versionCode is inconsistent', detail: `Expo declares ${appCode}, while Android declares ${gradleCode}.`, file: 'android/app/build.gradle', autoFixable: true, confidence: 0.99 });
  if (appCode && aboutVersion && appCode !== aboutVersion) add({ id: 'about-build-drift', kind: 'release', severity: 'medium', title: 'About screen build number is stale', detail: `The app metadata declares build ${appCode}, while About displays build ${aboutVersion}.`, file: 'app/about.tsx', autoFixable: true, confidence: 0.98 });

  for (const absolute of files) {
    const rel = relative(config.projectRoot, absolute).replaceAll('\\', '/');
    const ext = extname(absolute);
    if (!['.ts', '.tsx', '.js', '.jsx'].includes(ext)) continue;
    const content = await readFile(absolute, 'utf8');
    const isBotOrTest = rel.startsWith('saniyor/') || rel.startsWith('tests/');
    const intervalMatches = [...content.matchAll(/setInterval\s*\(/g)];
    if (!isBotOrTest && intervalMatches.length && !/clearInterval\s*\(/.test(content)) add({ id: `interval-without-cleanup:${rel}`, kind: 'runtime', severity: 'high', title: 'Interval may outlive its screen or provider', detail: 'A setInterval call exists without a matching clearInterval in the same file.', file: rel, line: lineOf(content, intervalMatches[0].index ?? 0), autoFixable: false, confidence: 0.86 });
    // overflow:hidden is intentionally used for progress tracks, rounded
    // media surfaces, and animation containers. A regex-only check cannot
    // distinguish those from text clipping, so only report confirmed layout
    // defects rather than emitting a false-positive warning.
    const todoMatches = isBotOrTest ? [] : [...content.matchAll(/\b(?:TODO|FIXME|HACK)\b/g)];
    for (const match of todoMatches.slice(0, 5)) add({ id: `todo:${rel}:${lineOf(content, match.index ?? 0)}`, kind: 'quality', severity: 'low', title: 'Unresolved maintenance marker', detail: `Found ${match[0]} in source; review before release.`, file: rel, line: lineOf(content, match.index ?? 0), autoFixable: false, confidence: 0.99 });
    const anyMatches = [...content.matchAll(/:\s*any\b/g)];
    if (anyMatches.length && rel.startsWith('lib/')) add({ id: `unsafe-any:${rel}`, kind: 'quality', severity: 'low', title: 'Explicit any type in core code', detail: 'An explicit any reduces compile-time protection in a VPN/core module.', file: rel, line: lineOf(content, anyMatches[0].index ?? 0), autoFixable: false, confidence: 0.9 });
  }

  const checks: CommandResult[] = [];
  checks.push(await runCommand(config.projectRoot, process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsc', '--noEmit'], 180_000));
  checks.push(await runCommand(config.projectRoot, process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test', '--', '--run'], 180_000));
  if (existsSync(join(config.projectRoot, '.git'))) checks.push(await runCommand(config.projectRoot, process.platform === 'win32' ? 'git.cmd' : 'git', ['diff', '--check'], 30_000));
  for (const check of checks) if (check.exitCode !== 0) add({ id: `command-failed:${check.command}`, kind: check.command.includes('test') ? 'runtime' : 'quality', severity: check.command.includes('test') ? 'critical' : 'high', title: `Validation command failed: ${check.command}`, detail: check.output.slice(-4000), autoFixable: false, confidence: 1 });

  const summary = { total: findings.length, critical: findings.filter((x) => x.severity === 'critical').length, high: findings.filter((x) => x.severity === 'high').length, medium: findings.filter((x) => x.severity === 'medium').length, low: findings.filter((x) => x.severity === 'low').length, autoFixable: findings.filter((x) => x.autoFixable).length };
  return { bot: 'Saniyor', startedAt, finishedAt: new Date().toISOString(), mode, findings, checks, summary };
}

export async function createSnapshot(config: SaniyorConfig, reason: string): Promise<string> {
  await mkdir(config.snapshotDir, { recursive: true });
  const id = `${new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')}-${reason.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}`;
  const destination = join(config.snapshotDir, id);
  await mkdir(destination, { recursive: true });
  const files = await walk(config.projectRoot, config.excludedDirectories);
  for (const source of files) {
    const rel = relative(config.projectRoot, source);
    const target = join(destination, rel);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target);
  }
  await writeFile(join(destination, 'snapshot.json'), JSON.stringify({ bot: 'Saniyor', id, reason, createdAt: new Date().toISOString(), projectRoot: config.projectRoot }, null, 2));
  return id;
}

export async function applySafeRepairs(config: SaniyorConfig, report: AuditReport): Promise<{ snapshotId: string | null; fixed: string[]; skipped: string[] }> {
  const candidates = report.findings.filter((item) => item.autoFixable && item.status === 'open').slice(0, config.maxAutoFixesPerRun);
  if (!candidates.length) return { snapshotId: null, fixed: [], skipped: [] };
  const snapshotId = await createSnapshot(config, 'before-safe-repair');
  const fixed: string[] = [];
  const skipped: string[] = [];
  const gradlePath = join(config.projectRoot, 'android/app/build.gradle');
  const aboutPath = join(config.projectRoot, 'app/about.tsx');
  const appConfig = await readFile(join(config.projectRoot, 'app.config.ts'), 'utf8');
  const version = appConfig.match(/version:\s*["']([^"']+)["']/)?.[1];
  const code = appConfig.match(/androidVersionCode:\s*(\d+)/)?.[1];
  if (!version || !code) return { snapshotId, fixed, skipped: candidates.map((x) => x.id) };
  if (candidates.some((x) => x.id === 'release-version-drift' || x.id === 'release-code-drift')) {
    let gradle = await readFile(gradlePath, 'utf8');
    gradle = gradle.replace(/versionName\s+["'][^"']+["']/, `versionName "${version}"`).replace(/versionCode\s+\d+/, `versionCode ${code}`);
    await writeFile(gradlePath, gradle);
    if (candidates.some((x) => x.id === 'release-version-drift')) fixed.push('release-version-drift');
    if (candidates.some((x) => x.id === 'release-code-drift')) fixed.push('release-code-drift');
  }
  if (candidates.some((x) => x.id === 'about-build-drift')) {
    let about = await readFile(aboutPath, 'utf8');
    about = about.replace(/Build \d+/, `Build ${code}`);
    await writeFile(aboutPath, about);
    fixed.push('about-build-drift');
  }
  for (const item of candidates) if (!fixed.includes(item.id)) skipped.push(item.id);
  return { snapshotId, fixed, skipped };
}

export async function restoreSnapshot(config: SaniyorConfig, snapshotId: string): Promise<void> {
  const source = join(config.snapshotDir, snapshotId);
  const files = await walk(source, []);
  for (const file of files) {
    if (basename(file) === 'snapshot.json') continue;
    const rel = relative(source, file);
    const target = join(config.projectRoot, rel);
    await mkdir(dirname(target), { recursive: true });
    await cp(file, target);
  }
}

export async function writeReport(config: SaniyorConfig, report: AuditReport): Promise<string> {
  await mkdir(config.reportDir, { recursive: true });
  const file = join(config.reportDir, `saniyor-${report.startedAt.replaceAll(':', '-').replaceAll('.', '-')}.json`);
  await writeFile(file, JSON.stringify(report, null, 2));
  return file;
}

export function formatReport(report: AuditReport): string {
  const lines = [`SANIYOR REPORT · ${report.finishedAt}`, `Findings: ${report.summary.total} · Critical ${report.summary.critical} · High ${report.summary.high} · Medium ${report.summary.medium} · Low ${report.summary.low} · Safe fixes ${report.summary.autoFixable}`];
  for (const item of report.findings) lines.push(`[${item.severity.toUpperCase()}] ${item.title}${item.file ? ` (${item.file}${item.line ? `:${item.line}` : ''})` : ''} — ${item.detail.split('\n')[0]}`);
  if (!report.findings.length) lines.push('No findings detected by the configured checks.');
  return lines.join('\n');
}
