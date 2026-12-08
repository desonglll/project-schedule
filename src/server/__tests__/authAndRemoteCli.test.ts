import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../cli/index.ts';
import { createScheduleServer } from '../router.ts';

describe('SQLite multi-user auth server and CLI --url remote workflow', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    delete process.env.SCHEDULE_AUTH_FILE;
    delete process.env.SCHEDULE_URL;
    delete process.env.SCHEDULE_API_URL;
    delete process.env.SCHEDULE_TOKEN;
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sch-auth-test-'));
    tempDirs.push(dir);
    return dir;
  }

  it('enforces auth, isolates tasks per user in SQLite, and supports CLI --url + login/logout', async () => {
    const dir = await createTempDir();
    const dbFile = path.join(dir, 'schedule.db');
    const authFile = path.join(dir, 'auth.json');
    process.env.SCHEDULE_AUTH_FILE = authFile;

    const { server } = createScheduleServer({ authEnabled: true, dbFile });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const out: string[] = [];
    const err: string[] = [];
    const io = {
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
    };

    try {
      // 1. Auth status reports authRequired=true and tasks endpoint rejects unauthenticated calls
      const statusRes = await fetch(`${baseUrl}/api/v1/auth/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as {
        authRequired: boolean;
        authenticated: boolean;
        storageEngine: string;
      };
      expect(statusJson.authRequired).toBe(true);
      expect(statusJson.authenticated).toBe(false);
      expect(statusJson.storageEngine).toBe('sqlite');

      const unauthTasks = await fetch(`${baseUrl}/api/v1/tasks`);
      expect(unauthTasks.status).toBe(401);

      // 2. Register Alice via CLI (`sch register --url ... --default`)
      const regCode = await runCli(
        [
          'register',
          '--url',
          baseUrl,
          '--username',
          'alice',
          '--password',
          'secret123',
          '--default',
          '--json',
        ],
        io,
      );
      expect(regCode).toBe(0);
      const regPayload = JSON.parse(out.pop() ?? '{}') as {
        ok: boolean;
        url: string;
        user: { username: string };
        defaultUrl: string;
      };
      expect(regPayload.ok).toBe(true);
      expect(regPayload.user.username).toBe('alice');
      expect(regPayload.defaultUrl).toBe(baseUrl);

      // Duplicate registration fails with 409
      const dupRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'alice', password: 'secret123' }),
      });
      expect(dupRes.status).toBe(409);

      // 3. With default remote set, `sch whoami`, `sch add`, `sch list` hit remote automatically
      expect(await runCli(['whoami', '--json'], io)).toBe(0);
      const whoami = JSON.parse(out.pop() ?? '{}') as {
        authenticated: boolean;
        user: { username: string };
      };
      expect(whoami.authenticated).toBe(true);
      expect(whoami.user.username).toBe('alice');

      expect(await runCli(['add', 'Alice remote task', '-P', 'MinuteX', '--json'], io)).toBe(0);
      const aliceAdded = JSON.parse(out.pop() ?? '{}') as {
        task: { id: string; title: string; project?: string };
      };
      expect(aliceAdded.task.title).toBe('Alice remote task');
      expect(aliceAdded.task.project).toBe('MinuteX');

      expect(await runCli(['list', '-P', 'MinuteX', '--json'], io)).toBe(0);
      const aliceList = JSON.parse(out.pop() ?? '{}') as { tasks: Array<{ title: string }> };
      expect(aliceList.tasks.map((t) => t.title)).toEqual(['Alice remote task']);

      expect(await runCli(['projects', '--json'], io)).toBe(0);
      const projectsRes = JSON.parse(out.pop() ?? '{}') as {
        projects: Array<{ name: string; active: number }>;
      };
      expect(projectsRes.projects).toEqual([{ name: 'MinuteX', total: 1, active: 1, done: 0 }]);

      // 3b. Edit task -> check Git-style history via `sch log` -> restore to revision #1
      expect(
        await runCli(['edit', aliceAdded.task.id, '--title', 'Alice edited task', '--json'], io),
      ).toBe(0);
      out.pop();

      expect(await runCli(['log', '--json'], io)).toBe(0);
      const logRes = JSON.parse(out.pop() ?? '{}') as {
        supported: boolean;
        revisions: Array<{
          seq: number;
          source: string;
          summary: { added: number; modified: number };
        }>;
      };
      expect(logRes.supported).toBe(true);
      expect(logRes.revisions.length).toBe(2);
      expect(logRes.revisions[0]?.seq).toBe(2);
      expect(logRes.revisions[0]?.source).toBe('cli');
      expect(logRes.revisions[0]?.summary.modified).toBe(1);
      expect(logRes.revisions[1]?.seq).toBe(1);
      expect(logRes.revisions[1]?.summary.added).toBe(1);

      // Restore revision #1 via API and verify rollback creates revision #3
      const aliceAuth = JSON.parse(
        await (await import('node:fs/promises')).readFile(authFile, 'utf8'),
      ) as { profiles: Record<string, { token: string }> };
      const aliceToken = aliceAuth.profiles[baseUrl]?.token ?? '';
      const restoreRes = await fetch(`${baseUrl}/api/v1/history/1/restore`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${aliceToken}` },
      });
      expect(restoreRes.status).toBe(200);
      const restoredBody = (await restoreRes.json()) as {
        tasks: Array<{ title: string }>;
        revision: { seq: number; source: string };
      };
      expect(restoredBody.tasks.map((t) => t.title)).toEqual(['Alice remote task']);
      expect(restoredBody.revision.seq).toBe(3);
      expect(restoredBody.revision.source).toBe('rollback');

      // 4. Register Bob directly and verify complete task isolation
      const bobReg = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'bob', password: 'bobpassword' }),
      });
      expect(bobReg.status).toBe(201);
      const bobSession = (await bobReg.json()) as { token: string };

      expect(
        await runCli(['list', '--url', baseUrl, '--token', bobSession.token, '--json'], io),
      ).toBe(0);
      const bobList = JSON.parse(out.pop() ?? '{}') as { tasks: Array<{ title: string }> };
      expect(bobList.tasks).toHaveLength(0);

      // 4b. Verify project + optional workItem hierarchy persists in SQLite and filters via CLI -P / -G
      expect(
        await runCli(
          [
            'add',
            'Implement OAuth callback',
            '-P',
            'MinuteX',
            '-G',
            'Auth Flow',
            '--url',
            baseUrl,
            '--token',
            bobSession.token,
            '--json',
          ],
          io,
        ),
      ).toBe(0);
      const bobGrouped = JSON.parse(out.pop() ?? '{}') as {
        task: { id: string; project?: string; workItem?: string };
      };
      expect(bobGrouped.task.project).toBe('MinuteX');
      expect(bobGrouped.task.workItem).toBe('Auth Flow');

      expect(
        await runCli(
          [
            'add',
            'Direct project todo',
            '-P',
            'MinuteX',
            '--url',
            baseUrl,
            '--token',
            bobSession.token,
            '--json',
          ],
          io,
        ),
      ).toBe(0);
      out.pop();

      expect(
        await runCli(
          [
            'list',
            '-P',
            'MinuteX',
            '-G',
            'Auth Flow',
            '--url',
            baseUrl,
            '--token',
            bobSession.token,
            '--json',
          ],
          io,
        ),
      ).toBe(0);
      const filteredByGroup = JSON.parse(out.pop() ?? '{}') as {
        tasks: Array<{ title: string; workItem?: string }>;
      };
      expect(filteredByGroup.tasks.map((t) => t.title)).toEqual(['Implement OAuth callback']);

      expect(
        await runCli(
          [
            'list',
            '-P',
            'MinuteX',
            '-G',
            '__none__',
            '--url',
            baseUrl,
            '--token',
            bobSession.token,
            '--json',
          ],
          io,
        ),
      ).toBe(0);
      const filteredDirect = JSON.parse(out.pop() ?? '{}') as {
        tasks: Array<{ title: string }>;
      };
      expect(filteredDirect.tasks.map((t) => t.title)).toEqual(['Direct project todo']);

      expect(
        await runCli(
          [
            'edit',
            bobGrouped.task.id,
            '-G',
            '',
            '--url',
            baseUrl,
            '--token',
            bobSession.token,
            '--json',
          ],
          io,
        ),
      ).toBe(0);
      const ungrouped = JSON.parse(out.pop() ?? '{}') as { task: { workItem?: string } };
      expect(ungrouped.task.workItem).toBeUndefined();

      // 5. Logout revokes Alice's token and clears defaultUrl
      expect(await runCli(['logout', '--url', baseUrl, '--json'], io)).toBe(0);
      const logoutRes = JSON.parse(out.pop() ?? '{}') as { removed: boolean };
      expect(logoutRes.removed).toBe(true);

      // Remote list with --url now fails with UNAUTHORIZED
      err.length = 0;
      expect(await runCli(['list', '--url', baseUrl, '--json'], io)).toBe(1);
      const errObj = JSON.parse(err.pop() ?? '{}') as { error: { code: string } };
      expect(errObj.error.code).toBe('UNAUTHORIZED');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
