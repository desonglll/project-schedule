// Static Web UI serving and meta HTTP routes (/health, /docs, /openapi.json, /api/v1/storage, /stats, /attachments).

try_serve_static_web :: (client: Socket.Socket, web_dir: string, pathname: string) -> bool {
    if web_dir.count == 0 return false;
    index_path := sprint("%/index.html", web_dir);
    if !File_Utilities.file_exists(index_path) return false;

    if contains(pathname, "..") return false;
    rel := ifx pathname == "/" then "/index.html" else pathname;
    candidate := sprint("%%", web_dir, rel);
    target := ifx File_Utilities.file_exists(candidate) then candidate else index_path;

    content, ok := read_entire_file(target, log_errors = false);
    if !ok return false;
    http_send_raw(client, 200, content_type_for_path(target), content);
    return true;
}

FALLBACK_DOCS_TEMPLATE :: #string END
<!doctype html><html><head><meta charset='utf-8'><title>Project Schedule (Jai Native v%)</title>
<style>body{font-family:-apple-system,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#18181b;background:#f5f5f2;line-height:1.6;}code{background:#ebeae4;padding:2px 6px;border-radius:5px;}</style>
</head><body><h1>Project Schedule API (Jai Native v%)</h1>
<p>Data file: <code>%</code></p>
<p>Health: <a href='/health'><code>/health</code></a> · Tasks: <a href='/api/v1/tasks'><code>/api/v1/tasks</code></a> · Storage: <a href='/api/v1/storage'><code>/api/v1/storage</code></a></p>
<p>Tip: Place built Web UI assets in <code>~/.project-schedule/web</code> or <code>./dist</code> to serve the full React app at <code>/</code>.</p>
</body></html>
END;

render_fallback_docs_html :: (rt: *Server_Runtime) -> string {
    return sprint(FALLBACK_DOCS_TEMPLATE, APP_VERSION, APP_VERSION, rt.data_file);
}


handle_meta_http_routes :: (
    client: Socket.Socket,
    rt: *Server_Runtime,
    req: Http_Request,
    now_ms: s64,
    tz_offset_min: s64,
    now_iso: string,
) -> bool {
    // Health
    if req.method == "GET" && req.pathname == "/health" {
        sb: String_Builder;
        append(*sb, "{\"ok\":true,\"timestamp\":");
        json_append_escaped_string(*sb, now_iso);
        append(*sb, ",\"dataFile\":");
        json_append_escaped_string(*sb, rt.data_file);
        append(*sb, ",\"defaultDataFile\":");
        json_append_escaped_string(*sb, rt.default_file);
        append(*sb, ",\"storageSource\":");
        json_append_escaped_string(*sb, rt.storage_source);
        #if OS != .WINDOWS {
            print_to_builder(*sb, ",\"pid\":%", cast(s64) POSIX.getpid());
        }
        append(*sb, ",\"runtime\":\"jai\"}");
        http_send_json(client, 200, builder_to_string(*sb));
        return true;
    }

    // Docs / OpenAPI
    if req.method == "GET" && req.pathname == "/docs" {
        http_send_raw(client, 200, "text/html; charset=utf-8", render_fallback_docs_html(rt));
        return true;
    }
    if req.method == "GET" && req.pathname == "/openapi.json" {
        openapi_path := "openapi.json";
        if !File_Utilities.file_exists(openapi_path) && rt.web_dir.count > 0 {
            openapi_path = sprint("%/../openapi.json", rt.web_dir);
        }
        raw, ok := read_entire_file(openapi_path, log_errors = false);
        if ok {
            http_send_json(client, 200, raw);
        } else {
            http_send_json(client, 200, sprint("{\"openapi\":\"3.1.0\",\"info\":{\"title\":\"Project Schedule API\",\"version\":\"%\"}}", APP_VERSION));
        }
        return true;
    }

    // Storage info & update
    if req.pathname == "/api/v1/storage" {
        if req.method == "GET" {
            info := Data_File_Info.{
                data_file = rt.data_file,
                default_data_file = rt.default_file,
                config_file = rt.config_file,
                source = rt.storage_source,
                exists = File_Utilities.file_exists(rt.data_file),
                task_count = 0,
            };
            if info.exists {
                tasks, ok := try_parse_tasks_file(rt.data_file, now_ms, tz_offset_min);
                if ok info.task_count = tasks.count;
            }
            http_send_json(client, 200, encode_data_file_info_envelope(info));
            return true;
        }
        if req.method == "PUT" {
            root, ok := json_parse(req.body);
            if !ok || !root || root.kind != .OBJECT {
                http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
                return true;
            }
            df_val := json_get(root, "dataFile");
            if !df_val || (df_val.kind != .NULL && df_val.kind != .STRING) {
                http_send_error(client, 400, "VALIDATION_ERROR", "dataFile must be string or null");
                return true;
            }
            target_input := ifx df_val.kind == .STRING then trim(df_val.string_value) else "";
            migrate := true;
            mig_val := json_get(root, "migrate");
            if mig_val && mig_val.kind == .BOOL migrate = mig_val.bool_value;

            prev_path := rt.data_file;
            target_path := ifx target_input.count > 0 then expand_user_path(target_input) else rt.default_file;
            migrated := false;
            if migrate && !File_Utilities.file_exists(target_path) && prev_path != target_path && File_Utilities.file_exists(prev_path) {
                existing, ex_ok := try_parse_tasks_file(prev_path, now_ms, tz_offset_min);
                if ex_ok {
                    write_tasks_to_file(target_path, existing, now_ms, tz_offset_min);
                    migrated = true;
                }
            }

            next_source := ifx target_path == rt.default_file then "default" else "config";
            if !rt.has_flag_override {
                saved_path, saved_src, saved_ok := save_configured_data_file(target_input, now_ms);
                if saved_ok {
                    target_path = saved_path;
                    next_source = saved_src;
                }
            }
            rt.data_file = copy_string(target_path);
            rt.storage_source = copy_string(next_source);

            tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
            sort_tasks_for_schedule(tasks, tz_offset_min);

            sb: String_Builder;
            append(*sb, "{\n  \"dataFile\": "); json_append_escaped_string(*sb, rt.data_file); append(*sb, ",\n");
            append(*sb, "  \"defaultDataFile\": "); json_append_escaped_string(*sb, rt.default_file); append(*sb, ",\n");
            append(*sb, "  \"configFile\": "); json_append_escaped_string(*sb, rt.config_file); append(*sb, ",\n");
            append(*sb, "  \"source\": "); json_append_escaped_string(*sb, rt.storage_source); append(*sb, ",\n");
            print_to_builder(*sb, "  \"migrated\": %,\n  \"count\": %,\n  \"tasks\": [\n", ifx migrated then "true" else "false", tasks.count);
            for tasks {
                append_task_json(*sb, it, "    ");
                if it_index < tasks.count - 1 append(*sb, ",");
                append(*sb, "\n");
            }
            append(*sb, "  ]\n}");
            http_send_json(client, 200, builder_to_string(*sb));
            return true;
        }
    }

    // Stats
    if req.method == "GET" && req.pathname == "/api/v1/stats" {
        tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
        stats := compute_stats(tasks, now_ms, tz_offset_min);
        http_send_json(client, 200, encode_stats_envelope(stats));
        return true;
    }

    // Attachments upload
    if req.method == "POST" && req.pathname == "/api/v1/attachments" {
        root, ok := json_parse(req.body);
        if !ok || !root || root.kind != .OBJECT {
            http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
            return true;
        }
        raw_name, ok_n := json_get_string(root, "name");
        raw_b64, ok_b := json_get_string(root, "dataBase64");
        if !ok_n || !ok_b || trim(raw_name).count == 0 || raw_b64.count == 0 {
            http_send_error(client, 400, "VALIDATION_ERROR", "name and dataBase64 are required");
            return true;
        }
        mime, ok_m := json_get_string(root, "mimeType");
        if !ok_m || mime.count == 0 mime = "application/octet-stream";

        bytes := decode_base64_string(raw_b64);
        safe_name := sanitize_attachment_name(raw_name);
        att_id := sprint("att-%", slice(generate_task_id(), 0, 12));
        storage_name := sprint("%-%", att_id, safe_name);

        data_dir := trim_right(path_strip_filename(rt.data_file), "/\\");
        att_dir := ifx data_dir.count > 0 then sprint("%/attachments", data_dir) else "attachments";
        make_directory_if_it_does_not_exist(att_dir, recursive = true);
        dest_path := sprint("%/%", att_dir, storage_name);
        if !write_entire_file(dest_path, bytes) {
            http_send_error(client, 500, "IO_ERROR", "Failed to save attachment file");
            return true;
        }

        att := Task_Attachment.{
            id = att_id,
            name = safe_name,
            mime_type = mime,
            size = bytes.count,
            url = sprint("/api/v1/attachments/%", storage_name),
            has_storage_file = true,
            storage_file_name = storage_name,
            created_at = now_iso,
        };
        sb: String_Builder;
        append(*sb, "{\n  \"attachment\": ");
        append_attachment_json(*sb, att, "  ");
        append(*sb, "\n}");
        http_send_json(client, 201, builder_to_string(*sb));
        return true;
    }

    // Attachments download
    if req.method == "GET" && begins_with(req.pathname, "/api/v1/attachments/") {
        raw_file := slice(req.pathname, "/api/v1/attachments/".count, req.pathname.count - "/api/v1/attachments/".count);
        file_name := url_decode(raw_file);
        if file_name.count == 0 || contains(file_name, "/") || contains(file_name, "\\") || contains(file_name, "..") {
            http_send_error(client, 404, "ATTACHMENT_NOT_FOUND", "Invalid attachment filename");
            return true;
        }
        data_dir := trim_right(path_strip_filename(rt.data_file), "/\\");
        full_path := ifx data_dir.count > 0 then sprint("%/attachments/%", data_dir, file_name) else sprint("attachments/%", file_name);
        bytes, ok := read_entire_file(full_path, log_errors = false);
        if !ok {
            http_send_error(client, 404, "ATTACHMENT_NOT_FOUND", "Attachment not found");
            return true;
        }
        http_send_raw(client, 200, content_type_for_path(file_name), bytes, "Cache-Control: public, max-age=31536000, immutable\r\n");
        return true;
    }

    return false;
}
