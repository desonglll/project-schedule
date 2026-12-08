import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../cli/index.ts';
import { createScheduleServer } from '../router.ts';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sch-skills-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

async function runCliJson(
  args: string[],
): Promise<{ code: number; json: unknown; stderr: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(args, {
    stdout: (line) => out.push(line),
    stderr: (line) => err.push(line),
  });
  const joined = out.join('\n').trim();
  return {
    code,
    json: joined ? (JSON.parse(joined) as unknown) : null,
    stderr: err.join('\n'),
  };
}

describe('milestone & task skills (API + SQLite + CLI)', () => {
  it('binds milestone skills via API/CLI and surfaces effectiveSkills on next & show', async () => {
    const dir = createTempDir();
    const dbFile = path.join(dir, 'schedule.db');
    const { server } = createScheduleServer({ authEnabled: true, dbFile });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const regResp = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'skilltester', password: 'password123' }),
      });
      expect(regResp.status).toBe(201);
      const regData = (await regResp.json()) as { token: string };
      const token = regData.token;

      // 1. Bind milestone skills via CLI
      const setRes = await runCliJson([
        'skill',
        'set',
        '-P',
        'jwork',
        '-M',
        'M3 Cold Start',
        '--skill',
        'jai-reference::~/.agents/skills/jai-reference/SKILL.md',
        '--rules',
        'Use SQLite single-writer.',
        '--url',
        baseUrl,
        '--token',
        token,
        '--json',
      ]);
      expect(setRes.code).toBe(0);

      // 2. Append a second skill via `sch skill add`
      const addSkillRes = await runCliJson([
        'skill',
        'add',
        '-P',
        'jwork',
        '-M',
        'M3 Cold Start',
        'mikeshinoda-way',
        '--url',
        baseUrl,
        '--token',
        token,
        '--json',
      ]);
      expect(addSkillRes.code).toBe(0);

      // 3. Create a task in that milestone with an extra task-level skill
      const addTaskRes = await runCliJson([
        'add',
        'Implement session restore',
        '-P',
        'jwork',
        '-M',
        'M3 Cold Start',
        '--skill',
        'maintainable-code-size',
        '--skill-rules',
        'Add unit tests for cold restart.',
        '--url',
        baseUrl,
        '--token',
        token,
        '--json',
      ]);
      expect(addTaskRes.code).toBe(0);
      const createdId = (addTaskRes.json as { task: { id: string } }).task.id;

      // 4. `sch next --json` surfaces inherited + task effectiveSkills automatically
      const nextRes = await runCliJson([
        'next',
        '-P',
        'jwork',
        '--url',
        baseUrl,
        '--token',
        token,
        '--json',
      ]);
      expect(nextRes.code).toBe(0);
      const nextPayload = nextRes.json as {
        task: { id: string };
        effectiveSkills: {
          mode: string;
          skills: Array<{ name: string; source: string }>;
          rules: string;
        };
      };
      expect(nextPayload.task.id).toBe(createdId);
      expect(nextPayload.effectiveSkills.mode).toBe('inherit');
      expect(nextPayload.effectiveSkills.skills.map((s) => `${s.name}:${s.source}`)).toEqual([
        'jai-reference:milestone',
        'mikeshinoda-way:milestone',
        'maintainable-code-size:task',
      ]);
      expect(nextPayload.effectiveSkills.rules).toContain('Use SQLite single-writer.');
      expect(nextPayload.effectiveSkills.rules).toContain('Add unit tests for cold restart.');

      // 5. Switch task to override mode and verify `sch show` ignores milestone skills
      const editRes = await runCliJson([
        'edit',
        createdId,
        '--skill-mode',
        'override',
        '--url',
        baseUrl,
        '--token',
        token,
        '--json',
      ]);
      expect(editRes.code).toBe(0);

      const showRes = await runCliJson([
        'show',
        createdId,
        '--url',
        baseUrl,
        '--token',
        token,
        '--json',
      ]);
      expect(showRes.code).toBe(0);
      const showPayload = showRes.json as {
        effectiveSkills: {
          mode: string;
          skills: Array<{ name: string; source: string }>;
          rules: string;
        };
      };
      expect(showPayload.effectiveSkills.mode).toBe('override');
      expect(showPayload.effectiveSkills.skills).toEqual([
        { name: 'maintainable-code-size', source: 'task' },
      ]);
      expect(showPayload.effectiveSkills.rules).toBe('Add unit tests for cold restart.');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
