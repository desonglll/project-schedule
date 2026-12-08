import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { formatLocalIsoDate } from '../domain/deadline.ts';
import {
  buildMarkdownExportBundle,
  parseScheduleFromMarkdown,
} from '../domain/markdownSchedule.ts';
import { summarizeProjects } from '../domain/project.ts';
import { normalizeQueueOrders } from '../domain/scheduleSort.ts';
import { normalizeSkillMode, type ResolvedSkillContext } from '../domain/skill.ts';
import type { ScheduleTask, TaskFilter, TaskStatus } from '../domain/task.ts';
import { APP_NAME, APP_VERSION, CLI_NAME } from '../domain/version.ts';
import { FileTaskStore, inspectDataFileLocation } from '../server/fileStore.ts';
import { startScheduleServer } from '../server/index.ts';
import { buildOpenApiSpec } from '../server/openapi.ts';
import { ScheduleService, type ScheduleStats, ServiceError } from '../server/service.ts';
import { extractSkillFlags, handleAiCliCommand } from './aiCommands.ts';
import { handleAuthCliCommand, callRemoteApi as rawCallRemoteApi } from './authCommands.ts';
import { resolveRemoteConnection } from './authStore.ts';
import {
  getDaemonLogFilePath,
  getServerDaemonStatus,
  openUrlInBrowser,
  readDaemonLogTail,
  startServerDaemon,
  stopServerDaemon,
} from './daemon.ts';
import {
  CLI_HELP_TEXT,
  formatEffectiveSkillsText,
  formatStatsText,
  formatTaskLine,
  formatTaskList,
} from './formatters.ts';
import { performSelfUpdate } from './selfUpdate.ts';

interface CliRuntime {
  json: boolean;
  dataFile?: string;
  apiUrl?: string;
  token?: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

function requireArg(value: string | undefined, label: string): string {
  if (!value?.trim()) {
    throw new ServiceError('MISSING_ARGUMENT', `Missing required argument: ${label}`, 400);
  }
  return value.trim();
}

export async function runCli(
  argv: string[],
  io: { stdout?: (text: string) => void; stderr?: (text: string) => void } = {},
): Promise<number> {
  const stdout = io.stdout ?? ((text: string) => console.log(text));
  const stderr = io.stderr ?? ((text: string) => console.error(text));

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      strict: false,
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
        check: { type: 'boolean' },
        force: { type: 'boolean', short: 'f' },
        target: { type: 'string' },
        repo: { type: 'string' },
        json: { type: 'boolean' },
        data: { type: 'string' },
        url: { type: 'string', short: 'u' },
        api: { type: 'string' },
        token: { type: 'string' },
        username: { type: 'string' },
        password: { type: 'string' },
        default: { type: 'boolean' },
        auth: { type: 'boolean' },
        db: { type: 'string' },
        limit: { type: 'string', short: 'n' },
        project: { type: 'string', short: 'P' },
        milestone: { type: 'string', short: 'M' },
        parent: { type: 'string' },
        group: { type: 'string', short: 'G' },
        'work-item': { type: 'string' },
        filter: { type: 'string' },
        status: { type: 'string' },
        queued: { type: 'boolean' },
        q: { type: 'string' },
        deadline: { type: 'string', short: 'd' },
        title: { type: 'string', short: 't' },
        details: { type: 'string' },
        desc: { type: 'string' },
        plan: { type: 'string' },
        'plan-file': { type: 'string' },
        note: { type: 'string' },
        skill: { type: 'string', multiple: true },
        skills: { type: 'string' },
        'skill-rules': { type: 'string' },
        'skill-mode': { type: 'string' },
        rules: { type: 'string' },
        'rules-file': { type: 'string' },
        path: { type: 'string' },
        since: { type: 'string' },
        'if-unmodified-since': { type: 'string' },
        'todo-only': { type: 'boolean' },
        jump: { type: 'boolean', short: 'j' },
        position: { type: 'string', short: 'p' },
        out: { type: 'string', short: 'o' },
        replace: { type: 'boolean' },
        daemon: { type: 'boolean', short: 'D' },
        open: { type: 'boolean' },
        stop: { type: 'boolean' },
        web: { type: 'string' },
        port: { type: 'string' },
        host: { type: 'string' },
      },
    });
  } catch (error) {
    stderr(error instanceof Error ? error.message : 'Failed to parse arguments');
    return 1;
  }

  const values = parsed.values;
  const positionals = parsed.positionals;
  const command = positionals[0] ?? (values.daemon || values.stop ? 'serve' : undefined);

  if (values.version || command === 'version') {
    stdout(
      values.json
        ? JSON.stringify({ name: CLI_NAME, package: APP_NAME, version: APP_VERSION })
        : `${CLI_NAME} v${APP_VERSION}`,
    );
    return 0;
  }

  if (values.help || !command || command === 'help') {
    stdout(CLI_HELP_TEXT);
    return 0;
  }

  const dataFlag = typeof values.data === 'string' ? values.data : undefined;
  let remoteConn: ReturnType<typeof resolveRemoteConnection> = {};
  try {
    remoteConn = resolveRemoteConnection({
      urlFlag: typeof values.url === 'string' ? values.url : undefined,
      apiFlag: typeof values.api === 'string' ? values.api : undefined,
      tokenFlag: typeof values.token === 'string' ? values.token : undefined,
      dataFlag,
    });
  } catch (error) {
    const code = error instanceof ServiceError ? error.code : 'VALIDATION_ERROR';
    const message = error instanceof Error ? error.message : 'Invalid remote URL';
    stderr(
      values.json ? JSON.stringify({ error: { code, message } }) : `Error [${code}]: ${message}`,
    );
    return 1;
  }

  const runtime: CliRuntime = {
    json: Boolean(values.json),
    dataFile: dataFlag,
    apiUrl: remoteConn.apiUrl,
    token: remoteConn.token,
    stdout,
    stderr,
  };
  const callRemoteApi = <T>(apiUrl: string, endpoint: string, init?: RequestInit) =>
    rawCallRemoteApi<T>(apiUrl, endpoint, init, runtime.token);

  if (command === 'serve') {
    const sub = positionals[1]?.toLowerCase();
    const port = typeof values.port === 'string' ? Number(values.port) : undefined;
    const host = typeof values.host === 'string' ? values.host : undefined;
    const webDir = typeof values.web === 'string' ? values.web : undefined;
    const shouldOpen = Boolean(values.open);

    if (sub === 'status') {
      const status = await getServerDaemonStatus({ host, port });
      stdout(
        runtime.json
          ? JSON.stringify(status, null, 2)
          : status.running
            ? [
                `Status:    running (PID ${status.pid})`,
                `Web UI:    ${status.url}/`,
                `Data file: ${status.dataFile ?? ''}`,
                `Log file:  ${status.logFile}`,
              ].join('\n')
            : `Status:    stopped\nLog file:  ${status.logFile}`,
      );
      return 0;
    }

    if (sub === 'stop' || values.stop) {
      const res = await stopServerDaemon({ host, port });
      stdout(
        runtime.json
          ? JSON.stringify(res, null, 2)
          : res.stopped
            ? `Stopped background daemon (PID ${res.pid})`
            : 'No background daemon is running',
      );
      return 0;
    }

    if (sub === 'logs') {
      const tail = await readDaemonLogTail(40);
      stdout(
        runtime.json
          ? JSON.stringify({ logFile: getDaemonLogFilePath(), tail }, null, 2)
          : tail || `No logs yet (${getDaemonLogFilePath()})`,
      );
      return 0;
    }

    if (sub === 'restart') {
      await stopServerDaemon({ host, port });
      const started = await startServerDaemon({
        port,
        host,
        dataFile: runtime.dataFile,
        webDir,
        open: shouldOpen,
      });
      stdout(
        runtime.json
          ? JSON.stringify(started, null, 2)
          : [
              `Project Schedule daemon restarted (PID ${started.pid})`,
              `Web UI:    ${started.url}/`,
              `Data file: ${started.dataFile}`,
              `Log file:  ${started.logFile}`,
            ].join('\n'),
      );
      return 0;
    }

    if ((values.daemon || sub === 'start') && process.env.SCHEDULE_DAEMON_CHILD !== '1') {
      const res = await startServerDaemon({
        port,
        host,
        dataFile: runtime.dataFile,
        webDir,
        open: shouldOpen,
      });
      stdout(
        runtime.json
          ? JSON.stringify(res, null, 2)
          : [
              res.alreadyRunning
                ? `Project Schedule already running${res.pid ? ` (PID ${res.pid})` : ''}`
                : `Project Schedule daemon started (PID ${res.pid})`,
              `Web UI:    ${res.url}/`,
              `Data file: ${res.dataFile}`,
              `Log file:  ${res.logFile}`,
              'Stop:      sch serve stop',
            ].join('\n'),
      );
      return 0;
    }

    startScheduleServer({
      port,
      host,
      dataFile: runtime.dataFile,
      dbFile: typeof values.db === 'string' ? values.db : undefined,
      authEnabled: Boolean(values.auth),
      webDir,
    });
    if (shouldOpen) {
      openUrlInBrowser(
        `http://${host ?? process.env.HOST ?? '127.0.0.1'}:${port ?? Number(process.env.PORT ?? 3456)}`,
      );
    }
    return 0;
  }

  if (command === 'openapi') {
    const serverUrl = runtime.apiUrl ?? 'http://127.0.0.1:3456';
    const specJson = `${JSON.stringify(buildOpenApiSpec(serverUrl), null, 2)}\n`;
    if (typeof values.out === 'string' && values.out.trim()) {
      const outPath = path.resolve(values.out.trim());
      await writeFile(outPath, specJson, 'utf8');
      stdout(
        runtime.json
          ? JSON.stringify({ ok: true, outPath })
          : `OpenAPI 3.1.0 spec written to: ${outPath}`,
      );
    } else {
      stdout(specJson.trimEnd());
    }
    return 0;
  }

  const localStore = new FileTaskStore(runtime.dataFile);
  const service = new ScheduleService(localStore);
  const emit = (data: unknown, text: string) => {
    runtime.stdout(runtime.json ? JSON.stringify(data, null, 2) : text);
  };

  try {
    if (
      await handleAuthCliCommand({
        command,
        positionals,
        values: values as Record<string, string | boolean | undefined>,
        apiUrl: runtime.apiUrl,
        token: runtime.token,
        emit,
      })
    ) {
      return 0;
    }

    if (
      await handleAiCliCommand({
        command,
        positionals,
        values: values as Record<string, string | boolean | undefined>,
        apiUrl: runtime.apiUrl,
        service,
        callRemoteApi: (endpoint, init) => callRemoteApi(runtime.apiUrl ?? '', endpoint, init),
        emit,
      })
    ) {
      return 0;
    }

    switch (command) {
      case 'list': {
        const filter =
          typeof values.filter === 'string' ? (values.filter as TaskFilter) : undefined;
        const status =
          typeof values.status === 'string' ? (values.status as TaskStatus) : undefined;
        const queued = values.queued ? true : undefined;
        const parentId = typeof values.parent === 'string' ? values.parent : undefined;
        const project = typeof values.project === 'string' ? values.project : undefined;
        const workItem =
          typeof values.milestone === 'string'
            ? values.milestone
            : typeof values.group === 'string'
              ? values.group
              : typeof values['work-item'] === 'string'
                ? values['work-item']
                : undefined;
        const q = typeof values.q === 'string' ? values.q : undefined;

        let tasks: ScheduleTask[];
        if (runtime.apiUrl) {
          const params = new URLSearchParams();
          if (filter) params.set('filter', filter);
          if (status) params.set('status', status);
          if (queued !== undefined) params.set('queued', String(queued));
          if (parentId) params.set('parentId', parentId);
          if (project) params.set('project', project);
          if (workItem) params.set('workItem', workItem);
          if (q) params.set('q', q);
          const query = params.toString();
          const res = await callRemoteApi<{ tasks: ScheduleTask[] }>(
            runtime.apiUrl,
            `/api/v1/tasks${query ? `?${query}` : ''}`,
          );
          tasks = res.tasks;
        } else {
          tasks = await service.listTasks({
            filter,
            status,
            queued,
            parentId,
            project,
            workItem,
            q,
          });
        }
        emit({ tasks, count: tasks.length }, formatTaskList(tasks));
        return 0;
      }

      case 'projects': {
        const tasks = runtime.apiUrl
          ? (await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks')).tasks
          : await service.listTasks();
        const projects = summarizeProjects(tasks);
        const text =
          projects.length === 0
            ? 'No project groups yet (assign one via `sch add "..." -P <project>`).'
            : projects
                .map(
                  (p) =>
                    `${p.name.padEnd(20)} | active: ${p.active} | done: ${p.done} | total: ${p.total}`,
                )
                .join('\n');
        emit({ projects, count: projects.length }, text);
        return 0;
      }

      case 'add': {
        const title = requireArg(
          positionals.slice(1).join(' ') || (typeof values.title === 'string' ? values.title : ''),
          'title',
        );
        const deadline =
          typeof values.deadline === 'string'
            ? values.deadline
            : typeof values.parent === 'string'
              ? undefined
              : formatLocalIsoDate();
        const status =
          typeof values.status === 'string'
            ? (values.status as 'todo' | 'in_progress' | 'blocked' | 'in_review')
            : undefined;
        const parentId =
          typeof values.parent === 'string' ? values.parent.trim() || undefined : undefined;
        const project = typeof values.project === 'string' ? values.project : undefined;
        const workItem =
          typeof values.milestone === 'string'
            ? values.milestone
            : typeof values.group === 'string'
              ? values.group
              : typeof values['work-item'] === 'string'
                ? values['work-item']
                : undefined;
        const details =
          typeof values.details === 'string'
            ? values.details
            : typeof values.desc === 'string'
              ? values.desc
              : undefined;
        let plan = typeof values.plan === 'string' ? values.plan : undefined;
        if (typeof values['plan-file'] === 'string' && values['plan-file'].trim()) {
          plan = await readFile(path.resolve(values['plan-file'].trim()), 'utf8');
        }
        const jumpToFront = Boolean(values.jump);

        const { hasSkillsFlag, skills } = extractSkillFlags(values);
        const skillRules =
          typeof values['skill-rules'] === 'string'
            ? values['skill-rules'].trim() || undefined
            : undefined;
        const skillMode = normalizeSkillMode(values['skill-mode']);
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(runtime.apiUrl, '/api/v1/tasks', {
                method: 'POST',
                body: JSON.stringify({
                  title,
                  deadline,
                  status,
                  parentId,
                  project,
                  workItem,
                  details,
                  ...(plan !== undefined ? { plan } : {}),
                  jumpToFront,
                  ...(hasSkillsFlag ? { skills } : {}),
                  ...(skillRules !== undefined ? { skillRules } : {}),
                  ...(skillMode !== undefined ? { skillMode } : {}),
                }),
              })
            ).task
          : await service.createTask({
              title,
              deadline,
              status,
              parentId,
              project,
              workItem,
              details,
              plan,
              jumpToFront,
              ...(hasSkillsFlag ? { skills } : {}),
              ...(skillRules !== undefined ? { skillRules } : {}),
              ...(skillMode !== undefined ? { skillMode } : {}),
            });

        emit({ task }, `Created: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'show':
      case 'get': {
        const id = requireArg(positionals[1], 'id');
        let task: ScheduleTask;
        let effectiveSkills: ResolvedSkillContext | null = null;
        if (runtime.apiUrl) {
          const res = await callRemoteApi<{
            task: ScheduleTask;
            effectiveSkills?: ResolvedSkillContext | null;
          }>(runtime.apiUrl, `/api/v1/tasks/${encodeURIComponent(id)}`);
          task = res.task;
          effectiveSkills = res.effectiveSkills ?? null;
        } else {
          task = await service.getTask(id);
          effectiveSkills = await service.resolveTaskSkills(task);
        }
        const skillsBlock = formatEffectiveSkillsText(effectiveSkills);
        const lines = [formatTaskLine(task)];
        if (skillsBlock) lines.push(skillsBlock);
        if (task.details) lines.push(`Details:\n${task.details}`);
        if (task.plan) lines.push(`Plan:\n${task.plan}`);
        emit({ task, effectiveSkills }, lines.join('\n'));
        return 0;
      }

      case 'self-update':
      case 'upgrade':
      case 'update': {
        const hasTaskPatchFlags =
          typeof values.title === 'string' ||
          typeof values.deadline === 'string' ||
          typeof values.status === 'string';
        const firstArg = positionals[1];
        const looksLikeVersionTag =
          typeof firstArg === 'string' && /^v?\d+\.\d+\.\d+/.test(firstArg);

        // Backward compatibility: `sch update <taskId> --title/--deadline/--status` edits a task
        if (command === 'update' && firstArg && !looksLikeVersionTag && hasTaskPatchFlags) {
          const id = requireArg(firstArg, 'id');
          const patch = {
            title: typeof values.title === 'string' ? values.title : undefined,
            deadline: typeof values.deadline === 'string' ? values.deadline : undefined,
            status: typeof values.status === 'string' ? (values.status as TaskStatus) : undefined,
          };
          const task = runtime.apiUrl
            ? (
                await callRemoteApi<{ task: ScheduleTask }>(
                  runtime.apiUrl,
                  `/api/v1/tasks/${encodeURIComponent(id)}`,
                  { method: 'PATCH', body: JSON.stringify(patch) },
                )
              ).task
            : await service.updateTask(id, patch);
          emit({ task }, `Updated: ${formatTaskLine(task)}`);
          return 0;
        }

        const targetVersion =
          typeof values.target === 'string'
            ? values.target
            : looksLikeVersionTag
              ? firstArg
              : undefined;
        const result = await performSelfUpdate({
          checkOnly: Boolean(values.check),
          force: Boolean(values.force),
          targetVersion,
          repo: typeof values.repo === 'string' ? values.repo : undefined,
          installPath: typeof values.out === 'string' ? values.out : undefined,
        });

        let summary: string;
        if (result.checkedOnly) {
          summary = result.upToDate
            ? `Already up to date (v${result.currentVersion})`
            : `Update available: v${result.currentVersion} -> v${result.latestVersion}\nRun \`${CLI_NAME} update\` to upgrade (${result.releaseUrl})`;
        } else if (result.updated) {
          summary = `Updated ${CLI_NAME}: v${result.currentVersion} -> v${result.latestVersion}\nInstalled at: ${result.binaryPath}`;
        } else {
          summary = `Already up to date (v${result.currentVersion}). Pass --force to reinstall.`;
        }

        emit(result, summary);
        return 0;
      }

      case 'edit': {
        const id = requireArg(positionals[1], 'id');
        const hasParentFlag = typeof values.parent === 'string';
        const hasProjectFlag = typeof values.project === 'string';
        const rawWorkItem =
          typeof values.milestone === 'string'
            ? values.milestone
            : typeof values.group === 'string'
              ? values.group
              : typeof values['work-item'] === 'string'
                ? values['work-item']
                : undefined;
        const hasWorkItemFlag = rawWorkItem !== undefined;
        const rawDetails =
          typeof values.details === 'string'
            ? values.details
            : typeof values.desc === 'string'
              ? values.desc
              : undefined;
        const hasDetailsFlag = rawDetails !== undefined;
        let rawPlan = typeof values.plan === 'string' ? values.plan : undefined;
        if (typeof values['plan-file'] === 'string' && values['plan-file'].trim()) {
          rawPlan = await readFile(path.resolve(values['plan-file'].trim()), 'utf8');
        }
        const hasPlanFlag = rawPlan !== undefined;
        const appendNote =
          typeof values.note === 'string' ? values.note.trim() || undefined : undefined;
        const ifUnmodifiedSince =
          typeof values['if-unmodified-since'] === 'string'
            ? values['if-unmodified-since'].trim() || undefined
            : undefined;
        const { hasSkillsFlag, skills: parsedSkills } = extractSkillFlags(values);
        const hasSkillRulesFlag = typeof values['skill-rules'] === 'string';
        const hasSkillModeFlag = typeof values['skill-mode'] === 'string';
        const parsedSkillMode = hasSkillModeFlag
          ? normalizeSkillMode((values['skill-mode'] as string).trim())
          : undefined;
        if (hasSkillModeFlag && (values['skill-mode'] as string).trim() && !parsedSkillMode) {
          throw new ServiceError('VALIDATION_ERROR', 'skill-mode must be inherit or override', 400);
        }
        const patch = {
          title: typeof values.title === 'string' ? values.title : undefined,
          deadline: typeof values.deadline === 'string' ? values.deadline : undefined,
          status: typeof values.status === 'string' ? (values.status as TaskStatus) : undefined,
          parentId: hasParentFlag ? (values.parent as string).trim() || null : undefined,
          project: hasProjectFlag ? (values.project as string).trim() || null : undefined,
          workItem: hasWorkItemFlag ? rawWorkItem.trim() || null : undefined,
          details: hasDetailsFlag ? rawDetails : undefined,
          plan: hasPlanFlag ? rawPlan : undefined,
          appendNote,
          skills: hasSkillsFlag ? (parsedSkills.length > 0 ? parsedSkills : null) : undefined,
          skillRules: hasSkillRulesFlag
            ? (values['skill-rules'] as string).trim() || null
            : undefined,
          skillMode: hasSkillModeFlag ? (parsedSkillMode ?? null) : undefined,
          ifUnmodifiedSince,
        };
        if (
          !patch.title &&
          !patch.deadline &&
          !patch.status &&
          !hasParentFlag &&
          !hasProjectFlag &&
          !hasWorkItemFlag &&
          !hasDetailsFlag &&
          !hasPlanFlag &&
          !appendNote &&
          !hasSkillsFlag &&
          !hasSkillRulesFlag &&
          !hasSkillModeFlag
        ) {
          throw new ServiceError(
            'MISSING_ARGUMENT',
            'Specify at least one of --title, --deadline, --status, --parent, --project, --milestone, --details, --plan/--plan-file, --note, --skill/--skills, --skill-rules, or --skill-mode',
            400,
          );
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}`,
                { method: 'PATCH', body: JSON.stringify(patch) },
              )
            ).task
          : await service.updateTask(id, patch);
        emit({ task }, `Updated: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'status': {
        const id = requireArg(positionals[1], 'id');
        const status = requireArg(
          positionals[2],
          'status (todo|in_progress|blocked|in_review|done)',
        ) as TaskStatus;
        if (
          status !== 'todo' &&
          status !== 'in_progress' &&
          status !== 'blocked' &&
          status !== 'in_review' &&
          status !== 'done'
        ) {
          throw new ServiceError(
            'VALIDATION_ERROR',
            'Status must be todo, in_progress, blocked, in_review, or done',
            400,
          );
        }
        const note = typeof values.note === 'string' ? values.note.trim() || undefined : undefined;
        const ifUnmodifiedSince =
          typeof values['if-unmodified-since'] === 'string'
            ? values['if-unmodified-since'].trim() || undefined
            : undefined;
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/status`,
                { method: 'POST', body: JSON.stringify({ status, note, ifUnmodifiedSince }) },
              )
            ).task
          : await service.setTaskStatus(id, status, { note, ifUnmodifiedSince });
        emit({ task }, `Status updated: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'done':
      case 'reopen':
      case 'toggle': {
        const id = requireArg(positionals[1], 'id');
        const note = typeof values.note === 'string' ? values.note.trim() || undefined : undefined;
        const ifUnmodifiedSince =
          typeof values['if-unmodified-since'] === 'string'
            ? values['if-unmodified-since'].trim() || undefined
            : undefined;
        let task: ScheduleTask;
        if (command === 'done') {
          task = runtime.apiUrl
            ? (
                await callRemoteApi<{ task: ScheduleTask }>(
                  runtime.apiUrl,
                  `/api/v1/tasks/${encodeURIComponent(id)}/status`,
                  {
                    method: 'POST',
                    body: JSON.stringify({ status: 'done', note, ifUnmodifiedSince }),
                  },
                )
              ).task
            : await service.setTaskStatus(id, 'done', { note, ifUnmodifiedSince });
        } else {
          task = runtime.apiUrl
            ? (
                await callRemoteApi<{ task: ScheduleTask }>(
                  runtime.apiUrl,
                  `/api/v1/tasks/${encodeURIComponent(id)}/toggle`,
                  { method: 'POST' },
                )
              ).task
            : await service.toggleTask(id);
        }
        emit({ task }, `Updated: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'jump': {
        const id = requireArg(positionals[1], 'id');
        const position = typeof values.position === 'string' ? Number(values.position) : 0;
        if (!Number.isInteger(position) || position < 0) {
          throw new ServiceError(
            'VALIDATION_ERROR',
            '--position must be a non-negative integer',
            400,
          );
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/jump`,
                { method: 'POST', body: JSON.stringify({ position }) },
              )
            ).task
          : await service.jumpTask(id, position);
        emit({ task }, `Queued: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'release': {
        const id = requireArg(positionals[1], 'id');
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/release`,
                { method: 'POST' },
              )
            ).task
          : await service.releaseTask(id);
        emit({ task }, `Restored schedule: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'move': {
        const id = requireArg(positionals[1], 'id');
        const direction = requireArg(positionals[2], 'direction (up|down)');
        const delta = direction === 'up' ? -1 : direction === 'down' ? 1 : null;
        if (delta === null) {
          throw new ServiceError('VALIDATION_ERROR', 'Direction must be up or down', 400);
        }
        const task = runtime.apiUrl
          ? (
              await callRemoteApi<{ task: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}/move`,
                { method: 'POST', body: JSON.stringify({ delta }) },
              )
            ).task
          : await service.moveTask(id, delta);
        emit({ task }, `Reordered: ${formatTaskLine(task)}`);
        return 0;
      }

      case 'delete': {
        const id = requireArg(positionals[1], 'id');
        const deleted = runtime.apiUrl
          ? (
              await callRemoteApi<{ deleted: ScheduleTask }>(
                runtime.apiUrl,
                `/api/v1/tasks/${encodeURIComponent(id)}`,
                { method: 'DELETE' },
              )
            ).deleted
          : await service.deleteTask(id);
        emit({ deleted }, `Deleted: ${deleted.title}`);
        return 0;
      }

      case 'clear-completed': {
        const result = runtime.apiUrl
          ? await callRemoteApi<{ removedCount: number; tasks: ScheduleTask[] }>(
              runtime.apiUrl,
              '/api/v1/tasks/clear-completed',
              { method: 'POST' },
            )
          : await service.clearCompleted();
        emit(
          result,
          `Cleared ${result.removedCount} completed ${result.removedCount === 1 ? 'task' : 'tasks'}`,
        );
        return 0;
      }

      case 'path':
      case 'info':
      case 'where': {
        const sub = positionals[1];
        if (sub === 'set' || sub === 'reset') {
          const targetPath = sub === 'reset' ? null : requireArg(positionals[2], 'path');
          const migrate = true;
          if (runtime.apiUrl) {
            const res = await callRemoteApi<{
              dataFile: string;
              defaultDataFile: string;
              configFile: string;
              source: string;
              migrated: boolean;
              count: number;
            }>(runtime.apiUrl, '/api/v1/storage', {
              method: 'PUT',
              body: JSON.stringify({ dataFile: targetPath, migrate }),
            });
            emit(
              res,
              [
                `Data file updated: ${res.dataFile}`,
                `Source:            ${res.source}`,
                `Migrated tasks:    ${res.migrated ? 'yes' : 'no'}`,
              ].join('\n'),
            );
            return 0;
          }

          const store = new FileTaskStore(runtime.dataFile);
          const switched = await store.switchStorageLocation(targetPath, {
            migrate,
            persistConfig: true,
          });
          const payload = {
            dataFile: switched.dataFile,
            defaultDataFile: switched.defaultDataFile,
            configFile: switched.configFile,
            source: switched.source,
            migrated: switched.migrated,
            exists: true,
            taskCount: switched.tasks.length,
          };
          emit(
            payload,
            [
              `Data file updated: ${payload.dataFile}`,
              `Config file:       ${payload.configFile}`,
              `Source:            ${payload.source}`,
              `Migrated tasks:    ${payload.migrated ? 'yes' : 'no'}`,
              `Tasks:             ${payload.taskCount}`,
            ].join('\n'),
          );
          return 0;
        }

        if (runtime.apiUrl) {
          const storage = await callRemoteApi<{
            dataFile: string;
            defaultDataFile: string;
            configFile: string;
            source: string;
            exists: boolean;
            taskCount: number;
          }>(runtime.apiUrl, '/api/v1/storage');
          const info = { ...storage, apiUrl: runtime.apiUrl };
          emit(
            info,
            [
              `Data file: ${info.dataFile}`,
              `API URL:   ${info.apiUrl}`,
              `Source:    ${info.source}`,
              `Tasks:     ${info.taskCount}`,
            ].join('\n'),
          );
          return 0;
        }
        const info = await inspectDataFileLocation(runtime.dataFile);
        emit(
          info,
          [
            `Data file: ${info.dataFile}`,
            `Default:   ${info.defaultDataFile}`,
            `Config:    ${info.configFile}`,
            `Source:    ${info.source}`,
            `Exists:    ${info.exists ? `yes (${info.taskCount} tasks)` : 'no (will initialize on first command)'}`,
            'Set path:  sch path set <path>  |  sch path reset',
          ].join('\n'),
        );
        return 0;
      }

      case 'export': {
        const format = (positionals[1] ?? 'md').toLowerCase();
        if (format !== 'md' && format !== 'markdown') {
          throw new ServiceError('VALIDATION_ERROR', 'Supported export formats: md, markdown', 400);
        }
        const tasks = runtime.apiUrl
          ? (await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks')).tasks
          : await service.listTasks();
        const bundle = buildMarkdownExportBundle(tasks);
        const rawOut = typeof values.out === 'string' ? values.out.trim() : '';

        if (!rawOut) {
          if (runtime.json) {
            runtime.stdout(
              JSON.stringify(
                {
                  markdown: bundle.markdown,
                  attachmentCount: bundle.attachments.length,
                },
                null,
                2,
              ),
            );
          } else {
            runtime.stdout(bundle.markdown.trimEnd());
          }
          return 0;
        }

        const resolvedOut = path.resolve(rawOut);
        const isMdFile = /\.(?:md|markdown)$/i.test(resolvedOut);
        const mdPath = isMdFile ? resolvedOut : path.join(resolvedOut, 'schedule.md');
        const outDir = path.dirname(mdPath);
        await mkdir(outDir, { recursive: true });
        await writeFile(mdPath, bundle.markdown, 'utf8');

        const copiedFiles: string[] = [];
        if (bundle.attachments.length > 0) {
          const attOutDir = path.join(outDir, 'attachments');
          await mkdir(attOutDir, { recursive: true });
          const sourceAttDir = localStore.getAttachmentsDir();
          for (const item of bundle.attachments) {
            const destPath = path.join(attOutDir, item.fileName);
            if (item.attachment.storageFileName) {
              const srcPath = path.join(
                sourceAttDir,
                path.basename(item.attachment.storageFileName),
              );
              try {
                await copyFile(srcPath, destPath);
                copiedFiles.push(destPath);
                continue;
              } catch {
                // Fall through to dataUrl decoding if file not found on disk
              }
            }
            const rawDataUrl =
              item.attachment.dataUrl ??
              (item.attachment.url.startsWith('data:') ? item.attachment.url : '');
            if (rawDataUrl) {
              const commaIdx = rawDataUrl.indexOf(',');
              if (commaIdx !== -1) {
                const body = rawDataUrl.slice(commaIdx + 1);
                const buf = rawDataUrl.slice(0, commaIdx).includes(';base64')
                  ? Buffer.from(body, 'base64')
                  : Buffer.from(decodeURIComponent(body), 'utf8');
                await writeFile(destPath, buf);
                copiedFiles.push(destPath);
              }
            }
          }
        }

        emit(
          { ok: true, markdownFile: mdPath, copiedAttachments: copiedFiles },
          `Exported Markdown: ${mdPath}${copiedFiles.length > 0 ? ` (copied ${copiedFiles.length} ${copiedFiles.length === 1 ? 'attachment' : 'attachments'} to ${path.join(outDir, 'attachments')})` : ''}`,
        );
        return 0;
      }

      case 'import': {
        const format = (positionals[1] ?? 'md').toLowerCase();
        if (format !== 'md' && format !== 'markdown') {
          throw new ServiceError('VALIDATION_ERROR', 'Supported import formats: md, markdown', 400);
        }
        const filePath = requireArg(positionals[2], 'markdown-file-path');
        const rawMd = await readFile(path.resolve(filePath), 'utf8');
        const parsed = parseScheduleFromMarkdown(rawMd);
        const replace = Boolean(values.replace);
        const existing = runtime.apiUrl
          ? (await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks')).tasks
          : await service.store.readTasks();
        const nextTasks = replace ? parsed : normalizeQueueOrders([...existing, ...parsed]);

        const saved = runtime.apiUrl
          ? (
              await callRemoteApi<{ tasks: ScheduleTask[] }>(runtime.apiUrl, '/api/v1/tasks/sync', {
                method: 'PUT',
                body: JSON.stringify({ tasks: nextTasks }),
              })
            ).tasks
          : await service.replaceAllTasks(nextTasks);

        emit(
          { importedCount: parsed.length, totalCount: saved.length, replaced: replace },
          `Imported ${parsed.length} ${parsed.length === 1 ? 'task' : 'tasks'} from Markdown (${replace ? 'replaced' : 'appended'}; ${saved.length} total)`,
        );
        return 0;
      }

      case 'stats': {
        const stats = runtime.apiUrl
          ? (await callRemoteApi<{ stats: ScheduleStats }>(runtime.apiUrl, '/api/v1/stats')).stats
          : await service.getStats();
        emit({ stats }, formatStatsText(stats));
        return 0;
      }

      default:
        throw new ServiceError(
          'UNKNOWN_COMMAND',
          `Unknown command: ${command} (run --help for usage)`,
          400,
        );
    }
  } catch (error) {
    if (error instanceof ServiceError) {
      if (runtime.json) {
        runtime.stderr(
          JSON.stringify({
            error: { code: error.code, message: error.message, details: error.details },
          }),
        );
      } else {
        runtime.stderr(`Error [${error.code}]: ${error.message}`);
      }
      return 1;
    }
    const message = error instanceof Error ? error.message : 'Command failed';
    runtime.stderr(
      runtime.json
        ? JSON.stringify({ error: { code: 'CLI_ERROR', message } })
        : `Error: ${message}`,
    );
    return 1;
  }
}
