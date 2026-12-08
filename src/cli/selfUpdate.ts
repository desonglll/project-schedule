import { createHash } from 'node:crypto';
import { chmod, mkdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { APP_VERSION, CLI_NAME } from '../domain/version.ts';
import { ServiceError } from '../server/service.ts';

export const DEFAULT_GITHUB_REPO = 'desonglll/project-schedule';

export interface ReleaseInfo {
  tagName: string;
  version: string;
  htmlUrl: string;
  assets: { name: string; browserDownloadUrl: string }[];
}

export interface SelfUpdateResult {
  currentVersion: string;
  latestVersion: string;
  upToDate: boolean;
  updated: boolean;
  checkedOnly: boolean;
  assetName: string;
  binaryPath: string | null;
  releaseUrl: string;
}

export function normalizeSemver(version: string): string {
  return version.trim().replace(/^v/i, '');
}

/**
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const cleanA = normalizeSemver(a).split('-')[0] ?? '0.0.0';
  const cleanB = normalizeSemver(b).split('-')[0] ?? '0.0.0';
  const partsA = cleanA.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = cleanB.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const maxLen = Math.max(partsA.length, partsB.length, 3);

  for (let i = 0; i < maxLen; i += 1) {
    const numA = partsA[i] ?? 0;
    const numB = partsB[i] ?? 0;
    if (numA < numB) return -1;
    if (numA > numB) return 1;
  }
  return 0;
}

export function resolveReleaseAssetName(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string {
  if (platform === 'darwin' && arch === 'arm64') return `${CLI_NAME}-darwin-arm64`;
  if (platform === 'darwin' && arch === 'x64') return `${CLI_NAME}-darwin-x64`;
  if (platform === 'linux' && arch === 'x64') return `${CLI_NAME}-linux-x64`;
  if (platform === 'linux' && arch === 'arm64') return `${CLI_NAME}-linux-arm64`;
  if (platform === 'win32' && arch === 'x64') return `${CLI_NAME}-windows-x64.exe`;
  throw new ServiceError(
    'UNSUPPORTED_PLATFORM',
    `Self-update is not supported on this platform: ${platform}/${arch}`,
    400,
  );
}

export function isStandaloneBinaryExec(execPath: string = process.execPath): boolean {
  const base = path.basename(execPath).toLowerCase();
  return base !== 'node' && base !== 'node.exe' && base !== 'bun' && base !== 'bun.exe';
}

export function parseChecksumForAsset(checksumsText: string, assetName: string): string | null {
  for (const line of checksumsText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2 && parts[1] === assetName && parts[0]) {
      return parts[0].toLowerCase();
    }
  }
  return null;
}

export function verifyBufferSha256(
  buffer: Uint8Array,
  checksumsText: string,
  assetName: string,
): void {
  const expected = parseChecksumForAsset(checksumsText, assetName);
  if (!expected) {
    return;
  }
  const actual = createHash('sha256').update(buffer).digest('hex').toLowerCase();
  if (actual !== expected) {
    throw new ServiceError(
      'CHECKSUM_MISMATCH',
      `SHA256 checksum mismatch (expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...)`,
      502,
    );
  }
}

export async function fetchGitHubRelease(
  repo: string = process.env.PROJECT_SCHEDULE_REPO?.trim() || DEFAULT_GITHUB_REPO,
  targetVersion?: string,
): Promise<ReleaseInfo> {
  const endpoint = targetVersion
    ? `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(
        targetVersion.startsWith('v') ? targetVersion : `v${targetVersion}`,
      )}`
    : `https://api.github.com/repos/${repo}/releases/latest`;

  const response = await fetch(endpoint, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `${CLI_NAME}/${APP_VERSION}`,
    },
  });

  if (!response.ok) {
    throw new ServiceError(
      'RELEASE_FETCH_FAILED',
      response.status === 404
        ? `Release not found in ${repo}${targetVersion ? ` (${targetVersion})` : ''}`
        : `Failed to fetch GitHub release (HTTP ${response.status})`,
      response.status,
    );
  }

  const raw = (await response.json()) as {
    tag_name?: string;
    html_url?: string;
    assets?: { name?: string; browser_download_url?: string }[];
  };

  const tagName = raw.tag_name?.trim();
  if (!tagName) {
    throw new ServiceError('RELEASE_INVALID', 'GitHub release response is missing tag_name', 502);
  }

  return {
    tagName,
    version: normalizeSemver(tagName),
    htmlUrl: raw.html_url ?? `https://github.com/${repo}/releases/tag/${tagName}`,
    assets: (raw.assets ?? [])
      .filter((a): a is { name: string; browser_download_url: string } =>
        Boolean(a.name && a.browser_download_url),
      )
      .map((a) => ({ name: a.name, browserDownloadUrl: a.browser_download_url })),
  };
}

export async function performSelfUpdate(options: {
  checkOnly?: boolean;
  force?: boolean;
  targetVersion?: string;
  repo?: string;
  installPath?: string;
}): Promise<SelfUpdateResult> {
  const assetName = resolveReleaseAssetName();
  const release = await fetchGitHubRelease(options.repo, options.targetVersion);
  const cmp = compareSemver(APP_VERSION, release.version);
  const upToDate = options.targetVersion
    ? normalizeSemver(APP_VERSION) === release.version
    : cmp >= 0;

  const standalone = isStandaloneBinaryExec();
  const resolvedTargetPath = options.installPath
    ? path.resolve(options.installPath)
    : standalone
      ? await realpath(process.execPath)
      : null;

  if (options.checkOnly || (upToDate && !options.force)) {
    return {
      currentVersion: APP_VERSION,
      latestVersion: release.version,
      upToDate,
      updated: false,
      checkedOnly: Boolean(options.checkOnly),
      assetName,
      binaryPath: resolvedTargetPath,
      releaseUrl: release.htmlUrl,
    };
  }

  if (!resolvedTargetPath) {
    throw new ServiceError(
      'NOT_STANDALONE_BINARY',
      'Running from source or Node; cannot replace binary in-place. Use `npm i -g project-schedule@latest`, `git pull && bun run build:cli`, or pass `--out <path>` to download a standalone binary.',
      400,
    );
  }

  const binaryAsset = release.assets.find((a) => a.name === assetName);
  if (!binaryAsset) {
    throw new ServiceError(
      'ASSET_NOT_FOUND',
      `Asset not found in release ${release.tagName}: ${assetName}`,
      404,
    );
  }

  const binResponse = await fetch(binaryAsset.browserDownloadUrl, {
    headers: { 'User-Agent': `${CLI_NAME}/${APP_VERSION}` },
  });
  if (!binResponse.ok) {
    throw new ServiceError(
      'DOWNLOAD_FAILED',
      `Failed to download ${assetName} (HTTP ${binResponse.status})`,
      binResponse.status,
    );
  }
  const binaryBuffer = new Uint8Array(await binResponse.arrayBuffer());

  const checksumsAsset = release.assets.find((a) => a.name === 'checksums.txt');
  if (checksumsAsset) {
    const checksumRes = await fetch(checksumsAsset.browserDownloadUrl, {
      headers: { 'User-Agent': `${CLI_NAME}/${APP_VERSION}` },
    });
    if (checksumRes.ok) {
      verifyBufferSha256(binaryBuffer, await checksumRes.text(), assetName);
    }
  }

  const targetDir = path.dirname(resolvedTargetPath);
  await mkdir(targetDir, { recursive: true });
  const tempPath = path.join(targetDir, `.${CLI_NAME}.update.${process.pid}.${Date.now()}.tmp`);

  try {
    await writeFile(tempPath, binaryBuffer);
    if (process.platform !== 'win32') {
      await chmod(tempPath, 0o755);
    }
    await rename(tempPath, resolvedTargetPath);
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw new ServiceError(
      'INSTALL_FAILED',
      `Failed to write update file (${resolvedTargetPath}): ${
        error instanceof Error ? error.message : 'permission denied or disk error'
      }`,
      500,
    );
  }

  return {
    currentVersion: APP_VERSION,
    latestVersion: release.version,
    upToDate: false,
    updated: true,
    checkedOnly: false,
    assetName,
    binaryPath: resolvedTargetPath,
    releaseUrl: release.htmlUrl,
  };
}
