import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../cli/index.ts';
import { createScheduleServer } from '../router.ts';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sch-plan-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('todo execution plan module (SQLite + REST API + CLI)', () => {
  it('persists plan separately from details and supports --plan-file & --plan in CLI', async () => {
    const dir = createTempDir();
    const dbFile = path.join(dir, 'schedule.db');
    const planMdPath = path.join(dir, 'feature-plan.md');
    writeFileSync(
      planMdPath,
      '## Files\n- src/domain/task.ts\n\n## Verify\n- bun run verify\n',
      'utf8',
    );

    const { server } = createScheduleServer({ authEnabled: true, dbFile });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const regResp = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'planner', password: 'password123' }),
      });
      expect(regResp.status).toBe(201);
      const { token } = (await regResp.json()) as { token: string };

      const outLines: string[] = [];
      const addCode = await runCli(
        [
          'add',
          'Implement execution plan module',
          '--url',
          baseUrl,
          '--token',
          token,
          '--details',
          'Why: AI agents need a dedicated blueprint separated from notes.',
          '--plan-file',
          planMdPath,
          '--json',
        ],
        { stdout: (line) => outLines.push(line) },
      );
      expect(addCode).toBe(0);
      const created = JSON.parse(outLines.join('\n')) as {
        task: { id: string; details?: string; plan?: string };
      };
      expect(created.task.details).toContain('dedicated blueprint');
      expect(created.task.plan).toContain('src/domain/task.ts');

      // Appending a note must ONLY touch details, keeping plan intact
      const noteOut: string[] = [];
      const noteCode = await runCli(
        [
          'note',
          created.task.id,
          'Schema migration verified',
          '--url',
          baseUrl,
          '--token',
          token,
          '--json',
        ],
        { stdout: (line) => noteOut.push(line) },
      );
      expect(noteCode).toBe(0);
      const noted = JSON.parse(noteOut.join('\n')) as {
        task: { details?: string; plan?: string };
      };
      expect(noted.task.details).toContain('Schema migration verified');
      expect(noted.task.plan).toContain('src/domain/task.ts');

      // `sch next` text output prints Plan section
      const nextOut: string[] = [];
      const nextCode = await runCli(['next', '--url', baseUrl, '--token', token], {
        stdout: (line) => nextOut.push(line),
      });
      expect(nextCode).toBe(0);
      expect(nextOut.join('\n')).toContain('Plan:');
      expect(nextOut.join('\n')).toContain('bun run verify');

      // `sch edit --plan ""` clears plan cleanly
      const editOut: string[] = [];
      const editCode = await runCli(
        ['edit', created.task.id, '--plan', '', '--url', baseUrl, '--token', token, '--json'],
        { stdout: (line) => editOut.push(line) },
      );
      expect(editCode).toBe(0);
      const edited = JSON.parse(editOut.join('\n')) as { task: { plan?: string } };
      expect(edited.task.plan).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
