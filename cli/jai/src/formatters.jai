// Terminal human-readable formatters and --json output encoders.

format_task_line :: (task: Schedule_Task, now_ms: s64, tz_offset_min: s64) -> string {
    checkbox := "[ ]";
    if task.status == .DONE checkbox = "[x]";
    else if task.status == .IN_PROGRESS checkbox = "[~]";

    queue_tag := ifx is_task_queued(task) then sprint(" #%", task.queue_order + 1) else "";
    meta := describe_deadline(task.deadline, now_ms, tz_offset_min);
    short_id := ifx task.id.count > 10 then slice(task.id, 0, 8) else task.id;
    return sprint(
        "%% % | % (%) | % | %",
        checkbox,
        queue_tag,
        short_id,
        meta.compact_label,
        meta.relative_label,
        status_to_zh_label(task.status),
        task.title,
    );
}

format_task_list :: (tasks: [] Schedule_Task, now_ms: s64, tz_offset_min: s64) -> string {
    if tasks.count == 0 return "暂无匹配的排期任务。";
    sb: String_Builder;
    for tasks {
        append(*sb, format_task_line(it, now_ms, tz_offset_min));
        if it_index < tasks.count - 1 append(*sb, "\n");
    }
    return builder_to_string(*sb);
}

format_stats_text :: (s: Schedule_Stats) -> string {
    return sprint(
        "总计: % | 未完成: % | 已完成: %\n进行中: % | 待开始: % | 插队优先: %\n今日到期: % | 已逾期: %",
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
    // Inline object indented by 2 spaces
    append(*sb, "{\n");
    append(*sb, "    \"id\": "); json_append_escaped_string(*sb, task.id); append(*sb, ",\n");
    append(*sb, "    \"title\": "); json_append_escaped_string(*sb, task.title); append(*sb, ",\n");
    append(*sb, "    \"deadline\": "); json_append_escaped_string(*sb, task.deadline); append(*sb, ",\n");
    print_to_builder(*sb, "    \"status\": \"%\",\n", status_to_string(task.status));
    print_to_builder(*sb, "    \"previousActiveStatus\": \"%\",\n", status_to_string(task.previous_active_status));
    if task.has_queue_order && task.status != .DONE {
        print_to_builder(*sb, "    \"queueOrder\": %,\n", task.queue_order);
    } else {
        append(*sb, "    \"queueOrder\": null,\n");
    }
    append(*sb, "    \"createdAt\": "); json_append_escaped_string(*sb, task.created_at); append(*sb, ",\n");
    append(*sb, "    \"updatedAt\": "); json_append_escaped_string(*sb, task.updated_at); append(*sb, ",\n");
    append(*sb, "    \"completedAt\": ");
    if task.has_completed_at json_append_escaped_string(*sb, task.completed_at);
    else append(*sb, "null");
    append(*sb, "\n  }\n}");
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
        write_string(sprint("错误 [%]: %\n", code, message), to_standard_error = true);
    }
    exit(1);
}

CLI_HELP_TEXT :: #string END
sch (Jai native) — Project Schedule CLI (项目排期命令行工具，支持人类与 AI 调用)

用法:
  sch <command> [args] [options]

全局选项:
  --json                 以结构化 JSON 输出（推荐 AI 调用）
  --data <path>          指定本地数据文件（默认 ~/.project-schedule/schedule.json 或 SCHEDULE_DATA_FILE）
  -v, --version          显示版本号
  -h, --help             显示帮助信息

命令列表:
  list                   列出排期任务（默认按插队优先 + 截止时间升序）
                         选项: --filter all|active|in_progress|todo|done  --status <status>  --queued  --q <关键词>
  add <title>            新建任务
                         选项: --deadline <YYYY-MM-DD|iso|+2h|+30m|+3d> (必填)  --status todo|in_progress  --jump
  get <id>               查看单条任务详情（支持唯一 ID 前缀）
  edit <id>              编辑任务（--title <标题>  --deadline <时间>  --status <状态>）
  status <id> <status>   变更状态（todo | in_progress | done）
  done <id>              标记为已完成
  reopen <id>            重新打开任务（恢复为完成前的状态）
  toggle <id>            切换完成 Checkbox
  jump <id>              将任务插队（--position <0-based>，默认 0 首位）
  release <id>           取消插队，恢复按截止时间自动排期
  move <id> <up|down>    在插队优先队列内上移/下移一位
  delete <id>            删除任务
  clear-completed        清理所有已完成任务
  stats                  查看排期统计摘要
  path [set <p>|reset]   查看、设置或重置自定义数据文件路径（持久化到 config.json）
  update [vX.Y.Z]        检查并升级 sch 到最新版本（支持 --check / --force / --out <路径>）

示例:
  sch add "联调支付回调" --deadline +2h --jump --json
  sch add "提交周报" --deadline 2026-12-12 --json
  sch list --filter active --json
  sch status starter-2 in_progress --json
  sch update --check --json
END;
