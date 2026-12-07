#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(currentDir, '..');
const bundledEntry = path.resolve(rootDir, 'dist-cli', 'project-schedule.mjs');
const sourceEntry = path.resolve(rootDir, 'src', 'cli', 'main.ts');
const entry = existsSync(bundledEntry) ? bundledEntry : sourceEntry;

const result = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], {
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
