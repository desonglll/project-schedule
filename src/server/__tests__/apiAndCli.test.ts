import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../cli/index.ts';
import { APP_VERSION } from '../../domain/version.ts';
import { FileTaskStore } from '../fileStore.ts';
import { createScheduleServer } from '../router.ts';

describe('REST API, OpenAPI 3.1, and CLI integration', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function createTempDataFile(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'project-schedule-test-'));
    tempDirs.push(dir);
    return path.join(dir, 'schedule.json');
  }

  it('exposes OpenAPI 3.1 spec and full task CRUD + queue jumping over HTTP', async () => {
    const dataFile = await createTempDataFile();
    const { server } = createScheduleServer({ dataFile });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const healthRes = await fetch(`${baseUrl}/health`);
      expect(healthRes.status).toBe(200);
      const health = (await healthRes.json()) as {
        ok: boolean;
        dataFile: string;
        storageSource: string;
      };
      expect(health.ok).toBe(true);
      expect(health.dataFile).toBe(dataFile);
      expect(health.storageSource).toBe('flag');

      const openapiRes = await fetch(`${baseUrl}/openapi.json`);
      expect(openapiRes.status).toBe(200);
      const spec = (await openapiRes.json()) as { openapi: string; paths: Record<string, unknown> };
      expect(spec.openapi).toBe('3.1.0');
      expect(spec.paths['/api/v1/tasks']).toBeDefined();
      expect(spec.paths['/api/v1/tasks/{id}/jump']).toBeDefined();

      const createRes = await fetch(`${baseUrl}/api/v1/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'AI 排期联调验证',
          deadline: '+2h',
          status: 'in_progress',
          jumpToFront: true,
        }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as {
        task: { id: string; title: string; status: string; queueOrder: number | null };
      };
      expect(created.task.title).toBe('AI 排期联调验证');
      expect(created.task.status).toBe('in_progress');
      expect(created.task.queueOrder).toBe(0);

      const releaseRes = await fetch(`${baseUrl}/api/v1/tasks/${created.task.id}/release`, {
        method: 'POST',
      });
      expect(releaseRes.status).toBe(200);
      const released = (await releaseRes.json()) as { task: { queueOrder: number | null } };
      expect(released.task.queueOrder).toBeNull();

      const statsRes = await fetch(`${baseUrl}/api/v1/stats`);
      expect(statsRes.status).toBe(200);
      const statsBody = (await statsRes.json()) as { stats: { total: number; inProgress: number } };
      expect(statsBody.stats.total).toBeGreaterThanOrEqual(5);
      expect(statsBody.stats.inProgress).toBeGreaterThanOrEqual(1);

      // Switch storage location via PUT /api/v1/storage (migrates current tasks to new path)
      const switchedFile = path.join(path.dirname(dataFile), 'custom-location', 'schedule.json');
      const switchRes = await fetch(`${baseUrl}/api/v1/storage`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataFile: switchedFile, migrate: true }),
      });
      expect(switchRes.status).toBe(200);
      const switchBody = (await switchRes.json()) as {
        dataFile: string;
        migrated: boolean;
        tasks: Array<{ title: string }>;
      };
      expect(switchBody.dataFile).toBe(switchedFile);
      expect(switchBody.migrated).toBe(true);
      expect(switchBody.tasks.some((t) => t.title === 'AI 排期联调验证')).toBe(true);

      // Upload attachment via POST /api/v1/attachments and fetch it back
      const sampleBytes = Buffer.from('hello-attachment');
      const uploadRes = await fetch(`${baseUrl}/api/v1/attachments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'spec.txt',
          mimeType: 'text/plain',
          dataBase64: sampleBytes.toString('base64'),
        }),
      });
      expect(uploadRes.status).toBe(201);
      const uploaded = (await uploadRes.json()) as {
        attachment: { id: string; url: string; storageFileName: string; name: string };
      };
      expect(uploaded.attachment.url).toContain('/api/v1/attachments/');

      const getAttRes = await fetch(`${baseUrl}${uploaded.attachment.url}`);
      expect(getAttRes.status).toBe(200);
      expect(await getAttRes.text()).toBe('hello-attachment');

      // Attach to task + export Markdown via CLI and confirm attachment file is copied
      const patchRes = await fetch(`${baseUrl}/api/v1/tasks/${created.task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          details: `Detail body with [spec](${uploaded.attachment.url})`,
          attachments: [
            {
              ...uploaded.attachment,
              mimeType: 'text/plain',
              size: sampleBytes.length,
              createdAt: new Date().toISOString(),
            },
          ],
        }),
      });
      expect(patchRes.status).toBe(200);

      const exportDir = path.join(path.dirname(dataFile), 'md-export');
      const exportOut: string[] = [];
      const exportCode = await runCli(
        ['export', 'md', '--out', exportDir, '--data', switchedFile, '--json'],
        { stdout: (text) => exportOut.push(text), stderr: () => {} },
      );
      expect(exportCode).toBe(0);
      const exportedMd = await readFile(path.join(exportDir, 'schedule.md'), 'utf8');
      expect(exportedMd).toContain('./attachments/spec.txt');
      const copiedAtt = await readFile(path.join(exportDir, 'attachments', 'spec.txt'), 'utf8');
      expect(copiedAtt).toBe('hello-attachment');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('executes CLI commands with --json output and relative deadlines', async () => {
    const dataFile = await createTempDataFile();
    const out: string[] = [];
    const err: string[] = [];
    const io = {
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
    };

    const pathBeforeCode = await runCli(['path', '--data', dataFile, '--json'], io);
    expect(pathBeforeCode).toBe(0);
    const pathBefore = JSON.parse(out.pop() ?? '{}') as {
      dataFile: string;
      source: string;
      exists: boolean;
      taskCount: number;
    };
    expect(pathBefore.dataFile).toBe(dataFile);
    expect(pathBefore.source).toBe('flag');
    expect(pathBefore.exists).toBe(false);
    expect(pathBefore.taskCount).toBe(0);

    const quickAddCode = await runCli(['add', 'Quick CLI task', '--data', dataFile, '--json'], io);
    expect(quickAddCode).toBe(0);
    const quickAdded = JSON.parse(out.pop() ?? '{}') as {
      task: { title: string; deadline: string; queueOrder: number | null };
    };
    expect(quickAdded.task.title).toBe('Quick CLI task');
    expect(quickAdded.task.deadline).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(quickAdded.task.queueOrder).toBeNull();

    const addCode = await runCli(
      ['add', 'CLI 创建的任务', '--deadline', '+3h', '--jump', '--data', dataFile, '--json'],
      io,
    );
    expect(addCode).toBe(0);
    expect(err).toHaveLength(0);
    const added = JSON.parse(out.pop() ?? '{}') as {
      task: { id: string; title: string; queueOrder: number | null };
    };
    expect(added.task.title).toBe('CLI 创建的任务');
    expect(added.task.queueOrder).toBe(0);

    const statusCode = await runCli(
      ['status', added.task.id.slice(0, 8), 'in_progress', '--data', dataFile, '--json'],
      io,
    );
    expect(statusCode).toBe(0);
    const updated = JSON.parse(out.pop() ?? '{}') as { task: { status: string } };
    expect(updated.task.status).toBe('in_progress');

    const openapiCode = await runCli(['openapi'], io);
    expect(openapiCode).toBe(0);
    const spec = JSON.parse(out.pop() ?? '{}') as { openapi: string; info: { version: string } };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.version).toBe(APP_VERSION);

    const pathAfterCode = await runCli(['path', '--data', dataFile, '--json'], io);
    expect(pathAfterCode).toBe(0);
    const pathAfter = JSON.parse(out.pop() ?? '{}') as { exists: boolean; taskCount: number };
    expect(pathAfter.exists).toBe(true);
    expect(pathAfter.taskCount).toBeGreaterThanOrEqual(5);

    const versionCode = await runCli(['--version', '--json'], io);
    expect(versionCode).toBe(0);
    const versionInfo = JSON.parse(out.pop() ?? '{}') as {
      name: string;
      package: string;
      version: string;
    };
    const pkg = JSON.parse(await readFile(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
      name: string;
      version: string;
    };
    expect(versionInfo).toEqual({ name: 'sch', package: pkg.name, version: pkg.version });
  });

  it('refuses to overwrite an existing corrupted schedule data file', async () => {
    const dataFile = await createTempDataFile();
    await writeFile(dataFile, '{corrupted-json', 'utf8');
    const store = new FileTaskStore(dataFile);

    await expect(store.readTasks()).rejects.toThrow(/refusing to overwrite/i);
    expect(await readFile(dataFile, 'utf8')).toBe('{corrupted-json');
  });

  it('starts, inspects, and stops background daemon via sch serve --daemon', async () => {
    const dataFile = await createTempDataFile();
    const dir = path.dirname(dataFile);
    const prevPid = process.env.SCHEDULE_PID_FILE;
    const prevLog = process.env.SCHEDULE_LOG_FILE;
    process.env.SCHEDULE_PID_FILE = path.join(dir, 'server.pid');
    process.env.SCHEDULE_LOG_FILE = path.join(dir, 'server.log');

    const port = 14500 + Math.floor(Math.random() * 1000);
    const out: string[] = [];
    const io = { stdout: (text: string) => out.push(text), stderr: () => {} };

    try {
      const startCode = await runCli(
        ['serve', '--daemon', '--port', String(port), '--data', dataFile, '--json'],
        io,
      );
      expect(startCode).toBe(0);
      const started = JSON.parse(out.pop() ?? '{}') as {
        started: boolean;
        pid: number;
        url: string;
        dataFile: string;
      };
      expect(started.started).toBe(true);
      expect(started.pid).toBeGreaterThan(0);
      expect(started.url).toBe(`http://127.0.0.1:${port}`);
      expect(started.dataFile).toBe(dataFile);

      const statusCode = await runCli(['serve', 'status', '--json'], io);
      expect(statusCode).toBe(0);
      const status = JSON.parse(out.pop() ?? '{}') as { running: boolean; pid: number };
      expect(status.running).toBe(true);
      expect(status.pid).toBe(started.pid);

      const healthRes = await fetch(`${started.url}/health`);
      expect(healthRes.status).toBe(200);
    } finally {
      const stopCode = await runCli(['serve', 'stop', '--json'], io);
      expect(stopCode).toBe(0);
      if (prevPid === undefined) {
        delete process.env.SCHEDULE_PID_FILE;
      } else {
        process.env.SCHEDULE_PID_FILE = prevPid;
      }
      if (prevLog === undefined) {
        delete process.env.SCHEDULE_LOG_FILE;
      } else {
        process.env.SCHEDULE_LOG_FILE = prevLog;
      }
    }
  });
});
