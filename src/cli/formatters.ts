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
  list                   List tasks (priority queue first, then earliest deadline)
                         Options: --filter all|active|in_progress|todo|done  --status <status>
                                  --project, -P <name>  --milestone, -M <name>  --queued  --q <query>
  projects               List projects and active/done/total task counts
  add <title>            Create a task
                         Options: --deadline <iso|+2h|+30m|+3d> (optional, default: today)
                                  --project, -P <name>  --milestone, -M <name>  --details <markdown>
                                  --status todo|in_progress  --jump
  get <id>               Show a single task (supports unique ID prefix)
  edit <id>              Update a task (--title <text>  --deadline <when>  --status <status>
                                        --project, -P <name|"">  --milestone, -M <name|"">  --details <md|"">)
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

  (Flag aliases: --group / -G / --work-item are accepted as aliases for --milestone / -M.)

Design Philosophy & Taxonomy (AI Agent Skill Guide):
  Project Schedule is a calm, single-column execution scheduler built on 3 principles:
    1. Deadline drives automatic order (overdue -> today -> soon -> upcoming).
    2. Priority queue (--jump -> #1, #2, ...) is an explicit override for true P0 interruptions;
       release tasks once urgency passes so deadlines stay trustworthy.
    3. Structure stays lightweight and optional: organize with Projects and optional Milestones
       without adding bureaucratic ceremony.

  Canonical 4-Level Hierarchy:
    Project        (-P / --project)    Top-level product, repository, or workstream
      └─ Milestone (-M / --milestone)  Optional phase, version, or feature group (tracks done/total)
           └─ Task                     Executable deliverable with deadline, status & queue rank
                └─ Subtask             Atomic checklist step inside a task (no independent deadline)

  Tasks without a milestone hang directly under their Project (Project -> Task -> Subtask).

Naming & Numbering Conventions (CRITICAL for Humans & AI Agents):
  - Project:
      Use a short canonical name or code-prefixed name: e.g. "MinuteX", "P1-MinuteX", "Infra".
      DO NOT prefix task titles with the project name (use -P MinuteX instead of "minutex: ...").
  - Milestone:
      Carry phase / milestone numbering HERE using "M<n> <Topic>" or release name:
      e.g. "M1 Auth", "M2 Audio Engine", "v1.7 Release".
      Omit -M for standalone bugs, chores, or one-off tasks.
  - Task:
      Keep the title SHORT and scannable (verb-first, ~4-10 words, no redundant prefixes like "minutex:" or "M2-1").
      Put full context, acceptance criteria, or step-by-step plans in the task's Markdown details (--details):
        GOOD: sch add "Fix Safari audio clipping" -P MinuteX -M "M2 Audio" --details "Clamp PCM buffer & add WebAudio test"
        BAD:  sch add "minutex: [M2-1] Fix Safari audio waveform clipping when buffer overflows and add unit tests"
      Locate tasks by scope + unique ID prefix:
        sch list -P MinuteX -M "M2 Audio" --json  ->  sch status <id-prefix> in_progress
  - Subtask:
      Keep each subtask a short, binary-verifiable step inside the task's details/subtasks.

AI Agent Operating Rules:
  1. Always pass --json for deterministic parsing and exact task IDs.
  2. Read before writing: run \`sch list --filter active --json\` before adding to avoid duplicates.
  3. Keep task titles brief; write detailed requirements, context, and implementation plans in \`--details\` (Markdown).
  4. Omit --deadline unless a real deadline exists (defaults to today); prefer +2h, +3d, or YYYY-MM-DD.
  5. Use -P <project> and optional -M <milestone> for classification; clear via \`sch edit <id> -M ""\`.
  6. Filter direct (non-milestone) tasks under a project with \`-P <project> -M __none__\`.
  7. Use --jump only for genuine top-priority interruptions; release when no longer P0.
  8. Check \`sch whoami --json\` to verify local vs remote backend; every remote write logs a revision (\`sch log\`).

Examples:
  sch add "Fix Safari audio clipping" -P MinuteX -M "M2 Audio" --details "Repro on Safari 18, clamp buffer, add test" --json
  sch add "Patch nginx gzip header" -P Infra --deadline +2h --jump --json
  sch list -P MinuteX -M "M2 Audio" --filter active --json
  sch list -P MinuteX -M __none__ --json
  sch edit 4cbb2a83 -P MinuteX -M "M3 Billing" --json
  sch status 4cbb2a83 in_progress --json
  sch login --url https://todo.sd-machine.online --default
  sch log --limit 10 --json
`;
