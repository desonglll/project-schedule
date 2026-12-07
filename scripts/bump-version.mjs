#!/usr/bin/env node
/**
 * Syncs version across package.json, src/domain/version.ts, and cli/jai/src/model.jai.
 * Usage: node scripts/bump-version.mjs <X.Y.Z>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rawVersion = process.argv[2]?.trim().replace(/^v/i, '');
if (!rawVersion || !/^\d+\.\d+\.\d+$/.test(rawVersion)) {
  console.error('Usage: node scripts/bump-version.mjs <X.Y.Z>');
  process.exit(1);
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 1. package.json
const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
pkg.version = rawVersion;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// 2. src/domain/version.ts
const versionTsPath = path.join(rootDir, 'src/domain/version.ts');
const versionTs = readFileSync(versionTsPath, 'utf8').replace(
  /export const APP_VERSION = '[^']+';/,
  `export const APP_VERSION = '${rawVersion}';`,
);
writeFileSync(versionTsPath, versionTs, 'utf8');

// 3. cli/jai/src/model.jai
const modelJaiPath = path.join(rootDir, 'cli/jai/src/model.jai');
const modelJai = readFileSync(modelJaiPath, 'utf8').replace(
  /APP_VERSION :: "[^"]+";/,
  `APP_VERSION :: "${rawVersion}";`,
);
writeFileSync(modelJaiPath, modelJai, 'utf8');

console.log(`Synced version to ${rawVersion}`);
