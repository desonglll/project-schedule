// Shared file storage for ~/.project-schedule/schedule.json (atomic write).

DATA_FILE_VERSION :: 1;

Data_File_Resolution :: struct {
    data_file:         string;
    default_data_file: string;
    config_file:       string;
    source:            string; // "flag" | "env" | "config" | "default"
}

Data_File_Info :: struct {
    data_file:         string;
    default_data_file: string;
    config_file:       string;
    source:            string;
    exists:            bool;
    task_count:        s64;
}

get_env_string :: (name: string) -> string, bool {
    #if OS == .WINDOWS {
        return "", false;
    } else {
        c_name := to_c_string(name);
        defer free(c_name);
        ptr := POSIX.getenv(c_name);
        if !ptr return "", false;
        return copy_string(to_string(ptr)), true;
    }
}

expand_user_path :: (raw_path: string) -> string {
    trimmed := trim(raw_path);
    if trimmed.count == 0 return "";
    if trimmed == "~" {
        home, ok := System.get_home_directory();
        if ok && home.count > 0 return trim_right(home, "/\\");
    }
    if trimmed.count >= 2 && trimmed[0] == #char "~" && (trimmed[1] == #char "/" || trimmed[1] == #char "\\") {
        home, ok := System.get_home_directory();
        if ok && home.count > 0 {
            return sprint("%/%", trim_right(home, "/\\"), slice(trimmed, 2, trimmed.count - 2));
        }
    }
    return copy_string(trimmed);
}

get_default_data_dir :: () -> string {
    home, home_ok := System.get_home_directory();
    if home_ok && home.count > 0 {
        return sprint("%/.project-schedule", trim_right(home, "/\\"));
    }
    return ".";
}

get_default_data_file_path :: () -> string {
    dir := get_default_data_dir();
    if dir == "." return "schedule.json";
    return sprint("%/schedule.json", dir);
}

get_config_file_path :: () -> string {
    env_cfg, env_ok := get_env_string("SCHEDULE_CONFIG_FILE");
    if env_ok && trim(env_cfg).count > 0 {
        return expand_user_path(env_cfg);
    }
    dir := get_default_data_dir();
    if dir == "." return "config.json";
    return sprint("%/config.json", dir);
}

read_configured_data_file :: (config_file: string) -> string, bool {
    if !File_Utilities.file_exists(config_file) return "", false;
    raw, read_ok := read_entire_file(config_file, log_errors = false);
    if !read_ok return "", false;
    root, parse_ok := json_parse(raw);
    if !parse_ok || !root || root.kind != .OBJECT return "", false;
    val, ok := json_get_string(root, "dataFile");
    if !ok || trim(val).count == 0 return "", false;
    return expand_user_path(val), true;
}

save_configured_data_file :: (next_path: string, now_ms: s64) -> string, string, bool {
    config_file := get_config_file_path();
    default_path := get_default_data_file_path();
    expanded := expand_user_path(next_path);
    resolved := ifx expanded.count > 0 then expanded else default_path;
    is_default := resolved == default_path;

    dir := path_strip_filename(config_file);
    if dir.count > 0 {
        clean_dir := trim_right(dir, "/\\");
        if clean_dir.count > 0 make_directory_if_it_does_not_exist(clean_dir, recursive = true);
    }

    sb: String_Builder;
    append(*sb, "{\n");
    if !is_default {
        append(*sb, "  \"dataFile\": ");
        json_append_escaped_string(*sb, resolved);
        append(*sb, ",\n");
    }
    append(*sb, "  \"updatedAt\": ");
    json_append_escaped_string(*sb, format_utc_iso_from_ms(now_ms));
    append(*sb, "\n}\n");

    pid: s64 = 0;
    #if OS != .WINDOWS {
        pid = cast(s64) POSIX.getpid();
    }
    tmp_path := sprint("%.%.%.tmp", config_file, pid, now_ms);
    if !write_entire_file(tmp_path, builder_to_string(*sb)) return resolved, "default", false;
    if !File_Utilities.atomic_file_replace_or_just_rename_if_destination_file_does_not_exist(tmp_path, config_file) {
        file_delete(tmp_path);
        return resolved, "default", false;
    }
    return resolved, (ifx is_default then "default" else "config"), true;
}

resolve_data_file_location :: (override_path: string) -> Data_File_Resolution {
    default_path := get_default_data_file_path();
    config_file := get_config_file_path();

    trimmed := trim(override_path);
    if trimmed.count > 0 {
        return .{ data_file = expand_user_path(trimmed), default_data_file = default_path, config_file = config_file, source = "flag" };
    }

    env_path, env_ok := get_env_string("SCHEDULE_DATA_FILE");
    if env_ok && trim(env_path).count > 0 {
        return .{ data_file = expand_user_path(env_path), default_data_file = default_path, config_file = config_file, source = "env" };
    }

    cfg_path, cfg_ok := read_configured_data_file(config_file);
    if cfg_ok && cfg_path.count > 0 {
        src := ifx cfg_path == default_path then "default" else "config";
        return .{ data_file = cfg_path, default_data_file = default_path, config_file = config_file, source = src };
    }

    return .{ data_file = default_path, default_data_file = default_path, config_file = config_file, source = "default" };
}

resolve_data_file_path :: (override_path: string) -> string {
    return resolve_data_file_location(override_path).data_file;
}

append_attachment_json :: (sb: *String_Builder, a: Task_Attachment, indent: string) {
    print_to_builder(sb, "%{\n", indent);
    print_to_builder(sb, "%  \"id\": ", indent); json_append_escaped_string(sb, a.id); append(sb, ",\n");
    print_to_builder(sb, "%  \"name\": ", indent); json_append_escaped_string(sb, a.name); append(sb, ",\n");
    print_to_builder(sb, "%  \"mimeType\": ", indent); json_append_escaped_string(sb, a.mime_type); append(sb, ",\n");
    print_to_builder(sb, "%  \"size\": %,\n", indent, a.size);
    print_to_builder(sb, "%  \"url\": ", indent); json_append_escaped_string(sb, a.url); append(sb, ",\n");
    if a.has_storage_file {
        print_to_builder(sb, "%  \"storageFileName\": ", indent); json_append_escaped_string(sb, a.storage_file_name); append(sb, ",\n");
    }
    if a.has_data_url {
        print_to_builder(sb, "%  \"dataUrl\": ", indent); json_append_escaped_string(sb, a.data_url); append(sb, ",\n");
    }
    print_to_builder(sb, "%  \"createdAt\": ", indent); json_append_escaped_string(sb, a.created_at); append(sb, "\n");
    print_to_builder(sb, "%}", indent);
}

append_task_json :: (sb: *String_Builder, t: Schedule_Task, indent: string) {
    print_to_builder(sb, "%{\n", indent);
    print_to_builder(sb, "%  \"id\": ", indent);
    json_append_escaped_string(sb, t.id);
    append(sb, ",\n");

    print_to_builder(sb, "%  \"title\": ", indent);
    json_append_escaped_string(sb, t.title);
    append(sb, ",\n");

    print_to_builder(sb, "%  \"deadline\": ", indent);
    json_append_escaped_string(sb, t.deadline);
    append(sb, ",\n");

    print_to_builder(sb, "%  \"status\": \"%\",\n", indent, status_to_string(t.status));
    print_to_builder(sb, "%  \"previousActiveStatus\": \"%\",\n", indent, status_to_string(t.previous_active_status));

    if t.has_queue_order && t.status != .DONE {
        print_to_builder(sb, "%  \"queueOrder\": %,\n", indent, t.queue_order);
    } else {
        print_to_builder(sb, "%  \"queueOrder\": null,\n", indent);
    }

    if t.has_parent_id && trim(t.parent_id).count > 0 {
        print_to_builder(sb, "%  \"parentId\": ", indent);
        json_append_escaped_string(sb, trim(t.parent_id));
        append(sb, ",\n");
    }

    if t.has_project && trim(t.project).count > 0 {
        print_to_builder(sb, "%  \"project\": ", indent);
        json_append_escaped_string(sb, trim(t.project));
        append(sb, ",\n");
    }

    if t.has_work_item && trim(t.work_item).count > 0 {
        print_to_builder(sb, "%  \"workItem\": ", indent);
        json_append_escaped_string(sb, trim(t.work_item));
        append(sb, ",\n");
    }

    if t.has_details && t.details.count > 0 {
        print_to_builder(sb, "%  \"details\": ", indent);
        json_append_escaped_string(sb, t.details);
        append(sb, ",\n");
    }

    if t.has_plan && t.plan.count > 0 {
        print_to_builder(sb, "%  \"plan\": ", indent);
        json_append_escaped_string(sb, t.plan);
        append(sb, ",\n");
    }

    if t.subtasks.count > 0 {
        print_to_builder(sb, "%  \"subtasks\": [\n", indent);
        sub_indent := sprint("%    ", indent);
        for t.subtasks {
            print_to_builder(sb, "%{\n", sub_indent);
            print_to_builder(sb, "%  \"id\": ", sub_indent); json_append_escaped_string(sb, it.id); append(sb, ",\n");
            print_to_builder(sb, "%  \"title\": ", sub_indent); json_append_escaped_string(sb, it.title); append(sb, ",\n");
            print_to_builder(sb, "%  \"completed\": %,\n", sub_indent, ifx it.completed then "true" else "false");
            print_to_builder(sb, "%  \"createdAt\": ", sub_indent); json_append_escaped_string(sb, it.created_at); append(sb, "\n");
            print_to_builder(sb, "%}", sub_indent);
            if it_index < t.subtasks.count - 1 append(sb, ",");
            append(sb, "\n");
        }
        print_to_builder(sb, "%  ],\n", indent);
    }

    if t.attachments.count > 0 {
        print_to_builder(sb, "%  \"attachments\": [\n", indent);
        att_indent := sprint("%    ", indent);
        for t.attachments {
            append_attachment_json(sb, it, att_indent);
            if it_index < t.attachments.count - 1 append(sb, ",");
            append(sb, "\n");
        }
        print_to_builder(sb, "%  ],\n", indent);
    }

    print_to_builder(sb, "%  \"createdAt\": ", indent);
    json_append_escaped_string(sb, t.created_at);
    append(sb, ",\n");

    print_to_builder(sb, "%  \"updatedAt\": ", indent);
    json_append_escaped_string(sb, t.updated_at);
    append(sb, ",\n");

    print_to_builder(sb, "%  \"completedAt\": ", indent);
    if t.has_completed_at {
        json_append_escaped_string(sb, t.completed_at);
    } else {
        append(sb, "null");
    }
    append(sb, "\n");
    print_to_builder(sb, "%}", indent);
}

parse_task_from_json :: (v: *Json_Value, now_ms: s64, tz_offset_min: s64) -> Schedule_Task, bool {
    t: Schedule_Task;
    if !v || v.kind != .OBJECT return t, false;

    id, ok1 := json_get_string(v, "id");
    title, ok2 := json_get_string(v, "title");
    raw_deadline, ok3 := json_get_string(v, "deadline");
    status_str, ok4 := json_get_string(v, "status");
    prev_str, ok5 := json_get_string(v, "previousActiveStatus");
    created_at, ok6 := json_get_string(v, "createdAt");
    updated_at, ok7 := json_get_string(v, "updatedAt");
    if !ok1 || !ok2 || !ok3 || !ok4 || !ok5 || !ok6 || !ok7 return t, false;

    status, st_ok := parse_task_status(status_str);
    prev_status, prev_ok := parse_task_status(prev_str);
    if !st_ok || !prev_ok || prev_status == .DONE return t, false;

    norm_deadline, dl_ok := normalize_deadline_input(raw_deadline, now_ms, tz_offset_min);
    if !dl_ok return t, false;

    t.id = id;
    t.title = title;
    t.deadline = norm_deadline;
    t.status = status;
    t.previous_active_status = prev_status;
    t.created_at = created_at;
    t.updated_at = updated_at;

    q := json_get(v, "queueOrder");
    if q && q.kind == .NUMBER && q.number_value >= 0 {
        t.has_queue_order = true;
        t.queue_order = q.number_value;
    }

    comp := json_get(v, "completedAt");
    if comp && comp.kind == .STRING && comp.string_value.count > 0 {
        t.has_completed_at = true;
        t.completed_at = comp.string_value;
    }

    pid_str, pid_ok := json_get_string(v, "parentId");
    if pid_ok && trim(pid_str).count > 0 {
        t.has_parent_id = true;
        t.parent_id = trim(pid_str);
    }

    proj, proj_ok := json_get_string(v, "project");
    if proj_ok && trim(proj).count > 0 {
        t.has_project = true;
        t.project = trim(proj);
    }

    wi, wi_ok := json_get_string(v, "workItem");
    if wi_ok && trim(wi).count > 0 {
        t.has_work_item = true;
        t.work_item = trim(wi);
    }

    det := json_get(v, "details");
    if det && det.kind == .STRING && det.string_value.count > 0 {
        t.has_details = true;
        t.details = det.string_value;
    }

    pl := json_get(v, "plan");
    if pl && pl.kind == .STRING && pl.string_value.count > 0 {
        t.has_plan = true;
        t.plan = pl.string_value;
    }

    subs := json_get(v, "subtasks");
    if subs && subs.kind == .ARRAY {
        for subs.array_values {
            if !it || it.kind != .OBJECT continue;
            sid, sok1 := json_get_string(it, "id");
            stitle, sok2 := json_get_string(it, "title");
            screated, sok3 := json_get_string(it, "createdAt");
            scomp := json_get(it, "completed");
            if !sok1 || !sok2 || !sok3 || !scomp || scomp.kind != .BOOL continue;
            array_add(*t.subtasks, Task_Subtask.{
                id = sid,
                title = stitle,
                completed = scomp.bool_value,
                created_at = screated,
            });
        }
    }

    atts := json_get(v, "attachments");
    if atts && atts.kind == .ARRAY {
        for atts.array_values {
            if !it || it.kind != .OBJECT continue;
            aid, aok1 := json_get_string(it, "id");
            aname, aok2 := json_get_string(it, "name");
            amime, aok3 := json_get_string(it, "mimeType");
            aurl, aok4 := json_get_string(it, "url");
            acreated, aok5 := json_get_string(it, "createdAt");
            asize := json_get(it, "size");
            if !aok1 || !aok2 || !aok3 || !aok4 || !aok5 || !asize || asize.kind != .NUMBER continue;
            att := Task_Attachment.{
                id = aid,
                name = aname,
                mime_type = amime,
                size = asize.number_value,
                url = aurl,
                created_at = acreated,
            };
            sfn, sfn_ok := json_get_string(it, "storageFileName");
            if sfn_ok && sfn.count > 0 {
                att.has_storage_file = true;
                att.storage_file_name = sfn;
            }
            durl, durl_ok := json_get_string(it, "dataUrl");
            if durl_ok && durl.count > 0 {
                att.has_data_url = true;
                att.data_url = durl;
            }
            array_add(*t.attachments, att);
        }
    }

    return t, true;
}

write_tasks_to_file :: (file_path: string, tasks: [] Schedule_Task, now_ms: s64, tz_offset_min: s64) -> bool {
    normalize_queue_orders(tasks, tz_offset_min);

    dir := path_strip_filename(file_path);
    if dir.count > 0 {
        clean_dir := trim_right(dir, "/\\");
        if clean_dir.count > 0 {
            make_directory_if_it_does_not_exist(clean_dir, recursive = true);
        }
    }

    sb: String_Builder;
    append(*sb, "{\n");
    print_to_builder(*sb, "  \"version\": %,\n", DATA_FILE_VERSION);
    append(*sb, "  \"updatedAt\": ");
    json_append_escaped_string(*sb, format_utc_iso_from_ms(now_ms));
    append(*sb, ",\n");
    append(*sb, "  \"tasks\": [\n");
    for tasks {
        append_task_json(*sb, it, "    ");
        if it_index < tasks.count - 1 append(*sb, ",");
        append(*sb, "\n");
    }
    append(*sb, "  ]\n}\n");

    content := builder_to_string(*sb);
    pid: s64 = 0;
    #if OS != .WINDOWS {
        pid = cast(s64) POSIX.getpid();
    }
    tmp_path := sprint("%.%.%.tmp", file_path, pid, now_ms);
    if !write_entire_file(tmp_path, content) return false;
    if !File_Utilities.atomic_file_replace_or_just_rename_if_destination_file_does_not_exist(tmp_path, file_path) {
        file_delete(tmp_path);
        return false;
    }
    return true;
}

try_parse_tasks_file :: (file_path: string, now_ms: s64, tz_offset_min: s64) -> [..] Schedule_Task, bool {
    result: [..] Schedule_Task;
    raw, read_ok := read_entire_file(file_path, log_errors = false);
    if !read_ok return result, false;

    root, parse_ok := json_parse(raw);
    if !parse_ok || !root || root.kind != .OBJECT return result, false;

    ver := json_get(root, "version");
    tasks_val := json_get(root, "tasks");
    if !ver || ver.kind != .NUMBER || ver.number_value != DATA_FILE_VERSION || !tasks_val || tasks_val.kind != .ARRAY {
        return result, false;
    }

    for tasks_val.array_values {
        task, ok := parse_task_from_json(it, now_ms, tz_offset_min);
        if ok array_add(*result, task);
    }
    migrate_legacy_subtasks(*result);
    normalize_queue_orders(result, tz_offset_min);
    return result, true;
}

inspect_data_file_location :: (override_path: string, now_ms: s64, tz_offset_min: s64) -> Data_File_Info {
    loc := resolve_data_file_location(override_path);
    info := Data_File_Info.{
        data_file = loc.data_file,
        default_data_file = loc.default_data_file,
        config_file = loc.config_file,
        source = loc.source,
        exists = false,
        task_count = 0,
    };
    if File_Utilities.file_exists(loc.data_file) {
        info.exists = true;
        tasks, ok := try_parse_tasks_file(loc.data_file, now_ms, tz_offset_min);
        if ok info.task_count = tasks.count;
    }
    return info;
}

read_tasks_from_file :: (
    file_path: string,
    now_ms: s64,
    tz_offset_min: s64,
    source: string = "default",
    json_mode: bool = false,
) -> [..] Schedule_Task {
    if !File_Utilities.file_exists(file_path) {
        if source == "default" {
            legacy_path := "data/schedule.json";
            if File_Utilities.file_exists(legacy_path) {
                migrated, mig_ok := try_parse_tasks_file(legacy_path, now_ms, tz_offset_min);
                if mig_ok {
                    write_tasks_to_file(file_path, migrated, now_ms, tz_offset_min);
                    return migrated;
                }
            }
        }
        starter := create_starter_tasks(now_ms, tz_offset_min);
        write_tasks_to_file(file_path, starter, now_ms, tz_offset_min);
        return starter;
    }

    parsed, ok := try_parse_tasks_file(file_path, now_ms, tz_offset_min);
    if ok return parsed;

    emit_error_and_exit(
        "CORRUPT_DATA_FILE",
        sprint("Data file is invalid or corrupted (refusing to overwrite): %", file_path),
        json_mode,
    );
    return parsed;
}
