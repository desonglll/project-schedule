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
