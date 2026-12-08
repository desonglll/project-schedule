import { describeDeadline } from '../domain/deadline.ts';
import { isTaskQueued, type ScheduleTask, type TaskStatus } from '../domain/task.ts';
import type { ScheduleStats } from '../server/service.ts';

const CLI_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
};

export function formatTaskLine(task: ScheduleTask, now: Date = new Date()): string {
  const checkbox = task.status === 'done' ? '[x]' : task.status === 'in_progress' ? '[~]' : '[ ]';
  const queueTag = isTaskQueued(task) ? ` #${(task.queueOrder ?? 0) + 1}` : '';
  const meta = describeDeadline(task.deadline, now, 'en');
  const shortId = task.id.length > 10 ? task.id.slice(0, 8) : task.id;
  const statusLabel = CLI_STATUS_LABELS[task.status];
  const scopeParts = [task.project, task.workItem].filter(Boolean);
  const scopeTag = scopeParts.length > 0 ? `[${scopeParts.join(' / ')}] ` : '';
  return `${checkbox}${queueTag} ${shortId} | ${meta.compactLabel} (${meta.relativeLabel}) | ${statusLabel} | ${scopeTag}${task.title}`;
}

export function formatTaskList(tasks: readonly ScheduleTask[], now: Date = new Date()): string {
  if (tasks.length === 0) {
    return 'No matching tasks.';
  }
  return tasks.map((task) => formatTaskLine(task, now)).join('\n');
}

export function formatStatsText(stats: ScheduleStats): string {
  return [
    `Total: ${stats.total} | Active: ${stats.active} | Done: ${stats.done}`,
    `In Progress: ${stats.inProgress} | To Do: ${stats.todo} | Queued: ${stats.queued}`,
    `Due Today: ${stats.dueToday} | Overdue: ${stats.overdue}`,
  ].join('\n');
}

export const CLI_HELP_TEXT = `sch — Project Schedule CLI (human & AI-agent friendly task scheduler)

Usage:
  sch <command> [args] [options]

Global options:
  --json                 Output structured JSON (recommended for scripts & AI agents)
  --url, -u <url>        Connect to a remote/local backend API (alias: --api; env: SCHEDULE_URL / SCHEDULE_API_URL)
  --token <token>        Bearer token override for remote backend (env: SCHEDULE_TOKEN)
  --data <path>          Use a custom local data file (overrides default remote; default: ~/.project-schedule/schedule.json)
  -v, --version          Print version
  -h, --help             Show this help message

Commands:
  list                   List tasks (sorted by priority queue first, then earliest deadline)
                         Options: --filter all|active|in_progress|todo|done  --status <status>  --project, -P <name>  --group, -G <workItem>  --queued  --q <query>
  projects               List project groups and task counts
  add <title>            Create a task
                         Options: --deadline <iso|+2h|+30m|+3d> (optional, default: today)  --project, -P <name>  --group, -G <workItem>  --status todo|in_progress  --jump
  get <id>               Show a single task (supports unique ID prefix)
  edit <id>              Update a task (--title <text>  --deadline <when>  --status <status>  --project <name|"">  --group <name|"">)
  status <id> <status>   Set task status (todo | in_progress | done)
  done <id>              Mark a task as done
  reopen <id>            Reopen a completed task (restores previous active status)
  toggle <id>            Toggle task completion
  jump <id>              Jump a task into the priority queue (--position <0-based>, default 0)
  release <id>           Remove from priority queue and restore deadline sorting
  move <id> <up|down>    Move a queued task up or down one slot
  delete <id>            Delete a task
  clear-completed        Remove all completed tasks
  stats                  Show schedule summary statistics
  path [set <p>|reset]   Inspect, set, or reset the data file path (persisted in config.json)
  export md [--out <p>]  Export Markdown (copies attachments into attachments/ when --out is set)
  import md <file>       Import tasks from a Markdown file (appends by default; --replace overwrites)
  openapi                Print or export OpenAPI 3.1.0 JSON (optional --out <path>)
  login                  Log in to a remote backend and save token (--url <url> [--username <u>] [--password <p>] [--default])
  register               Create an account on a remote backend and save token (--url <url> [--username <u>] [--password <p>] [--default])
  logout                 Revoke & remove saved session (--url <url>)
  whoami                 Show current remote backend & authenticated user
  log [--limit N]        Show Git-style change history from remote backend
  remote [use|clear]     List saved backends, set default remote (remote use <url>), or revert to local (remote clear)
  serve                  Start the local Web UI & REST API server (--port 3456 --host 127.0.0.1 [--auth] [--db <sqlite>])
                         Daemon: sch serve --daemon [--open] | sch serve status | stop | restart | logs
  update [vX.Y.Z]        Check for and install sch updates (--check / --force / --out <path>)

Examples:
  sch add "Review PR #42"
  sch add "Finish payment webhook integration" --deadline +2h --jump --json
  sch list --url https://todo.sd-machine.online --json
  sch login --url https://todo.sd-machine.online --default
  sch list --filter active --json
  sch status starter-2 in_progress --json
  sch jump starter-3 --json
  sch openapi --out openapi.json
`;
