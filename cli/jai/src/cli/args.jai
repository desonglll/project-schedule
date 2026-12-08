// CLI flag definitions and command-line argument parser.

Cli_Options :: struct {
    help:           bool;
    version:        bool;
    json:           bool;
    queued:         bool;
    jump:           bool;
    check:          bool;
    force:          bool;
    daemon:         bool;
    stop_daemon:    bool;
    open_browser:   bool;
    set_default:    bool;
    todo_only:      bool;
    has_position:   bool;
    position:       s64;
    has_port:       bool;
    port:           s64;
    has_limit:      bool;
    limit:          s64;
    host:           string;
    web_dir:        string;
    data_file:      string;
    remote_url:     string;
    token:          string;
    username:       string;
    password:       string;
    filter:         string;
    status:         string;
    query:          string;
    has_parent:     bool;
    parent:         string;
    has_project:    bool;
    project:        string;
    has_work_item:  bool;
    work_item:      string;
    has_details:    bool;
    details:        string;
    has_plan:       bool;
    plan:           string;
    note:           string;
    has_skills:     bool;
    skills:         [..] string;
    has_skill_rules: bool;
    skill_rules:    string;
    has_skill_mode: bool;
    skill_mode:     string;
    has_rules:      bool;
    rules:          string;
    rules_file:     string;
    skill_path:     string;
    since:          string;
    if_unmodified_since: string;
    has_deadline:   bool;
    deadline:       string;
    title:          string;
    target_version: string;
    repo:           string;
    out_path:       string;
    positionals:    [..] string;
}

parse_cli_args :: (raw_args: [] string) -> Cli_Options {
    opts: Cli_Options;
    i: s64 = 1; // skip argv[0]
    while i < raw_args.count {
        arg := raw_args[i];
        if arg == "-h" || arg == "--help" {
            opts.help = true;
        } else if arg == "-v" || arg == "--version" {
            opts.version = true;
        } else if arg == "--json" {
            opts.json = true;
        } else if arg == "--queued" {
            opts.queued = true;
        } else if arg == "-j" || arg == "--jump" {
            opts.jump = true;
        } else if arg == "--check" {
            opts.check = true;
        } else if arg == "-f" || arg == "--force" {
            opts.force = true;
        } else if arg == "-D" || arg == "--daemon" {
            opts.daemon = true;
        } else if arg == "--stop" {
            opts.stop_daemon = true;
        } else if arg == "--open" {
            opts.open_browser = true;
        } else if arg == "--default" {
            opts.set_default = true;
        } else if arg == "--todo-only" {
            opts.todo_only = true;
        } else if arg == "--port" && i + 1 < raw_args.count {
            i += 1;
            pval, pok := string_to_int(raw_args[i]);
            if !pok || pval <= 0 || pval > 65535 {
                emit_error_and_exit("VALIDATION_ERROR", "--port must be an integer between 1 and 65535", opts.json);
            }
            opts.has_port = true;
            opts.port = pval;
        } else if (arg == "-n" || arg == "--limit") && i + 1 < raw_args.count {
            i += 1;
            lv, lok := string_to_int(raw_args[i]);
            if lok && lv > 0 {
                opts.has_limit = true;
                opts.limit = lv;
            }
        } else if arg == "--host" && i + 1 < raw_args.count {
            i += 1; opts.host = raw_args[i];
        } else if arg == "--web" && i + 1 < raw_args.count {
            i += 1; opts.web_dir = raw_args[i];
        } else if arg == "--data" && i + 1 < raw_args.count {
            i += 1; opts.data_file = raw_args[i];
        } else if (arg == "-u" || arg == "--url" || arg == "--api") && i + 1 < raw_args.count {
            i += 1; opts.remote_url = raw_args[i];
        } else if arg == "--token" && i + 1 < raw_args.count {
            i += 1; opts.token = raw_args[i];
        } else if arg == "--username" && i + 1 < raw_args.count {
            i += 1; opts.username = raw_args[i];
        } else if arg == "--password" && i + 1 < raw_args.count {
            i += 1; opts.password = raw_args[i];
        } else if arg == "--filter" && i + 1 < raw_args.count {
            i += 1; opts.filter = raw_args[i];
        } else if arg == "--status" && i + 1 < raw_args.count {
            i += 1; opts.status = raw_args[i];
        } else if arg == "--q" && i + 1 < raw_args.count {
            i += 1; opts.query = raw_args[i];
        } else if arg == "--parent" && i + 1 < raw_args.count {
            i += 1;
            opts.has_parent = true;
            opts.parent = raw_args[i];
        } else if (arg == "-P" || arg == "--project") && i + 1 < raw_args.count {
            i += 1;
            opts.has_project = true;
            opts.project = raw_args[i];
        } else if (arg == "-M" || arg == "--milestone" || arg == "-G" || arg == "--group" || arg == "--work-item") && i + 1 < raw_args.count {
            i += 1;
            opts.has_work_item = true;
            opts.work_item = raw_args[i];
        } else if (arg == "-d" || arg == "--deadline") && i + 1 < raw_args.count {
            i += 1;
            opts.has_deadline = true;
            opts.deadline = raw_args[i];
        } else if (arg == "-t" || arg == "--title") && i + 1 < raw_args.count {
            i += 1; opts.title = raw_args[i];
        } else if (arg == "--details" || arg == "--desc") && i + 1 < raw_args.count {
            i += 1;
            opts.has_details = true;
            opts.details = raw_args[i];
        } else if arg == "--plan" && i + 1 < raw_args.count {
            i += 1;
            opts.has_plan = true;
            opts.plan = raw_args[i];
        } else if arg == "--plan-file" && i + 1 < raw_args.count {
            i += 1;
            file_text, ok := read_entire_file(raw_args[i]);
            if !ok {
                emit_error_and_exit("IO_ERROR", sprint("Failed to read plan file: %", raw_args[i]), opts.json);
            }
            opts.has_plan = true;
            opts.plan = file_text;
        } else if arg == "--note" && i + 1 < raw_args.count {
            i += 1; opts.note = raw_args[i];
        } else if arg == "--skill" && i + 1 < raw_args.count {
            i += 1;
            opts.has_skills = true;
            if trim(raw_args[i]).count > 0 array_add(*opts.skills, trim(raw_args[i]));
        } else if arg == "--skills" && i + 1 < raw_args.count {
            i += 1;
            opts.has_skills = true;
            parts := split(raw_args[i], ",");
            for parts {
                t := trim(it);
                if t.count > 0 array_add(*opts.skills, t);
            }
        } else if arg == "--skill-rules" && i + 1 < raw_args.count {
            i += 1;
            opts.has_skill_rules = true;
            opts.skill_rules = raw_args[i];
        } else if arg == "--skill-mode" && i + 1 < raw_args.count {
            i += 1;
            opts.has_skill_mode = true;
            opts.skill_mode = raw_args[i];
        } else if arg == "--rules" && i + 1 < raw_args.count {
            i += 1;
            opts.has_rules = true;
            opts.rules = raw_args[i];
        } else if arg == "--rules-file" && i + 1 < raw_args.count {
            i += 1; opts.rules_file = raw_args[i];
        } else if arg == "--path" && i + 1 < raw_args.count {
            i += 1; opts.skill_path = raw_args[i];
        } else if arg == "--since" && i + 1 < raw_args.count {
            i += 1; opts.since = raw_args[i];
        } else if arg == "--if-unmodified-since" && i + 1 < raw_args.count {
            i += 1; opts.if_unmodified_since = raw_args[i];
        } else if (arg == "-p" || arg == "--position") && i + 1 < raw_args.count {
            i += 1;
            val, ok := string_to_int(raw_args[i]);
            if !ok || val < 0 {
                emit_error_and_exit("VALIDATION_ERROR", "--position must be a non-negative integer", opts.json);
            }
            opts.has_position = true;
            opts.position = val;
        } else if arg == "--target" && i + 1 < raw_args.count {
            i += 1; opts.target_version = raw_args[i];
        } else if arg == "--repo" && i + 1 < raw_args.count {
            i += 1; opts.repo = raw_args[i];
        } else if (arg == "-o" || arg == "--out") && i + 1 < raw_args.count {
            i += 1; opts.out_path = raw_args[i];
        } else {
            array_add(*opts.positionals, arg);
        }
        i += 1;
    }
    return opts;
}
