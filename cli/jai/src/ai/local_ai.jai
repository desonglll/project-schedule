// Local file-backed AI autonomous loop commands (next/start/block/review/note/subtask/changes/plan).

handle_local_ai_command :: (
    cmd: string,
    opts: Cli_Options,
    loc: Data_File_Resolution,
    now_ms: s64,
    tz_offset_min: s64,
) -> bool {
    now_iso := format_utc_iso_from_ms(now_ms);

    if cmd == "next" {
        tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
        sort_tasks_for_schedule(tasks, tz_offset_min);

        proj_lower := to_lower_copy(trim(opts.project));
        wi_lower := to_lower_copy(trim(opts.work_item));
        scoped: [..] Schedule_Task;
        todo_cnt: s64 = 0; ip_cnt: s64 = 0; blk_cnt: s64 = 0; rev_cnt: s64 = 0;
        for tasks {
            if opts.has_project && proj_lower.count > 0 {
                if proj_lower == "__none__" {
                    if it.has_project && trim(it.project).count > 0 continue;
                } else if !it.has_project || to_lower_copy(trim(it.project)) != proj_lower continue;
            }
            if opts.has_work_item && wi_lower.count > 0 {
                if wi_lower == "__none__" {
                    if it.has_work_item && trim(it.work_item).count > 0 continue;
                } else if !it.has_work_item || to_lower_copy(trim(it.work_item)) != wi_lower continue;
            }
            array_add(*scoped, it);
            if it.status == .TODO todo_cnt += 1;
            else if it.status == .IN_PROGRESS ip_cnt += 1;
            else if it.status == .BLOCKED blk_cnt += 1;
            else if it.status == .IN_REVIEW rev_cnt += 1;
        }
        parent_filter := "";
        if opts.has_parent && trim(opts.parent).count > 0 {
            pidx := resolve_or_exit(tasks, trim(opts.parent), opts.json);
            parent_filter = tasks[pidx].id;
        }
        idx := pick_next_actionable_index(scoped, !opts.todo_only, parent_filter);
        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"task\": ");
            if idx >= 0 append_task_json(*sb, scoped[idx], "  ");
            else append(*sb, "null");
            print_to_builder(*sb, ",\n  \"counts\": {\"todo\": %, \"inProgress\": %, \"blocked\": %, \"inReview\": %},\n  \"cursor\": {\"updatedAt\": ", todo_cnt, ip_cnt, blk_cnt, rev_cnt);
            if idx >= 0 json_append_escaped_string(*sb, scoped[idx].updated_at);
            else append(*sb, "null");
            append(*sb, ", \"revisionSeq\": null, \"checkedAt\": ");
            json_append_escaped_string(*sb, now_iso);
            append(*sb, "}\n}\n");
            write_string(builder_to_string(*sb));
        } else if idx >= 0 {
            print("Next: %\n", format_task_line(scoped[idx], now_ms, tz_offset_min));
            if scoped[idx].plan.count > 0 print("Plan:\n%\n", scoped[idx].plan);
            print("Updated: %\n", scoped[idx].updated_at);
        } else {
            print("No actionable tasks (blocked: %, in_review: %).\n", blk_cnt, rev_cnt);
        }
        return true;
    }

    if cmd == "start" || cmd == "block" || cmd == "review" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        target_status := ifx cmd == "start" then Task_Status.IN_PROGRESS else ifx cmd == "block" then Task_Status.BLOCKED else Task_Status.IN_REVIEW;
        note := trim(opts.note);
        if note.count == 0 && opts.positionals.count > 2 {
            sb_n: String_Builder;
            for i: 2..opts.positionals.count - 1 {
                if i > 2 append(*sb_n, " ");
                append(*sb_n, opts.positionals[i]);
            }
            note = trim(builder_to_string(*sb_n));
        }
        tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        assert_task_unmodified_or_exit(tasks[idx], opts.if_unmodified_since, opts.json);
        target_id := tasks[idx].id;
        transition_task_status(*tasks[idx], target_status, now_iso);
        if note.count > 0 append_task_note(*tasks[idx], note, now_ms, tz_offset_min, now_iso);
        write_tasks_to_file(loc.data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Status updated: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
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
        tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[1], opts.json);
        assert_task_unmodified_or_exit(tasks[idx], opts.if_unmodified_since, opts.json);
        target_id := tasks[idx].id;
        append_task_note(*tasks[idx], note, now_ms, tz_offset_min, now_iso);
        write_tasks_to_file(loc.data_file, tasks, now_ms, tz_offset_min);
        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json print("%\n", encode_single_task_envelope("task", tasks[final_idx]));
        else print("Note appended: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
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

        tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
        idx := resolve_or_exit(tasks, opts.positionals[2], opts.json);
        assert_task_unmodified_or_exit(tasks[idx], opts.if_unmodified_since, opts.json);
        if tasks[idx].has_parent_id {
            emit_error_and_exit("VALIDATION_ERROR", "Subtasks cannot contain nested subtasks (max 1 level)", opts.json);
        }
        target_id := tasks[idx].id;
        parent_dl := tasks[idx].deadline;
        parent_has_p := tasks[idx].has_project;
        parent_p := tasks[idx].project;
        parent_has_wi := tasks[idx].has_work_item;
        parent_wi := tasks[idx].work_item;

        mutated_child_id := "";
        if op == "add" {
            if arg.count == 0 emit_error_and_exit("VALIDATION_ERROR", "Subtask title cannot be empty", opts.json);
            child_dl := parent_dl;
            if opts.has_deadline && trim(opts.deadline).count > 0 {
                dl_ok: bool;
                child_dl, dl_ok = normalize_deadline_input(opts.deadline, now_ms, tz_offset_min);
                if !dl_ok emit_error_and_exit("VALIDATION_ERROR", "Invalid deadline format", opts.json);
            }
            child_st := Task_Status.TODO;
            if opts.status.count > 0 {
                st, ok := parse_task_status(opts.status);
                if !ok || st == .DONE emit_error_and_exit("VALIDATION_ERROR", "status must be todo, in_progress, blocked, or in_review", opts.json);
                child_st = st;
            }
            child_id := generate_task_id();
            child_task := Schedule_Task.{
                id = child_id,
                title = arg,
                deadline = child_dl,
                status = child_st,
                previous_active_status = child_st,
                has_queue_order = false,
                queue_order = 0,
                has_parent_id = true,
                parent_id = target_id,
                has_project = parent_has_p,
                project = parent_p,
                has_work_item = parent_has_wi,
                work_item = parent_wi,
                has_details = opts.has_details && trim(opts.details).count > 0,
                details = trim(opts.details),
                has_plan = opts.has_plan && trim(opts.plan).count > 0,
                plan = trim(opts.plan),
                created_at = now_iso,
                updated_at = now_iso,
            };
            array_add(*tasks, child_task);
            mutated_child_id = child_id;
        } else {
            child_indices: [..] s64;
            for tasks {
                if it.has_parent_id && it.parent_id == target_id array_add(*child_indices, it_index);
            }
            chosen_idx: s64 = -1;
            n, is_num := string_to_int(arg);
            if is_num && n >= 1 && n <= child_indices.count {
                chosen_idx = child_indices[n - 1];
            } else {
                for ci: child_indices {
                    if tasks[ci].id == arg || begins_with(tasks[ci].id, arg) { chosen_idx = ci; break; }
                }
            }
            if chosen_idx < 0 emit_error_and_exit("SUBTASK_NOT_FOUND", sprint("Subtask not found: %", arg), opts.json);
            if op == "rm" {
                array_ordered_remove_by_index(*tasks, chosen_idx);
            } else {
                mutated_child_id = tasks[chosen_idx].id;
                if op == "done" transition_task_status(*tasks[chosen_idx], .DONE, now_iso);
                else if op == "undone" transition_task_status(*tasks[chosen_idx], .TODO, now_iso);
                else toggle_task_completion(*tasks[chosen_idx], now_iso);
            }
        }
        p_now_idx := resolve_or_exit(tasks, target_id, opts.json);
        tasks[p_now_idx].updated_at = now_iso;
        write_tasks_to_file(loc.data_file, tasks, now_ms, tz_offset_min);

        final_idx := resolve_or_exit(tasks, target_id, opts.json);
        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"task\": ");
            append_task_json(*sb, tasks[final_idx], "  ");
            if mutated_child_id.count > 0 {
                cidx, cres := resolve_task_index(tasks, mutated_child_id);
                if cres == .FOUND {
                    append(*sb, ",\n  \"subtask\": ");
                    append_task_json(*sb, tasks[cidx], "  ");
                }
            }
            append(*sb, ",\n  \"subtasks\": [\n");
            first_c := true;
            for tasks {
                if !it.has_parent_id || it.parent_id != target_id continue;
                if !first_c append(*sb, ",\n");
                first_c = false;
                append_task_json(*sb, it, "    ");
            }
            append(*sb, "\n  ]\n}\n");
            write_string(builder_to_string(*sb));
        } else {
            print("Subtasks updated: %\n", format_task_line(tasks[final_idx], now_ms, tz_offset_min));
        }
        return true;
    }

    if cmd == "changes" {
        since := trim(opts.since);
        if since.count == 0 && opts.positionals.count > 1 since = trim(opts.positionals[1]);
        tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
        changed: [..] Schedule_Task;
        if since.count > 0 {
            for tasks {
                if compare_strings(it.updated_at, since) > 0 array_add(*changed, it);
            }
        }
        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"latestSeq\": null,\n  \"checkedAt\": ");
            json_append_escaped_string(*sb, now_iso);
            print_to_builder(*sb, ",\n  \"hasChanges\": %,\n  \"revisions\": [],\n  \"changedTasks\": [\n", ifx changed.count > 0 then "true" else "false");
            for changed {
                append_task_json(*sb, it, "    ");
                if it_index < changed.count - 1 append(*sb, ",");
                append(*sb, "\n");
            }
            append(*sb, "  ]\n}\n");
            write_string(builder_to_string(*sb));
        } else {
            print("Changed: % (% tasks) | Checked: %\n", ifx changed.count > 0 then "yes" else "no", changed.count, now_iso);
            for changed print("  * %\n", format_task_line(it, now_ms, tz_offset_min));
        }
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
        root, p_ok := json_parse(raw_json);
        if !p_ok || !root emit_error_and_exit("INVALID_JSON", "Plan input must be valid JSON", opts.json);
        arr: *Json_Value = null;
        if root.kind == .ARRAY arr = root;
        else if root.kind == .OBJECT arr = json_get(root, "tasks");
        if !arr || arr.kind != .ARRAY emit_error_and_exit("VALIDATION_ERROR", "Plan JSON must be an array of tasks or { \"tasks\": [...] }", opts.json);

        tasks := read_tasks_from_file(loc.data_file, now_ms, tz_offset_min, loc.source, opts.json);
        created_ids: [..] string;
        for arr.array_values {
            if !it || it.kind != .OBJECT continue;
            raw_title, ok_t := json_get_string(it, "title");
            title := trim(raw_title);
            if !ok_t || title.count == 0 emit_error_and_exit("VALIDATION_ERROR", "Each planned task requires a non-empty title", opts.json);
            dl_raw, has_dl := json_get_string(it, "deadline");
            norm_dl := format_local_iso_date_from_ms(now_ms, tz_offset_min);
            if has_dl && trim(dl_raw).count > 0 {
                dl_ok: bool;
                norm_dl, dl_ok = normalize_deadline_input(dl_raw, now_ms, tz_offset_min);
                if !dl_ok emit_error_and_exit("VALIDATION_ERROR", sprint("Invalid deadline in plan: %", dl_raw), opts.json);
            }
            st := Task_Status.TODO;
            st_s, has_st := json_get_string(it, "status");
            if has_st && st_s.count > 0 {
                parsed_st, st_ok := parse_task_status(st_s);
                if !st_ok || parsed_st == .DONE emit_error_and_exit("VALIDATION_ERROR", "Planned task status must be todo, in_progress, blocked, or in_review", opts.json);
                st = parsed_st;
            }
            jump := false;
            jv := json_get(it, "jumpToFront");
            if jv && jv.kind == .BOOL jump = jv.bool_value;
            p_str, has_p := json_get_string(it, "project");
            p_clean := ifx has_p && trim(p_str).count > 0 then trim(p_str) else trim(opts.project);
            wi_str, has_wi := json_get_string(it, "milestone");
            if !has_wi || trim(wi_str).count == 0 wi_str, has_wi = json_get_string(it, "workItem");
            wi_clean := ifx has_wi && trim(wi_str).count > 0 then trim(wi_str) else trim(opts.work_item);
            det_str, has_det := json_get_string(it, "details");
            plan_str, has_pl := json_get_string(it, "plan");

            new_id := generate_task_id();
            nt := Schedule_Task.{
                id = new_id,
                title = title,
                deadline = norm_dl,
                status = st,
                previous_active_status = st,
                has_queue_order = jump,
                queue_order = 0,
                has_project = p_clean.count > 0,
                project = p_clean,
                has_work_item = wi_clean.count > 0,
                work_item = wi_clean,
                has_details = has_det && trim(det_str).count > 0,
                details = trim(det_str),
                has_plan = has_pl && trim(plan_str).count > 0,
                plan = trim(plan_str),
                created_at = now_iso,
                updated_at = now_iso,
            };
            add_task_with_queue_handling(*tasks, nt, tz_offset_min);
            array_add(*created_ids, new_id);

            subs_val := json_get(it, "subtasks");
            if subs_val && subs_val.kind == .ARRAY {
                for sv: subs_val.array_values {
                    sub_title := "";
                    sub_det := "";
                    sub_plan := "";
                    sub_dl := norm_dl;
                    sub_st := Task_Status.TODO;
                    if sv && sv.kind == .STRING {
                        sub_title = trim(sv.string_value);
                    } else if sv && sv.kind == .OBJECT {
                        st_raw, _ := json_get_string(sv, "title");
                        sub_title = trim(st_raw);
                        sd_raw, has_sd := json_get_string(sv, "details");
                        if has_sd sub_det = trim(sd_raw);
                        sp_raw, has_sp := json_get_string(sv, "plan");
                        if has_sp sub_plan = trim(sp_raw);
                        sdl_raw, has_sdl := json_get_string(sv, "deadline");
                        if has_sdl && trim(sdl_raw).count > 0 {
                            sdl_ok: bool;
                            sub_dl, sdl_ok = normalize_deadline_input(sdl_raw, now_ms, tz_offset_min);
                            if !sdl_ok sub_dl = norm_dl;
                        }
                        sst_raw, has_sst := json_get_string(sv, "status");
                        if has_sst && sst_raw.count > 0 {
                            pst, pok := parse_task_status(sst_raw);
                            if pok && pst != .DONE sub_st = pst;
                        }
                    }
                    if sub_title.count == 0 continue;
                    cid := generate_task_id();
                    child := Schedule_Task.{
                        id = cid,
                        title = sub_title,
                        deadline = sub_dl,
                        status = sub_st,
                        previous_active_status = sub_st,
                        has_queue_order = false,
                        queue_order = 0,
                        has_parent_id = true,
                        parent_id = new_id,
                        has_project = p_clean.count > 0,
                        project = p_clean,
                        has_work_item = wi_clean.count > 0,
                        work_item = wi_clean,
                        has_details = sub_det.count > 0,
                        details = sub_det,
                        has_plan = sub_plan.count > 0,
                        plan = sub_plan,
                        created_at = now_iso,
                        updated_at = now_iso,
                    };
                    array_add(*tasks, child);
                    array_add(*created_ids, cid);
                }
            }
        }
        write_tasks_to_file(loc.data_file, tasks, now_ms, tz_offset_min);

        created_tasks: [..] Schedule_Task;
        for cid: created_ids {
            cidx, cres := resolve_task_index(tasks, cid);
            if cres == .FOUND array_add(*created_tasks, tasks[cidx]);
        }
        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"created\": [\n");
            for created_tasks {
                append_task_json(*sb, it, "    ");
                if it_index < created_tasks.count - 1 append(*sb, ",");
                append(*sb, "\n");
            }
            print_to_builder(*sb, "  ],\n  \"count\": %\n}\n", created_tasks.count);
            write_string(builder_to_string(*sb));
        } else {
            print("Planned % task(s):\n", created_tasks.count);
            for created_tasks print("  %\n", format_task_line(it, now_ms, tz_offset_min));
        }
        return true;
    }

    return false;
}
