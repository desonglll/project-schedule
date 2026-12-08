// Terminal human-readable formatters and --json output encoders.

format_task_line :: (task: Schedule_Task, now_ms: s64, tz_offset_min: s64) -> string {
    checkbox := "[ ]";
    if task.status == .DONE checkbox = "[x]";
    else if task.status == .IN_PROGRESS checkbox = "[~]";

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
    sb: String_Builder;
    for tasks {
        append(*sb, format_task_line(it, now_ms, tz_offset_min));
        if it_index < tasks.count - 1 append(*sb, "\n");
    }
    return builder_to_string(*sb);
}

format_stats_text :: (s: Schedule_Stats) -> string {
    return sprint(
        "Total: % | Active: % | Done: %\nIn Progress: % | To Do: % | Queued: %\nDue Today: % | Overdue: %",
        s.total,
        s.active,
        s.done,
        s.in_progress,
        s.todo,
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
        "{\n  \"stats\": {\n    \"total\": %,\n    \"active\": %,\n    \"inProgress\": %,\n    \"todo\": %,\n    \"done\": %,\n    \"queued\": %,\n    \"overdue\": %,\n    \"dueToday\": %\n  }\n}",
        s.total,
        s.active,
        s.in_progress,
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
sch (Jai native) — Project Schedule CLI (human & AI-agent friendly task scheduler)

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
                         Options: --deadline <YYYY-MM-DD|iso|+2h|+30m|+3d> (optional, default: today)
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
  login                  Log in to a remote backend and save token (--url <url> [--username <u>] [--password <p>] [--default])
  register               Create an account on a remote backend and save token (--url <url> [--username <u>] [--password <p>] [--default])
  logout                 Revoke & remove saved session (--url <url>)
  whoami                 Show current remote backend & authenticated user
  log [--limit N]        Show Git-style change history from remote backend
  remote [use|clear]     List saved backends, set default remote (remote use <url>), or revert to local (remote clear)
  serve                  Start the local Web UI & REST API server (--port 3456 --host 127.0.0.1 --web <dir>)
                         Daemon: sch --daemon [--open] | sch serve status | stop | restart | logs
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
  2. Read before writing: run `sch list --filter active --json` before adding to avoid duplicates.
  3. Keep task titles brief; write detailed requirements, context, and implementation plans in `--details` (Markdown).
  4. Omit --deadline unless a real deadline exists (defaults to today); prefer +2h, +3d, or YYYY-MM-DD.
  5. Use -P <project> and optional -M <milestone> for classification; clear via `sch edit <id> -M ""`.
  6. Filter direct (non-milestone) tasks under a project with `-P <project> -M __none__`.
  7. Use --jump only for genuine top-priority interruptions; release when no longer P0.
  8. Check `sch whoami --json` to verify local vs remote backend; every remote write logs a revision (`sch log`).

Examples:
  sch add "Fix Safari audio clipping" -P MinuteX -M "M2 Audio" --details "Repro on Safari 18, clamp buffer, add test" --json
  sch add "Patch nginx gzip header" -P Infra --deadline +2h --jump --json
  sch list -P MinuteX -M "M2 Audio" --filter active --json
  sch list -P MinuteX -M __none__ --json
  sch edit 4cbb2a83 -P MinuteX -M "M3 Billing" --json
  sch status 4cbb2a83 in_progress --json
  sch login --url https://todo.sd-machine.online --default
  sch update --check --json
END;
