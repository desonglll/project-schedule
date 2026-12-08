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
