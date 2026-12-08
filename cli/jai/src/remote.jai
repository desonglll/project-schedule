// Remote HTTP API client and ~/.project-schedule/auth.json credential store for sch-jai.

AUTH_FILE_VERSION :: 1;

Auth_Profile_Entry :: struct {
    url:        string;
    token:      string;
    username:   string;
    user_id:    string;
    updated_at: string;
}

Auth_Config :: struct {
    has_default_url: bool;
    default_url:     string;
    profiles:        [..] Auth_Profile_Entry;
}

Remote_Connection :: struct {
    enabled: bool;
    api_url: string;
    token:   string;
}

get_auth_file_path :: () -> string {
    env_a, ok := get_env_string("SCHEDULE_AUTH_FILE");
    if ok && trim(env_a).count > 0 return expand_user_path(env_a);
    dir := get_default_data_dir();
    return ifx dir == "." then "auth.json" else sprint("%/auth.json", dir);
}

normalize_remote_url :: (raw: string) -> string, bool {
    s := trim(raw);
    if s.count == 0 return "", false;
    if !begins_with(s, "http://") && !begins_with(s, "https://") return "", false;
    while s.count > 0 && s[s.count - 1] == #char "/" {
        s = slice(s, 0, s.count - 1);
    }
    if s == "http:" || s == "https:" || s == "http:/" || s == "https:/" return "", false;
    return copy_string(s), true;
}

url_encode_component :: (s: string) -> string {
    HEX :: "0123456789ABCDEF";
    sb: String_Builder;
    for i: 0..s.count - 1 {
        c := s[i];
        is_unreserved :=
            (c >= #char "A" && c <= #char "Z") ||
            (c >= #char "a" && c <= #char "z") ||
            (c >= #char "0" && c <= #char "9") ||
            c == #char "-" || c == #char "_" || c == #char "." || c == #char "~";
        if is_unreserved {
            append(*sb, c);
        } else {
            append(*sb, #char "%");
            append(*sb, HEX[(c >> 4) & 0xF]);
            append(*sb, HEX[c & 0xF]);
        }
    }
    return builder_to_string(*sb);
}

read_auth_config :: () -> Auth_Config {
    cfg: Auth_Config;
    auth_file := get_auth_file_path();
    if !File_Utilities.file_exists(auth_file) return cfg;

    raw, ok := read_entire_file(auth_file, log_errors = false);
    if !ok return cfg;
    root, parsed_ok := json_parse(raw);
    if !parsed_ok || !root || root.kind != .OBJECT return cfg;

    def_url, def_ok := json_get_string(root, "defaultUrl");
    if def_ok && trim(def_url).count > 0 {
        cfg.has_default_url = true;
        cfg.default_url = trim(def_url);
    }

    profiles_val := json_get(root, "profiles");
    if profiles_val && profiles_val.kind == .OBJECT {
        for profiles_val.object_fields {
            if !it.value || it.value.kind != .OBJECT continue;
            tok, tok_ok := json_get_string(it.value, "token");
            uname, u_ok := json_get_string(it.value, "username");
            if !tok_ok || !u_ok continue;
            uid, _ := json_get_string(it.value, "userId");
            upd, _ := json_get_string(it.value, "updatedAt");
            array_add(*cfg.profiles, .{
                url = it.key,
                token = tok,
                username = uname,
                user_id = uid,
                updated_at = upd,
            });
        }
    }
    return cfg;
}

write_auth_config :: (cfg: Auth_Config, now_ms: s64) -> string, bool {
    auth_file := get_auth_file_path();
    dir := trim_right(path_strip_filename(auth_file), "/\\");
    if dir.count > 0 make_directory_if_it_does_not_exist(dir, recursive = true);

    sb: String_Builder;
    append(*sb, "{\n");
    print_to_builder(*sb, "  \"version\": %,\n", AUTH_FILE_VERSION);
    if cfg.has_default_url && cfg.default_url.count > 0 {
        append(*sb, "  \"defaultUrl\": ");
        json_append_escaped_string(*sb, cfg.default_url);
        append(*sb, ",\n");
    }
    append(*sb, "  \"profiles\": {\n");
    for cfg.profiles {
        append(*sb, "    ");
        json_append_escaped_string(*sb, it.url);
        append(*sb, ": {\n      \"token\": ");
        json_append_escaped_string(*sb, it.token);
        append(*sb, ",\n      \"username\": ");
        json_append_escaped_string(*sb, it.username);
        append(*sb, ",\n      \"userId\": ");
        json_append_escaped_string(*sb, it.user_id);
        append(*sb, ",\n      \"updatedAt\": ");
        json_append_escaped_string(*sb, it.updated_at);
        append(*sb, "\n    }");
        if it_index < cfg.profiles.count - 1 append(*sb, ",");
        append(*sb, "\n");
    }
    append(*sb, "  }\n}\n");

    pid: s64 = 0;
    #if OS != .WINDOWS {
        pid = cast(s64) POSIX.getpid();
    }
    tmp_path := sprint("%.%.%.tmp", auth_file, pid, now_ms);
    if !write_entire_file(tmp_path, builder_to_string(*sb)) return auth_file, false;
    #if OS != .WINDOWS {
        c_tmp := to_c_string(tmp_path);
        defer free(c_tmp);
        POSIX.chmod(c_tmp, 0x180); // 0600
    }
    if !File_Utilities.atomic_file_replace_or_just_rename_if_destination_file_does_not_exist(tmp_path, auth_file) {
        file_delete(tmp_path);
        return auth_file, false;
    }
    return auth_file, true;
}

find_profile_token :: (cfg: Auth_Config, url: string) -> string {
    for cfg.profiles {
        if it.url == url return it.token;
    }
    return "";
}

resolve_remote_connection :: (opts: Cli_Options) -> Remote_Connection {
    conn: Remote_Connection;
    // Explicit --data always selects local file mode
    if trim(opts.data_file).count > 0 return conn;

    cfg := read_auth_config();
    raw_url := trim(opts.remote_url);
    if raw_url.count == 0 {
        e1, ok1 := get_env_string("SCHEDULE_URL");
        if ok1 && trim(e1).count > 0 raw_url = trim(e1);
    }
    if raw_url.count == 0 {
        e2, ok2 := get_env_string("SCHEDULE_API_URL");
        if ok2 && trim(e2).count > 0 raw_url = trim(e2);
    }
    if raw_url.count == 0 && cfg.has_default_url {
        raw_url = cfg.default_url;
    }
    if raw_url.count == 0 return conn;

    norm, norm_ok := normalize_remote_url(raw_url);
    if !norm_ok {
        emit_error_and_exit("VALIDATION_ERROR", sprint("Invalid remote URL: % (expected http:// or https:// URL)", raw_url), opts.json);
    }

    tok := trim(opts.token);
    if tok.count == 0 {
        et, ok_t := get_env_string("SCHEDULE_TOKEN");
        if ok_t && trim(et).count > 0 tok = trim(et);
    }
    if tok.count == 0 {
        tok = find_profile_token(cfg, norm);
    }

    conn.enabled = true;
    conn.api_url = norm;
    conn.token = tok;
    return conn;
}

remote_http_request :: (
    base_url: string,
    method: string,
    endpoint: string,
    body: string,
    token: string,
    json_mode: bool,
    exit_on_error: bool = true,
) -> (resp_body: string, status_code: s64, ok: bool) {
    full_url := sprint("%1%2", base_url, endpoint);
    args: [..] string;
    array_add(*args, "curl", "-sS", "-X", method, "-H", "Content-Type: application/json", "-H", "X-Schedule-Source: cli");
    if token.count > 0 {
        array_add(*args, "-H", sprint("Authorization: Bearer %", token));
    }
    if body.count > 0 {
        array_add(*args, "--data-raw", body);
    }
    array_add(*args, "-w", "\n%{http_code}", full_url);

    res, stdout_str, stderr_str := Process.run_command(..args, capture_and_return_output = true);
    if res.type != .EXITED || res.exit_code != 0 {
        msg := ifx trim(stderr_str).count > 0 then trim(stderr_str) else sprint("Failed to reach backend: %", base_url);
        if exit_on_error emit_error_and_exit("API_ERROR", msg, json_mode);
        return "", 0, false;
    }

    last_nl := find_index_from_right(stdout_str, "\n");
    code_str := ifx last_nl >= 0 then trim(slice(stdout_str, last_nl + 1, stdout_str.count - last_nl - 1)) else trim(stdout_str);
    resp_body := ifx last_nl >= 0 then slice(stdout_str, 0, last_nl) else "";
    status_code, code_ok := string_to_int(code_str);
    if !code_ok status_code = 0;

    if status_code < 200 || status_code >= 300 {
        if exit_on_error {
            err_code := ifx status_code == 401 then "UNAUTHORIZED" else "API_ERROR";
            err_msg := sprint("HTTP %", status_code);
            root, parsed_ok := json_parse(resp_body);
            if parsed_ok && root && root.kind == .OBJECT {
                err_obj := json_get(root, "error");
                if err_obj && err_obj.kind == .OBJECT {
                    if json_mode {
                        write_string(sprint("%\n", trim(resp_body)), to_standard_error = true);
                        exit(1);
                    }
                    c, c_ok := json_get_string(err_obj, "code");
                    m, m_ok := json_get_string(err_obj, "message");
                    if c_ok && c.count > 0 err_code = c;
                    if m_ok && m.count > 0 err_msg = m;
                }
            }
            emit_error_and_exit(err_code, err_msg, json_mode);
        }
        return resp_body, status_code, false;
    }

    return resp_body, status_code, true;
}

prompt_tty_input :: (prompt: string, hidden: bool) -> string {
    #if OS == .WINDOWS {
        return "";
    } else {
        if POSIX.isatty(0) == 0 return "";
        script := ifx hidden
            then "trap 'stty echo </dev/tty 2>/dev/null' EXIT INT TERM; stty -echo </dev/tty; printf '%s' \"$1\" >/dev/tty; IFS= read -r val </dev/tty; stty echo </dev/tty; printf '\\n' >/dev/tty; printf '%s' \"$val\""
            else "printf '%s' \"$1\" >/dev/tty; IFS= read -r val </dev/tty; printf '%s' \"$val\"";
        res, out, _ := Process.run_command("/bin/sh", "-c", script, "sch-prompt", prompt, capture_and_return_output = true);
        if res.type != .EXITED || res.exit_code != 0 return "";
        return trim_right(out, "\r\n");
    }
}

handle_auth_cli_command :: (cmd: string, opts: Cli_Options, conn: Remote_Connection, now_ms: s64) -> bool {
    if cmd == "login" || cmd == "register" {
        raw_url := trim(opts.remote_url);
        if raw_url.count == 0 && opts.positionals.count > 1 && (begins_with(opts.positionals[1], "http://") || begins_with(opts.positionals[1], "https://")) {
            raw_url = opts.positionals[1];
        }
        if raw_url.count == 0 && conn.enabled raw_url = conn.api_url;
        if raw_url.count == 0 {
            emit_error_and_exit(
                "MISSING_ARGUMENT",
                sprint("Usage: sch % --url <https://your-server> [--username <user>] [--password <pass>] [--default]", cmd),
                opts.json,
            );
        }
        target_url, ok_u := normalize_remote_url(raw_url);
        if !ok_u {
            emit_error_and_exit("VALIDATION_ERROR", sprint("Invalid remote URL: %", raw_url), opts.json);
        }

        username := trim(opts.username);
        password := opts.password;
        if username.count == 0 username = trim(prompt_tty_input("Username or email: ", false));
        if password.count == 0 password = prompt_tty_input("Password: ", true);
        if username.count == 0 || password.count == 0 {
            emit_error_and_exit("MISSING_ARGUMENT", "Both --username and --password are required (or run interactively in a TTY)", opts.json);
        }

        body_sb: String_Builder;
        append(*body_sb, "{\"username\":");
        json_append_escaped_string(*body_sb, username);
        append(*body_sb, ",\"password\":");
        json_append_escaped_string(*body_sb, password);
        append(*body_sb, ",\"label\":\"sch-jai\"}");

        endpoint := ifx cmd == "register" then "/api/v1/auth/register" else "/api/v1/auth/login";
        resp, _, _ := remote_http_request(target_url, "POST", endpoint, builder_to_string(*body_sb), "", opts.json);
        root, p_ok := json_parse(resp);
        if !p_ok || !root || root.kind != .OBJECT {
            emit_error_and_exit("API_ERROR", "Invalid auth response from server", opts.json);
        }
        tok, tok_ok := json_get_string(root, "token");
        exp, _ := json_get_string(root, "expiresAt");
        user_obj := json_get(root, "user");
        uid := "";
        uname := username;
        if user_obj && user_obj.kind == .OBJECT {
            u1, ok1 := json_get_string(user_obj, "id");
            u2, ok2 := json_get_string(user_obj, "username");
            if ok1 uid = u1;
            if ok2 uname = u2;
        }
        if !tok_ok || tok.count == 0 {
            emit_error_and_exit("API_ERROR", "Server did not return a session token", opts.json);
        }

        cfg := read_auth_config();
        updated_at := format_utc_iso_from_ms(now_ms);
        found := false;
        for * cfg.profiles {
            if it.url == target_url {
                it.token = tok;
                it.username = uname;
                it.user_id = uid;
                it.updated_at = updated_at;
                found = true;
                break;
            }
        }
        if !found {
            array_add(*cfg.profiles, .{
                url = target_url,
                token = tok,
                username = uname,
                user_id = uid,
                updated_at = updated_at,
            });
        }
        if opts.set_default {
            cfg.has_default_url = true;
            cfg.default_url = target_url;
        }
        auth_file, save_ok := write_auth_config(cfg, now_ms);
        if !save_ok {
            emit_error_and_exit("CONFIG_WRITE_ERROR", "Failed to save auth credentials", opts.json);
        }

        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"ok\": true,\n  \"url\": ");
            json_append_escaped_string(*sb, target_url);
            append(*sb, ",\n  \"user\": {\"id\": ");
            json_append_escaped_string(*sb, uid);
            append(*sb, ", \"username\": ");
            json_append_escaped_string(*sb, uname);
            append(*sb, "},\n  \"expiresAt\": ");
            json_append_escaped_string(*sb, exp);
            append(*sb, ",\n  \"defaultUrl\": ");
            if cfg.has_default_url json_append_escaped_string(*sb, cfg.default_url);
            else append(*sb, "null");
            append(*sb, ",\n  \"authFile\": ");
            json_append_escaped_string(*sb, auth_file);
            append(*sb, "\n}\n");
            write_string(builder_to_string(*sb));
        } else {
            verb := ifx cmd == "register" then "Registered and logged in" else "Logged in";
            print("% as %\nBackend:   %\n", verb, uname, target_url);
            if opts.set_default print("Default:   yes (use `sch remote clear` to return to local mode)\n");
            print("Auth file: %\n", auth_file);
        }
        return true;
    }

    if cmd == "logout" {
        raw_url := trim(opts.remote_url);
        if raw_url.count == 0 && opts.positionals.count > 1 raw_url = opts.positionals[1];
        if raw_url.count == 0 && conn.enabled raw_url = conn.api_url;
        if raw_url.count == 0 {
            emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch logout --url <https://your-server>", opts.json);
        }
        target_url, ok_u := normalize_remote_url(raw_url);
        if !ok_u emit_error_and_exit("VALIDATION_ERROR", sprint("Invalid remote URL: %", raw_url), opts.json);

        cfg := read_auth_config();
        active_tok := ifx trim(opts.token).count > 0 then trim(opts.token) else find_profile_token(cfg, target_url);
        if active_tok.count > 0 {
            remote_http_request(target_url, "POST", "/api/v1/auth/logout", "{}", active_tok, opts.json, exit_on_error = false);
        }

        removed := false;
        next_profiles: [..] Auth_Profile_Entry;
        for cfg.profiles {
            if it.url == target_url {
                removed = true;
                continue;
            }
            array_add(*next_profiles, it);
        }
        cfg.profiles = next_profiles;
        if cfg.has_default_url && cfg.default_url == target_url {
            cfg.has_default_url = false;
            cfg.default_url = "";
        }
        auth_file, _ := write_auth_config(cfg, now_ms);

        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"ok\": true,\n  \"url\": ");
            json_append_escaped_string(*sb, target_url);
            print_to_builder(*sb, ",\n  \"removed\": %,\n  \"authFile\": ", ifx removed then "true" else "false");
            json_append_escaped_string(*sb, auth_file);
            append(*sb, "\n}\n");
            write_string(builder_to_string(*sb));
        } else if removed {
            print("Logged out from %\n", target_url);
        } else {
            print("No saved session found for %\n", target_url);
        }
        return true;
    }

    if cmd == "whoami" {
        if !conn.enabled {
            if opts.json {
                print("{\"mode\":\"local\",\"url\":null,\"authenticated\":false,\"user\":null}\n");
            } else {
                print("Mode: local file (no remote backend configured; pass --url <url> or run `sch remote use <url>`)\n");
            }
            return true;
        }
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/auth/status", "", conn.token, opts.json);
        root, p_ok := json_parse(resp);
        if opts.json {
            print("%\n", resp);
            return true;
        }
        auth_req := false;
        authed := false;
        uname := "(none)";
        if p_ok && root && root.kind == .OBJECT {
            ar := json_get(root, "authRequired");
            au := json_get(root, "authenticated");
            if ar && ar.kind == .BOOL auth_req = ar.bool_value;
            if au && au.kind == .BOOL authed = au.bool_value;
            uo := json_get(root, "user");
            if uo && uo.kind == .OBJECT {
                u, u_ok := json_get_string(uo, "username");
                if u_ok && u.count > 0 uname = u;
            }
        }
        auth_label := ifx !auth_req then "not required" else ifx authed then "authenticated" else "not logged in";
        print("Backend:   %\nAuth:      %\nUser:      %\n", conn.api_url, auth_label, uname);
        return true;
    }

    if cmd == "log" || cmd == "history" {
        if !conn.enabled {
            emit_error_and_exit("MISSING_ARGUMENT", "Change history log requires a remote SQLite backend (--url <url> or `sch remote use <url>`)", opts.json);
        }
        lim := ifx opts.has_limit && opts.limit > 0 then opts.limit else 20;
        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/history?limit=%", lim), "", conn.token, opts.json);
        if opts.json {
            print("%\n", resp);
            return true;
        }
        root, ok := json_parse(resp);
        if !ok || !root || root.kind != .OBJECT {
            print("%\n", resp);
            return true;
        }
        revs := json_get(root, "revisions");
        if !revs || revs.kind != .ARRAY || revs.array_values.count == 0 {
            print("No change history yet.\n");
            return true;
        }
        for revs.array_values {
            if !it || it.kind != .OBJECT continue;
            seq_v := json_get(it, "seq");
            seq := ifx seq_v && seq_v.kind == .NUMBER then seq_v.number_value else 0;
            src, _ := json_get_string(it, "source");
            msg, _ := json_get_string(it, "message");
            ts_raw, _ := json_get_string(it, "createdAt");
            ts := ifx ts_raw.count >= 19 then slice(ts_raw, 0, 19) else ts_raw;
            a: s64 = 0; m: s64 = 0; r: s64 = 0;
            sum := json_get(it, "summary");
            if sum && sum.kind == .OBJECT {
                av := json_get(sum, "added"); if av && av.kind == .NUMBER a = av.number_value;
                mv := json_get(sum, "modified"); if mv && mv.kind == .NUMBER m = mv.number_value;
                rv := json_get(sum, "removed"); if rv && rv.kind == .NUMBER r = rv.number_value;
            }
            print("#% | % | % | +% ~% -% | %\n", seq, ts, src, a, m, r, msg);
        }
        return true;
    }

    if cmd == "remote" {
        sub := ifx opts.positionals.count > 1 then to_lower_copy(opts.positionals[1]) else "list";
        cfg := read_auth_config();

        if sub == "use" || sub == "set" {
            raw_target := ifx opts.positionals.count > 2 then opts.positionals[2] else trim(opts.remote_url);
            if raw_target.count == 0 {
                emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch remote use <url>", opts.json);
            }
            norm, ok_u := normalize_remote_url(raw_target);
            if !ok_u emit_error_and_exit("VALIDATION_ERROR", sprint("Invalid remote URL: %", raw_target), opts.json);
            cfg.has_default_url = true;
            cfg.default_url = norm;
            auth_file, _ := write_auth_config(cfg, now_ms);
            if opts.json {
                sb: String_Builder;
                append(*sb, "{\n  \"defaultUrl\": ");
                json_append_escaped_string(*sb, norm);
                append(*sb, ",\n  \"authFile\": ");
                json_append_escaped_string(*sb, auth_file);
                append(*sb, "\n}\n");
                write_string(builder_to_string(*sb));
            } else {
                print("Default backend set to: %\n", norm);
            }
            return true;
        }

        if sub == "clear" || sub == "reset" || sub == "local" {
            cfg.has_default_url = false;
            cfg.default_url = "";
            auth_file, _ := write_auth_config(cfg, now_ms);
            if opts.json {
                sb: String_Builder;
                append(*sb, "{\n  \"defaultUrl\": null,\n  \"authFile\": ");
                json_append_escaped_string(*sb, auth_file);
                append(*sb, "\n}\n");
                write_string(builder_to_string(*sb));
            } else {
                print("Default backend cleared (reverted to local schedule file mode)\n");
            }
            return true;
        }

        auth_file := get_auth_file_path();
        if opts.json {
            sb: String_Builder;
            append(*sb, "{\n  \"defaultUrl\": ");
            if cfg.has_default_url json_append_escaped_string(*sb, cfg.default_url);
            else append(*sb, "null");
            append(*sb, ",\n  \"authFile\": ");
            json_append_escaped_string(*sb, auth_file);
            append(*sb, ",\n  \"profiles\": [\n");
            for cfg.profiles {
                append(*sb, "    {\"url\": ");
                json_append_escaped_string(*sb, it.url);
                append(*sb, ", \"username\": ");
                json_append_escaped_string(*sb, it.username);
                print_to_builder(*sb, ", \"isDefault\": %", ifx (cfg.has_default_url && cfg.default_url == it.url) then "true" else "false");
                append(*sb, "}");
                if it_index < cfg.profiles.count - 1 append(*sb, ",");
                append(*sb, "\n");
            }
            append(*sb, "  ]\n}\n");
            write_string(builder_to_string(*sb));
        } else {
            def_label := ifx cfg.has_default_url then cfg.default_url else "(local file mode)";
            print("Default:   %\nAuth file: %\n", def_label, auth_file);
            if cfg.profiles.count == 0 {
                print("Saved logins: (none)\n");
            } else {
                print("Saved logins:\n");
                for cfg.profiles {
                    marker := ifx (cfg.has_default_url && cfg.default_url == it.url) then "*" else " ";
                    print("  % % (%)\n", marker, it.url, it.username);
                }
            }
        }
        return true;
    }

    return false;
}

parse_single_task_envelope :: (resp: string, key: string, now_ms: s64, tz_offset_min: s64) -> Schedule_Task, bool {
    root, ok := json_parse(resp);
    if !ok || !root || root.kind != .OBJECT return .{}, false;
    tv := json_get(root, key);
    if !tv return .{}, false;
    task, t_ok := parse_task_from_json(tv, now_ms, tz_offset_min);
    return task, t_ok;
}

handle_remote_task_command :: (
    cmd: string,
    opts: Cli_Options,
    conn: Remote_Connection,
    now_ms: s64,
    tz_offset_min: s64,
) -> bool {
    if cmd == "list" {
        q_sb: String_Builder;
        first := true;
        add_q :: (sb: *String_Builder, first: *bool, k: string, v: string) {
            if v.count == 0 return;
            append(sb, ifx first.* then "?" else "&");
            first.* = false;
            print_to_builder(sb, "%=%", k, url_encode_component(v));
        }
        add_q(*q_sb, *first, "filter", opts.filter);
        add_q(*q_sb, *first, "status", opts.status);
        if opts.queued add_q(*q_sb, *first, "queued", "true");
        if opts.has_parent add_q(*q_sb, *first, "parentId", opts.parent);
        if opts.has_project add_q(*q_sb, *first, "project", opts.project);
        if opts.has_work_item add_q(*q_sb, *first, "workItem", opts.work_item);
        add_q(*q_sb, *first, "q", opts.query);

        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/tasks%", builder_to_string(*q_sb)), "", conn.token, opts.json);
        if opts.json {
            print("%\n", resp);
            return true;
        }
        root, ok := json_parse(resp);
        tasks: [..] Schedule_Task;
        if ok && root && root.kind == .OBJECT {
            arr := json_get(root, "tasks");
            if arr && arr.kind == .ARRAY {
                for arr.array_values {
                    t, t_ok := parse_task_from_json(it, now_ms, tz_offset_min);
                    if t_ok array_add(*tasks, t);
                }
            }
        }
        print("%\n", format_task_list(tasks, now_ms, tz_offset_min));
        return true;
    }

    if cmd == "projects" {
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/tasks", "", conn.token, opts.json);
        root, ok := json_parse(resp);
        tasks: [..] Schedule_Task;
        if ok && root && root.kind == .OBJECT {
            arr := json_get(root, "tasks");
            if arr && arr.kind == .ARRAY {
                for arr.array_values {
                    t, t_ok := parse_task_from_json(it, now_ms, tz_offset_min);
                    if t_ok array_add(*tasks, t);
                }
            }
        }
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

        body_sb: String_Builder;
        append(*body_sb, "{\"title\":");
        json_append_escaped_string(*body_sb, title);
        if opts.has_deadline || !opts.has_parent {
            dl := ifx opts.has_deadline then opts.deadline else format_local_iso_date_from_ms(now_ms, tz_offset_min);
            append(*body_sb, ",\"deadline\":");
            json_append_escaped_string(*body_sb, dl);
        }
        if opts.status.count > 0 {
            append(*body_sb, ",\"status\":");
            json_append_escaped_string(*body_sb, opts.status);
        }
        if opts.has_parent && trim(opts.parent).count > 0 {
            append(*body_sb, ",\"parentId\":");
            json_append_escaped_string(*body_sb, trim(opts.parent));
        }
        if opts.has_project && trim(opts.project).count > 0 {
            append(*body_sb, ",\"project\":");
            json_append_escaped_string(*body_sb, trim(opts.project));
        }
        if opts.has_work_item && trim(opts.work_item).count > 0 {
            append(*body_sb, ",\"workItem\":");
            json_append_escaped_string(*body_sb, trim(opts.work_item));
        }
        if opts.has_details && trim(opts.details).count > 0 {
            append(*body_sb, ",\"details\":");
            json_append_escaped_string(*body_sb, trim(opts.details));
        }
        if opts.jump append(*body_sb, ",\"jumpToFront\":true");
        append(*body_sb, "}");

        resp, _, _ := remote_http_request(conn.api_url, "POST", "/api/v1/tasks", builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Created: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "get" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/tasks/%", url_encode_component(opts.positionals[1])), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("%\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "edit" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        if opts.title.count == 0 && !opts.has_deadline && opts.status.count == 0 && !opts.has_parent && !opts.has_project && !opts.has_work_item && !opts.has_details && trim(opts.note).count == 0 {
            emit_error_and_exit("MISSING_ARGUMENT", "Specify at least one of --title, --deadline, --status, --parent, --project, --milestone, --details, or --note", opts.json);
        }
        body_sb: String_Builder;
        append(*body_sb, "{");
        first := true;
        if opts.title.count > 0 {
            append(*body_sb, "\"title\":"); json_append_escaped_string(*body_sb, opts.title); first = false;
        }
        if opts.has_deadline {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"deadline\":"); json_append_escaped_string(*body_sb, opts.deadline); first = false;
        }
        if opts.status.count > 0 {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"status\":"); json_append_escaped_string(*body_sb, opts.status); first = false;
        }
        if opts.has_parent {
            if !first append(*body_sb, ",");
            if trim(opts.parent).count > 0 {
                append(*body_sb, "\"parentId\":"); json_append_escaped_string(*body_sb, trim(opts.parent));
            } else {
                append(*body_sb, "\"parentId\":null");
            }
            first = false;
        }
        if opts.has_project {
            if !first append(*body_sb, ",");
            if trim(opts.project).count > 0 {
                append(*body_sb, "\"project\":"); json_append_escaped_string(*body_sb, trim(opts.project));
            } else {
                append(*body_sb, "\"project\":null");
            }
            first = false;
        }
        if opts.has_work_item {
            if !first append(*body_sb, ",");
            if trim(opts.work_item).count > 0 {
                append(*body_sb, "\"workItem\":"); json_append_escaped_string(*body_sb, trim(opts.work_item));
            } else {
                append(*body_sb, "\"workItem\":null");
            }
            first = false;
        }
        if opts.has_details {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"details\":");
            json_append_escaped_string(*body_sb, trim(opts.details));
            first = false;
        }
        if trim(opts.note).count > 0 {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"note\":");
            json_append_escaped_string(*body_sb, trim(opts.note));
            first = false;
        }
        if trim(opts.if_unmodified_since).count > 0 {
            if !first append(*body_sb, ",");
            append(*body_sb, "\"ifUnmodifiedSince\":");
            json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
            first = false;
        }
        append(*body_sb, "}");
        resp, _, _ := remote_http_request(conn.api_url, "PATCH", sprint("/api/v1/tasks/%", url_encode_component(opts.positionals[1])), builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "status" {
        if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch status <id> <todo|in_progress|blocked|in_review|done>", opts.json);
        body_sb: String_Builder;
        append(*body_sb, "{\"status\":");
        json_append_escaped_string(*body_sb, opts.positionals[2]);
        if trim(opts.note).count > 0 {
            append(*body_sb, ",\"note\":");
            json_append_escaped_string(*body_sb, trim(opts.note));
        }
        if trim(opts.if_unmodified_since).count > 0 {
            append(*body_sb, ",\"ifUnmodifiedSince\":");
            json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
        }
        append(*body_sb, "}");
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/status", url_encode_component(opts.positionals[1])), builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Status updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "done" || cmd == "reopen" || cmd == "toggle" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        enc_id := url_encode_component(opts.positionals[1]);
        resp: string;
        if cmd == "done" {
            body_sb: String_Builder;
            append(*body_sb, "{\"status\":\"done\"");
            if trim(opts.note).count > 0 {
                append(*body_sb, ",\"note\":");
                json_append_escaped_string(*body_sb, trim(opts.note));
            }
            if trim(opts.if_unmodified_since).count > 0 {
                append(*body_sb, ",\"ifUnmodifiedSince\":");
                json_append_escaped_string(*body_sb, trim(opts.if_unmodified_since));
            }
            append(*body_sb, "}");
            resp, _, _ = remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/status", enc_id), builder_to_string(*body_sb), conn.token, opts.json);
        } else {
            resp, _, _ = remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/toggle", enc_id), "{}", conn.token, opts.json);
        }
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Updated: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "jump" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        pos := ifx opts.has_position then opts.position else 0;
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/jump", url_encode_component(opts.positionals[1])), sprint("{\"position\":%}", pos), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Queued: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "release" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/release", url_encode_component(opts.positionals[1])), "{}", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Restored to schedule: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "move" {
        if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch move <id> <up|down>", opts.json);
        dir := opts.positionals[2];
        delta := ifx dir == "up" then -1 else ifx dir == "down" then 1 else 0;
        if delta == 0 emit_error_and_exit("VALIDATION_ERROR", "Direction must be up or down", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "POST", sprint("/api/v1/tasks/%/move", url_encode_component(opts.positionals[1])), sprint("{\"delta\":%}", delta), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "task", now_ms, tz_offset_min);
        if ok print("Reordered: %\n", format_task_line(task, now_ms, tz_offset_min));
        else print("%\n", resp);
        return true;
    }

    if cmd == "delete" {
        if opts.positionals.count < 2 emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: id", opts.json);
        resp, _, _ := remote_http_request(conn.api_url, "DELETE", sprint("/api/v1/tasks/%", url_encode_component(opts.positionals[1])), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        task, ok := parse_single_task_envelope(resp, "deleted", now_ms, tz_offset_min);
        if ok print("Deleted: %\n", task.title);
        else print("%\n", resp);
        return true;
    }

    if cmd == "clear-completed" {
        resp, _, _ := remote_http_request(conn.api_url, "POST", "/api/v1/tasks/clear-completed", "{}", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        removed: s64 = 0;
        if ok && root && root.kind == .OBJECT {
            rc := json_get(root, "removedCount");
            if rc && rc.kind == .NUMBER removed = rc.number_value;
        }
        print("Cleared % completed task(s)\n", removed);
        return true;
    }

    if cmd == "stats" {
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/stats", "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            sv := json_get(root, "stats");
            if sv && sv.kind == .OBJECT {
                get_n :: (o: *Json_Value, k: string) -> s64 {
                    v := json_get(o, k);
                    return ifx v && v.kind == .NUMBER then v.number_value else 0;
                }
                s := Schedule_Stats.{
                    total = get_n(sv, "total"),
                    active = get_n(sv, "active"),
                    in_progress = get_n(sv, "inProgress"),
                    todo = get_n(sv, "todo"),
                    done = get_n(sv, "done"),
                    queued = get_n(sv, "queued"),
                    overdue = get_n(sv, "overdue"),
                    due_today = get_n(sv, "dueToday"),
                };
                print("%\n", format_stats_text(s));
                return true;
            }
        }
        print("%\n", resp);
        return true;
    }

    if cmd == "path" || cmd == "info" || cmd == "where" {
        resp, _, _ := remote_http_request(conn.api_url, "GET", "/api/v1/storage", "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            df, _ := json_get_string(root, "dataFile");
            src, _ := json_get_string(root, "source");
            print("Backend:   %\nData file: %\nSource:    %\n", conn.api_url, df, src);
            return true;
        }
        print("%\n", resp);
        return true;
    }

    return false;
}
