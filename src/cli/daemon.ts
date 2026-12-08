import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expandUserPath, getDefaultDataDir, resolveDataFilePath } from '../server/fileStore.ts';
import { resolveWebDistDir } from '../server/router.ts';
import { ServiceError } from '../server/service.ts';
import { isStandaloneBinaryExec } from './selfUpdate.ts';

export interface DaemonRecord {
  pid: number;
  host: string;
  port: number;
  url: string;
  dataFile: string;
  webDir: string | null;
  logFile: string;
  startedAt: string;
}

export interface DaemonStatus {
  running: boolean;
  pid: number | null;
  url: string | null;
  dataFile: string | null;
  webDir: string | null;
  logFile: string;
  startedAt: string | null;
}

export function getDaemonPidFilePath(): string {
  const fromEnv = process.env.SCHEDULE_PID_FILE?.trim();
  if (fromEnv) {
    return expandUserPath(fromEnv);
  }
  return path.join(getDefaultDataDir(), 'server.pid');
}

export function getDaemonLogFilePath(): string {
  const fromEnv = process.env.SCHEDULE_LOG_FILE?.trim();
  if (fromEnv) {
    return expandUserPath(fromEnv);
  }
  return path.join(getDefaultDataDir(), 'server.log');
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function readDaemonRecord(): Promise<DaemonRecord | null> {
  const pidFile = getDaemonPidFilePath();
  try {
    const raw = await readFile(pidFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DaemonRecord>;
    if (typeof parsed.pid === 'number' && typeof parsed.url === 'string') {
      return {
        pid: parsed.pid,
        host: parsed.host ?? '127.0.0.1',
        port: parsed.port ?? 3456,
        url: parsed.url,
        dataFile: parsed.dataFile ?? '',
        webDir: parsed.webDir ?? null,
        logFile: parsed.logFile ?? getDaemonLogFilePath(),
        startedAt: parsed.startedAt ?? '',
      };
    }
  } catch {
    // Missing or unreadable PID file
  }
  return null;
}

async function probeHealth(baseUrl: string): Promise<{ ok: boolean; dataFile?: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 800);
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
    if (!res.ok) {
      return null;
    }
    const body = (await res.json()) as { ok?: boolean; dataFile?: string };
    return body.ok ? { ok: true, dataFile: body.dataFile } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function openUrlInBrowser(url: string): void {
  try {
    if (process.platform === 'darwin') {
      const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else if (process.platform === 'win32') {
      const child = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {
    // Ignore browser launch failures in headless environments
  }
}

export async function getServerDaemonStatus(): Promise<DaemonStatus> {
  const logFile = getDaemonLogFilePath();
  const record = await readDaemonRecord();
  if (!record || !isProcessAlive(record.pid)) {
    if (record) {
      await unlink(getDaemonPidFilePath()).catch(() => {});
    }
    return {
      running: false,
      pid: null,
      url: null,
      dataFile: null,
      webDir: null,
      logFile,
      startedAt: null,
    };
  }

  const health = await probeHealth(record.url);
  return {
    running: Boolean(health?.ok),
    pid: record.pid,
    url: record.url,
    dataFile: health?.dataFile ?? record.dataFile,
    webDir: record.webDir,
    logFile: record.logFile,
    startedAt: record.startedAt,
  };
}

export async function stopServerDaemon(): Promise<{
  stopped: boolean;
  wasRunning: boolean;
  pid: number | null;
}> {
  const pidFile = getDaemonPidFilePath();
  const record = await readDaemonRecord();
  if (!record || !isProcessAlive(record.pid)) {
    await unlink(pidFile).catch(() => {});
    return { stopped: false, wasRunning: false, pid: null };
  }

  try {
    process.kill(record.pid, 'SIGTERM');
  } catch {
    await unlink(pidFile).catch(() => {});
    return { stopped: false, wasRunning: false, pid: record.pid };
  }

  for (let i = 0; i < 25; i += 1) {
    if (!isProcessAlive(record.pid)) {
      break;
    }
    await delay(80);
  }

  if (isProcessAlive(record.pid)) {
    try {
      process.kill(record.pid, 'SIGKILL');
    } catch {
      // Ignore if already exited
    }
  }

  await unlink(pidFile).catch(() => {});
  return { stopped: true, wasRunning: true, pid: record.pid };
}

function resolveCliScriptEntry(): string {
  const argv1 = process.argv[1];
  if (argv1 && /(?:main\.ts|sch\.mjs)$/i.test(argv1)) {
    return path.resolve(argv1);
  }
  const bundled = path.resolve(process.cwd(), 'dist-cli', 'sch.mjs');
  if (existsSync(bundled)) {
    return bundled;
  }
  return path.resolve(process.cwd(), 'src', 'cli', 'main.ts');
}

export async function startServerDaemon(options: {
  port?: number;
  host?: string;
  dataFile?: string;
  webDir?: string;
  open?: boolean;
}): Promise<DaemonRecord & { started: boolean; alreadyRunning: boolean; hasWebUi: boolean }> {
  const port = options.port ?? Number(process.env.PORT ?? 3456);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const url = `http://${host}:${port}`;
  const resolvedDataFile = resolveDataFilePath(options.dataFile);
  const resolvedWebDir = resolveWebDistDir(options.webDir) ?? null;
  const hasWebUi = Boolean(resolvedWebDir && existsSync(path.join(resolvedWebDir, 'index.html')));

  const existing = await readDaemonRecord();
  if (existing && isProcessAlive(existing.pid)) {
    const health = await probeHealth(existing.url);
    if (health?.ok) {
      if (options.open) {
        openUrlInBrowser(existing.url);
      }
      return {
        ...existing,
        dataFile: health.dataFile ?? existing.dataFile,
        started: false,
        alreadyRunning: true,
        hasWebUi,
      };
    }
    await unlink(getDaemonPidFilePath()).catch(() => {});
  }

  const alreadyListening = await probeHealth(url);
  if (alreadyListening?.ok) {
    if (options.open) {
      openUrlInBrowser(url);
    }
    return {
      pid: 0,
      host,
      port,
      url,
      dataFile: alreadyListening.dataFile ?? resolvedDataFile,
      webDir: resolvedWebDir,
      logFile: getDaemonLogFilePath(),
      startedAt: '',
      started: false,
      alreadyRunning: true,
      hasWebUi,
    };
  }

  const pidFile = getDaemonPidFilePath();
  const logFile = getDaemonLogFilePath();
  await mkdir(path.dirname(pidFile), { recursive: true });
  await mkdir(path.dirname(logFile), { recursive: true });

  const serveArgs = ['serve', '--host', host, '--port', String(port)];
  if (options.dataFile) {
    serveArgs.push('--data', resolvedDataFile);
  }
  if (resolvedWebDir && hasWebUi) {
    serveArgs.push('--web', resolvedWebDir);
  }

  const standalone = isStandaloneBinaryExec(process.execPath);
  const spawnCmd = process.execPath;
  const spawnArgs = standalone ? serveArgs : [resolveCliScriptEntry(), ...serveArgs];

  const logFd = openSync(logFile, 'a');
  let childPid: number | undefined;
  try {
    const child = spawn(spawnCmd, spawnArgs, {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: { ...process.env, SCHEDULE_DAEMON_CHILD: '1' },
    });
    childPid = child.pid;
    child.unref();
  } finally {
    closeSync(logFd);
  }

  if (!childPid) {
    throw new ServiceError('DAEMON_START_FAILED', 'Failed to spawn background daemon process', 500);
  }

  let healthyDataFile = resolvedDataFile;
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await delay(80);
    const health = await probeHealth(url);
    if (health?.ok) {
      ready = true;
      healthyDataFile = health.dataFile ?? resolvedDataFile;
      break;
    }
    if (!isProcessAlive(childPid)) {
      break;
    }
  }

  if (!ready) {
    if (isProcessAlive(childPid)) {
      try {
        process.kill(childPid, 'SIGTERM');
      } catch {
        // Ignore cleanup errors
      }
    }
    throw new ServiceError(
      'DAEMON_START_FAILED',
      `Failed to start background server; inspect log: ${logFile}`,
      500,
    );
  }

  const record: DaemonRecord = {
    pid: childPid,
    host,
    port,
    url,
    dataFile: healthyDataFile,
    webDir: hasWebUi ? resolvedWebDir : null,
    logFile,
    startedAt: new Date().toISOString(),
  };
  await writeFile(pidFile, `${JSON.stringify(record, null, 2)}\n`, 'utf8');

  if (options.open) {
    openUrlInBrowser(url);
  }

  return {
    ...record,
    started: true,
    alreadyRunning: false,
    hasWebUi,
  };
}

export async function readDaemonLogTail(lines: number = 40): Promise<string> {
  const logFile = getDaemonLogFilePath();
  try {
    const raw = await readFile(logFile, 'utf8');
    const allLines = raw.trimEnd().split(/\r?\n/);
    return allLines.slice(-lines).join('\n');
  } catch {
    return '';
  }
}
