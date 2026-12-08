import { describeDeadline } from '../domain/deadline.ts';
import type { MilestoneSkillConfig, ResolvedSkillContext } from '../domain/skill.ts';
import { getChildTasks, isTaskQueued, type ScheduleTask, type TaskStatus } from '../domain/task.ts';
import type { ScheduleStats } from '../server/service.ts';

const CLI_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  blocked: 'Blocked',
  in_review: 'In Review',
  done: 'Done',
};

export function formatTaskLine(task: ScheduleTask, now: Date = new Date()): string {
  const checkbox =
    task.status === 'done'
      ? '[x]'
      : task.status === 'in_progress'
        ? '[~]'
        : task.status === 'blocked'
          ? '[!]'
          : task.status === 'in_review'
            ? '[?]'
            : '[ ]';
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
  const byId = new Set(tasks.map((t) => t.id));
  const topLevel = tasks.filter((t) => !t.parentId || !byId.has(t.parentId));
  const lines: string[] = [];
  for (const task of topLevel) {
    const children = getChildTasks(tasks, task.id);
    const suffix =
      children.length > 0
        ? ` (${children.filter((c) => c.status === 'done').length}/${children.length} subtasks)`
        : '';
    lines.push(`${formatTaskLine(task, now)}${suffix}`);
    for (const child of children) {
      lines.push(`  ↳ ${formatTaskLine(child, now)}`);
    }
  }
  return lines.join('\n');
}

export function formatStatsText(stats: ScheduleStats): string {
  return [
    `Total: ${stats.total} | Active: ${stats.active} | Done: ${stats.done}`,
    `To Do: ${stats.todo} | In Progress: ${stats.inProgress} | Blocked: ${stats.blocked} | In Review: ${stats.inReview} | Queued: ${stats.queued}`,
    `Due Today: ${stats.dueToday} | Overdue: ${stats.overdue}`,
  ].join('\n');
}

export function formatEffectiveSkillsText(
  effective: ResolvedSkillContext | null | undefined,
): string {
  if (!effective || (effective.skills.length === 0 && !effective.rules)) {
    return '';
  }
  const lines: string[] = [];
  if (effective.skills.length > 0) {
    const modeTag = effective.mode === 'override' ? ' [override]' : '';
    const labels = effective.skills.map((s) => {
      const extras = [s.path, s.note].filter(Boolean).join(' — ');
      return `${s.name}(${s.source})${extras ? ` [${extras}]` : ''}`;
    });
    lines.push(`Skills${modeTag}: ${labels.join(', ')}`);
  }
  if (effective.rules) {
    lines.push(`Rules:\n${effective.rules}`);
  }
  return lines.join('\n');
}

export function formatMilestoneSkillConfig(cfg: MilestoneSkillConfig): string {
  const scope = cfg.project ? `${cfg.project} / ${cfg.workItem}` : cfg.workItem;
  const skillNames =
    cfg.skills.length > 0
      ? cfg.skills
          .map((s) => {
            const extras = [s.path, s.note].filter(Boolean).join(' — ');
            return extras ? `${s.name} (${extras})` : s.name;
          })
          .join(', ')
      : '(none)';
  const lines = [`[${scope}] Skills: ${skillNames}`];
  if (cfg.rules) {
    lines.push(`  Rules: ${cfg.rules}`);
  }
  return lines.join('\n');
}

export const CLI_HELP_TEXT = `sch — Project Schedule CLI (human & AI-agent collaborative execution scheduler)

Usage:
  sch <command> [args] [options]

Global options:
  --json                       Output structured JSON (ALWAYS use this for scripts & AI agents)
  --url, -u <url>              Connect to a remote/local backend API (alias: --api; env: SCHEDULE_URL / SCHEDULE_API_URL)
  --token <token>              Bearer token override for remote backend (env: SCHEDULE_TOKEN)
  --data <path>                Use a custom local data file (overrides default remote; default: ~/.project-schedule/schedule.json)
  --if-unmodified-since <iso>  Optimistic lock guard (pass task.updatedAt; returns 409 CONFLICT_MODIFIED with latestTask if human edited it)
  -v, --version                Print version
  -h, --help                   Show this help message

Core Task Commands:
  list                         List tasks (priority queue first, then earliest deadline; subtasks indented under parent)
                               Options: --filter all|active|todo|in_progress|blocked|in_review|done
                                        --status <status>  --project, -P <name>  --milestone, -M <name>
                                        --parent <id|__none__>  --queued  --q <query>
  projects                     List projects and active/done/total task counts
  add <title>                  Create a task (or first-class subtask when --parent <id> is set)
                               Options: --deadline <iso|+2h|+30m|+3d> (optional, default: today or parent's deadline)
                                        --parent <parentTaskId>  --project, -P <name>  --milestone, -M <name>
                                        --details <markdown>  --plan <markdown>  --plan-file <path>
                                        --status todo|in_progress|blocked|in_review  --jump
                                        --skill <name[::path[::note]]> (repeatable)  --skills <a,b>
                                        --skill-rules <text>  --skill-mode inherit|override
  get <id>                     Show a single task + details + plan + resolved effectiveSkills (alias: show; supports unique ID prefix)
  edit <id>                    Update a task (--title <text>  --deadline <when>  --status <status>
                                              --parent <id|"">  --project, -P <name|"">  --milestone, -M <name|"">
                                              --details <md|"">  --plan <md|"">  --plan-file <path>  --note <log>  --if-unmodified-since <iso>
                                              --skill <name>  --skills <a,b|"">  --skill-rules <text|"">  --skill-mode inherit|override)
  status <id> <status>         Set status (todo | in_progress | blocked | in_review | done) [--note <msg>] [--if-unmodified-since <iso>]
  start <id> [--note <msg>]    Shortcut: mark task in_progress (AI begins execution)
  block <id> [--note <msg>]    Shortcut: mark task blocked (AI needs human decision/input; ALWAYS include --note explaining why)
  review <id> [--note <msg>]   Shortcut: mark task in_review (AI finished work; waiting for human verification)
  done <id> [--note <msg>]     Shortcut: mark task done (verified & completed)
  reopen <id>                  Reopen a completed task (restores previous active status)
  toggle <id>                  Toggle task completion
  jump <id>                    Jump a task into the priority queue (--position <0-based>, default 0)
  release <id>                 Remove from priority queue and restore deadline sorting
  move <id> <up|down>          Move a queued task up or down one slot
  delete <id>                  Delete a task
  clear-completed              Remove all completed tasks
  stats                        Show schedule summary statistics

AI Autonomous Planning & Human-in-the-Loop Sync Commands:
  next                         Pick the single highest-priority actionable task + effectiveSkills + sync cursor
                               (descends into actionable child subtasks automatically; skips blocked/in_review/done)
                               Options: --project, -P <name>  --milestone, -M <name>  --parent <id>  --todo-only
  skill <op> [args]            Manage milestone-level AI skills & inline execution rules (alias: skills)
                                 sch skill list [-P <project>] [-M <milestone>]
                                 sch skill show -M <milestone> [-P <project>]
                                 sch skill set -M <milestone> [-P <project>] [--skill <name[::path[::note]]>]... [--skills a,b] [--rules <text> | --rules-file <path>]
                                 sch skill add -M <milestone> [-P <project>] <name> [--path <p>] [--note <n>]
                                 sch skill remove -M <milestone> [-P <project>] <name>
                                 sch skill clear -M <milestone> [-P <project>]
  plan [file.json]             Batch-create tasks + first-class subtasks atomically from JSON file or stdin
                               Options: --project, -P <defaultProject>  --milestone, -M <defaultMilestone>
                                        [--skill <name>]... [--skills a,b] [--rules <text>]
                               JSON shape: {"milestoneSkills":{"milestone":"M1","skills":["jai-reference"],"rules":"..."},"tasks":[{"title":"...","details":"...","plan":"## Steps\\n- ...","subtasks":["step 1"]}]}
  note <id> "<text>"           Non-destructively append a timestamped progress note to task.details [--if-unmodified-since <iso>]
  subtask <op> <parentId> <arg> Manage first-class child subtasks (max 1 level): op = add | done | undone | toggle | rm
                               For add: accepts --details <md> --plan <md> --plan-file <path> --deadline <when> --status <status>.
                               Subtasks are full tasks: you can also run start/block/review/done/note/edit directly on <subtaskId>!
  changes --since <seq|iso>    Detect human edits / new P0 tasks since last revisionSeq or ISO timestamp (returns revisions & changedTasks)

Sync, Remote, Storage & Server Commands:
  path [set <p>|reset]         Inspect, set, or reset the local data file path
  export md [--out <p>]        Export Markdown (copies attachments into attachments/ when --out is set)
  import md <file>             Import tasks from a Markdown file (--replace overwrites)
  openapi [--out <path>]       Print or export OpenAPI 3.1.0 JSON
  login / register / logout    Authenticate with a remote backend (--url <url> [--default])
  whoami                       Show active backend & authenticated user
  log [--limit N]              Show Git-style revision history from remote backend
  remote [use <url>|clear]     Manage saved backends and default remote
  serve                        Start Web UI & REST API server (--port 3456 --host 127.0.0.1 [--auth] [--db <sqlite>])
                               Daemon: sch serve --daemon [--open] | sch serve status | stop | restart | logs
  update [vX.Y.Z]              Check for and install sch updates (--check / --force / --out <path>)

  (Flag aliases: --group / -G / --work-item -> --milestone / -M; --desc -> --details.)

================================================================================
DESIGN PHILOSOPHY & TAXONOMY (AI AGENT SKILL GUIDE)
================================================================================
Project Schedule is a calm human+AI execution hub built on 5 principles:
  1. Deadline drives automatic schedule order (overdue -> today -> soon -> upcoming).
  2. Priority queue (--jump -> #1, #2, ...) is reserved for true P0 interruptions; release when urgency passes.
  3. 5-State Human-in-the-Loop Lifecycle:
       todo        -> Ready in backlog
       in_progress -> Actively executing
       blocked     -> Waiting on human decision, credentials, or external blocker (explain via --note)
       in_review   -> Execution complete; awaiting human verification on the Kanban Board / Web UI
       done        -> Verified & finished
  4. Plan-First Separation (Context vs Execution Plan):
       Every task cleanly separates TWO Markdown modules:
       * Details (--details): Why, acceptance criteria, constraints, and chronological progress logs (\`sch note\`).
       * Plan    (--plan / --plan-file): Detailed AI development blueprint (architecture, files to touch,
         step-by-step implementation, edge cases & verification commands).
       NEVER mix long implementation blueprints into \`details\`, and NEVER explode code-level steps into noisy todos —
       put the detailed engineering plan in \`task.plan\` so humans can review/edit it before or during AI execution!
  5. Shared live workspace: humans edit plans/statuses on the Web Kanban Board while AI executes via CLI.
     AI MUST watch for human changes and never blindly overwrite human edits.

Canonical 4-Level Hierarchy:
  Project        (-P / --project)    Top-level product, repository, or workstream
    └─ Milestone (-M / --milestone)  Optional phase, version, or feature group (tracks done/total & AI skills)
         └─ Task                     Executable deliverable (title + details + AI execution plan + status & deadline)
              └─ Subtask             First-class child task (5-state, details/plan, optional deadline; max 1 level)

================================================================================
TODO QUALITY & ANTI-NOISE STANDARD (GTD + INVEST + LINEAR METHOD)
================================================================================
A calm board stays trustworthy ONLY when every task represents real, trackable
value. NEVER turn the schedule into a mechanical activity log ("ticket noise").

1. WHEN NOT TO CREATE A TODO (GTD Two-Minute Rule & Anti-Noise Gate):
   - Trivial chores (< 2-5 min) with no independent review or handoff value:
     JUST DO IT IMMEDIATELY — do NOT create a task (or subtask)!
     Examples to NEVER log as todos:
       * Reading/searching files, checking git status, adding an import
       * Fixing a typo, tweaking padding, renaming a local variable
       * Running format/lint/typecheck/tests or committing (these are verification
         steps of the parent task; record results via \`sch note <id>\`, not todos)
   - Speculative "maybe someday" ideas or distant keystroke-level plans:
     Do NOT hoard them in the active schedule; keep plans scoped to the active milestone.
   - 3-Question Litmus Test (create a Task ONLY if >= 2 are YES):
       (a) Does it deliver a verifiable outcome (behavior change, bug fix, decision, artifact)?
       (b) Would a human care to track, reprioritize, review, or verify it on the board?
       (c) Does it require multi-step effort (> ~10-15 min) OR cross a session/handoff boundary?

2. RIGHT-SIZED GRANULARITY (Goldilocks + INVEST):
   - Too big (> 1-2 days, or vague noun like "Build auth" / "Refactor backend"):
       Split into independent, deliverable Tasks under a Milestone (-M).
   - Cohesive single deliverable with 2-6 distinct checkpoints (e.g. one PR/feature):
       Create ONE Task + Subtasks (\`--parent\` / \`sch subtask add\`).
       NEVER split one feature into 5 micro-tasks ("Add button", "Wire click", "Run tests").
   - Check INVEST before creating: Independent · Negotiable · Valuable · Estimable · Small · Testable.

3. ANATOMY OF A HIGH-SIGNAL TODO (GTD Next Action + Linear Method):
   - Naming & Hierarchy:
       * Project (-P):   Short canonical name ("MinuteX", "jwork"). NEVER repeat in task titles.
       * Milestone (-M): Phase/version lives HERE ("M1 Auth", "M3 Cold Start"). Omit -M for ad-hoc work.
       * Task title:     Imperative verb-first outcome, ~4-10 words, NO "[M2-1]" or project prefix:
           GOOD: "Persist provider_session_id on cold start"
           BAD:  "jwork: [M3-1] Add column to sqlite and run tests"
   - Details (--details Markdown — Context & Acceptance):
       * Why  (Context): 1-2 lines on the problem or user/system value.
       * What (Scope):   Constraints, boundaries, or explicit non-goals.
       * Done (Verify):  Objective, testable acceptance criterion.
       * Logs:           \`sch note <id>\` appends timestamped progress entries here without touching \`plan\`.
   - Plan (--plan / --plan-file Markdown — Detailed AI Development Blueprint):
       * Architecture & interfaces: Data model, API contract, or key design tradeoffs.
       * Files to touch: Exact modules/files to create or modify.
       * Step-by-step execution: Concrete implementation checklist (Markdown \`- [ ]\`).
       * Verification plan: Exact build/test/smoke commands to run before handoff.

================================================================================
AUTONOMOUS AI EXECUTION LOOP (RECOMMENDED WORKFLOW)
================================================================================
  Step 1 — Scope & Plan (when starting a goal):
      Inspect existing active tasks first (\`sch list --filter active --json\`) to avoid duplicates.
      Create structured tasks atomically via \`sch plan\` (with concise titles, context details, AI plans & subtasks):
        echo '{"tasks":[{"title":"Add OAuth callback","details":"Handle state & PKCE","plan":"## Files\\n- src/auth/callback.ts\\n## Verify\\n- bun test","subtasks":["Route","Unit test"]}]}' | sch plan -P MinuteX -M "M1 Auth" --json

  Step 2 — Pick, Inspect Plan & Lock:
      Call \`sch next --json\` to get the highest-priority actionable task + \`task.plan\` + \`effectiveSkills\` + \`cursor.revisionSeq\` + \`task.updatedAt\`.
      If \`effectiveSkills.skills\` or \`effectiveSkills.rules\` is non-empty, load the referenced skills and follow all rules!
      If a non-trivial task has no \`task.plan\` yet, write a clear technical plan first before editing code:
        sch edit <id> --plan-file ./plan.md --if-unmodified-since <task.updatedAt> --json
      Transition to active with optimistic lock:
        sch start <id> --note "Starting implementation per plan" --if-unmodified-since <task.updatedAt> --json

  Step 3 — Execute Against Plan & Check for Human Edits:
      Follow \`task.plan\`, check off subtasks, and log verification evidence to \`details\` via \`sch note\`:
        sch subtask done <id> 1 --if-unmodified-since <updatedAt> --json
        sch note <id> "Tests passing locally (44/44)" --if-unmodified-since <updatedAt> --json
      Between steps (or before major actions), check if the human revised \`plan\`, changed priorities, or edited details:
        sch changes --since <cursor.revisionSeq> --json
      If ANY write returns \`CONFLICT_MODIFIED\`:
        STOP overwriting! Read \`error.details.latestTask\` (the human may have updated \`plan\` or \`details\`, added subtasks,
        blocked the task, or jumped a higher-priority task). Adapt immediately!

  Step 4 — Handoff (Review or Block):
      - Need human input / hit ambiguity / blocked:
          sch block <id> --note "Need Stripe webhook secret for staging" --json
      - Work complete & verified, ready for human sign-off:
          sch review <id> --note "PR ready; tsc/lint/tests passed" --json
      - Only mark \`done\` directly when the user explicitly authorized autonomous completion:
          sch done <id> --note "Deployed and verified HTTP 200" --json

Examples:
  sch next -P MinuteX --json
  sch start 4cbb2a83 --note "Investigating Safari WebAudio buffer" --json
  sch subtask add 4cbb2a83 "Add regression test for 48kHz PCM" --json
  sch subtask done 4cbb2a83 1 --json
  sch changes --since 42 --json
  sch review 4cbb2a83 --note "Fixed & verified; ready for review" --json
  sch block 4cbb2a83 --note "Waiting on product decision for fallback UX" --json
`;
