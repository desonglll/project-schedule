import { createScheduleServer } from './router.ts';

export function startScheduleServer(
  options: { port?: number; host?: string; dataFile?: string } = {},
): void {
  const port = options.port ?? Number(process.env.PORT ?? 3456);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const { server, service } = createScheduleServer({ dataFile: options.dataFile });

  server.listen(port, host, () => {
    const baseUrl = `http://${host}:${port}`;
    console.log(`Project Schedule API listening at ${baseUrl}`);
    console.log(`OpenAPI 3.1 spec: ${baseUrl}/openapi.json`);
    console.log(`API docs:         ${baseUrl}/docs`);
    console.log(`Data file:        ${service.store.filePath}`);
  });
}

const isDirectEntry =
  process.argv[1]?.endsWith('src/server/index.ts') ||
  process.argv[1]?.endsWith('src\\server\\index.ts');

if (isDirectEntry) {
  startScheduleServer();
}
