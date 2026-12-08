// Native POSIX daemon lifecycle for sch-jai (`sch --daemon`, `sch serve --daemon|status|stop|restart|logs`).

Daemon_Record :: struct {
    pid:        s64;
    host:       string;
    port:       s64;
    url:        string;
    data_file:  string;
    web_dir:    string;
    log_file:   string;
    started_at: string;
}

get_daemon_pid_file_path :: () -> string {
    env_p, ok := get_env_string("SCHEDULE_PID_FILE");
    if ok && trim(env_p).count > 0 return expand_user_path(env_p);
    dir := get_default_data_dir();
    return ifx dir == "." then "server.pid" else sprint("%/server.pid", dir);
}

get_daemon_log_file_path :: () -> string {
    env_l, ok := get_env_string("SCHEDULE_LOG_FILE");
    if ok && trim(env_l).count > 0 return expand_user_path(env_l);
    dir := get_default_data_dir();
    return ifx dir == "." then "server.log" else sprint("%/server.log", dir);
}

is_process_alive :: (pid: s64) -> bool {
    if pid <= 0 return false;
    #if OS != .WINDOWS {
        return POSIX.kill(cast(POSIX.pid_t) pid, 0) == 0;
    } else {
        return false;
    }
}

read_daemon_record :: () -> Daemon_Record, bool {
    rec: Daemon_Record;
    pid_file := get_daemon_pid_file_path();
    if !File_Utilities.file_exists(pid_file) return rec, false;

    raw, ok := read_entire_file(pid_file, log_errors = false);
    if !ok return rec, false;

    root, parsed_ok := json_parse(raw);
    if !parsed_ok || !root || root.kind != .OBJECT return rec, false;

    pid_v := json_get(root, "pid");
    if !pid_v || pid_v.kind != .NUMBER return rec, false;

    rec.pid = pid_v.number_value;
    h, h_ok := json_get_string(root, "host");
    rec.host = ifx h_ok && h.count > 0 then h else "127.0.0.1";
    pv := json_get(root, "port");
    rec.port = ifx pv && pv.kind == .NUMBER then pv.number_value else 3456;
    u, u_ok := json_get_string(root, "url");
    rec.url = ifx u_ok && u.count > 0 then u else sprint("http://%:%", rec.host, rec.port);
    df, _ := json_get_string(root, "dataFile");
    rec.data_file = df;
    wd, _ := json_get_string(root, "webDir");
    rec.web_dir = wd;
    lf, lf_ok := json_get_string(root, "logFile");
    rec.log_file = ifx lf_ok && lf.count > 0 then lf else get_daemon_log_file_path();
    sa, _ := json_get_string(root, "startedAt");
    rec.started_at = sa;
    return rec, true;
}

write_daemon_record :: (rec: Daemon_Record) -> bool {
    pid_file := get_daemon_pid_file_path();
    dir := trim_right(path_strip_filename(pid_file), "/\\");
    if dir.count > 0 make_directory_if_it_does_not_exist(dir, recursive = true);

    sb: String_Builder;
    append(*sb, "{\n");
    print_to_builder(*sb, "  \"pid\": %,\n", rec.pid);
    append(*sb, "  \"host\": "); json_append_escaped_string(*sb, rec.host); append(*sb, ",\n");
    print_to_builder(*sb, "  \"port\": %,\n", rec.port);
    append(*sb, "  \"url\": "); json_append_escaped_string(*sb, rec.url); append(*sb, ",\n");
    append(*sb, "  \"dataFile\": "); json_append_escaped_string(*sb, rec.data_file); append(*sb, ",\n");
    append(*sb, "  \"webDir\": ");
    if rec.web_dir.count > 0 json_append_escaped_string(*sb, rec.web_dir);
    else append(*sb, "null");
    append(*sb, ",\n");
    append(*sb, "  \"logFile\": "); json_append_escaped_string(*sb, rec.log_file); append(*sb, ",\n");
    append(*sb, "  \"startedAt\": "); json_append_escaped_string(*sb, rec.started_at); append(*sb, "\n");
    append(*sb, "}\n");
    return write_entire_file(pid_file, builder_to_string(*sb));
}

probe_http_health_info :: (host: string, port: s64) -> (bool, s64, string) {
    Socket.socket_init();
    fd := Socket.socket(Socket.AF_INET, .STREAM, .TCP);
    if fd == Socket.INVALID_SOCKET return false, 0, "";
    defer Socket.close_and_reset(*fd);

    addr: Socket.sockaddr_in;
    addr.sin_family = Socket.AF_INET;
    addr.sin_port = Socket.htons(cast(u16) port);
    target_ip := ifx host == "localhost" || host == "0.0.0.0" then "127.0.0.1" else host;
    c_ip := to_c_string(target_ip);
    defer free(c_ip);
    if Socket.inet_pton(Socket.AF_INET, c_ip, *addr.sin_addr) != 1 return false, 0, "";

    if Socket.connect(fd, cast(*Socket.sockaddr) *addr, size_of(Socket.sockaddr_in)) != 0 {
        return false, 0, "";
    }

    req := sprint("GET /health HTTP/1.1\r\nHost: %:%\r\nConnection: close\r\n\r\n", host, port);
    socket_send_all(fd, req);

    buf: [4096] u8;
    n := Socket.recv(fd, buf.data, cast(u64) buf.count, 0);
    if n <= 0 return false, 0, "";
    resp := string.{ count = n, data = buf.data };
    ok_200, _ := contains(resp, " 200 ");
    ok_json, _ := contains(resp, "\"ok\":true");
    if !(ok_200 && ok_json) return false, 0, "";

    reported_pid: s64 = 0;
    reported_df := "";
    sep_idx := find_index_from_left(resp, "\r\n\r\n");
    if sep_idx >= 0 {
        body := slice(resp, sep_idx + 4, resp.count - sep_idx - 4);
        root, parsed_ok := json_parse(body);
        if parsed_ok && root && root.kind == .OBJECT {
            pv := json_get(root, "pid");
            if pv && pv.kind == .NUMBER reported_pid = pv.number_value;
            df, df_ok := json_get_string(root, "dataFile");
            if df_ok reported_df = df;
        }
    }
    return true, reported_pid, reported_df;
}

probe_http_health :: (host: string, port: s64) -> bool {
    ok, _, _ := probe_http_health_info(host, port);
    return ok;
}

find_listening_pid_by_port :: (port: s64) -> s64 {
    #if OS != .WINDOWS {
        arg := sprint("-tiTCP:%", port);
        res, out, _ := Process.run_command("lsof", "-nP", arg, "-sTCP:LISTEN", capture_and_return_output = true);
        if res.type == .EXITED && res.exit_code == 0 {
            lines := split(trim(out), "\n");
            for lines {
                line := trim(it);
                if line.count == 0 continue;
                pid_val, ok := string_to_int(line);
                if ok && pid_val > 0 && is_process_alive(pid_val) {
                    return pid_val;
                }
            }
        }
    }
    return 0;
}

resolve_orphaned_daemon_pid :: (host: string, port: s64) -> (bool, s64, string) {
    healthy, reported_pid, reported_df := probe_http_health_info(host, port);
    if !healthy return false, 0, "";
    if reported_pid > 0 && is_process_alive(reported_pid) {
        return true, reported_pid, reported_df;
    }
    lsof_pid := find_listening_pid_by_port(port);
    return true, lsof_pid, reported_df;
}

terminate_pid_gracefully :: (pid: s64) -> bool {
    if pid <= 0 || !is_process_alive(pid) return false;
    #if OS != .WINDOWS {
        POSIX.kill(cast(POSIX.pid_t) pid, POSIX.SIGTERM);
        for 0..24 {
            if !is_process_alive(pid) break;
            sleep_milliseconds(80);
        }
        if is_process_alive(pid) {
            POSIX.kill(cast(POSIX.pid_t) pid, POSIX.SIGKILL);
        }
        return true;
    } else {
        return false;
    }
}

open_url_in_browser :: (url: string) {
    #if OS == .MACOS {
        Process.run_command("open", url);
    } else #if OS == .LINUX {
        Process.run_command("xdg-open", url);
    }
}

stop_daemon_process :: (host: string = "127.0.0.1", port: s64 = 3456) -> bool, bool, s64 {
    pid_file := get_daemon_pid_file_path();
    rec, has_rec := read_daemon_record();
    if has_rec && is_process_alive(rec.pid) {
        terminate_pid_gracefully(rec.pid);
        file_delete(pid_file);
        return true, true, rec.pid;
    }
    if has_rec file_delete(pid_file);

    // Fallback: detect an orphaned sch server listening on host:port when server.pid is missing
    healthy, orphan_pid, _ := resolve_orphaned_daemon_pid(host, port);
    if healthy && orphan_pid > 0 {
        terminate_pid_gracefully(orphan_pid);
        return true, true, orphan_pid;
    }
    return false, false, 0;
}

start_daemon_process :: (rt: *Server_Runtime, open_browser: bool, json_mode: bool) {
    url := sprint("http://%:%", rt.host, rt.port);
    log_file := get_daemon_log_file_path();

    existing, has_ex := read_daemon_record();
    if has_ex && is_process_alive(existing.pid) {
        if probe_http_health(existing.host, existing.port) {
            if open_browser open_url_in_browser(existing.url);
            emit_daemon_start_result(existing, started = false, already_running = true, json_mode);
            return;
        }
        // Keep server.pid intact while the recorded process is still alive; only remove stale PID files.
    } else if has_ex {
        file_delete(get_daemon_pid_file_path());
    }

    already_healthy, orphan_pid, orphan_df := resolve_orphaned_daemon_pid(rt.host, rt.port);
    if already_healthy {
        if open_browser open_url_in_browser(url);
        rec := Daemon_Record.{
            pid = orphan_pid,
            host = rt.host,
            port = rt.port,
            url = url,
            data_file = ifx orphan_df.count > 0 then orphan_df else rt.data_file,
            web_dir = rt.web_dir,
            log_file = log_file,
            started_at = "",
        };
        if orphan_pid > 0 {
            write_daemon_record(rec);
        }
        emit_daemon_start_result(rec, started = false, already_running = true, json_mode);
        return;
    }

    log_dir := trim_right(path_strip_filename(log_file), "/\\");
    if log_dir.count > 0 make_directory_if_it_does_not_exist(log_dir, recursive = true);

    #if OS == .WINDOWS {
        emit_error_and_exit("UNSUPPORTED_PLATFORM", "--daemon is not supported on Windows yet; run `sch serve` directly", json_mode);
    } else {
        pid := POSIX.fork();
        if pid < 0 {
            emit_error_and_exit("DAEMON_START_FAILED", "fork() failed; unable to start background process", json_mode);
        }

        if pid == 0 {
            // Child process: detach session, redirect stdio to /dev/null & log file, run HTTP server
            POSIX.setsid();

            devnull := POSIX.open("/dev/null", POSIX.O_RDONLY);
            if devnull >= 0 {
                POSIX.dup2(devnull, 0);
                if devnull > 2 POSIX.close(devnull);
            }

            c_log := to_c_string(log_file);
            log_fd := POSIX.open(c_log, POSIX.O_WRONLY | POSIX.O_CREAT | POSIX.O_APPEND, cast(s32) 0x1a4);
            free(c_log);
            if log_fd >= 0 {
                POSIX.dup2(log_fd, 1);
                POSIX.dup2(log_fd, 2);
                if log_fd > 2 POSIX.close(log_fd);
            }

            ok := run_http_server_blocking(rt, quiet = false);
            exit(ifx ok then cast(s32) 0 else cast(s32) 1);
        }

        // Parent process: wait for /health ready
        child_pid := cast(s64) pid;
        ready := false;
        for 0..39 {
            sleep_milliseconds(80);
            if probe_http_health(rt.host, rt.port) {
                ready = true;
                break;
            }
            if !is_process_alive(child_pid) break;
        }

        if !ready {
            if is_process_alive(child_pid) POSIX.kill(cast(POSIX.pid_t) child_pid, POSIX.SIGTERM);
            emit_error_and_exit("DAEMON_START_FAILED", sprint("Failed to start background server; inspect log: %", log_file), json_mode);
        }

        rec := Daemon_Record.{
            pid = child_pid,
            host = rt.host,
            port = rt.port,
            url = url,
            data_file = rt.data_file,
            web_dir = rt.web_dir,
            log_file = log_file,
            started_at = format_utc_iso_from_ms(now_unix_ms()),
        };
        write_daemon_record(rec);
        if open_browser open_url_in_browser(url);
        emit_daemon_start_result(rec, started = true, already_running = false, json_mode);
    }
}

emit_daemon_start_result :: (rec: Daemon_Record, started: bool, already_running: bool, json_mode: bool) {
    if json_mode {
        sb: String_Builder;
        append(*sb, "{\n");
        print_to_builder(*sb, "  \"started\": %,\n", ifx started then "true" else "false");
        print_to_builder(*sb, "  \"alreadyRunning\": %,\n", ifx already_running then "true" else "false");
        print_to_builder(*sb, "  \"pid\": %,\n", rec.pid);
        append(*sb, "  \"url\": "); json_append_escaped_string(*sb, rec.url); append(*sb, ",\n");
        append(*sb, "  \"dataFile\": "); json_append_escaped_string(*sb, rec.data_file); append(*sb, ",\n");
        append(*sb, "  \"webDir\": ");
        if rec.web_dir.count > 0 json_append_escaped_string(*sb, rec.web_dir);
        else append(*sb, "null");
        append(*sb, ",\n");
        append(*sb, "  \"logFile\": "); json_append_escaped_string(*sb, rec.log_file); append(*sb, ",\n");
        append(*sb, "  \"runtime\": \"jai\"\n");
        append(*sb, "}");
        print("%\n", builder_to_string(*sb));
        return;
    }

    if already_running {
        if rec.pid > 0 print("Project Schedule (Jai) already running (PID %)\n", rec.pid);
        else print("Project Schedule already running at %\n", rec.url);
    } else {
        print("Project Schedule (Jai) daemon started (PID %)\n", rec.pid);
    }
    print("Web UI:    %/\n", rec.url);
    print("Data file: %\n", rec.data_file);
    print("Log file:  %\n", rec.log_file);
    print("Stop:      sch serve stop\n");
}

emit_daemon_status :: (host: string, port: s64, json_mode: bool) {
    log_file := get_daemon_log_file_path();
    rec, has_rec := read_daemon_record();
    running := has_rec && is_process_alive(rec.pid) && probe_http_health(rec.host, rec.port);
    if has_rec && !is_process_alive(rec.pid) {
        file_delete(get_daemon_pid_file_path());
    }
    if !running {
        orphan_healthy, orphan_pid, orphan_df := resolve_orphaned_daemon_pid(host, port);
        if orphan_healthy {
            running = true;
            rec = Daemon_Record.{
                pid = orphan_pid,
                host = host,
                port = port,
                url = sprint("http://%:%", host, port),
                data_file = orphan_df,
                web_dir = "",
                log_file = log_file,
                started_at = "",
            };
            if orphan_pid > 0 {
                write_daemon_record(rec);
            }
        }
    }

    if json_mode {
        sb: String_Builder;
        append(*sb, "{\n");
        print_to_builder(*sb, "  \"running\": %,\n", ifx running then "true" else "false");
        if running {
            print_to_builder(*sb, "  \"pid\": %,\n", rec.pid);
            append(*sb, "  \"url\": "); json_append_escaped_string(*sb, rec.url); append(*sb, ",\n");
            append(*sb, "  \"dataFile\": "); json_append_escaped_string(*sb, rec.data_file); append(*sb, ",\n");
            append(*sb, "  \"logFile\": "); json_append_escaped_string(*sb, rec.log_file); append(*sb, ",\n");
            append(*sb, "  \"startedAt\": "); json_append_escaped_string(*sb, rec.started_at); append(*sb, "\n");
        } else {
            append(*sb, "  \"pid\": null,\n  \"url\": null,\n  \"dataFile\": null,\n");
            append(*sb, "  \"logFile\": "); json_append_escaped_string(*sb, log_file); append(*sb, ",\n");
            append(*sb, "  \"startedAt\": null\n");
        }
        append(*sb, "}");
        print("%\n", builder_to_string(*sb));
        return;
    }

    if running {
        print("Status:    running (PID %, Jai native)\n", rec.pid);
        print("Web UI:    %/\n", rec.url);
        print("Data file: %\n", rec.data_file);
        print("Log file:  %\n", rec.log_file);
    } else {
        print("Status:    stopped\nLog file:  %\n", log_file);
    }
}

emit_daemon_logs :: (json_mode: bool) {
    log_file := get_daemon_log_file_path();
    raw, ok := read_entire_file(log_file, log_errors = false);
    tail := "";
    if ok && trim(raw).count > 0 {
        lines := split(trim_right(raw, "\r\n"), "\n");
        start := max(0, lines.count - 40);
        sb: String_Builder;
        for i: start..lines.count - 1 {
            if i > start append(*sb, "\n");
            append(*sb, lines[i]);
        }
        tail = builder_to_string(*sb);
    }
    if json_mode {
        sb: String_Builder;
        append(*sb, "{\n  \"logFile\": "); json_append_escaped_string(*sb, log_file);
        append(*sb, ",\n  \"tail\": "); json_append_escaped_string(*sb, tail);
        append(*sb, "\n}");
        print("%\n", builder_to_string(*sb));
    } else if tail.count > 0 {
        print("%\n", tail);
    } else {
        print("No logs yet (%)\n", log_file);
    }
}
