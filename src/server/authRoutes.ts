import type { IncomingMessage, ServerResponse } from 'node:http';
import { ServiceError } from './service.ts';
import type { AuthUser, SqliteScheduleStore } from './sqliteStore.ts';

const SESSION_COOKIE_NAME = 'sch_session';
const SESSION_COOKIE_MAX_AGE = 90 * 24 * 60 * 60;

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) {
    return out;
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) {
      continue;
    }
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function extractRequestToken(req: IncomingMessage): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const fromCookie = cookies[SESSION_COOKIE_NAME]?.trim();
  return fromCookie || null;
}

export function buildSessionCookie(token: string | null, req: IncomingMessage): string {
  const forwardedProto = req.headers['x-forwarded-proto'];
  const isHttps =
    (typeof forwardedProto === 'string' && forwardedProto.toLowerCase().includes('https')) ||
    Boolean((req.socket as { encrypted?: boolean }).encrypted);
  const secureFlag = isHttps ? '; Secure' : '';
  if (!token) {
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`;
  }
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_COOKIE_MAX_AGE}${secureFlag}`;
}

function parseCredentialsBody(input: unknown): {
  username: string;
  password: string;
  label?: string;
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ServiceError('VALIDATION_ERROR', 'Request body must be a JSON object', 400);
  }
  const obj = input as Record<string, unknown>;
  const username =
    typeof obj.username === 'string'
      ? obj.username.trim()
      : typeof obj.email === 'string'
        ? obj.email.trim()
        : '';
  const password = typeof obj.password === 'string' ? obj.password : '';
  const label = typeof obj.label === 'string' ? obj.label.trim() : undefined;

  if (!username) {
    throw new ServiceError('VALIDATION_ERROR', 'Username is required', 400);
  }
  if (!password) {
    throw new ServiceError('VALIDATION_ERROR', 'Password is required', 400);
  }
  return { username, password, label };
}

export function authenticateRequest(
  req: IncomingMessage,
  sqliteStore: SqliteScheduleStore,
): AuthUser {
  const token = extractRequestToken(req);
  if (!token) {
    throw new ServiceError('UNAUTHORIZED', 'Authentication required', 401);
  }
  const user = sqliteStore.authenticateToken(token);
  if (!user) {
    throw new ServiceError('UNAUTHORIZED', 'Invalid or expired session token', 401);
  }
  return user;
}

export async function handleAuthRoute(params: {
  req: IncomingMessage;
  res: ServerResponse;
  method: string;
  pathname: string;
  sqliteStore: SqliteScheduleStore | null;
  readJsonBody: (req: IncomingMessage) => Promise<unknown>;
  sendJson: (
    res: ServerResponse,
    statusCode: number,
    data: unknown,
    extraHeaders?: Record<string, string>,
  ) => void;
}): Promise<boolean> {
  const { req, res, method, pathname, sqliteStore, readJsonBody, sendJson } = params;

  if (!pathname.startsWith('/api/v1/auth')) {
    return false;
  }

  if (method === 'GET' && pathname === '/api/v1/auth/status') {
    if (!sqliteStore) {
      sendJson(res, 200, {
        authRequired: false,
        authenticated: true,
        storageEngine: 'file',
        user: null,
      });
      return true;
    }
    const token = extractRequestToken(req);
    const user = token ? sqliteStore.authenticateToken(token) : null;
    sendJson(res, 200, {
      authRequired: true,
      authenticated: Boolean(user),
      storageEngine: 'sqlite',
      user,
    });
    return true;
  }

  if (method === 'GET' && pathname === '/api/v1/auth/me') {
    if (!sqliteStore) {
      sendJson(res, 200, { authRequired: false, user: null });
      return true;
    }
    const user = authenticateRequest(req, sqliteStore);
    sendJson(res, 200, { authRequired: true, user });
    return true;
  }

  if (method === 'POST' && pathname === '/api/v1/auth/register') {
    if (!sqliteStore) {
      throw new ServiceError(
        'AUTH_DISABLED',
        'Authentication is not enabled on this server (start with --auth or --db)',
        400,
      );
    }
    const creds = parseCredentialsBody(await readJsonBody(req));
    const session = sqliteStore.registerUser(creds);
    sendJson(res, 201, session, { 'Set-Cookie': buildSessionCookie(session.token, req) });
    return true;
  }

  if (method === 'POST' && pathname === '/api/v1/auth/login') {
    if (!sqliteStore) {
      throw new ServiceError(
        'AUTH_DISABLED',
        'Authentication is not enabled on this server (start with --auth or --db)',
        400,
      );
    }
    const creds = parseCredentialsBody(await readJsonBody(req));
    const session = sqliteStore.loginUser(creds);
    sendJson(res, 200, session, { 'Set-Cookie': buildSessionCookie(session.token, req) });
    return true;
  }

  if (method === 'POST' && pathname === '/api/v1/auth/logout') {
    if (sqliteStore) {
      const token = extractRequestToken(req);
      if (token) {
        sqliteStore.revokeToken(token);
      }
    }
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildSessionCookie(null, req) });
    return true;
  }

  return false;
}
