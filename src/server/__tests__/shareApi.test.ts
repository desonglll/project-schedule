import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createScheduleTask } from '../../domain/task.ts';
import { createScheduleServer } from '../router.ts';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sch-share-api-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('public read-only share API', () => {
  it('requires auth to create a share in SQLite mode and serves it publicly without auth', async () => {
    const dir = createTempDir();
    const dbFile = path.join(dir, 'schedule.db');
    const { server } = createScheduleServer({ authEnabled: true, dbFile });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const sampleTask = createScheduleTask({ title: 'Ship public share view', project: 'sch' });

      // Unauthenticated POST must be rejected
      const unauthPost = await fetch(`${baseUrl}/api/v1/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'My Share', tasks: [sampleTask] }),
      });
      expect(unauthPost.status).toBe(401);

      // Register user & create share
      const regResp = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'sharer', password: 'password123' }),
      });
      expect(regResp.status).toBe(201);
      const { token } = (await regResp.json()) as { token: string };

      const createResp = await fetch(`${baseUrl}/api/v1/shares`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title: '今日已完成', tasks: [sampleTask] }),
      });
      expect(createResp.status).toBe(201);
      const created = (await createResp.json()) as {
        share: { id: string; title: string; author: string; tasks: Array<{ title: string }> };
        urlPath: string;
      };
      expect(created.share.id).toMatch(/^shr_/);
      expect(created.share.author).toBe('sharer');
      expect(created.urlPath).toBe(`/s/${created.share.id}`);

      // Public GET without any token must succeed
      const publicGet = await fetch(`${baseUrl}/api/v1/shares/${created.share.id}`);
      expect(publicGet.status).toBe(200);
      const fetched = (await publicGet.json()) as {
        share: { id: string; title: string; tasks: Array<{ title: string }> };
      };
      expect(fetched.share.title).toBe('今日已完成');
      expect(fetched.share.tasks[0]?.title).toBe('Ship public share view');

      // Unknown share ID returns 404 without requiring auth
      const missingGet = await fetch(`${baseUrl}/api/v1/shares/shr_doesnotexist`);
      expect(missingGet.status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
