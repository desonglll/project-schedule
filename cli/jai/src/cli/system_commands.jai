// Local system CLI commands: serve/daemon, path/info/where, and self-update.

handle_system_cli_command :: (
    cmd: string,
    opts: Cli_Options,
    loc: Data_File_Resolution,
    now_ms: s64,
    tz_offset_min: s64,
) -> bool {
    if cmd == "serve" {
        sub := ifx opts.positionals.count > 1 then to_lower_copy(opts.positionals[1]) else "";
        srv_host := trim(opts.host);
        if srv_host.count == 0 {
            eh, ok := get_env_string("HOST");
            srv_host = ifx ok && trim(eh).count > 0 then trim(eh) else "127.0.0.1";
        }
        srv_port: s64 = 3456;
        if opts.has_port {
            srv_port = opts.port;
        } else {
            ep, ok := get_env_string("PORT");
            if ok {
                pv, pok := string_to_int(trim(ep));
                if pok && pv > 0 && pv <= 65535 srv_port = pv;
            }
        }

        if sub == "status" {
            emit_daemon_status(srv_host, srv_port, opts.json);
            return true;
        }
        if sub == "stop" || opts.stop_daemon {
            stopped, was_running, pid := stop_daemon_process(srv_host, srv_port);
            if opts.json {
                print("{\"stopped\":%,\"wasRunning\":%,\"pid\":%}\n",
                    ifx stopped then "true" else "false",
                    ifx was_running then "true" else "false",
                    ifx pid > 0 then sprint("%", pid) else "null");
            } else if stopped {
                print("Stopped background server (PID %)\n", pid);
            } else {
                print("No background server is currently running\n");
            }
            return true;
        }
        if sub == "logs" {
            emit_daemon_logs(opts.json);
            return true;
        }

        rt := Server_Runtime.{
            host = srv_host,
            port = srv_port,
            data_file = loc.data_file,
            default_file = loc.default_data_file,
            config_file = loc.config_file,
            storage_source = loc.source,
            has_flag_override = trim(opts.data_file).count > 0,
            web_dir = resolve_web_dist_dir(opts.web_dir),
        };

        if sub == "restart" {
            stop_daemon_process(srv_host, srv_port);
            start_daemon_process(*rt, opts.open_browser, opts.json);
            return true;
        }
        if opts.daemon || sub == "start" {
            start_daemon_process(*rt, opts.open_browser, opts.json);
            return true;
        }

        if opts.open_browser open_url_in_browser(sprint("http://%:%", rt.host, rt.port));
        ok := run_http_server_blocking(*rt, quiet = false);
        if !ok exit(1);
        return true;
    }


    if cmd == "path" || cmd == "info" || cmd == "where" {
        sub := ifx opts.positionals.count > 1 then opts.positionals[1] else "";
        if sub == "set" || sub == "reset" {
            target_input := "";
            if sub == "set" {
                if opts.positionals.count < 3 emit_error_and_exit("MISSING_ARGUMENT", "Usage: sch path set <path>", opts.json);
                target_input = opts.positionals[2];
            }

            prev_path := loc.data_file;
            target_path := ifx target_input.count > 0 then expand_user_path(target_input) else loc.default_data_file;
            migrated := false;

            if !File_Utilities.file_exists(target_path) && prev_path != target_path && File_Utilities.file_exists(prev_path) {
                existing_tasks := read_tasks_from_file(prev_path, now_ms, tz_offset_min, loc.source, opts.json);
                write_tasks_to_file(target_path, existing_tasks, now_ms, tz_offset_min);
                migrated = true;
            }

            saved_path, saved_source, ok := save_configured_data_file(target_input, now_ms);
            if !ok emit_error_and_exit("CONFIG_WRITE_ERROR", "Failed to write config file", opts.json);

            final_tasks := read_tasks_from_file(saved_path, now_ms, tz_offset_min, saved_source, opts.json);
            info := Data_File_Info.{
                data_file = saved_path,
                default_data_file = loc.default_data_file,
                config_file = loc.config_file,
                source = saved_source,
                exists = true,
                task_count = final_tasks.count,
            };
            if opts.json print("%\n", encode_data_file_switch_envelope(info, migrated));
            else print(
                "Data file updated: %\nConfig file:       %\nSource:            %\nMigrated tasks:    %\nTasks:             %\n",
                info.data_file,
                info.config_file,
                info.source,
                ifx migrated then "yes" else "no",
                info.task_count,
            );
            return true;
        }

        info := inspect_data_file_location(opts.data_file, now_ms, tz_offset_min);
        if opts.json print("%\n", encode_data_file_info_envelope(info));
        else print("%\n", format_data_file_info_text(info));
        return true;
    }


    if cmd == "update" || cmd == "self-update" || cmd == "upgrade" {
        has_task_patch := opts.title.count > 0 || opts.deadline.count > 0 || opts.status.count > 0;
        first_arg := ifx opts.positionals.count > 1 then opts.positionals[1] else "";
        if cmd == "update" && first_arg.count > 0 && !looks_like_semver_tag(first_arg) && has_task_patch {
            handle_edit_task(opts, first_arg, loc, now_ms, tz_offset_min);
            return true;
        }
        target_ver := opts.target_version;
        if target_ver.count == 0 && looks_like_semver_tag(first_arg) target_ver = first_arg;
        run_self_update(opts.check, opts.force, target_ver, opts.repo, opts.out_path, opts.json);
        return true;
    }

    return false;
}
