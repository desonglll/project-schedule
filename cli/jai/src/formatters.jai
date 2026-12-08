// Terminal human-readable formatters and --json output encoders.

format_task_line :: (task: Schedule_Task, now_ms: s64, tz_offset_min: s64) -> string {
    checkbox := "[ ]";
    if task.status == .DONE checkbox = "[x]";
    else if task.status == .IN_PROGRESS checkbox = "[~]";
    else if task.status == .BLOCKED checkbox = "[!]";
    else if task.status == .IN_REVIEW checkbox = "[?]";

    queue_tag := ifx is_task_queued(task) then sprint(" #%", task.queue_order + 1) else "";
    meta := describe_deadline(task.deadline, now_ms, tz_offset_min);
    short_id := ifx task.id.count > 10 then slice(task.id, 0, 8) else task.id;
    has_p := task.has_project && task.project.count > 0;
    has_w := task.has_work_item && task.work_item.count > 0;
    scope_tag := "";
    if has_p && has_w scope_tag = sprint("[% / %] ", task.project, task.work_item);
    else if has_p scope_tag = sprint("[%] ", task.project);
    else if has_w scope_tag = sprint("[%] ", task.work_item);
    return sprint(
        "%% % | % (%) | % | %%",
        checkbox,
        queue_tag,
        short_id,
        meta.compact_label,
        meta.relative_label,
        status_to_label(task.status),
        scope_tag,
        task.title,
    );
}

format_task_list :: (tasks: [] Schedule_Task, now_ms: s64, tz_offset_min: s64) -> string {
    if tasks.count == 0 return "No matching tasks.";
    has_id :: (all: [] Schedule_Task, id: string) -> bool {
        for all if it.id == id return true;
        return false;
    }
    sb: String_Builder;
    first_line := true;
    for parent: tasks {
        if parent.has_parent_id && has_id(tasks, parent.parent_id) continue;
        child_total: s64 = 0;
        child_done: s64 = 0;
        for c: tasks {
            if c.has_parent_id && c.parent_id == parent.id {
                child_total += 1;
                if c.status == .DONE child_done += 1;
            }
        }
        if !first_line append(*sb, "\n");
        first_line = false;
        append(*sb, format_task_line(parent, now_ms, tz_offset_min));
        if child_total > 0 {
            print_to_builder(*sb, " (%/% subtasks)", child_done, child_total);
        }
        for c: tasks {
            if c.has_parent_id && c.parent_id == parent.id {
                append(*sb, "\n  ↳ ");
                append(*sb, format_task_line(c, now_ms, tz_offset_min));
            }
        }
    }
    return builder_to_string(*sb);
}

format_stats_text :: (s: Schedule_Stats) -> string {
    return sprint(
        "Total: % | Active: % | Done: %\nTo Do: % | In Progress: % | Blocked: % | In Review: % | Queued: %\nDue Today: % | Overdue: %",
        s.total,
        s.active,
        s.done,
        s.todo,
        s.in_progress,
        s.blocked,
        s.in_review,
        s.queued,
        s.due_today,
        s.overdue,
    );
}

encode_single_task_envelope :: (key: string, task: Schedule_Task) -> string {
    sb: String_Builder;
    print_to_builder(*sb, "{\n  \"%\": ", key);
    append_task_json(*sb, task, "  ");
    append(*sb, "\n}");
    return builder_to_string(*sb);
}

encode_tasks_envelope :: (tasks: [] Schedule_Task) -> string {
    sb: String_Builder;
    append(*sb, "{\n  \"tasks\": [\n");
    for tasks {
        append_task_json(*sb, it, "    ");
        if it_index < tasks.count - 1 append(*sb, ",");
        append(*sb, "\n");
    }
    print_to_builder(*sb, "  ],\n  \"count\": %\n}", tasks.count);
    return builder_to_string(*sb);
}

encode_clear_completed_envelope :: (removed: s64, tasks: [] Schedule_Task) -> string {
    sb: String_Builder;
    print_to_builder(*sb, "{\n  \"removedCount\": %,\n  \"tasks\": [\n", removed);
    for tasks {
        append_task_json(*sb, it, "    ");
        if it_index < tasks.count - 1 append(*sb, ",");
        append(*sb, "\n");
    }
    append(*sb, "  ]\n}");
    return builder_to_string(*sb);
}

encode_data_file_info_envelope :: (info: Data_File_Info) -> string {
    sb: String_Builder;
    append(*sb, "{\n  \"dataFile\": ");
    json_append_escaped_string(*sb, info.data_file);
    append(*sb, ",\n  \"defaultDataFile\": ");
    json_append_escaped_string(*sb, info.default_data_file);
    append(*sb, ",\n  \"configFile\": ");
    json_append_escaped_string(*sb, info.config_file);
    append(*sb, ",\n  \"source\": ");
    json_append_escaped_string(*sb, info.source);
    print_to_builder(*sb, ",\n  \"exists\": %,\n  \"taskCount\": %\n}", ifx info.exists then "true" else "false", info.task_count);
    return builder_to_string(*sb);
}

encode_data_file_switch_envelope :: (info: Data_File_Info, migrated: bool) -> string {
    sb: String_Builder;
    append(*sb, "{\n  \"dataFile\": ");
    json_append_escaped_string(*sb, info.data_file);
    append(*sb, ",\n  \"defaultDataFile\": ");
    json_append_escaped_string(*sb, info.default_data_file);
    append(*sb, ",\n  \"configFile\": ");
    json_append_escaped_string(*sb, info.config_file);
    append(*sb, ",\n  \"source\": ");
    json_append_escaped_string(*sb, info.source);
    print_to_builder(
        *sb,
        ",\n  \"migrated\": %,\n  \"exists\": %,\n  \"taskCount\": %\n}",
        ifx migrated then "true" else "false",
        ifx info.exists then "true" else "false",
        info.task_count,
    );
    return builder_to_string(*sb);
}

format_data_file_info_text :: (info: Data_File_Info) -> string {
    exists_label := ifx info.exists then sprint("yes (% tasks)", info.task_count) else "no (will initialize on first command)";
    return sprint(
        "Data file: %\nDefault:   %\nConfig:    %\nSource:    %\nExists:    %\nSet path:  sch path set <path>  |  sch path reset",
        info.data_file,
        info.default_data_file,
        info.config_file,
        info.source,
        exists_label,
    );
}

encode_stats_envelope :: (s: Schedule_Stats) -> string {
    return sprint(
        "{\n  \"stats\": {\n    \"total\": %,\n    \"active\": %,\n    \"inProgress\": %,\n    \"blocked\": %,\n    \"inReview\": %,\n    \"todo\": %,\n    \"done\": %,\n    \"queued\": %,\n    \"overdue\": %,\n    \"dueToday\": %\n  }\n}",
        s.total,
        s.active,
        s.in_progress,
        s.blocked,
        s.in_review,
        s.todo,
        s.done,
        s.queued,
        s.overdue,
        s.due_today,
    );
}

emit_error_and_exit :: (code: string, message: string, json_mode: bool) {
    if json_mode {
        sb: String_Builder;
        append(*sb, "{\"error\":{\"code\":");
        json_append_escaped_string(*sb, code);
        append(*sb, ",\"message\":");
        json_append_escaped_string(*sb, message);
        append(*sb, "}}\n");
        write_string(builder_to_string(*sb), to_standard_error = true);
    } else {
        write_string(sprint("Error [%]: %\n", code, message), to_standard_error = true);
    }
    exit(1);
}

CLI_HELP_TEXT :: #string END
sch (Jai native) — Project Schedule CLI (human & AI-agent collaborative execution scheduler)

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
                               Options: --deadline <YYYY-MM-DD|iso|+2h|+30m|+3d> (optional, default: today or parent's deadline)
                                        --parent <parentTaskId>  --project, -P <name>  --milestone, -M <name>
                                        --details <markdown>  --status todo|in_progress|blocked|in_review  --jump
  get <id>                     Show a single task (supports unique ID prefix)
  edit <id>                    Update a task (--title <text>  --deadline <when>  --status <status>
                                              --parent <id|"">  --project, -P <name|"">  --milestone, -M <name|"">
                                              --details <md|"">  --note <log>  --if-unmodified-since <iso>)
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
  next                         Pick the single highest-priority actionable task + sync cursor
                               (descends into actionable child subtasks automatically; skips blocked/in_review/done)
                               Options: --project, -P <name>  --milestone, -M <name>  --parent <id>  --todo-only
  plan [file.json]             Batch-create tasks + first-class subtasks atomically from JSON file or stdin
                               Options: --project, -P <defaultProject>  --milestone, -M <defaultMilestone>
                               JSON shape: [{"title":"...","deadline":"+2d","details":"...","subtasks":["step 1",{"title":"step 2","details":"..."}]}]
  note <id> "<text>"           Non-destructively append a timestamped progress note to task.details [--if-unmodified-since <iso>]
  subtask <op> <parentId> <arg> Manage first-class child subtasks (max 1 level): op = add | done | undone | toggle | rm
                               For add: accepts --details <md> --deadline <when> --status <status>.
                               Subtasks are full tasks: you can also run start/block/review/done/note/edit directly on <subtaskId>!
  changes --since <seq|iso>    Detect human edits / new P0 tasks since last revisionSeq or ISO timestamp (returns revisions & changedTasks)

Sync, Remote, Storage & Server Commands:
  path [set <p>|reset]         Inspect, set, or reset the local data file path
  login / register / logout    Authenticate with a remote backend (--url <url> [--default])
  whoami                       Show active backend & authenticated user
  log [--limit N]              Show Git-style revision history from remote backend
  remote [use <url>|clear]     Manage saved backends and default remote
  serve                        Start Web UI & REST API server (--port 3456 --host 127.0.0.1 --web <dir>)
                               Daemon: sch --daemon [--open] | sch serve status | stop | restart | logs
  update [vX.Y.Z]              Check for and install sch updates (--check / --force / --out <path>)

  (Flag aliases: --group / -G / --work-item -> --milestone / -M; --desc -> --details.)

================================================================================
DESIGN PHILOSOPHY & TAXONOMY (AI AGENT SKILL GUIDE)
================================================================================
Project Schedule is a calm human+AI execution hub built on 4 principles:
  1. Deadline drives automatic schedule order (overdue -> today -> soon -> upcoming).
  2. Priority queue (--jump -> #1, #2, ...) is reserved for true P0 interruptions; release when urgency passes.
  3. 5-State Human-in-the-Loop Lifecycle:
       todo        -> Ready in backlog
       in_progress -> Actively executing
       blocked     -> Waiting on human decision, credentials, or external blocker (explain via --note)
       in_review   -> Execution complete; awaiting human verification on the Kanban Board / Web UI
       done        -> Verified & finished
  4. Shared live workspace: humans edit plans/statuses on the Web Kanban Board while AI executes via CLI.
     AI MUST watch for human changes and never blindly overwrite human edits.

Canonical 4-Level Hierarchy:
  Project        (-P / --project)    Top-level product, repository, or workstream
    └─ Milestone (-M / --milestone)  Optional phase, version, or feature group (tracks done/total)
         └─ Task                     Executable deliverable with deadline, status & queue rank
              └─ Subtask             Atomic checklist step inside a task (no independent deadline)

Naming & Numbering Conventions (CRITICAL):
  - Project:
      Short canonical name or code-prefixed name: e.g. "MinuteX", "P1-MinuteX", "Infra".
      NEVER repeat the project name inside task titles.
  - Milestone:
      Carry phase / milestone numbering HERE: "M<n> <Topic>" (e.g. "M1 Auth", "M2 Audio", "v1.8 Release").
      Omit -M for ad-hoc bugs/chores so they hang directly under the Project (Project -> Task -> Subtask).
  - Task:
      Keep titles SHORT and scannable (verb-first, ~4-10 words, NO redundant "minutex:" or "M2-1" prefixes!).
      Put detailed context, acceptance criteria, and execution plans in --details (Markdown):
        GOOD: sch add "Fix Safari audio clipping" -P MinuteX -M "M2 Audio" --details "Clamp PCM buffer & add test"
        BAD:  sch add "minutex: [M2-1] Fix Safari audio waveform clipping when buffer overflows and add unit tests"
  - Subtask:
      Short, binary-verifiable steps managed via `sch subtask add/done <id> ...`.

================================================================================
AUTONOMOUS AI EXECUTION LOOP (RECOMMENDED WORKFLOW)
================================================================================
  Step 1 — Plan (when starting a goal):
      Inspect existing active tasks first (`sch list --filter active --json`) to avoid duplicates.
      Create structured tasks atomically via `sch plan` (with concise titles, Markdown details & subtasks):
        echo '{"tasks":[{"title":"Add OAuth callback","details":"Handle state & PKCE","subtasks":["Route","Unit test"]}]}' | sch plan -P MinuteX -M "M1 Auth" --json

  Step 2 — Pick & Lock:
      Call `sch next --json` to get the highest-priority actionable task + `cursor.revisionSeq` + `task.updatedAt`.
      Transition to active with optimistic lock:
        sch start <id> --note "Starting implementation" --if-unmodified-since <task.updatedAt> --json

  Step 3 — Execute & Check for Human Edits:
      As you finish each step, check off subtasks and log brief progress:
        sch subtask done <id> 1 --if-unmodified-since <updatedAt> --json
        sch note <id> "Tests passing locally (44/44)" --if-unmodified-since <updatedAt> --json
      Between steps (or before major actions), check if the human changed priorities or edited instructions:
        sch changes --since <cursor.revisionSeq> --json
      If ANY write returns `CONFLICT_MODIFIED`:
        STOP overwriting! Read `error.details.latestTask` (the human may have updated details, added subtasks,
        blocked the task, or jumped a higher-priority task). Adapt your plan immediately!

  Step 4 — Handoff (Review or Block):
      - Need human input / hit ambiguity / blocked:
          sch block <id> --note "Need Stripe webhook secret for staging" --json
      - Work complete & verified, ready for human sign-off:
          sch review <id> --note "PR ready; tsc/lint/tests passed" --json
      - Only mark `done` directly when the user explicitly authorized autonomous completion:
          sch done <id> --note "Deployed and verified HTTP 200" --json

Examples:
  sch next -P MinuteX --json
  sch start 4cbb2a83 --note "Investigating Safari WebAudio buffer" --json
  sch subtask add 4cbb2a83 "Add regression test for 48kHz PCM" --json
  sch subtask done 4cbb2a83 1 --json
  sch changes --since 42 --json
  sch review 4cbb2a83 --note "Fixed & verified; ready for review" --json
  sch block 4cbb2a83 --note "Waiting on product decision for fallback UX" --json
END;
