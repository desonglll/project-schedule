// Task CRUD, sync, and priority-queue HTTP routes (/api/v1/tasks/*).

handle_task_http_routes :: (
    client: Socket.Socket,
    rt: *Server_Runtime,
    req: Http_Request,
    now_ms: s64,
    tz_offset_min: s64,
    now_iso: string,
) -> bool {
    // Tasks collection: GET & POST
    if req.pathname == "/api/v1/tasks" {
        if req.method == "GET" {
            tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
            sort_tasks_for_schedule(tasks, tz_offset_min);

            filter_val, _ := query_param_get(req.query_string, "filter");
            status_val, _ := query_param_get(req.query_string, "status");
            queued_val, has_queued := query_param_get(req.query_string, "queued");
            q_val, _ := query_param_get(req.query_string, "q");
            proj_val, _ := query_param_get(req.query_string, "project");
            wi_val, wi_q_ok := query_param_get(req.query_string, "milestone");
            if !wi_q_ok || trim(wi_val).count == 0 {
                wi_val, _ = query_param_get(req.query_string, "workItem");
            }
            q_lower := to_lower_copy(trim(q_val));
            proj_lower := to_lower_copy(trim(proj_val));
            wi_lower := to_lower_copy(trim(wi_val));

            filtered: [..] Schedule_Task;
            for tasks {
                if status_val.count > 0 {
                    st, st_ok := parse_task_status(status_val);
                    if st_ok && it.status != st continue;
                }
                if filter_val == "active" && it.status == .DONE continue;
                if filter_val == "in_progress" && it.status != .IN_PROGRESS continue;
                if filter_val == "blocked" && it.status != .BLOCKED continue;
                if filter_val == "in_review" && it.status != .IN_REVIEW continue;
                if filter_val == "todo" && it.status != .TODO continue;
                if filter_val == "done" && it.status != .DONE continue;
                if has_queued {
                    want_q := queued_val == "true";
                    if queued_val == "true" || queued_val == "false" {
                        if is_task_queued(it) != want_q continue;
                    }
                }
                if proj_lower.count > 0 {
                    if proj_lower == "__none__" {
                        if it.has_project && trim(it.project).count > 0 continue;
                    } else if !it.has_project || to_lower_copy(trim(it.project)) != proj_lower {
                        continue;
                    }
                }
                if wi_lower.count > 0 {
                    if wi_lower == "__none__" {
                        if it.has_work_item && trim(it.work_item).count > 0 continue;
                    } else if !it.has_work_item || to_lower_copy(trim(it.work_item)) != wi_lower {
                        continue;
                    }
                }
                if q_lower.count > 0 {
                    t_lower := to_lower_copy(it.title);
                    found, _ := contains(t_lower, q_lower);
                    if !found continue;
                }
                array_add(*filtered, it);
            }
            http_send_json(client, 200, encode_tasks_with_file_envelope(filtered, rt.data_file));
            return true;
        }

        if req.method == "POST" {
            root, ok := json_parse(req.body);
            if !ok || !root || root.kind != .OBJECT {
                http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
                return true;
            }
            raw_title, ok_t := json_get_string(root, "title");
            title := trim(raw_title);
            if !ok_t || title.count == 0 {
                http_send_error(client, 400, "VALIDATION_ERROR", "title is required");
                return true;
            }
            norm_dl: string;
            dl_val := json_get(root, "deadline");
            if dl_val && dl_val.kind != .NULL {
                if dl_val.kind != .STRING || trim(dl_val.string_value).count == 0 {
                    http_send_error(client, 400, "VALIDATION_ERROR", "Invalid deadline format");
                    return true;
                }
                dl_ok: bool;
                norm_dl, dl_ok = normalize_deadline_input(dl_val.string_value, now_ms, tz_offset_min);
                if !dl_ok {
                    http_send_error(client, 400, "VALIDATION_ERROR", "Invalid deadline format");
                    return true;
                }
            } else {
                norm_dl = format_local_iso_date_from_ms(now_ms, tz_offset_min);
            }
            active_status := Task_Status.TODO;
            st_str, st_has := json_get_string(root, "status");
            if st_has && st_str.count > 0 {
                st, st_ok := parse_task_status(st_str);
                if !st_ok || st == .DONE {
                    http_send_error(client, 400, "VALIDATION_ERROR", "status must be todo or in_progress");
                    return true;
                }
                active_status = st;
            }
            jump := false;
            j_val := json_get(root, "jumpToFront");
            if j_val && j_val.kind == .BOOL jump = j_val.bool_value;
            proj_str, proj_has := json_get_string(root, "project");
            proj_clean := trim(proj_str);
            wi_str, wi_has := json_get_string(root, "workItem");
            if !wi_has {
                wi_str, wi_has = json_get_string(root, "milestone");
            }
            wi_clean := trim(wi_str);

            tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
            new_id := generate_task_id();
            new_task := Schedule_Task.{
                id = new_id,
                title = title,
                deadline = norm_dl,
                status = active_status,
                previous_active_status = active_status,
                has_queue_order = jump,
                queue_order = 0,
                has_project = proj_has && proj_clean.count > 0,
                project = proj_clean,
                has_work_item = wi_has && wi_clean.count > 0,
                work_item = wi_clean,
                created_at = now_iso,
                updated_at = now_iso,
            };
            det_str, det_ok := json_get_string(root, "details");
            if det_ok && trim(det_str).count > 0 {
                new_task.has_details = true;
                new_task.details = trim(det_str);
            }
            plan_str, plan_ok := json_get_string(root, "plan");
            if plan_ok && trim(plan_str).count > 0 {
                new_task.has_plan = true;
                new_task.plan = trim(plan_str);
            }
            subs_val := json_get(root, "subtasks");
            if subs_val new_task.subtasks = parse_subtasks_from_json(subs_val);
            atts_val := json_get(root, "attachments");
            if atts_val new_task.attachments = parse_attachments_from_json(atts_val);

            add_task_with_queue_handling(*tasks, new_task, tz_offset_min);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);

            idx, _ := resolve_task_index(tasks, new_id);
            http_send_json(client, 201, encode_single_task_envelope("task", tasks[idx]));
            return true;
        }
    }

    // Clear completed
    if req.method == "POST" && req.pathname == "/api/v1/tasks/clear-completed" {
        tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
        remaining: [..] Schedule_Task;
        for tasks {
            if it.status != .DONE array_add(*remaining, it);
        }
        removed := tasks.count - remaining.count;
        write_tasks_to_file(rt.data_file, remaining, now_ms, tz_offset_min);
        sort_tasks_for_schedule(remaining, tz_offset_min);
        http_send_json(client, 200, encode_clear_completed_envelope(removed, remaining));
        return true;
    }

    // Bulk sync (used by Web UI!)
    if req.method == "PUT" && req.pathname == "/api/v1/tasks/sync" {
        root, ok := json_parse(req.body);
        if !ok || !root || root.kind != .OBJECT {
            http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
            return true;
        }
        tasks_val := json_get(root, "tasks");
        if !tasks_val || tasks_val.kind != .ARRAY {
            http_send_error(client, 400, "VALIDATION_ERROR", "tasks array is required");
            return true;
        }
        parsed: [..] Schedule_Task;
        for tasks_val.array_values {
            t, t_ok := parse_task_from_json(it, now_ms, tz_offset_min);
            if !t_ok {
                http_send_error(client, 400, "VALIDATION_ERROR", "Invalid task in sync payload");
                return true;
            }
            array_add(*parsed, t);
        }
        write_tasks_to_file(rt.data_file, parsed, now_ms, tz_offset_min);
        sort_tasks_for_schedule(parsed, tz_offset_min);
        http_send_json(client, 200, encode_tasks_with_file_envelope(parsed, rt.data_file));
        return true;
    }

    // Single task & actions: /api/v1/tasks/:id[/action]
    if begins_with(req.pathname, "/api/v1/tasks/") {
        rest := slice(req.pathname, "/api/v1/tasks/".count, req.pathname.count - "/api/v1/tasks/".count);
        slash := find_index_from_left(rest, "/");
        task_id := url_decode(ifx slash >= 0 then slice(rest, 0, slash) else rest);
        action := ifx slash >= 0 then slice(rest, slash + 1, rest.count - slash - 1) else "";

        tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
        idx, res := resolve_task_index(tasks, task_id);
        if res == .NOT_FOUND {
            http_send_error(client, 404, "TASK_NOT_FOUND", sprint("Task not found: %", task_id));
            return true;
        }
        if res == .AMBIGUOUS {
            http_send_error(client, 409, "AMBIGUOUS_TASK_ID", sprint("Ambiguous task ID prefix: %", task_id));
            return true;
        }
        target_id := tasks[idx].id;

        if action.count == 0 {
            if req.method == "GET" {
                http_send_json(client, 200, encode_single_task_envelope("task", tasks[idx]));
                return true;
            }
            if req.method == "DELETE" {
                deleted := tasks[idx];
                array_ordered_remove_by_index(*tasks, idx);
                write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
                http_send_json(client, 200, encode_single_task_envelope("deleted", deleted));
                return true;
            }
            if req.method == "PATCH" {
                root, ok := json_parse(req.body);
                if !ok || !root || root.kind != .OBJECT {
                    http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
                    return true;
                }
                target := *tasks[idx];
                t_str, has_t := json_get_string(root, "title");
                if has_t {
                    trimmed := trim(t_str);
                    if trimmed.count == 0 { http_send_error(client, 400, "VALIDATION_ERROR", "title cannot be empty"); return true; }
                    target.title = trimmed;
                    target.updated_at = now_iso;
                }
                d_str, has_d := json_get_string(root, "deadline");
                if has_d {
                    norm, dl_ok := normalize_deadline_input(d_str, now_ms, tz_offset_min);
                    if !dl_ok { http_send_error(client, 400, "VALIDATION_ERROR", "Invalid deadline"); return true; }
                    target.deadline = norm;
                    target.updated_at = now_iso;
                }
                s_str, has_s := json_get_string(root, "status");
                if has_s {
                    st, st_ok := parse_task_status(s_str);
                    if !st_ok { http_send_error(client, 400, "VALIDATION_ERROR", "Invalid status"); return true; }
                    transition_task_status(target, st, now_iso);
                }
                proj_val := json_get(root, "project");
                if proj_val {
                    if proj_val.kind == .NULL {
                        target.has_project = false;
                        target.project = "";
                        target.updated_at = now_iso;
                    } else if proj_val.kind == .STRING {
                        trimmed_proj := trim(proj_val.string_value);
                        target.has_project = trimmed_proj.count > 0;
                        target.project = trimmed_proj;
                        target.updated_at = now_iso;
                    }
                }
                wi_val := json_get(root, "workItem");
                if !wi_val wi_val = json_get(root, "milestone");
                if wi_val {
                    if wi_val.kind == .NULL {
                        target.has_work_item = false;
                        target.work_item = "";
                        target.updated_at = now_iso;
                    } else if wi_val.kind == .STRING {
                        trimmed_wi := trim(wi_val.string_value);
                        target.has_work_item = trimmed_wi.count > 0;
                        target.work_item = trimmed_wi;
                        target.updated_at = now_iso;
                    }
                }
                det_val := json_get(root, "details");
                if det_val && det_val.kind == .STRING {
                    trimmed_det := trim(det_val.string_value);
                    target.has_details = trimmed_det.count > 0;
                    target.details = trimmed_det;
                    target.updated_at = now_iso;
                }
                plan_val := json_get(root, "plan");
                if plan_val && plan_val.kind == .STRING {
                    trimmed_plan := trim(plan_val.string_value);
                    target.has_plan = trimmed_plan.count > 0;
                    target.plan = trimmed_plan;
                    target.updated_at = now_iso;
                }
                subs_val := json_get(root, "subtasks");
                if subs_val && subs_val.kind == .ARRAY {
                    target.subtasks = parse_subtasks_from_json(subs_val);
                    target.updated_at = now_iso;
                }
                atts_val := json_get(root, "attachments");
                if atts_val && atts_val.kind == .ARRAY {
                    target.attachments = parse_attachments_from_json(atts_val);
                    target.updated_at = now_iso;
                }

                write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
                final_idx, _ := resolve_task_index(tasks, target_id);
                http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
                return true;
            }
        }

        if req.method == "POST" && action == "status" {
            root, ok := json_parse(req.body);
            st_str, has_s := ifx ok && root then json_get_string(root, "status") else "", false;
            st, st_ok := parse_task_status(st_str);
            if !has_s || !st_ok { http_send_error(client, 400, "VALIDATION_ERROR", "Invalid status"); return true; }
            transition_task_status(*tasks[idx], st, now_iso);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return true;
        }
        if req.method == "POST" && action == "toggle" {
            toggle_task_completion(*tasks[idx], now_iso);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return true;
        }
        if req.method == "POST" && action == "jump" {
            pos: s64 = 0;
            root, ok := json_parse(req.body);
            if ok && root && root.kind == .OBJECT {
                pv := json_get(root, "position");
                if pv && pv.kind == .NUMBER && pv.number_value >= 0 pos = pv.number_value;
            }
            jump_task_in_queue(tasks, target_id, pos, now_iso, tz_offset_min);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return true;
        }
        if req.method == "POST" && action == "release" {
            release_task_from_queue(tasks, target_id, now_iso, tz_offset_min);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return true;
        }
        if req.method == "POST" && action == "move" {
            root, ok := json_parse(req.body);
            dv := ifx ok && root && root.kind == .OBJECT then json_get(root, "delta") else null;
            if !dv || dv.kind != .NUMBER || (dv.number_value != -1 && dv.number_value != 1) {
                http_send_error(client, 400, "VALIDATION_ERROR", "delta must be -1 or 1");
                return true;
            }
            moved := move_queued_task(tasks, target_id, dv.number_value, now_iso, tz_offset_min);
            if !moved {
                http_send_error(client, 400, "TASK_NOT_QUEUED", "Task is not in priority queue");
                return true;
            }
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return true;
        }
    }

    return false;
}
