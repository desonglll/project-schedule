import http from 'node:http';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const API_TARGET = process.env.SCHEDULE_API_URL || 'http://127.0.0.1:3456';
const PROXY_PREFIXES = ['/api', '/openapi.json', '/docs', '/health'];

function quietApiProxyPlugin(targetUrl: string): Plugin {
  const target = new URL(targetUrl);
  return {
    name: 'quiet-api-proxy',
    configureServer(server) {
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

        const proxyReq = http.request(
          {
            hostname: target.hostname,
            port: target.port || (target.protocol === 'https:' ? 443 : 80),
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
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), quietApiProxyPlugin(API_TARGET)],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
});
