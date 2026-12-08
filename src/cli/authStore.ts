import { existsSync, readFileSync } from 'node:fs';
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expandUserPath, getDefaultDataDir } from '../server/fileStore.ts';
import { ServiceError } from '../server/service.ts';

export const AUTH_FILE_VERSION = 1;
export const STANDARD_AUTH_FILE_NAME = 'auth.json';

export interface AuthProfile {
  token: string;
  username: string;
  userId: string;
  updatedAt: string;
}

export interface AuthConfigFile {
  version: number;
  defaultUrl?: string;
  profiles: Record<string, AuthProfile>;
}

export function getAuthFilePath(): string {
  const fromEnv = process.env.SCHEDULE_AUTH_FILE?.trim();
  if (fromEnv) {
    return expandUserPath(fromEnv);
  }
  return path.join(getDefaultDataDir(), STANDARD_AUTH_FILE_NAME);
}

export function normalizeRemoteUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ServiceError('VALIDATION_ERROR', 'Remote URL cannot be empty', 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ServiceError(
      'VALIDATION_ERROR',
      `Invalid remote URL: ${trimmed} (expected http:// or https:// URL)`,
      400,
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ServiceError(
      'VALIDATION_ERROR',
      `Unsupported URL scheme: ${parsed.protocol} (expected http: or https:)`,
      400,
    );
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;
}

export function readAuthConfigSync(): AuthConfigFile {
  const authFile = getAuthFilePath();
  if (!existsSync(authFile)) {
    return { version: AUTH_FILE_VERSION, profiles: {} };
  }
  try {
    const raw = readFileSync(authFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AuthConfigFile>;
    const profiles: Record<string, AuthProfile> = {};
    if (parsed.profiles && typeof parsed.profiles === 'object') {
      for (const [key, val] of Object.entries(parsed.profiles)) {
        if (
          val &&
          typeof val === 'object' &&
          typeof val.token === 'string' &&
          typeof val.username === 'string'
        ) {
          profiles[key] = {
            token: val.token,
            username: val.username,
            userId: typeof val.userId === 'string' ? val.userId : '',
            updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : '',
          };
        }
      }
    }
    return {
      version: AUTH_FILE_VERSION,
      ...(typeof parsed.defaultUrl === 'string' && parsed.defaultUrl.trim()
        ? { defaultUrl: parsed.defaultUrl.trim() }
        : {}),
      profiles,
    };
  } catch {
    return { version: AUTH_FILE_VERSION, profiles: {} };
  }
}

export async function writeAuthConfig(config: AuthConfigFile): Promise<string> {
  const authFile = getAuthFilePath();
  await mkdir(path.dirname(authFile), { recursive: true });
  const tempPath = `${authFile}.${process.pid}.${Date.now()}.tmp`;
  const payload = `${JSON.stringify({ ...config, version: AUTH_FILE_VERSION }, null, 2)}\n`;
  await writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    await chmod(tempPath, 0o600);
  } catch {
    // Ignore chmod failures on non-POSIX filesystems
  }
  await rename(tempPath, authFile);
  return authFile;
}

export async function saveAuthProfile(
  rawUrl: string,
  profile: AuthProfile,
  options: { setDefault?: boolean } = {},
): Promise<{ url: string; authFile: string; defaultUrl?: string }> {
  const url = normalizeRemoteUrl(rawUrl);
  const config = readAuthConfigSync();
  config.profiles[url] = profile;
  if (options.setDefault) {
    config.defaultUrl = url;
  }
  const authFile = await writeAuthConfig(config);
  return { url, authFile, defaultUrl: config.defaultUrl };
}

export async function removeAuthProfile(rawUrl: string): Promise<{
  url: string;
  removed: boolean;
  authFile: string;
}> {
  const url = normalizeRemoteUrl(rawUrl);
  const config = readAuthConfigSync();
  const existed = Boolean(config.profiles[url]);
  delete config.profiles[url];
  if (config.defaultUrl === url) {
    delete config.defaultUrl;
  }
  const authFile = await writeAuthConfig(config);
  return { url, removed: existed, authFile };
}

export async function setDefaultRemoteUrl(rawUrl: string | null): Promise<{
  defaultUrl: string | null;
  authFile: string;
}> {
  const config = readAuthConfigSync();
  if (!rawUrl?.trim()) {
    delete config.defaultUrl;
  } else {
    config.defaultUrl = normalizeRemoteUrl(rawUrl);
  }
  const authFile = await writeAuthConfig(config);
  return { defaultUrl: config.defaultUrl ?? null, authFile };
}

export interface ResolvedRemoteConnection {
  apiUrl?: string;
  token?: string;
  source?: 'flag' | 'env' | 'default';
}

export function resolveRemoteConnection(params: {
  urlFlag?: string;
  apiFlag?: string;
  tokenFlag?: string;
  dataFlag?: string;
}): ResolvedRemoteConnection {
  // Explicit --data always selects local file mode
  if (params.dataFlag?.trim()) {
    return {};
  }

  const config = readAuthConfigSync();
  const rawFromFlag = params.urlFlag?.trim() || params.apiFlag?.trim();
  const rawFromEnv = process.env.SCHEDULE_URL?.trim() || process.env.SCHEDULE_API_URL?.trim();

  let rawUrl: string | undefined;
  let source: 'flag' | 'env' | 'default' | undefined;
  if (rawFromFlag) {
    rawUrl = rawFromFlag;
    source = 'flag';
  } else if (rawFromEnv) {
    rawUrl = rawFromEnv;
    source = 'env';
  } else if (config.defaultUrl) {
    rawUrl = config.defaultUrl;
    source = 'default';
  }

  if (!rawUrl) {
    return {};
  }

  const apiUrl = normalizeRemoteUrl(rawUrl);
  const token =
    params.tokenFlag?.trim() ||
    process.env.SCHEDULE_TOKEN?.trim() ||
    config.profiles[apiUrl]?.token ||
    undefined;

  return { apiUrl, token, source };
}
