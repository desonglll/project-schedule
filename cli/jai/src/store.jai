// Shared file storage for ~/.project-schedule/schedule.json (atomic write).

DATA_FILE_VERSION :: 1;

Data_File_Resolution :: struct {
    data_file:         string;
    default_data_file: string;
    source:            string; // "flag" | "env" | "default"
}

Data_File_Info :: struct {
    data_file:         string;
    default_data_file: string;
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

get_default_data_file_path :: () -> string {
    home, home_ok := System.get_home_directory();
    if home_ok && home.count > 0 {
        return sprint("%/.project-schedule/schedule.json", trim_right(home, "/\\"));
    }
    return "schedule.json";
}

resolve_data_file_location :: (override_path: string) -> Data_File_Resolution {
    default_path := get_default_data_file_path();
    trimmed := trim(override_path);
    if trimmed.count > 0 {
        return .{ data_file = copy_string(trimmed), default_data_file = default_path, source = "flag" };
    }

    env_path, env_ok := get_env_string("SCHEDULE_DATA_FILE");
    if env_ok && trim(env_path).count > 0 {
        return .{ data_file = trim(env_path), default_data_file = default_path, source = "env" };
    }

    return .{ data_file = default_path, default_data_file = default_path, source = "default" };
}

resolve_data_file_path :: (override_path: string) -> string {
    return resolve_data_file_location(override_path).data_file;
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
    normalize_queue_orders(result, tz_offset_min);
    return result, true;
}

inspect_data_file_location :: (override_path: string, now_ms: s64, tz_offset_min: s64) -> Data_File_Info {
    loc := resolve_data_file_location(override_path);
    info := Data_File_Info.{
        data_file = loc.data_file,
        default_data_file = loc.default_data_file,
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
