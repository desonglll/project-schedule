import { type ChildProcess, spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const API_TARGET = process.env.SCHEDULE_API_URL || 'http://127.0.0.1:3456';
const AUTO_START_API = process.env.SCHEDULE_AUTO_API !== '0';
const PROXY_PREFIXES = ['/api', '/openapi.json', '/docs', '/health'];

function isLocalTarget(url: URL): boolean {
  return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1';
}

function probeHealth(target: URL, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port || (target.protocol === 'https:' ? 443 : 80),
        path: '/health',
        method: 'GET',
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      },
    );
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
    req.end();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function localApiDevPlugin(targetUrl: string): Plugin {
  const target = new URL(targetUrl);
  const targetPort = target.port || (target.protocol === 'https:' ? '443' : '80');

  return {
    name: 'local-api-dev-proxy',
    configureServer(server) {
      let apiChild: ChildProcess | null = null;
      let ensureReadyPromise: Promise<boolean> | null = null;

      const ensureLocalApiRunning = (): Promise<boolean> => {
        if (!AUTO_START_API || !isLocalTarget(target)) {
          return Promise.resolve(false);
        }
        if (ensureReadyPromise) {
          return ensureReadyPromise;
        }
        ensureReadyPromise = (async () => {
          if (await probeHealth(target)) {
            return true;
          }

          const serverEntry = path.resolve(__dirname, 'src/server/index.ts');
          const child = spawn(process.execPath, [serverEntry], {
            cwd: __dirname,
            env: {
              ...process.env,
              HOST: target.hostname,
              PORT: targetPort,
            },
            stdio: ['ignore', 'ignore', 'pipe'],
          });
          apiChild = child;

          let exited = false;
          child.once('exit', () => {
            exited = true;
            if (apiChild === child) {
              apiChild = null;
            }
          });
          child.stderr?.on('data', (chunk: Buffer) => {
            const text = chunk.toString().trim();
            if (text && !text.includes('EADDRINUSE')) {
              console.error('[api-server]', text);
            }
          });

          for (let attempt = 0; attempt < 25; attempt += 1) {
            if (await probeHealth(target, 250)) {
              return true;
            }
            if (exited) {
              return probeHealth(target, 250);
            }
            await sleep(100);
          }
          return false;
        })().finally(() => {
          ensureReadyPromise = null;
        });
        return ensureReadyPromise;
      };

      // Kick off local API startup eagerly when Vite dev server boots
      void ensureLocalApiRunning();

      server.httpServer?.once('close', () => {
        if (apiChild && !apiChild.killed) {
          apiChild.kill('SIGTERM');
          apiChild = null;
        }
      });

      server.middlewares.use((req, res, next) => {
        const reqUrl = req.url ?? '/';
        const shouldProxy = PROXY_PREFIXES.some(
          (prefix) =>
            reqUrl === prefix || reqUrl.startsWith(`${prefix}/`) || reqUrl.startsWith(`${prefix}?`),
        );
        if (!shouldProxy) {
          next();
          return;
        }

        const forwardRequest = () => {
          const proxyReq = http.request(
            {
              hostname: target.hostname,
              port: targetPort,
              path: reqUrl,
              method: req.method,
              headers: { ...req.headers, host: target.host },
            },
            (proxyRes) => {
              res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
              proxyRes.pipe(res);
            },
          );

          proxyReq.on('error', (err: NodeJS.ErrnoException) => {
            if (err.code !== 'ECONNREFUSED') {
              console.error('[api-proxy]', err.message);
            }
            if (!res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end('{"offline":true}');
            }
          });

          req.pipe(proxyReq);
        };

        if (ensureReadyPromise) {
          void ensureReadyPromise.then(() => forwardRequest());
        } else {
          forwardRequest();
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiDevPlugin(API_TARGET)],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
