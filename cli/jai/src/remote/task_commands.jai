// Remote task CRUD & priority-queue CLI commands.

parse_single_task_envelope :: (resp: string, key: string, now_ms: s64, tz_offset_min: s64) -> Schedule_Task, bool {
    root, ok := json_parse(resp);
    if !ok || !root || root.kind != .OBJECT return .{}, false;
    tv := json_get(root, key);
    if !tv return .{}, false;
    task, t_ok := parse_task_from_json(tv, now_ms, tz_offset_min);
    return task, t_ok;
}

handle_remote_task_command :: (
    cmd: string,
    opts: Cli_Options,
    conn: Remote_Connection,
    now_ms: s64,
    tz_offset_min: s64,
) -> bool {
    if cmd == "list" {
        q_sb: String_Builder;
        first := true;
        add_q :: (sb: *String_Builder, first: *bool, k: string, v: string) {
            if v.count == 0 return;
            append(sb, ifx first.* then "?" else "&");
            first.* = false;
            print_to_builder(sb, "%=%", k, url_encode_component(v));
        }
        add_q(*q_sb, *first, "filter", opts.filter);
        add_q(*q_sb, *first, "status", opts.status);
        if opts.queued add_q(*q_sb, *first, "queued", "true");
        if opts.has_parent add_q(*q_sb, *first, "parentId", opts.parent);
        if opts.has_project add_q(*q_sb, *first, "project", opts.project);
        if opts.has_work_item add_q(*q_sb, *first, "workItem", opts.work_item);
        add_q(*q_sb, *first, "q", opts.query);

        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/tasks%", builder_to_string(*q_sb)), "", conn.token, opts.json);
        if opts.json {
            print("%\n", resp);
            return true;
        }
        root, ok := json_parse(resp);
        tasks: [..] Schedule_Task;
        if ok && root && root.kind == .OBJECT {
            arr := json_get(root, "tasks");
            if arr && arr.kind == .ARRAY {
                for arr.array_values {
                    t, t_ok := parse_task_from_json(it, now_ms, tz_offset_min);
                    if t_ok array_add(*tasks, t);
                }
            }
        }
        print("%\n", format_task_list(tasks, now_ms, tz_offset_min));
        return true;
    }

    if cmd == "projects" {
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/tasks", "", conn.token, opts.json);
        root, ok := json_parse(resp);
        tasks: [..] Schedule_Task;
        if ok && root && root.kind == .OBJECT {
            arr := json_get(root, "tasks");
            if arr && arr.kind == .ARRAY {
                for arr.array_values {
                    t, t_ok := parse_task_from_json(it, now_ms, tz_offset_min);
                    if t_ok array_add(*tasks, t);
                }
            }
        }
        emit_project_summaries(tasks, opts.json);
        return true;
    }

    if cmd == "add" {
        title := trim(opts.title);
        if title.count == 0 && opts.positionals.count > 1 {
            sb: String_Builder;
            for i: 1..opts.positionals.count - 1 {
                if i > 1 append(*sb, " ");
                append(*sb, opts.positionals[i]);
            }
            title = trim(builder_to_string(*sb));
        }
        if title.count == 0 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: title", opts.json);

        body_sb: String_Builder;
        append(*body_sb, "{\"title\":");
        json_append_escaped_string(*body_sb, title);
        if opts.has_deadline || !opts.has_parent {
            dl := ifx opts.has_deadline then opts.deadline else format_local_iso_date_from_ms(now_ms, tz_offset_min);
            append(*body_sb, ",\"deadline\":");
            json_append_escaped_string(*body_sb, dl);
        }
        if opts.status.count > 0 {
            append(*body_sb, ",\"status\":");
            json_append_escaped_string(*body_sb, opts.status);
        }
        if opts.has_parent && trim(opts.parent).count > 0 {
            append(*body_sb, ",\"parentId\":");
            json_append_escaped_string(*body_sb, trim(opts.parent));
        }
        if opts.has_project && trim(opts.project).count > 0 {
            append(*body_sb, ",\"project\":");
            json_append_escaped_string(*body_sb, trim(opts.project));
        }
        if opts.has_work_item && trim(opts.work_item).count > 0 {
            append(*body_sb, ",\"workItem\":");
            json_append_escaped_string(*body_sb, trim(opts.work_item));
        }
        if opts.has_details && trim(opts.details).count > 0 {
            append(*body_sb, ",\"details\":");
            json_append_escaped_string(*body_sb, trim(opts.details));
        }
        if opts.has_plan && trim(opts.plan).count > 0 {
            append(*body_sb, ",\"plan\":");
            json_append_escaped_string(*body_sb, trim(opts.plan));
        }
        if opts.has_skills && opts.skills.count > 0 {
            append(*body_sb, ",\"skills\":");
            append_skill_list_json(*body_sb, opts.skills);
        }
        if opts.has_skill_rules && trim(opts.skill_rules).count > 0 {
            append(*body_sb, ",\"skillRules\":");
            json_append_escaped_string(*body_sb, trim(opts.skill_rules));
        }
        if opts.has_skill_mode && trim(opts.skill_mode).count > 0 {
            append(*body_sb, ",\"skillMode\":");
            json_append_escaped_string(*body_sb, trim(opts.skill_mode));
        }
        if opts.jump append(*body_sb, ",\"jumpToFront\":true");
        append(*body_sb, "}");

        resp, _, _ := remote_http_request(conn.api_url, "POST", "/api/v1/tasks", builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Created: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "get" || cmd == "show" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/tasks/%", url_encode_component(opts.positionals[1])), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok {
            print("%\n", format_task_line(task, now_ms, tz_offset_min));
            print_effective_skills_from_envelope(resp);
            if task.details.count > 0 print("Details:\n%\n", task.details);
            if task.plan.count > 0 print("Plan:\n%\n", task.plan);
        } else print("%\n", resp);
        return true;
    }

    if cmd == "edit" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        if opts.title.count == 0 && !opts.has_deadline && opts.status.count == 0 && !opts.has_parent && !opts.has_project && !opts.has_work_item && !opts.has_details && !opts.has_plan && trim(opts.note).count == 0 && !opts.has_skills && !opts.has_skill_rules && !opts.has_skill_mode {
            emit_error_and_exit("MISSING_ARGUMENT", "Specify at least one of --title, --deadline, --status, --parent, --project, --milestone, --details, --plan/--plan-file, --note, --skill/--skills, --skill-rules, or --skill-mode", opts.json);
        }
        body_sb: String_Builder;
        append(*body_sb, "{");
        first := true;
        if opts.title.count > 0 {
            append(*body_sb, "\"title\":"); json_append_escaped_string(*body_sb, opts.title); first = false;
        }
        if opts.has_deadline {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"deadline\":"); json_append_escaped_string(*body_sb, opts.deadline); first = false;
        }
        if opts.status.count > 0 {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"status\":"); json_append_escaped_string(*body_sb, opts.status); first = false;
        }
        if opts.has_parent {
            if !first append(*body_sb, ",");
            if trim(opts.parent).count > 0 {
                append(*body_sb, "\"parentId\":"); json_append_escaped_string(*body_sb, trim(opts.parent));
            } else {
                append(*body_sb, "\"parentId\":null");
            }
            first = false;
        }
        if opts.has_project {
            if !first append(*body_sb, ",");
            if trim(opts.project).count > 0 {
                append(*body_sb, "\"project\":"); json_append_escaped_string(*body_sb, trim(opts.project));
            } else {
                append(*body_sb, "\"project\":null");
            }
            first = false;
        }
        if opts.has_work_item {
            if !first append(*body_sb, ",");
            if trim(opts.work_item).count > 0 {
                append(*body_sb, "\"workItem\":"); json_append_escaped_string(*body_sb, trim(opts.work_item));
            } else {
                append(*body_sb, "\"workItem\":null");
            }
            first = false;
        }
        if opts.has_details {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"details\":");
            json_append_escaped_string(*body_sb, trim(opts.details));
            first = false;
        }
        if opts.has_plan {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"plan\":");
            json_append_escaped_string(*body_sb, trim(opts.plan));
            first = false;
        }
        if trim(opts.note).count > 0 {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"note\":");
            json_append_escaped_string(*body_sb, trim(opts.note));
            first = false;
        }
        if opts.has_skills {
            if !first append(*body_sb, ",");
            if opts.skills.count > 0 {
                append(*body_sb, "\"skills\":");
                append_skill_list_json(*body_sb, opts.skills);
            } else {
                append(*body_sb, "\"skills\":null");
            }
            first = false;
        }
        if opts.has_skill_rules {
            if !first append(*body_sb, ",");
            if trim(opts.skill_rules).count > 0 {
                append(*body_sb, "\"skillRules\":");
                json_append_escaped_string(*body_sb, trim(opts.skill_rules));
            } else {
                append(*body_sb, "\"skillRules\":null");
            }
            first = false;
        }
        if opts.has_skill_mode {
            if !first append(*body_sb, ",");
            if trim(opts.skill_mode).count > 0 {
                append(*body_sb, "\"skillMode\":");
                json_append_escaped_string(*body_sb, trim(opts.skill_mode));
            } else {
                append(*body_sb, "\"skillMode\":null");
            }
            first = false;
        }
        if trim(opts.if_unmodified_since).count > 0 {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"ifUnmodifiedSince\":");
            json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
            first = false;
        }
        append(*body_sb, "}");
        resp, _, _ := remote_http_request(conn.api_url, "PATCH", sprint("/api/v1/tasks/%", url_encode_component(opts.positionals[1])), builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "status" {
        if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch status <id> <todo|in_progress|blocked|in_review|done>", opts.json);
        body_sb: String_Builder;
        append(*body_sb, "{\"status\":");
        json_append_escaped_string(*body_sb, opts.positionals[2]);
        if trim(opts.note).count > 0 {
            append(*body_sb, ",\"note\":");
            json_append_escaped_string(*body_sb, trim(opts.note));
        }
        if trim(opts.if_unmodified_since).count > 0 {
            append(*body_sb, ",\"ifUnmodifiedSince\":");
            json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
        }
        append(*body_sb, "}");
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/status", url_encode_component(opts.positionals[1])), builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Status updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "done" || cmd == "reopen" || cmd == "toggle" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        enc_id := url_encode_component(opts.positionals[1]);
        resp: string;
        if cmd == "done" {
            body_sb: String_Builder;
            append(*body_sb, "{\"status\":\"done\"");
            if trim(opts.note).count > 0 {
                append(*body_sb, ",\"note\":");
                json_append_escaped_string(*body_sb, trim(opts.note));
            }
            if trim(opts.if_unmodified_since).count > 0 {
                append(*body_sb, ",\"ifUnmodifiedSince\":");
                json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
            }
            append(*body_sb, "}");
            resp, _, _ = remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/status", enc_id), builder_to_string(*body_sb), conn.token, opts.json);
        } else {
            resp, _, _ = remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/toggle", enc_id), "{}", conn.token, opts.json);
        }
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "jump" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        pos := ifx opts.has_position then opts.position else 0;
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/jump", url_encode_component(opts.positionals[1])), sprint("{\"position\":%}", pos), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Queued: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "release" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/release", url_encode_component(opts.positionals[1])), "{}", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Restored to schedule: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "move" {
        if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch move <id> <up|down>", opts.json);
        dir := opts.positionals[2];
        delta := ifx dir == "up" then -1 else ifx dir == "down" then 1 else 0;
        if delta == 0 emit_error_and_exit("VALIDATION_ERROR", "Direction must be up or down", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/move", url_encode_component(opts.positionals[1])), sprint("{\"delta\":%}", delta), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Reordered: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "delete" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "DELETE", sprint("/api/v1/tasks/%", url_encode_component(opts.positionals[1])), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "deleted", now_ms, tz_offset_min);
        if ok print("Deleted: %\n", task.title);
        else print("%\n", resp);
        return true;
    }

    if cmd == "clear-completed" {
        resp, _, _ := remote_http_request(conn.api_url, "POST", "/api/v1/tasks/clear-completed", "{}", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        removed: s64 = 0;
        if ok && root && root.kind == .OBJECT {
            rc := json_get(root, "removedCount");
            if rc && rc.kind == .NUMBER removed = rc.number_value;
        }
        print("Cleared % completed task(s)\n", removed);
        return true;
    }

    if cmd == "stats" {
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/stats", "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            sv := json_get(root, "stats");
            if sv && sv.kind == .OBJECT {
                get_n :: (o: *Json_Value, k: string) -> s64 {
                    v := json_get(o, k);
                    return ifx v && v.kind == .NUMBER then v.number_value else 0;
                }
                s := Schedule_Stats.{
                    total = get_n(sv, "total"),
                    active = get_n(sv, "active"),
                    in_progress = get_n(sv, "inProgress"),
                    todo = get_n(sv, "todo"),
                    done = get_n(sv, "done"),
                    queued = get_n(sv, "queued"),
                    overdue = get_n(sv, "overdue"),
                    due_today = get_n(sv, "dueToday"),
                };
                print("%\n", format_stats_text(s));
                return true;
            }
        }
        print("%\n", resp);
        return true;
    }

    if cmd == "path" || cmd == "info" || cmd == "where" {
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/storage", "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            df, _ := json_get_string(root, "dataFile");
            src, _ := json_get_string(root, "source");
            print("Backend:   %\nData file: %\nSource:    %\n", conn.api_url, df, src);
            return true;
        }
        print("%\n", resp);
        return true;
    }

    return false;
}
