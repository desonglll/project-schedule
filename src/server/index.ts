import { existsSync } from 'node:fs';
import path from 'node:path';
import { createScheduleServer } from './router.ts';

export function startScheduleServer(
  options: {
    port?: number;
    host?: string;
    dataFile?: string;
    dbFile?: string;
    authEnabled?: boolean;
    webDir?: string;
  } = {},
): void {
  const port = options.port ?? Number(process.env.PORT ?? 3456);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const { server, service, sqliteStore, authEnabled, webDir } = createScheduleServer({
    dataFile: options.dataFile,
    dbFile: options.dbFile,
    authEnabled: options.authEnabled,
    webDir: options.webDir,
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  server.listen(port, host, () => {
    const baseUrl = `http://${host}:${port}`;
    const hasWebUi = Boolean(webDir && existsSync(path.join(webDir, 'index.html')));
    console.log(`Project Schedule listening at ${baseUrl}`);
    if (hasWebUi) {
      console.log(`Web UI:           ${baseUrl}/`);
    } else {
      console.log('Web UI:           not built yet (run `bun run build` in repo root)');
    }
    console.log(`OpenAPI 3.1 spec: ${baseUrl}/openapi.json`);
    console.log(`API docs:         ${baseUrl}/docs`);
    if (authEnabled && sqliteStore) {
      console.log(`Auth mode:        enabled (SQLite)`);
      console.log(`SQLite database:  ${sqliteStore.dbPath}`);
    } else {
      console.log(`Data file:        ${service.store.filePath}`);
    }
  });
}

const isDirectEntry =
  process.argv[1]?.endsWith('src/server/index.ts') ||
  process.argv[1]?.endsWith('src\\server\\index.ts');

if (isDirectEntry) {
  startScheduleServer();
}
