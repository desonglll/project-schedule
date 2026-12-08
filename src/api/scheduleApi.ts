import type { ScheduleTask, TaskAttachment } from '@/domain/task';
import type { TaskRevision } from '@/domain/taskHistory';

const REQUEST_TIMEOUT_MS = 2500;
const AUTH_TIMEOUT_MS = 8000;
const UPLOAD_TIMEOUT_MS = 12000;

const BACKEND_URL_STORAGE_KEY = 'project-schedule:backend-url:v1';
const AUTH_TOKENS_STORAGE_KEY = 'project-schedule:auth-tokens:v1';

export interface AuthUserInfo {
  id: string;
  username: string;
  createdAt: string;
}

export interface AuthStatusSnapshot {
  reachable: boolean;
  authRequired: boolean;
  authenticated: boolean;
  storageEngine: 'file' | 'sqlite' | null;
  user: AuthUserInfo | null;
}

export function normalizeBackendUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Backend URL must start with http:// or https://');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath === '/' ? '' : cleanPath}`;
}

export function getConfiguredBackendUrl(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    const queryUrl = new URLSearchParams(window.location.search).get('url')?.trim();
    if (queryUrl) {
      const normalized = normalizeBackendUrlInput(queryUrl);
      window.localStorage.setItem(BACKEND_URL_STORAGE_KEY, normalized);
      return normalized;
    }
    return window.localStorage.getItem(BACKEND_URL_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setConfiguredBackendUrl(rawUrl: string): string {
  const normalized = normalizeBackendUrlInput(rawUrl);
  if (typeof window !== 'undefined') {
    try {
      if (normalized) {
        window.localStorage.setItem(BACKEND_URL_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

function getTokenOriginKey(baseUrl: string): string {
  if (baseUrl) {
    return baseUrl;
  }
  return typeof window !== 'undefined' ? window.location.origin : 'same-origin';
}

function readTokenMap(): Record<string, string> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(AUTH_TOKENS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // Ignore malformed token map
  }
  return {};
}

export function getStoredAuthToken(overrideBaseUrl?: string): string | null {
  const key = getTokenOriginKey(overrideBaseUrl ?? getConfiguredBackendUrl());
  const map = readTokenMap();
  return map[key]?.trim() || null;
}

export function setStoredAuthToken(token: string | null, overrideBaseUrl?: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  const key = getTokenOriginKey(overrideBaseUrl ?? getConfiguredBackendUrl());
  const map = readTokenMap();
  if (token?.trim()) {
    map[key] = token.trim();
  } else {
    delete map[key];
  }
  try {
    window.localStorage.setItem(AUTH_TOKENS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function resolveApiEndpoint(endpoint: string, overrideBaseUrl?: string): string {
  const base = overrideBaseUrl ?? getConfiguredBackendUrl();
  return base ? `${base}${endpoint}` : endpoint;
}

async function fetchWithTimeout(
  endpoint: string,
  init?: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  overrideBaseUrl?: string,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const base = overrideBaseUrl ?? getConfiguredBackendUrl();
  const token = getStoredAuthToken(base);
  const headers = new Headers(init?.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  try {
    return await fetch(resolveApiEndpoint(endpoint, base), {
      ...init,
      headers,
      credentials: base ? 'include' : 'same-origin',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchAuthStatus(overrideBaseUrl?: string): Promise<AuthStatusSnapshot> {
  try {
    const response = await fetchWithTimeout(
      '/api/v1/auth/status',
      undefined,
      REQUEST_TIMEOUT_MS,
      overrideBaseUrl,
    );
    if (!response.ok) {
      // Backends older than auth support still expose /health -> treat as no-auth reachable
      const health = await fetchWithTimeout(
        '/health',
        undefined,
        REQUEST_TIMEOUT_MS,
        overrideBaseUrl,
      );
      if (health.ok) {
        return {
          reachable: true,
          authRequired: false,
          authenticated: true,
          storageEngine: 'file',
          user: null,
        };
      }
      return {
        reachable: false,
        authRequired: false,
        authenticated: false,
        storageEngine: null,
        user: null,
      };
    }
    const payload = (await response.json()) as {
      authRequired?: boolean;
      authenticated?: boolean;
      storageEngine?: 'file' | 'sqlite';
      user?: AuthUserInfo | null;
    };
    return {
      reachable: true,
      authRequired: Boolean(payload.authRequired),
      authenticated: Boolean(payload.authenticated),
      storageEngine: payload.storageEngine ?? 'file',
      user: payload.user ?? null,
    };
  } catch {
    return {
      reachable: false,
      authRequired: false,
      authenticated: false,
      storageEngine: null,
      user: null,
    };
  }
}

export async function authenticateWithApi(
  mode: 'login' | 'register',
  input: { username: string; password: string; baseUrl?: string },
): Promise<{ user: AuthUserInfo; token: string; expiresAt: string }> {
  const endpoint = mode === 'register' ? '/api/v1/auth/register' : '/api/v1/auth/login';
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: input.username.trim(),
        password: input.password,
        label: 'web-ui',
      }),
    },
    AUTH_TIMEOUT_MS,
    input.baseUrl,
  );
  const payload = (await response.json().catch(() => ({}))) as {
    user?: AuthUserInfo;
    token?: string;
    expiresAt?: string;
    error?: { message?: string };
  };
  if (!response.ok || !payload.user || !payload.token) {
    throw new Error(payload.error?.message ?? `HTTP ${response.status}`);
  }
  setStoredAuthToken(payload.token, input.baseUrl);
  return {
    user: payload.user,
    token: payload.token,
    expiresAt: payload.expiresAt ?? '',
  };
}

export async function logoutFromApi(overrideBaseUrl?: string): Promise<void> {
  try {
    await fetchWithTimeout(
      '/api/v1/auth/logout',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      REQUEST_TIMEOUT_MS,
      overrideBaseUrl,
    );
  } catch {
    // Always clear local token even if server is unreachable
  } finally {
    setStoredAuthToken(null, overrideBaseUrl);
  }
}

export interface RemoteScheduleSnapshot {
  tasks: ScheduleTask[];
  dataFile: string | null;
}

export async function fetchRemoteSchedule(): Promise<RemoteScheduleSnapshot | null> {
  try {
    const response = await fetchWithTimeout('/api/v1/tasks');
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      tasks?: ScheduleTask[];
      dataFile?: string;
    };
    if (!Array.isArray(payload.tasks)) {
      return null;
    }
    return {
      tasks: payload.tasks,
      dataFile: typeof payload.dataFile === 'string' ? payload.dataFile : null,
    };
  } catch {
    return null;
  }
}

export async function fetchRemoteTasks(): Promise<ScheduleTask[] | null> {
  const snapshot = await fetchRemoteSchedule();
  return snapshot ? snapshot.tasks : null;
}

export interface RemoteStorageUpdateResult {
  dataFile: string;
  defaultDataFile: string;
  configFile: string;
  source: 'flag' | 'env' | 'config' | 'default';
  migrated: boolean;
  tasks: ScheduleTask[];
}

export async function fetchRemoteStorageInfo(): Promise<{
  dataFile: string;
  defaultDataFile: string;
  source: 'flag' | 'env' | 'config' | 'default';
} | null> {
  try {
    const response = await fetchWithTimeout('/api/v1/storage');
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      dataFile?: string;
      defaultDataFile?: string;
      source?: 'flag' | 'env' | 'config' | 'default';
    };
    if (!payload.dataFile) {
      return null;
    }
    return {
      dataFile: payload.dataFile,
      defaultDataFile: payload.defaultDataFile ?? payload.dataFile,
      source: payload.source ?? 'default',
    };
  } catch {
    return null;
  }
}

export async function updateRemoteStorageLocation(
  dataFile: string | null,
  migrate: boolean = true,
): Promise<RemoteStorageUpdateResult> {
  const response = await fetchWithTimeout('/api/v1/storage', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataFile, migrate }),
  });
  const payload = (await response.json()) as RemoteStorageUpdateResult & {
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(payload.error?.message ?? `HTTP ${response.status}`);
  }
  return payload;
}

export async function uploadAttachmentToApi(input: {
  name: string;
  mimeType: string;
  dataBase64: string;
}): Promise<TaskAttachment | null> {
  try {
    const response = await fetchWithTimeout(
      '/api/v1/attachments',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
      UPLOAD_TIMEOUT_MS,
    );
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as { attachment?: TaskAttachment };
    const attachment = payload.attachment ?? null;
    if (attachment && getConfiguredBackendUrl() && attachment.url.startsWith('/')) {
      return { ...attachment, url: `${getConfiguredBackendUrl()}${attachment.url}` };
    }
    return attachment;
  } catch {
    return null;
  }
}

export async function syncRemoteTasks(tasks: readonly ScheduleTask[]): Promise<boolean> {
  try {
    const response = await fetchWithTimeout('/api/v1/tasks/sync', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Schedule-Source': 'web',
      },
      body: JSON.stringify({ tasks }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function fetchRemoteHistory(
  limit: number = 40,
): Promise<{ supported: boolean; revisions: TaskRevision[] } | null> {
  try {
    const response = await fetchWithTimeout(`/api/v1/history?limit=${limit}`);
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as {
      supported?: boolean;
      revisions?: TaskRevision[];
    };
    return {
      supported: Boolean(payload.supported),
      revisions: Array.isArray(payload.revisions) ? payload.revisions : [],
    };
  } catch {
    return null;
  }
}

export async function restoreRemoteRevision(
  seq: number,
): Promise<{ tasks: ScheduleTask[]; revision: TaskRevision | null }> {
  const response = await fetchWithTimeout(`/api/v1/history/${seq}/restore`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Schedule-Source': 'web',
    },
    body: '{}',
  });
  const payload = (await response.json().catch(() => ({}))) as {
    tasks?: ScheduleTask[];
    revision?: TaskRevision | null;
    error?: { message?: string };
  };
  if (!response.ok || !Array.isArray(payload.tasks)) {
    throw new Error(payload.error?.message ?? `HTTP ${response.status}`);
  }
  return {
    tasks: payload.tasks,
    revision: payload.revision ?? null,
  };
}
