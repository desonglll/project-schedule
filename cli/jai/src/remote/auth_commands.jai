// Remote authentication, backend profile, and revision history commands.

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
