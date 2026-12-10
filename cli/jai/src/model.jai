// Core domain model, schedule sorting, priority queue operations, and stats.

APP_NAME    :: "project-schedule";
CLI_NAME    :: "sch";
APP_VERSION :: "1.24.0";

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
    has_plan:               bool;
    plan:                   string;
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
