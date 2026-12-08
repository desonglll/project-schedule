import { createInterface } from 'node:readline/promises';
import { ServiceError } from '../server/service.ts';
import {
  getAuthFilePath,
  normalizeRemoteUrl,
  readAuthConfigSync,
  removeAuthProfile,
  saveAuthProfile,
  setDefaultRemoteUrl,
} from './authStore.ts';

export async function callRemoteApi<T>(
  apiUrl: string,
  endpoint: string,
  init?: RequestInit,
  token?: string,
): Promise<T> {
  const base = apiUrl.replace(/\/+$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Schedule-Source': 'cli',
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(`${base}${endpoint}`, {
    ...init,
    headers,
  });
  const text = await response.text();
  let payload: ({ error?: { code?: string; message?: string; details?: unknown } } & T) | null =
    null;
  try {
    payload = JSON.parse(text) as {
      error?: { code?: string; message?: string; details?: unknown };
    } & T;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new ServiceError(
      payload?.error?.code ?? (response.status === 401 ? 'UNAUTHORIZED' : 'API_ERROR'),
      payload?.error?.message ?? `HTTP ${response.status}`,
      response.status,
      payload?.error?.details,
    );
  }
  return (payload ?? ({} as T)) as T;
}

async function promptLine(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return '';
  }
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(question);
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function promptHiddenPassword(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return '';
  }
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stderr = process.stderr;
    stderr.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stderr.write('\n');
          cleanup();
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stderr.write('\n');
          cleanup();
          resolve('');
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
        } else {
          value += ch;
        }
      }
    };
    const cleanup = () => {
      stdin.off('data', onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    };
    stdin.on('data', onData);
  });
}

export async function handleAuthCliCommand(params: {
  command: string;
  positionals: string[];
  values: Record<string, string | boolean | undefined>;
  apiUrl?: string;
  token?: string;
  emit: (data: unknown, text: string) => void;
}): Promise<boolean> {
  const { command, positionals, values, apiUrl, token, emit } = params;

  if (command === 'login' || command === 'register') {
    const rawTargetUrl =
      (typeof values.url === 'string' && values.url.trim()) ||
      (typeof values.api === 'string' && values.api.trim()) ||
      (positionals[1]?.startsWith('http://') || positionals[1]?.startsWith('https://')
        ? positionals[1]
        : '') ||
      apiUrl;

    if (!rawTargetUrl) {
      throw new ServiceError(
        'MISSING_ARGUMENT',
        `Usage: sch ${command} --url <https://your-server> [--username <user>] [--password <pass>] [--default]`,
        400,
      );
    }

    const targetUrl = normalizeRemoteUrl(rawTargetUrl);
    let username = typeof values.username === 'string' ? values.username.trim() : '';
    let password = typeof values.password === 'string' ? values.password : '';

    if (!username) {
      username = await promptLine('Username or email: ');
    }
    if (!password) {
      password = await promptHiddenPassword('Password: ');
    }
    if (!username || !password) {
      throw new ServiceError(
        'MISSING_ARGUMENT',
        'Both --username and --password are required (or run interactively in a TTY)',
        400,
      );
    }

    const endpoint = command === 'register' ? '/api/v1/auth/register' : '/api/v1/auth/login';
    const session = await callRemoteApi<{
      user: { id: string; username: string; createdAt: string };
      token: string;
      expiresAt: string;
    }>(targetUrl, endpoint, {
      method: 'POST',
      body: JSON.stringify({ username, password, label: 'sch-cli' }),
    });

    const setDefault = Boolean(values.default);
    const saved = await saveAuthProfile(
      targetUrl,
      {
        token: session.token,
        username: session.user.username,
        userId: session.user.id,
        updatedAt: new Date().toISOString(),
      },
      { setDefault },
    );

    emit(
      {
        ok: true,
        url: saved.url,
        user: session.user,
        expiresAt: session.expiresAt,
        defaultUrl: saved.defaultUrl ?? null,
        authFile: saved.authFile,
      },
      [
        `${command === 'register' ? 'Registered and logged in' : 'Logged in'} as ${session.user.username}`,
        `Backend:   ${saved.url}`,
        ...(setDefault
          ? [`Default:   yes (use \`sch remote clear\` to return to local mode)`]
          : []),
        `Auth file: ${saved.authFile}`,
      ].join('\n'),
    );
    return true;
  }

  if (command === 'logout') {
    const rawTargetUrl =
      (typeof values.url === 'string' && values.url.trim()) ||
      (typeof values.api === 'string' && values.api.trim()) ||
      positionals[1] ||
      apiUrl;

    if (!rawTargetUrl) {
      throw new ServiceError(
        'MISSING_ARGUMENT',
        'Usage: sch logout --url <https://your-server> (or set a default remote first)',
        400,
      );
    }

    const targetUrl = normalizeRemoteUrl(rawTargetUrl);
    const config = readAuthConfigSync();
    const activeToken = token || config.profiles[targetUrl]?.token;
    if (activeToken) {
      try {
        await callRemoteApi(targetUrl, '/api/v1/auth/logout', { method: 'POST' }, activeToken);
      } catch {
        // Always remove local token even if remote server is unreachable
      }
    }
    const res = await removeAuthProfile(targetUrl);
    emit(
      { ok: true, url: res.url, removed: res.removed, authFile: res.authFile },
      res.removed ? `Logged out from ${res.url}` : `No saved session found for ${res.url}`,
    );
    return true;
  }

  if (command === 'whoami') {
    if (!apiUrl) {
      emit(
        { mode: 'local', url: null, authenticated: false, user: null },
        'Mode: local file (no remote backend configured; pass --url <url> or run `sch remote use <url>`)',
      );
      return true;
    }
    const status = await callRemoteApi<{
      authRequired: boolean;
      authenticated: boolean;
      storageEngine?: string;
      user: { id: string; username: string; createdAt: string } | null;
    }>(apiUrl, '/api/v1/auth/status', undefined, token);

    emit(
      { mode: 'remote', url: apiUrl, ...status },
      [
        `Backend:   ${apiUrl}`,
        `Auth:      ${status.authRequired ? (status.authenticated ? 'authenticated' : 'not logged in') : 'not required'}`,
        `User:      ${status.user ? status.user.username : '(none)'}`,
      ].join('\n'),
    );
    return true;
  }

  if (command === 'log' || command === 'history') {
    if (!apiUrl) {
      throw new ServiceError(
        'MISSING_ARGUMENT',
        'Change history log requires a remote SQLite backend (--url <url> or `sch remote use <url>`)',
        400,
      );
    }
    const rawLimit = typeof values.limit === 'string' ? Number(values.limit) : 20;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : 20;
    const res = await callRemoteApi<{
      supported: boolean;
      revisions: Array<{
        seq: number;
        createdAt: string;
        source: string;
        message: string;
        summary: { added: number; modified: number; removed: number };
        taskCount: number;
      }>;
    }>(apiUrl, `/api/v1/history?limit=${limit}`, undefined, token);

    const lines =
      res.revisions.length === 0
        ? 'No change history yet.'
        : res.revisions
            .map((r) => {
              const delta = [
                r.summary.added > 0 ? `+${r.summary.added}` : '',
                r.summary.modified > 0 ? `~${r.summary.modified}` : '',
                r.summary.removed > 0 ? `-${r.summary.removed}` : '',
              ]
                .filter(Boolean)
                .join(' ');
              const ts = r.createdAt.slice(0, 19).replace('T', ' ');
              return `#${String(r.seq).padEnd(3)} | ${ts}Z | ${r.source.padEnd(8)} | ${delta.padEnd(10)} | ${r.message}`;
            })
            .join('\n');

    emit(res, lines);
    return true;
  }

  if (command === 'remote') {
    const sub = positionals[1]?.toLowerCase() ?? 'list';
    if (sub === 'use' || sub === 'set') {
      const target = positionals[2] ?? (typeof values.url === 'string' ? values.url : undefined);
      if (!target?.trim()) {
        throw new ServiceError('MISSING_ARGUMENT', 'Usage: sch remote use <url>', 400);
      }
      const res = await setDefaultRemoteUrl(target);
      emit(
        { defaultUrl: res.defaultUrl, authFile: res.authFile },
        `Default backend set to: ${res.defaultUrl}`,
      );
      return true;
    }

    if (sub === 'clear' || sub === 'reset' || sub === 'local') {
      const res = await setDefaultRemoteUrl(null);
      emit(
        { defaultUrl: null, authFile: res.authFile },
        'Default backend cleared (reverted to local schedule file mode)',
      );
      return true;
    }

    const config = readAuthConfigSync();
    const entries = Object.entries(config.profiles).map(([url, profile]) => ({
      url,
      username: profile.username,
      isDefault: config.defaultUrl === url,
      updatedAt: profile.updatedAt,
    }));

    const lines = [
      `Default:   ${config.defaultUrl ?? '(local file mode)'}`,
      `Auth file: ${getAuthFilePath()}`,
      ...(entries.length > 0
        ? [
            'Saved logins:',
            ...entries.map(
              (entry) => `  ${entry.isDefault ? '*' : ' '} ${entry.url} (${entry.username})`,
            ),
          ]
        : ['Saved logins: (none)']),
    ];

    emit(
      { defaultUrl: config.defaultUrl ?? null, authFile: getAuthFilePath(), profiles: entries },
      lines.join('\n'),
    );
    return true;
  }

  return false;
}
