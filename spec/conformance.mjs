#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cliArgs = process.argv.slice(2);
if (cliArgs.length === 0) {
  console.error('Usage: node spec/conformance.mjs <cli-binary-or-command> [extra-args...]');
  process.exit(1);
}

const [cmd, ...baseArgs] = cliArgs;
const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'sch-conformance-'));
const dataFile = path.join(tmpDir, 'schedule.json');

function run(args, expectOk = true, extraEnv = {}) {
  const result = spawnSync(cmd, [...baseArgs, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
  if (expectOk && result.status !== 0) {
    throw new Error(
      `Command failed (${result.status}): ${cmd} ${[...baseArgs, ...args].join(' ')}\nstdout: ${result.stdout}\nstderr: ${result.stderr}`,
    );
  }
  return result;
}

function runJson(args) {
  const res = run([...args, '--data', dataFile, '--json']);
  try {
    return JSON.parse(res.stdout);
  } catch (error) {
    throw new Error(`Invalid JSON output for "${args.join(' ')}":\n${res.stdout}\n${error}`);
  }
}

try {
  // 1. Version
  const verRes = run(['--version', '--json']);
  const ver = JSON.parse(verRes.stdout);
  assert.equal(ver.name, 'sch');
  assert.equal(ver.package, 'project-schedule');
  assert.ok(ver.version);

  // 1b. Path inspection before creation (must be read-only & report exists=false)
  const pathBefore = runJson(['path']);
  assert.equal(pathBefore.dataFile, dataFile);
  assert.equal(pathBefore.source, 'flag');
  assert.equal(pathBefore.exists, false);
  assert.equal(pathBefore.taskCount, 0);

  // 2. Add tasks (default deadline = today, date-only, timed, jumped)
  const tDefault = runJson(['add', 'Quick task without deadline']);
  assert.match(tDefault.task.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(tDefault.task.queueOrder, null);

  const tLate = runJson(['add', '远期规划任务', '--deadline', '2026-12-28']);
  assert.equal(tLate.task.deadline, '2026-12-28');
  assert.equal(tLate.task.queueOrder, null);

  const tEarly = runJson(['add', '紧急接口联调', '--deadline', '+2h']);
  assert.match(tEarly.task.deadline, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
  assert.equal(tEarly.task.queueOrder, null);

  const tJumped = runJson([
    'add',
    '最高优插队任务',
    '--deadline',
    '+3d',
    '--status',
    'in_progress',
    '--jump',
  ]);
  assert.match(tJumped.task.deadline, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(tJumped.task.status, 'in_progress');
  assert.equal(tJumped.task.queueOrder, 0);

  // 3. List ordering: jumped first, then deadline ascending
  const listed = runJson(['list', '--filter', 'active']);
  const idxJumped = listed.tasks.findIndex((t) => t.id === tJumped.task.id);
  const idxEarly = listed.tasks.findIndex((t) => t.id === tEarly.task.id);
  const idxLate = listed.tasks.findIndex((t) => t.id === tLate.task.id);
  assert.equal(idxJumped, 0, 'Jumped task must be at index 0');
  assert.ok(idxEarly < idxLate, 'Earlier deadline must sort before later deadline');

  // 4. Short prefix get & edit
  const prefix = tLate.task.id.slice(0, 8);
  const fetched = runJson(['get', prefix]);
  assert.equal(fetched.task.id, tLate.task.id);

  const edited = runJson([
    'edit',
    prefix,
    '--title',
    '远期规划任务（已修改）',
    '--deadline',
    '+4h',
  ]);
  assert.equal(edited.task.title, '远期规划任务（已修改）');
  assert.match(edited.task.deadline, /T\d{2}:\d{2}:\d{2}/);

  // 5. Jump, move, release
  const jumpedLate = runJson(['jump', prefix]);
  assert.equal(jumpedLate.task.queueOrder, 0);

  const movedDown = runJson(['move', prefix, 'down']);
  assert.equal(movedDown.task.queueOrder, 1);

  const released = runJson(['release', prefix]);
  assert.equal(released.task.queueOrder, null);

  // 6. Status, done, reopen (remembers previousActiveStatus = in_progress)
  const doneJumped = runJson(['done', tJumped.task.id]);
  assert.equal(doneJumped.task.status, 'done');
  assert.equal(doneJumped.task.queueOrder, null);
  assert.equal(doneJumped.task.previousActiveStatus, 'in_progress');

  const reopened = runJson(['reopen', tJumped.task.id]);
  assert.equal(reopened.task.status, 'in_progress');
  assert.equal(reopened.task.completedAt, null);

  // 7. Stats
  const statsRes = runJson(['stats']);
  assert.equal(typeof statsRes.stats.total, 'number');
  assert.equal(typeof statsRes.stats.inProgress, 'number');
  assert.equal(statsRes.stats.total, statsRes.stats.active + statsRes.stats.done);

  // 8. Delete & clear-completed
  const deleted = runJson(['delete', prefix]);
  assert.equal(deleted.deleted.id, tLate.task.id);

  const cleared = runJson(['clear-completed']);
  assert.ok(cleared.removedCount >= 1);

  // 9. Verify persisted JSON file matches shared schema basics
  const rawDisk = JSON.parse(readFileSync(dataFile, 'utf8'));
  assert.equal(rawDisk.version, 1);
  assert.ok(Array.isArray(rawDisk.tasks));

  // 10. Non-existent ID returns non-zero exit code & JSON error
  const errRes = run(['get', 'does-not-exist-xyz', '--data', dataFile, '--json'], false);
  assert.notEqual(errRes.status, 0);
  const errJson = JSON.parse(errRes.stderr);
  assert.equal(errJson.error.code, 'TASK_NOT_FOUND');

  // 11. Path inspection after persistence (reports exists=true & taskCount)
  const pathAfter = runJson(['path']);
  assert.equal(pathAfter.dataFile, dataFile);
  assert.equal(pathAfter.exists, true);
  assert.equal(pathAfter.taskCount, rawDisk.tasks.length);

  // 12. User-configurable storage path via `sch path set` / `sch path reset` (isolated HOME/config)
  const isolatedHome = path.join(tmpDir, 'home');
  const isolatedConfig = path.join(tmpDir, 'config.json');
  const customFile = path.join(tmpDir, 'custom', 'my-schedule.json');
  const isolatedEnv = {
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    SCHEDULE_CONFIG_FILE: isolatedConfig,
    SCHEDULE_DATA_FILE: '',
  };
  const setRes = JSON.parse(
    run(['path', 'set', customFile, '--data', dataFile, '--json'], true, isolatedEnv).stdout,
  );
  assert.equal(setRes.dataFile, customFile);
  assert.equal(setRes.source, 'config');
  assert.equal(setRes.migrated, true);
  assert.equal(setRes.taskCount, rawDisk.tasks.length);

  const inspectConfigured = JSON.parse(run(['path', '--json'], true, isolatedEnv).stdout);
  assert.equal(inspectConfigured.dataFile, customFile);
  assert.equal(inspectConfigured.source, 'config');

  const resetRes = JSON.parse(run(['path', 'reset', '--json'], true, isolatedEnv).stdout);
  assert.equal(resetRes.source, 'default');
  assert.equal(resetRes.dataFile, path.join(isolatedHome, '.project-schedule', 'schedule.json'));

  console.log(`PASS: CLI conformance suite passed for "${cliArgs.join(' ')}" (12/12 checks)`);
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
