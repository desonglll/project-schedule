import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  isStandaloneBinaryExec,
  parseChecksumForAsset,
  resolveReleaseAssetName,
  verifyBufferSha256,
} from '../selfUpdate.ts';

describe('CLI self-update helpers', () => {
  it('compares semantic versions accurately', () => {
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('v1.0.0', '1.0.1')).toBe(-1);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('1.0.0', '2.0.0')).toBe(-1);
  });

  it('maps supported OS and arch combinations to release asset names', () => {
    expect(resolveReleaseAssetName('darwin', 'arm64')).toBe('sch-darwin-arm64');
    expect(resolveReleaseAssetName('darwin', 'x64')).toBe('sch-darwin-x64');
    expect(resolveReleaseAssetName('linux', 'x64')).toBe('sch-linux-x64');
    expect(resolveReleaseAssetName('linux', 'arm64')).toBe('sch-linux-arm64');
    expect(resolveReleaseAssetName('win32', 'x64')).toBe('sch-windows-x64.exe');
    expect(() => resolveReleaseAssetName('freebsd', 'x64')).toThrow();
  });

  it('detects standalone binary vs Node/Bun runtime execution', () => {
    expect(isStandaloneBinaryExec('/Users/demo/.local/bin/sch')).toBe(true);
    expect(isStandaloneBinaryExec('/usr/local/bin/node')).toBe(false);
    expect(isStandaloneBinaryExec('/Users/demo/.bun/bin/bun')).toBe(false);
  });

  it('verifies SHA256 checksums and rejects tampered payloads', () => {
    const payload = Buffer.from('sch-binary-payload');
    const digest = createHash('sha256').update(payload).digest('hex');
    const checksums = `${digest}  sch-darwin-arm64\n00000000  other-file\n`;

    expect(parseChecksumForAsset(checksums, 'sch-darwin-arm64')).toBe(digest);
    expect(() => verifyBufferSha256(payload, checksums, 'sch-darwin-arm64')).not.toThrow();
    expect(() =>
      verifyBufferSha256(Buffer.from('corrupted'), checksums, 'sch-darwin-arm64'),
    ).toThrow(/SHA256/);
  });
});
