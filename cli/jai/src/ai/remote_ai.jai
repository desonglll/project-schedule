// AI autonomous execution & human-in-the-loop collaboration commands for sch-jai:
// next, start, block, review, note, subtask, changes, plan, and --if-unmodified-since guard.

read_all_stdin :: () -> string {
    #if OS == .WINDOWS {
        return "";
    } else {
        out: [..] u8;
        chunk: [4096] u8;
        while true {
            n := POSIX.read(0, chunk.data, cast(u64) chunk.count);
            if n <= 0 break;
            prev := out.count;
            array_resize(*out, prev + n);
            memcpy(out.data + prev, chunk.data, n);
        }
        res: string;
        res.data = out.data;
        res.count = out.count;
        return res;
    }
}

assert_task_unmodified_or_exit :: (task: Schedule_Task, expected_updated_at: string, json_mode: bool) {
    expected := trim(expected_updated_at);
    if expected.count == 0 return;
    if task.updated_at != expected && compare_strings(task.updated_at, expected) > 0 {
        msg := sprint("Task \"%\" was modified at % (expected %). Inspect latestTask and adapt before retrying.", task.title, task.updated_at, expected);
        if json_mode {
            sb: String_Builder;
            append(*sb, "{\"error\":{\"code\":\"CONFLICT_MODIFIED\",\"message\":");
            json_append_escaped_string(*sb, msg);
            append(*sb, ",\"details\":{\"expectedUpdatedAt\":");
            json_append_escaped_string(*sb, expected);
            append(*sb, ",\"actualUpdatedAt\":");
            json_append_escaped_string(*sb, task.updated_at);
            append(*sb, ",\"latestTask\":");
            append_task_json(*sb, task, "");
            append(*sb, "}}}\n");
            write_string(builder_to_string(*sb), to_standard_error = true);
            exit(1);
        } else {
            emit_error_and_exit("CONFLICT_MODIFIED", msg, false);
        }
    }
}

handle_remote_ai_command :: (
    cmd: string,
    opts: Cli_Options,
    conn: Remote_Connection,
    now_ms: s64,
    tz_offset_min: s64,
) -> bool {
    if cmd == "next" {
        q_sb: String_Builder;
        first := true;
        add_q :: (sb: *String_Builder, first: *bool, k: string, v: string) {
            if v.count == 0 return;
            append(sb, ifx first.* then "?" else "&");
            first.* = false;
            print_to_builder(sb, "%=%", k, url_encode_component(v));
        }
        if opts.has_project add_q(*q_sb, *first, "project", opts.project);
        if opts.has_work_item add_q(*q_sb, *first, "milestone", opts.work_item);
        if opts.todo_only add_q(*q_sb, *first, "includeInProgress", "false");

        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/tasks/next%", builder_to_string(*q_sb)), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok {
            print("Next: %\n", format_task_line(task, now_ms, tz_offset_min));
            print_effective_skills_from_envelope(resp);
            if task.plan.count > 0 print("Plan:\n%\n", task.plan);
            print("Updated: %\n", task.updated_at);
        } else print("No actionable tasks.\n");
        return true;
    }

    if cmd == "start" || cmd == "block" || cmd == "review" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        target_status := ifx cmd == "start" then "in_progress" else ifx cmd == "block" then "blocked" else "in_review";
        note := trim(opts.note);
        if note.count == 0 && opts.positionals.count > 2 {
            sb_n: String_Builder;
            for i: 2..opts.positionals.count - 1 {
                if i > 2 append(*sb_n, " ");
                append(*sb_n, opts.positionals[i]);
            }
            note = trim(builder_to_string(*sb_n));
        }
        body_sb: String_Builder;
        append(*body_sb, "{\"status\":");
        json_append_escaped_string(*body_sb, target_status);
        if note.count > 0 {
            append(*body_sb, ",\"note\":");
            json_append_escaped_string(*body_sb, note);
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

    if cmd == "note" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch note <id> \"<text>\"", opts.json);
        note := trim(opts.note);
        if note.count == 0 && opts.positionals.count > 2 {
            sb_n: String_Builder;
            for i: 2..opts.positionals.count - 1 {
                if i > 2 append(*sb_n, " ");
                append(*sb_n, opts.positionals[i]);
            }
            note = trim(builder_to_string(*sb_n));
        }
        if note.count == 0 emit_error_and_exit("MISSING_ARGUMENT", "Note text cannot be empty", opts.json);
        body_sb: String_Builder;
        append(*body_sb, "{\"note\":");
        json_append_escaped_string(*body_sb, note);
        if trim(opts.if_unmodified_since).count > 0 {
            append(*body_sb, ",\"ifUnmodifiedSince\":");
            json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
        }
        append(*body_sb, "}");
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/note", url_encode_component(opts.positionals[1])), builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Note appended: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "subtask" {
        if opts.positionals.count < 4 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch subtask <add|done|undone|toggle|rm> <task-id> <title|index>", opts.json);
        op := to_lower_copy(trim(opts.positionals[1]));
        if op != "add" && op != "done" && op != "undone" && op != "toggle" && op != "rm" {
            emit_error_and_exit("VALIDATION_ERROR", "Subtask op must be add, done, undone, toggle, or rm", opts.json);
        }
        sb_arg: String_Builder;
        for i: 3..opts.positionals.count - 1 {
            if i > 3 append(*sb_arg, " ");
            append(*sb_arg, opts.positionals[i]);
        }
        arg := trim(builder_to_string(*sb_arg));
        body_sb: String_Builder;
        append(*body_sb, "{\"op\":");
        json_append_escaped_string(*body_sb, op);
        if op == "add" {
            append(*body_sb, ",\"title\":");
            json_append_escaped_string(*body_sb, arg);
            if opts.has_details && trim(opts.details).count > 0 {
                append(*body_sb, ",\"details\":");
                json_append_escaped_string(*body_sb, trim(opts.details));
            }
            if opts.has_plan && trim(opts.plan).count > 0 {
                append(*body_sb, ",\"plan\":");
                json_append_escaped_string(*body_sb, trim(opts.plan));
            }
            if opts.has_deadline && trim(opts.deadline).count > 0 {
                append(*body_sb, ",\"deadline\":");
                json_append_escaped_string(*body_sb, trim(opts.deadline));
            }
            if opts.status.count > 0 {
                append(*body_sb, ",\"status\":");
                json_append_escaped_string(*body_sb, opts.status);
            }
        } else {
            append(*body_sb, ",\"target\":");
            json_append_escaped_string(*body_sb, arg);
        }
        if trim(opts.if_unmodified_since).count > 0 {
            append(*body_sb, ",\"ifUnmodifiedSince\":");
            json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
        }
        append(*body_sb, "}");
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/subtasks", url_encode_component(opts.positionals[2])), builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Subtasks updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "changes" {
        since := trim(opts.since);
        if since.count == 0 && opts.positionals.count > 1 since = trim(opts.positionals[1]);
        endpoint := ifx since.count > 0 then sprint("/api/v1/changes?since=%", url_encode_component(since)) else "/api/v1/changes";
        resp, _, _ := remote_http_request(conn.api_url, "GET", endpoint, "", conn.token, opts.json);
        print("%\n", resp);
        return true;
    }

    if cmd == "plan" {
        raw_json: string;
        if opts.positionals.count > 1 && opts.positionals[1] != "-" {
            content, read_ok := read_entire_file(opts.positionals[1], log_errors = false);
            if !read_ok emit_error_and_exit("FILE_NOT_FOUND", sprint("Could not read plan file: %", opts.positionals[1]), opts.json);
            raw_json = content;
        } else {
            raw_json = read_all_stdin();
        }
        if trim(raw_json).count == 0 emit_error_and_exit("MISSING_ARGUMENT", "Provide a JSON file path or pipe JSON via stdin", opts.json);

        // If default -P / -M provided, inject into tasks that lack them via JSON parse + rebuild
        payload := raw_json;
        if opts.has_project || opts.has_work_item {
            root, p_ok := json_parse(raw_json);
            if p_ok && root {
                arr: *Json_Value = null;
                if root.kind == .ARRAY arr = root;
                else if root.kind == .OBJECT arr = json_get(root, "tasks");
                if arr && arr.kind == .ARRAY {
                    sb: String_Builder;
                    append(*sb, "{\"tasks\":[");
                    for arr.array_values {
                        if it_index > 0 append(*sb, ",");
                        if !it || it.kind != .OBJECT { append(*sb, "{}"); continue; }
                        append(*sb, "{");
                        first_f := true;
                        has_p := false;
                        has_m := false;
                        for f: it.object_fields {
                            if f.key == "project" has_p = true;
                            if f.key == "milestone" || f.key == "workItem" has_m = true;
                            if !first_f append(*sb, ",");
                            first_f = false;
                            json_append_escaped_string(*sb, f.key);
                            append(*sb, ":");
                            json_append_value(*sb, f.value);
                        }
                        if opts.has_project && !has_p && trim(opts.project).count > 0 {
                            if !first_f append(*sb, ",");
                            first_f = false;
                            append(*sb, "\"project\":");
                            json_append_escaped_string(*sb, trim(opts.project));
                        }
                        if opts.has_work_item && !has_m && trim(opts.work_item).count > 0 {
                            if !first_f append(*sb, ",");
                            append(*sb, "\"workItem\":");
                            json_append_escaped_string(*sb, trim(opts.work_item));
                        }
                        append(*sb, "}");
                    }
                    append(*sb, "]}");
                    payload = builder_to_string(*sb);
                }
            }
        }
        resp, _, _ := remote_http_request(conn.api_url, "POST", "/api/v1/tasks/batch", payload, conn.token, opts.json);
        print("%\n", resp);
        return true;
    }

    return false;
}

json_append_value :: (sb: *String_Builder, v: *Json_Value) {
    if !v || v.kind == .NULL { append(sb, "null"); return; }
    if v.kind == .BOOL { append(sb, ifx v.bool_value then "true" else "false"); return; }
    if v.kind == .NUMBER { print_to_builder(sb, "%", v.number_value); return; }
    if v.kind == .STRING { json_append_escaped_string(sb, v.string_value); return; }
    if v.kind == .ARRAY {
        append(sb, "[");
        for v.array_values {
            if it_index > 0 append(sb, ",");
            json_append_value(sb, it);
        }
        append(sb, "]");
        return;
    }
    if v.kind == .OBJECT {
        append(sb, "{");
        for v.object_fields {
            if it_index > 0 append(sb, ",");
            json_append_escaped_string(sb, it.key);
            append(sb, ":");
            json_append_value(sb, it.value);
        }
        append(sb, "}");
    }
}
