// Local file-backed task commands (list, projects, add, get, edit, status, done, jump, release, move, delete, clear-completed, stats).

resolve_or_exit :: (tasks: [] Schedule_Task, id_or_prefix: string, json_mode: bool) -> s64 {
    idx, res := resolve_task_index(tasks, id_or_prefix);
    if res == .FOUND return idx;
    if res == .AMBIGUOUS {
        emit_error_and_exit("AMBIGUOUS_TASK_ID", sprint("Task ID prefix \"%\" matched multiple tasks; provide a longer ID", id_or_prefix), json_mode);
    }
    emit_error_and_exit("TASK_NOT_FOUND", sprint("Task not found: %", id_or_prefix), json_mode);
    return -1;
}

Project_Summary :: struct {
    name:   string;
    total:  s64;
    active: s64;
    done:   s64;
}

emit_project_summaries :: (tasks: [] Schedule_Task, json_mode: bool) {
    summaries: [..] Project_Summary;
    for tasks {
        if !it.has_project || trim(it.project).count == 0 continue;
        pname := trim(it.project);
        found_idx: s64 = -1;
        for s, si: summaries {
            if s.name == pname { found_idx = si; break; }
        }
        if found_idx < 0 {
            array_add(*summaries, .{
                name = pname,
                total = 1,
                active = ifx it.status == .DONE then 0 else 1,
                done = ifx it.status == .DONE then 1 else 0,
            });
        } else {
            summaries[found_idx].total += 1;
            if it.status == .DONE summaries[found_idx].done += 1;
            else summaries[found_idx].active += 1;
        }
    }

    if json_mode {
        sb: String_Builder;
        append(*sb, "{\n  \"projects\": [\n");
        for summaries {
            append(*sb, "    {\"name\": ");
            json_append_escaped_string(*sb, it.name);
            print_to_builder(*sb, ", \"active\": %, \"done\": %, \"total\": %}", it.active, it.done, it.total);
            if it_index < summaries.count - 1 append(*sb, ",");
            append(*sb, "\n");
        }
        print_to_builder(*sb, "  ],\n  \"count\": %\n}\n", summaries.count);
        write_string(builder_to_string(*sb));
        return;
    }

    if summaries.count == 0 {
        print("No project groups yet (assign one via `sch add \"...\" -P <project>`).\n");
        return;
    }
    for summaries {
        print("% | active: % | done: % | total: %\n", it.name, it.active, it.done, it.total);
    }
}

handle_edit_task :: (
    opts: Cli_Options,
    id: string,
    loc: Data_File_Resolution,
    now_ms: s64,
    tz_offset_min: s64,
) {
    if opts.title.count == 0 && !opts.has_deadline && opts.status.count == 0 && !opts.has_parent && !opts.has_project && !opts.has_work_item && !opts.has_details && !opts.has_plan && trim(opts.note).count == 0 {
        emit_error_and_exit("MISSING_ARGUMENT", "Specify at least one of --title, --deadline, --status, --parent, --project, --milestone, --details, --plan/--plan-file, or --note", opts.json);
    }
    tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
    idx := resolve_or_exit(tasks, id, opts.json);
    assert_task_unmodified_or_exit(tasks[idx], opts.if_unmodified_since, opts.json);
    now_iso := format_utc_iso_from_ms(now_ms);
    target := *tasks[idx];

    if opts.title.count > 0 {
        t := trim(opts.title);
        if t.count == 0 emit_error_and_exit("VALIDATION_ERROR", "Task title cannot be empty", opts.json);
        target.title = t;
        target.updated_at = now_iso;
    }
    if opts.has_deadline {
        norm, ok := normalize_deadline_input(opts.deadline, now_ms, tz_offset_min);
        if !ok emit_error_and_exit("VALIDATION_ERROR", "Invalid deadline format", opts.json);
        target.deadline = norm;
        target.updated_at = now_iso;
    }
    if opts.status.count > 0 {
        st, ok := parse_task_status(opts.status);
        if !ok emit_error_and_exit("VALIDATION_ERROR", "status must be todo, in_progress, or done", opts.json);
        transition_task_status(target, st, now_iso);
    }
    if opts.has_parent {
        p := trim(opts.parent);
        if p.count > 0 {
            pidx := resolve_or_exit(tasks, p, opts.json);
            if tasks[pidx].id == target.id emit_error_and_exit("VALIDATION_ERROR", "A task cannot be its own parent", opts.json);
            if tasks[pidx].has_parent_id emit_error_and_exit("VALIDATION_ERROR", "Subtasks cannot be nested more than 1 level deep", opts.json);
            target.has_parent_id = true;
            target.parent_id = tasks[pidx].id;
            target.has_queue_order = false;
            target.queue_order = 0;
        } else {
            target.has_parent_id = false;
            target.parent_id = "";
        }
        target.updated_at = now_iso;
    }
    if opts.has_project {
        p := trim(opts.project);
        target.has_project = p.count > 0;
        target.project = p;
        target.updated_at = now_iso;
    }
    if opts.has_work_item {
        w := trim(opts.work_item);
        target.has_work_item = w.count > 0;
        target.work_item = w;
        target.updated_at = now_iso;
    }
    if opts.has_details {
        d := trim(opts.details);
        target.has_details = d.count > 0;
        target.details = d;
        target.updated_at = now_iso;
    }
    if opts.has_plan {
        pl := trim(opts.plan);
        target.has_plan = pl.count > 0;
        target.plan = pl;
        target.updated_at = now_iso;
    }
    if trim(opts.note).count > 0 {
        append_task_note(target, opts.note, now_ms, tz_offset_min, now_iso);
    }

    target_id := target.id;
    write_tasks_to_file(loc.data_file, tasks, now_ms, tz_offset_min);
    final_idx := resolve_or_exit(tasks, target_id, opts.json);
    final_task := tasks[final_idx];

    if opts.json print("%\n", encode_single_task_envelope("task", final_task));
    else print("Updated: %\n", format_task_line(final_task, now_ms, tz_offset_min));
}

looks_like_semver_tag :: (s: string) -> bool {
    if s.count < 5 return false;
    check := ifx s[0] == #char "v" || s[0] == #char "V" then slice(s, 1, s.count - 1) else s;
    parts := split(check, ".");
    if parts.count < 3 return false;
    _, ok1 := string_to_int(parts[0]);
    _, ok2 := string_to_int(parts[1]);
    return ok1 && ok2;
}


handle_local_task_command :: (
    cmd: string,
    opts: Cli_Options,
    loc: Data_File_Resolution,
    now_ms: s64,
    tz_offset_min: s64,
) -> bool {
    data_file := loc.data_file;
    now_iso := format_utc_iso_from_ms(now_ms);

    if cmd == "list" {
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        sort_tasks_for_schedule(tasks, tz_offset_min);

        filtered: [..] Schedule_Task;
        q_lower := to_lower_copy(trim(opts.query));
        proj_lower := to_lower_copy(trim(opts.project));
        wi_lower := to_lower_copy(trim(opts.work_item));
        for tasks {
            if opts.status.count > 0 {
                st, ok := parse_task_status(opts.status);
                if ok && it.status != st continue;
            }
            if opts.filter == "active" && it.status == .DONE continue;
            if opts.filter == "in_progress" && it.status != .IN_PROGRESS continue;
            if opts.filter == "blocked" && it.status != .BLOCKED continue;
            if opts.filter == "in_review" && it.status != .IN_REVIEW continue;
            if opts.filter == "todo" && it.status != .TODO continue;
            if opts.filter == "done" && it.status != .DONE continue;
            if opts.queued && !is_task_queued(it) continue;
            if opts.has_parent && trim(opts.parent).count > 0 {
                pf := trim(opts.parent);
                if pf == "__none__" {
                    if it.has_parent_id continue;
                } else {
                    pidx := resolve_or_exit(tasks, pf, opts.json);
                    if !it.has_parent_id || it.parent_id != tasks[pidx].id continue;
                }
            }
            if opts.has_project && proj_lower.count > 0 {
                if proj_lower == "__none__" {
                    if it.has_project && trim(it.project).count > 0 continue;
                } else if !it.has_project || to_lower_copy(trim(it.project)) != proj_lower {
                    continue;
                }
            }
            if opts.has_work_item && wi_lower.count > 0 {
                if wi_lower == "__none__" {
                    if it.has_work_item && trim(it.work_item).count > 0 continue;
                } else if !it.has_work_item || to_lower_copy(trim(it.work_item)) != wi_lower {
                    continue;
                }
            }
            if q_lower.count > 0 {
                title_lower := to_lower_copy(it.title);
                found, _ := contains(title_lower, q_lower);
                if !found continue;
            }
            array_add(*filtered, it);
        }

        if opts.json print("%\n", encode_tasks_envelope(filtered));
        else print("%\n", format_task_list(filtered, now_ms, tz_offset_min));
        return true;
    }

    if cmd == "projects" {
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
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

        norm_dl: string;
        if opts.has_deadline {
            if trim(opts.deadline).count == 0 emit_error_and_exit("VALIDATION_ERROR", "Deadline cannot be empty", opts.json);
            dl_ok: bool;
            norm_dl, dl_ok = normalize_deadline_input(opts.deadline, now_ms, tz_offset_min);
            if !dl_ok emit_error_and_exit("VALIDATION_ERROR", "Invalid deadline format", opts.json);
        } else {
            norm_dl = format_local_iso_date_from_ms(now_ms, tz_offset_min);
        }

        active_status := Task_Status.TODO;
        if opts.status.count > 0 {
            st, ok := parse_task_status(opts.status);
            if !ok || st == .DONE emit_error_and_exit("VALIDATION_ERROR", "Initial status must be todo or in_progress", opts.json);
            active_status = st;
        }

        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        has_parent_link := false;
        resolved_parent_id := "";
        parent_deadline := "";
        parent_project := "";
        parent_work_item := "";
        if opts.has_parent && trim(opts.parent).count > 0 {
            pidx := resolve_or_exit(tasks, trim(opts.parent), opts.json);
            if tasks[pidx].has_parent_id {
                emit_error_and_exit("VALIDATION_ERROR", "Subtasks cannot be nested more than 1 level deep", opts.json);
            }
            has_parent_link = true;
            resolved_parent_id = tasks[pidx].id;
            parent_deadline = tasks[pidx].deadline;
            if tasks[pidx].has_project parent_project = tasks[pidx].project;
            if tasks[pidx].has_work_item parent_work_item = tasks[pidx].work_item;
        }
        if !opts.has_deadline && has_parent_link && parent_deadline.count > 0 {
            norm_dl = parent_deadline;
        }
        new_id := generate_task_id();
        proj_clean := ifx opts.has_project then trim(opts.project) else parent_project;
        wi_clean := ifx opts.has_work_item then trim(opts.work_item) else parent_work_item;
        det_clean := trim(opts.details);
        plan_clean := trim(opts.plan);
        new_task := Schedule_Task.{
            id = new_id,
            title = title,
            deadline = norm_dl,
            status = active_status,
            previous_active_status = active_status,
            has_queue_order = ifx has_parent_link then false else opts.jump,
            queue_order = 0,
            has_parent_id = has_parent_link,
            parent_id = resolved_parent_id,
            has_project = proj_clean.count > 0,
            project = proj_clean,
            has_work_item = wi_clean.count > 0,
            work_item = wi_clean,
            has_details = opts.has_details && det_clean.count > 0,
            details = det_clean,
            has_plan = opts.has_plan && plan_clean.count > 0,
            plan = plan_clean,
            created_at = now_iso,
            updated_at = now_iso,
            has_completed_at = false,
            completed_at = "",
        };
        add_task_with_queue_handling(*tasks, new_task, tz_offset_min);
        write_tasks_to_file(data_file, tasks, now_ms, tz_offset_min);

        idx := resolve_or_exit(tasks, new_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[idx]));
        else print("Created: %\n", format_task_line(tasks[idx], now_ms, tz_offset_min));
        return true;
    }

    if cmd == "get" || cmd == "show" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[idx]));
        else {
            print("%\n", format_task_line(tasks[idx], now_ms, tz_offset_min));
            if tasks[idx].details.count > 0 print("Details:\n%\n", tasks[idx].details);
            if tasks[idx].plan.count > 0 print("Plan:\n%\n", tasks[idx].plan);
        }
        return true;
    }

    if cmd == "edit" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        handle_edit_task(opts, opts.positionals[1], loc, now_ms, tz_offset_min);
        return true;
    }


    if cmd == "status" {
        if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch status <id> <todo|in_progress|blocked|in_review|done>", opts.json);
        st, ok := parse_task_status(opts.positionals[2]);
        if !ok emit_error_and_exit("VALIDATION_ERROR", "status must be todo, in_progress, blocked, in_review, or done", opts.json);
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        assert_task_unmodified_or_exit(tasks[idx], opts.if_unmodified_since, opts.json);
        target_id := tasks[idx].id;
        transition_task_status(*tasks[idx], st, now_iso);
        if trim(opts.note).count > 0 append_task_note(*tasks[idx], opts.note, now_ms, tz_offset_min, now_iso);
        write_tasks_to_file(data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Status updated: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
        return true;
    }

    if cmd == "done" || cmd == "reopen" || cmd == "toggle" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        assert_task_unmodified_or_exit(tasks[idx], opts.if_unmodified_since, opts.json);
        target_id := tasks[idx].id;
        if cmd == "done" {
            transition_task_status(*tasks[idx], .DONE, now_iso);
            if trim(opts.note).count > 0 append_task_note(*tasks[idx], opts.note, now_ms, tz_offset_min, now_iso);
        } else {
            toggle_task_completion(*tasks[idx], now_iso);
        }
        write_tasks_to_file(data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Updated: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
        return true;
    }

    if cmd == "jump" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        target_id := tasks[idx].id;
        pos := ifx opts.has_position then opts.position else 0;
        jump_task_in_queue(tasks, target_id, pos, now_iso, tz_offset_min);
        write_tasks_to_file(data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Queued: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
        return true;
    }

    if cmd == "release" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        target_id := tasks[idx].id;
        release_task_from_queue(tasks, target_id, now_iso, tz_offset_min);
        write_tasks_to_file(data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Restored to schedule: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
        return true;
    }

    if cmd == "move" {
        if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch move <id> <up|down>", opts.json);
        dir := opts.positionals[2];
        delta: s64 = 0;
        if dir == "up" delta = -1;
        else if dir == "down" delta = 1;
        else emit_error_and_exit("VALIDATION_ERROR", "Direction must be up or down", opts.json);

        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        target_id := tasks[idx].id;
        ok := move_queued_task(tasks, target_id, delta, now_iso, tz_offset_min);
        if !ok emit_error_and_exit("TASK_NOT_QUEUED", "Task is not in the priority queue; jump it first before moving", opts.json);
        write_tasks_to_file(data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Reordered: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
        return true;
    }

    if cmd == "delete" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        deleted := tasks[idx];
        kept: [..] Schedule_Task;
        for tasks {
            if it.id == deleted.id continue;
            if it.has_parent_id && it.parent_id == deleted.id continue;
            array_add(*kept, it);
        }
        write_tasks_to_file(data_file, kept, now_ms, tz_offset_min);
        if opts.json print("%\n", encode_single_task_envelope("deleted", deleted));
        else print("Deleted: %\n", deleted.title);
        return true;
    }

    if cmd == "clear-completed" {
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        is_completed_parent :: (all: [] Schedule_Task, pid: string) -> bool {
            for all if it.id == pid return !it.has_parent_id && it.status == .DONE;
            return false;
        }
        remaining: [..] Schedule_Task;
        for tasks {
            if !it.has_parent_id && it.status == .DONE continue;
            if it.has_parent_id && is_completed_parent(tasks, it.parent_id) continue;
            array_add(*remaining, it);
        }
        removed := tasks.count - remaining.count;
        write_tasks_to_file(data_file, remaining, now_ms, tz_offset_min);
        if opts.json print("%\n", encode_clear_completed_envelope(removed, remaining));
        else print("Cleared % completed task(s)\n", removed);
        return true;
    }

    if cmd == "stats" {
        tasks := read_tasks_from_file(data_file, now_ms, tz_offset_min, loc.source, opts.json);
        stats := compute_stats(tasks, now_ms, tz_offset_min);
        if opts.json print("%\n", encode_stats_envelope(stats));
        else print("%\n", format_stats_text(stats));
        return true;
    }

    return false;
}
