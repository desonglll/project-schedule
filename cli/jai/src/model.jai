// Core domain model, schedule sorting, priority queue operations, and stats.

APP_NAME    :: "project-schedule";
CLI_NAME    :: "sch";
APP_VERSION :: "1.10.0";

Task_Status :: enum u8 {
    TODO;
    IN_PROGRESS;
    BLOCKED;
    IN_REVIEW;
    DONE;
}

Task_Subtask :: struct {
    id:         string;
    title:      string;
    completed:  bool;
    created_at: string;
}

Task_Attachment :: struct {
    id:                string;
    name:              string;
    mime_type:         string;
    size:              s64;
    url:               string;
    has_storage_file:  bool;
    storage_file_name: string;
    has_data_url:      bool;
    data_url:          string;
    created_at:        string;
}

Schedule_Task :: struct {
    id:                     string;
    title:                  string;
    deadline:               string;
    status:                 Task_Status;
    previous_active_status: Task_Status; // TODO or IN_PROGRESS
    has_queue_order:        bool;
    queue_order:            s64;
    has_parent_id:          bool;
    parent_id:              string;
    has_project:            bool;
    project:                string;
    has_work_item:          bool;
    work_item:              string;
    has_details:            bool;
    details:                string;
    subtasks:               [..] Task_Subtask;
    attachments:            [..] Task_Attachment;
    created_at:             string;
    updated_at:             string;
    has_completed_at:       bool;
    completed_at:           string;
}

Schedule_Stats :: struct {
    total:       s64;
    active:      s64;
    in_progress: s64;
    blocked:     s64;
    in_review:   s64;
    todo:        s64;
    done:        s64;
    queued:      s64;
    overdue:     s64;
    due_today:   s64;
}

status_to_string :: (s: Task_Status) -> string {
    if s == {
        case .TODO;        return "todo";
        case .IN_PROGRESS; return "in_progress";
        case .BLOCKED;     return "blocked";
        case .IN_REVIEW;   return "in_review";
        case .DONE;        return "done";
    }
    return "todo";
}

status_to_label :: (s: Task_Status) -> string {
    if s == {
        case .TODO;        return "To Do";
        case .IN_PROGRESS; return "In Progress";
        case .BLOCKED;     return "Blocked";
        case .IN_REVIEW;   return "In Review";
        case .DONE;        return "Done";
    }
    return "To Do";
}

parse_task_status :: (s: string) -> Task_Status, bool {
    if s == "todo"        return .TODO, true;
    if s == "in_progress" return .IN_PROGRESS, true;
    if s == "blocked"     return .BLOCKED, true;
    if s == "in_review"   return .IN_REVIEW, true;
    if s == "done"        return .DONE, true;
    return .TODO, false;
}

is_task_queued :: (t: Schedule_Task) -> bool {
    return t.status != .DONE && t.has_queue_order;
}

g_id_seeded:  bool = false;
g_id_counter: u64  = 0;

generate_task_id :: () -> string {
    g_id_counter += 1;
    if !g_id_seeded {
        now_at := current_time_consensus();
        random_seed(now_at.low ^ cast(u64) now_at.high ^ 0x9E37_79B9_7F4A_7C15);
        g_id_seeded = true;
    }
    r1 := random_get() ^ (g_id_counter * 0xBF58_476D_1CE4_E5B9);
    r2 := random_get();
    // Standard 36-char UUID v4 layout
    p1 := (r1 >> 32) & 0xFFFF_FFFF;
    p2 := (r1 >> 16) & 0xFFFF;
    p3 := ((r1 & 0x0FFF) | 0x4000);
    p4 := (((r2 >> 48) & 0x3FFF) | 0x8000);
    p5 := r2 & 0xFFFF_FFFF_FFFF;
    return sprint(
        "%-%-%-%-%",
        formatInt(p1, base = 16, minimum_digits = 8),
        formatInt(p2, base = 16, minimum_digits = 4),
        formatInt(p3, base = 16, minimum_digits = 4),
        formatInt(p4, base = 16, minimum_digits = 4),
        formatInt(p5, base = 16, minimum_digits = 12),
    );
}

Sort_Ctx :: struct {
    tz_offset_min: s64;
}

compare_by_deadline :: (a: Schedule_Task, b: Schedule_Task, ctx: Sort_Ctx) -> s64 {
    ms_a, _ := parse_deadline_unix_ms(a.deadline, ctx.tz_offset_min);
    ms_b, _ := parse_deadline_unix_ms(b.deadline, ctx.tz_offset_min);
    if ms_a != ms_b return ifx ms_a < ms_b then -1 else 1;
    c := compare_strings(a.created_at, b.created_at);
    if c != 0 return c;
    return compare_strings(a.id, b.id);
}

compare_schedule_tasks :: (a: Schedule_Task, b: Schedule_Task, ctx: Sort_Ctx) -> s64 {
    bucket_a := ifx a.status == .DONE then 2 else ifx a.has_queue_order then 0 else 1;
    bucket_b := ifx b.status == .DONE then 2 else ifx b.has_queue_order then 0 else 1;
    if bucket_a != bucket_b return bucket_a - bucket_b;

    if bucket_a == 0 {
        if a.queue_order != b.queue_order return ifx a.queue_order < b.queue_order then -1 else 1;
        return compare_by_deadline(a, b, ctx);
    }
    if bucket_a == 1 {
        return compare_by_deadline(a, b, ctx);
    }
    // Completed: most recently completed first
    done_a := ifx a.has_completed_at then a.completed_at else a.updated_at;
    done_b := ifx b.has_completed_at then b.completed_at else b.updated_at;
    c := compare_strings(done_b, done_a);
    if c != 0 return c;
    return compare_by_deadline(a, b, ctx);
}

sort_tasks_for_schedule :: (tasks: [] Schedule_Task, tz_offset_min: s64) {
    ctx := Sort_Ctx.{tz_offset_min = tz_offset_min};
    quick_sort(tasks, ctx, compare_schedule_tasks);
}

normalize_queue_orders :: (tasks: [] Schedule_Task, tz_offset_min: s64) {
    sort_tasks_for_schedule(tasks, tz_offset_min);
    next_order: s64 = 0;
    for * tasks {
        if it.status == .DONE {
            it.has_queue_order = false;
            it.queue_order = 0;
        } else if it.has_queue_order {
            it.queue_order = next_order;
            next_order += 1;
        }
    }
}

add_task_with_queue_handling :: (tasks: *[..] Schedule_Task, new_task: Schedule_Task, tz_offset_min: s64) {
    if new_task.has_queue_order {
        for * tasks.* {
            if is_task_queued(it.*) {
                it.queue_order += 1;
            }
        }
    }
    array_add(tasks, new_task);
    normalize_queue_orders(tasks.*, tz_offset_min);
}

transition_task_status :: (task: *Schedule_Task, next_status: Task_Status, now_iso: string) {
    if task.status == next_status return;
    if next_status == .DONE {
        if task.status != .DONE task.previous_active_status = task.status;
        task.status = .DONE;
        task.has_queue_order = false;
        task.queue_order = 0;
        task.has_completed_at = true;
        task.completed_at = now_iso;
        task.updated_at = now_iso;
        return;
    }
    task.status = next_status;
    task.previous_active_status = next_status;
    task.has_completed_at = false;
    task.completed_at = "";
    task.updated_at = now_iso;
}

append_task_note :: (task: *Schedule_Task, raw_note: string, now_ms: s64, tz_offset_min: s64, now_iso: string) {
    cleaned := trim(raw_note);
    if cleaned.count == 0 return;
    local_secs := now_ms / 1000 + tz_offset_min * 60;
    day_secs := local_secs % 86400;
    if day_secs < 0 day_secs += 86400;
    hh := day_secs / 3600;
    mm := (day_secs % 3600) / 60;
    date_part := format_local_iso_date_from_ms(now_ms, tz_offset_min);
    entry := sprint("- [% %:%] %", date_part, formatInt(hh, minimum_digits = 2), formatInt(mm, minimum_digits = 2), cleaned);
    if task.has_details && trim(task.details).count > 0 {
        task.details = sprint("%\n%", trim(task.details), entry);
    } else {
        task.details = entry;
    }
    task.has_details = true;
    task.updated_at = now_iso;
}

migrate_legacy_subtasks :: (tasks: *[..] Schedule_Task) {
    extra: [..] Schedule_Task;
    for * tasks.* {
        if it.subtasks.count == 0 continue;
        pid := ifx it.has_parent_id && trim(it.parent_id).count > 0 then trim(it.parent_id) else it.id;
        for sub: it.subtasks {
            st := trim(sub.title);
            if st.count == 0 continue;
            cid := ifx trim(sub.id).count > 0 then trim(sub.id) else sprint("sub-%", slice(generate_task_id(), 0, 12));
            child := Schedule_Task.{
                id = cid,
                title = st,
                deadline = it.deadline,
                status = ifx sub.completed then .DONE else .TODO,
                previous_active_status = .TODO,
                has_queue_order = false,
                queue_order = 0,
                has_parent_id = true,
                parent_id = pid,
                has_project = it.has_project,
                project = it.project,
                has_work_item = it.has_work_item,
                work_item = it.work_item,
                created_at = ifx sub.created_at.count > 0 then sub.created_at else it.created_at,
                updated_at = it.updated_at,
                has_completed_at = sub.completed,
                completed_at = ifx sub.completed then (ifx it.has_completed_at then it.completed_at else it.updated_at) else "",
            };
            array_add(*extra, child);
        }
        array_reset(*it.subtasks);
    }
    for extra array_add(tasks, it);
}

pick_next_actionable_index :: (tasks: [] Schedule_Task, include_in_progress: bool, parent_filter: string = "") -> s64 {
    if parent_filter.count > 0 {
        if include_in_progress {
            for tasks {
                if it.has_parent_id && it.parent_id == parent_filter && it.status == .IN_PROGRESS return it_index;
            }
        }
        for tasks {
            if it.has_parent_id && it.parent_id == parent_filter && it.status == .TODO return it_index;
        }
        return -1;
    }

    has_top_level := false;
    for tasks {
        if !it.has_parent_id { has_top_level = true; break; }
    }
    if !has_top_level {
        for tasks {
            if is_task_queued(it) && (it.status == .TODO || (include_in_progress && it.status == .IN_PROGRESS)) return it_index;
        }
        if include_in_progress {
            for tasks {
                if it.status == .IN_PROGRESS return it_index;
            }
        }
        for tasks {
            if it.status == .TODO return it_index;
        }
        return -1;
    }

    // Build ordered candidate indices of actionable top-level parents (queued -> in_progress -> todo)
    candidates: [..] s64;
    for tasks {
        if !it.has_parent_id && is_task_queued(it) && (it.status == .TODO || (include_in_progress && it.status == .IN_PROGRESS)) {
            array_add(*candidates, it_index);
        }
    }
    if include_in_progress {
        for tasks {
            if !it.has_parent_id && !is_task_queued(it) && it.status == .IN_PROGRESS {
                array_add(*candidates, it_index);
            }
        }
    }
    for tasks {
        if !it.has_parent_id && !is_task_queued(it) && it.status == .TODO {
            array_add(*candidates, it_index);
        }
    }

    for pidx: candidates {
        parent := tasks[pidx];
        has_children := false;
        all_done := true;
        best_ip: s64 = -1;
        best_todo: s64 = -1;
        for tasks {
            if !it.has_parent_id || it.parent_id != parent.id continue;
            has_children = true;
            if it.status != .DONE all_done = false;
            if include_in_progress && it.status == .IN_PROGRESS {
                if best_ip < 0 || compare_strings(it.created_at, tasks[best_ip].created_at) < 0 best_ip = it_index;
            } else if it.status == .TODO {
                if best_todo < 0 || compare_strings(it.created_at, tasks[best_todo].created_at) < 0 best_todo = it_index;
            }
        }
        if !has_children return pidx;
        if best_ip >= 0 return best_ip;
        if best_todo >= 0 return best_todo;
        if all_done return pidx;
    }
    return -1;
}

toggle_task_completion :: (task: *Schedule_Task, now_iso: string) {
    if task.status == .DONE {
        transition_task_status(task, task.previous_active_status, now_iso);
    } else {
        transition_task_status(task, .DONE, now_iso);
    }
}

jump_task_in_queue :: (tasks: [] Schedule_Task, target_id: string, position: s64, now_iso: string, tz_offset_min: s64) {
    normalize_queue_orders(tasks, tz_offset_min);

    queued_ids: [..] string;
    for tasks {
        if is_task_queued(it) && it.id != target_id {
            array_add(*queued_ids, it.id);
        }
    }

    clamped := position;
    if clamped < 0 clamped = 0;
    if clamped > queued_ids.count clamped = queued_ids.count;
    array_insert_at(*queued_ids, target_id, clamped);

    for * tasks {
        if it.id == target_id {
            if it.status == .DONE {
                transition_task_status(it, it.previous_active_status, now_iso);
            }
            it.has_queue_order = true;
            it.updated_at = now_iso;
        }
        for qid, idx: queued_ids {
            if it.id == qid {
                it.has_queue_order = true;
                it.queue_order = idx;
                break;
            }
        }
    }
    normalize_queue_orders(tasks, tz_offset_min);
}

release_task_from_queue :: (tasks: [] Schedule_Task, target_id: string, now_iso: string, tz_offset_min: s64) {
    for * tasks {
        if it.id == target_id && it.has_queue_order {
            it.has_queue_order = false;
            it.queue_order = 0;
            it.updated_at = now_iso;
        }
    }
    normalize_queue_orders(tasks, tz_offset_min);
}

move_queued_task :: (tasks: [] Schedule_Task, target_id: string, delta: s64, now_iso: string, tz_offset_min: s64) -> bool {
    normalize_queue_orders(tasks, tz_offset_min);
    queued_count: s64 = 0;
    current_order: s64 = -1;
    for tasks {
        if is_task_queued(it) {
            if it.id == target_id current_order = it.queue_order;
            queued_count += 1;
        }
    }
    if current_order < 0 return false;
    next_pos := current_order + delta;
    if next_pos < 0 || next_pos >= queued_count return true;
    jump_task_in_queue(tasks, target_id, next_pos, now_iso, tz_offset_min);
    return true;
}

Resolve_Result :: enum u8 {
    FOUND;
    NOT_FOUND;
    AMBIGUOUS;
}

resolve_task_index :: (tasks: [] Schedule_Task, id_or_prefix: string) -> (idx: s64, result: Resolve_Result) {
    key := trim(id_or_prefix);
    for tasks {
        if it.id == key return it_index, .FOUND;
    }
    matched_idx: s64 = -1;
    match_count: s64 = 0;
    for tasks {
        if begins_with(it.id, key) {
            matched_idx = it_index;
            match_count += 1;
        }
    }
    if match_count == 1 return matched_idx, .FOUND;
    if match_count > 1 return -1, .AMBIGUOUS;
    return -1, .NOT_FOUND;
}

compute_stats :: (tasks: [] Schedule_Task, now_ms: s64, tz_offset_min: s64) -> Schedule_Stats {
    stats: Schedule_Stats;
    stats.total = tasks.count;
    for tasks {
        if it.status == .DONE {
            stats.done += 1;
            continue;
        }
        stats.active += 1;
        if it.status == .IN_PROGRESS stats.in_progress += 1;
        else if it.status == .BLOCKED stats.blocked += 1;
        else if it.status == .IN_REVIEW stats.in_review += 1;
        else stats.todo += 1;
        if it.has_queue_order stats.queued += 1;
        meta := describe_deadline(it.deadline, now_ms, tz_offset_min);
        if meta.urgency == .OVERDUE stats.overdue += 1;
        else if meta.urgency == .TODAY stats.due_today += 1;
    }
    return stats;
}

create_starter_tasks :: (now_ms: s64, tz_offset_min: s64) -> [..] Schedule_Task {
    tasks: [..] Schedule_Task;
    now_iso := format_utc_iso_from_ms(now_ms);
    today_iso := format_local_iso_date_from_ms(now_ms, tz_offset_min);
    today_secs := now_ms / 1000 + tz_offset_min * 60;
    today_days := ifx today_secs >= 0 then today_secs / 86400 else (today_secs - 86399) / 86400;

    y2, m2, d2 := civil_from_days(today_days + 2);
    in_2d := sprint("%-%-%", formatInt(y2, minimum_digits = 4), formatInt(m2, minimum_digits = 2), formatInt(d2, minimum_digits = 2));
    ym1, mm1, dm1 := civil_from_days(today_days - 1);
    yesterday := sprint("%-%-%", formatInt(ym1, minimum_digits = 4), formatInt(mm1, minimum_digits = 2), formatInt(dm1, minimum_digits = 2));

    in_3h_ms := ((now_ms + 180 * MS_PER_MINUTE) / MS_PER_MINUTE) * MS_PER_MINUTE;
    in_3h := format_local_iso_datetime_from_ms(in_3h_ms, tz_offset_min);
    today_18, _ := normalize_deadline_input(sprint("%T18:00", today_iso), now_ms, tz_offset_min);

    array_add(*tasks, .{
        id = "starter-1",
        title = "Finish core API integration and error fallbacks",
        deadline = in_3h,
        status = .IN_PROGRESS,
        previous_active_status = .IN_PROGRESS,
        has_queue_order = true,
        queue_order = 0,
        created_at = now_iso,
        updated_at = now_iso,
        has_completed_at = false,
        completed_at = "",
    });
    array_add(*tasks, .{
        id = "starter-2",
        title = "Prepare weekly release checklist and rollback plan",
        deadline = today_18,
        status = .TODO,
        previous_active_status = .TODO,
        has_queue_order = false,
        queue_order = 0,
        created_at = now_iso,
        updated_at = now_iso,
        has_completed_at = false,
        completed_at = "",
    });
    array_add(*tasks, .{
        id = "starter-3",
        title = "Review phase 2 milestones and dependency risks",
        deadline = in_2d,
        status = .TODO,
        previous_active_status = .TODO,
        has_queue_order = false,
        queue_order = 0,
        created_at = now_iso,
        updated_at = now_iso,
        has_completed_at = false,
        completed_at = "",
    });
    array_add(*tasks, .{
        id = "starter-4",
        title = "Set up project conventions and CI checks",
        deadline = yesterday,
        status = .DONE,
        previous_active_status = .IN_PROGRESS,
        has_queue_order = false,
        queue_order = 0,
        created_at = now_iso,
        updated_at = now_iso,
        has_completed_at = true,
        completed_at = now_iso,
    });
    return tasks;
}
