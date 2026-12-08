#import "Basic";
#import "File";
File_Utilities :: #import "File_Utilities";
#import "Random";
#import "Sort";
#import "String";
System :: #import "System";
Process :: #import "Process";
Socket :: #import "Socket";
#if OS != .WINDOWS {
    POSIX :: #import "POSIX";
}

// Domain & Serialization
#load "domain/json.jai";
#load "domain/deadline.jai";
#load "model.jai";
#load "domain/schedule_ops.jai";
#load "storage/store.jai";

// CLI Presentation & Parsing
#load "cli/args.jai";
#load "cli/formatters.jai";
#load "cli/help.jai";
#load "cli/update.jai";

// HTTP Server & Daemon
#load "server/http.jai";
#load "server/routes_meta.jai";
#load "server/routes_tasks.jai";
#load "server/daemon.jai";

// Remote & AI Execution Commands
#load "remote/client.jai";
#load "remote/auth_commands.jai";
#load "remote/task_commands.jai";
#load "ai/remote_skills.jai";
#load "ai/remote_ai.jai";
#load "ai/local_ai.jai";

// Local CLI Command Handlers
#load "cli/system_commands.jai";
#load "cli/local_commands.jai";

main :: () {
    raw_args := get_command_line_arguments();
    opts := parse_cli_args(raw_args);
    cmd := ifx opts.positionals.count > 0 then opts.positionals[0] else "";
    if cmd.count == 0 && (opts.daemon || opts.stop_daemon) cmd = "serve";

    if opts.version || cmd == "version" {
        if opts.json {
            print("{\"name\":\"%\",\"package\":\"%\",\"version\":\"%\"}\n", CLI_NAME, APP_NAME, APP_VERSION);
        } else {
            print("% v%\n", CLI_NAME, APP_VERSION);
        }
        return;
    }

    if opts.help || cmd.count == 0 || cmd == "help" {
        print("%", CLI_HELP_TEXT);
        return;
    }

    now_ms := now_unix_ms();
    tz_offset_min := get_local_tz_offset_minutes();
    loc := resolve_data_file_location(opts.data_file);
    conn := resolve_remote_connection(opts);

    if handle_auth_cli_command(cmd, opts, conn, now_ms) return;
    if conn.enabled && handle_remote_skill_command(cmd, opts, conn) return;
    if conn.enabled && handle_remote_ai_command(cmd, opts, conn, now_ms, tz_offset_min) return;
    if conn.enabled && handle_remote_task_command(cmd, opts, conn, now_ms, tz_offset_min) return;
    if !conn.enabled && handle_local_ai_command(cmd, opts, loc, now_ms, tz_offset_min) return;
    if handle_system_cli_command(cmd, opts, loc, now_ms, tz_offset_min) return;
    if handle_local_task_command(cmd, opts, loc, now_ms, tz_offset_min) return;

    emit_error_and_exit("UNKNOWN_COMMAND", sprint("Unknown command: % (run --help for usage)", cmd), opts.json);
}
