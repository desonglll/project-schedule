// Native zero-dependency HTTP/1.1 REST API + static Web UI server for sch-jai.

HTTP_MAX_HEADER_BYTES :: 64 * 1024;
HTTP_MAX_BODY_BYTES   :: 16 * 1024 * 1024;

Http_Request :: struct {
    method:       string;
    target:       string;
    pathname:     string;
    query_string: string;
    host:         string;
    body:         string;
}

Server_Runtime :: struct {
    host:             string;
    port:             s64;
    data_file:        string;
    default_file:     string;
    config_file:      string;
    storage_source:   string;
    has_flag_override:bool;
    web_dir:          string;
}

url_decode :: (input: string) -> string {
    sb: String_Builder;
    i: s64 = 0;
    while i < input.count {
        c := input[i];
        if c == #char "+" {
            append(*sb, " ");
            i += 1;
        } else if c == #char "%" && i + 2 < input.count {
            hi, ok1 := json_hex_value(input[i + 1]);
            lo, ok2 := json_hex_value(input[i + 2]);
            if ok1 && ok2 {
                append(*sb, cast(u8)((hi << 4) | lo));
                i += 3;
                continue;
            }
            append(*sb, c);
            i += 1;
        } else {
            append(*sb, c);
            i += 1;
        }
    }
    return builder_to_string(*sb);
}

query_param_get :: (query_string: string, key: string) -> string, bool {
    if query_string.count == 0 return "", false;
    pairs := split(query_string, "&");
    for pairs {
        if it.count == 0 continue;
        eq := find_index_from_left(it, "=");
        if eq < 0 {
            if url_decode(it) == key return "", true;
            continue;
        }
        k := url_decode(slice(it, 0, eq));
        if k == key {
            v := url_decode(slice(it, eq + 1, it.count - eq - 1));
            return v, true;
        }
    }
    return "", false;
}

base64_char_val :: (c: u8) -> s32 {
    if c >= #char "A" && c <= #char "Z" return cast(s32)(c - #char "A");
    if c >= #char "a" && c <= #char "z" return cast(s32)(c - #char "a" + 26);
    if c >= #char "0" && c <= #char "9" return cast(s32)(c - #char "0" + 52);
    if c == #char "+" || c == #char "-" return 62;
    if c == #char "/" || c == #char "_" return 63;
    return -1;
}

decode_base64_string :: (raw: string) -> string {
    // Strip optional data:<mime>;base64, prefix
    src := raw;
    if begins_with(src, "data:") {
        comma := find_index_from_left(src, ",");
        if comma >= 0 src = slice(src, comma + 1, src.count - comma - 1);
    }

    out: [..] u8;
    array_reserve(*out, (src.count * 3) / 4 + 4);

    acc: u32 = 0;
    bits: s32 = 0;
    for i: 0..src.count - 1 {
        c := src[i];
        if c == #char "=" break;
        v := base64_char_val(c);
        if v < 0 continue;
        acc = (acc << 6) | cast(u32) v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            array_add(*out, cast(u8)((acc >> cast(u32) bits) & 0xFF));
        }
    }

    res: string;
    res.data = out.data;
    res.count = out.count;
    return res;
}

sanitize_attachment_name :: (raw_name: string) -> string {
    base := trim(raw_name);
    last_slash := find_index_from_right(base, "/");
    if last_slash >= 0 base = slice(base, last_slash + 1, base.count - last_slash - 1);
    last_bs := find_index_from_right(base, "\\");
    if last_bs >= 0 base = slice(base, last_bs + 1, base.count - last_bs - 1);

    sb: String_Builder;
    prev_dash := false;
    for i: 0..base.count - 1 {
        c := base[i];
        is_safe := (c >= #char "a" && c <= #char "z") ||
                   (c >= #char "A" && c <= #char "Z") ||
                   (c >= #char "0" && c <= #char "9") ||
                   c == #char "." || c == #char "_" || c == #char "-" ||
                   c >= 0x80; // preserve UTF-8 bytes
        if is_safe {
            append(*sb, c);
            prev_dash = false;
        } else if !prev_dash {
            append(*sb, "-");
            prev_dash = true;
        }
    }
    cleaned := trim(builder_to_string(*sb), "-");
    return ifx cleaned.count > 0 then cleaned else "attachment";
}

content_type_for_path :: (file_path: string) -> string {
    lower := to_lower_copy(file_path);
    if ends_with(lower, ".html") return "text/html; charset=utf-8";
    if ends_with(lower, ".js") || ends_with(lower, ".mjs") return "application/javascript; charset=utf-8";
    if ends_with(lower, ".css") return "text/css; charset=utf-8";
    if ends_with(lower, ".json") return "application/json; charset=utf-8";
    if ends_with(lower, ".svg") return "image/svg+xml";
    if ends_with(lower, ".png") return "image/png";
    if ends_with(lower, ".jpg") || ends_with(lower, ".jpeg") return "image/jpeg";
    if ends_with(lower, ".gif") return "image/gif";
    if ends_with(lower, ".webp") return "image/webp";
    if ends_with(lower, ".ico") return "image/x-icon";
    if ends_with(lower, ".pdf") return "application/pdf";
    if ends_with(lower, ".txt") return "text/plain; charset=utf-8";
    if ends_with(lower, ".md") return "text/markdown; charset=utf-8";
    return "application/octet-stream";
}

resolve_web_dist_dir :: (explicit_web_dir: string) -> string {
    candidates: [..] string;
    if trim(explicit_web_dir).count > 0 array_add(*candidates, expand_user_path(explicit_web_dir));

    env_web, env_ok := get_env_string("SCHEDULE_WEB_DIR");
    if env_ok && trim(env_web).count > 0 array_add(*candidates, expand_user_path(env_web));

    exec_path := System.get_path_of_running_executable();
    if exec_path.count > 0 {
        exec_dir := trim_right(path_strip_filename(exec_path), "/\\");
        if exec_dir.count > 0 {
            array_add(*candidates, sprint("%/../dist", exec_dir));
            array_add(*candidates, sprint("%/web", exec_dir));
        }
    }

    array_add(*candidates, "dist");
    array_add(*candidates, sprint("%/web", get_default_data_dir()));

    for candidates {
        idx_file := sprint("%/index.html", trim_right(it, "/\\"));
        if File_Utilities.file_exists(idx_file) {
            return trim_right(it, "/\\");
        }
    }
    return "";
}

http_status_reason :: (code: s32) -> string {
    if code == {
        case 200; return "OK";
        case 201; return "Created";
        case 204; return "No Content";
        case 400; return "Bad Request";
        case 404; return "Not Found";
        case 409; return "Conflict";
        case 413; return "Payload Too Large";
        case 500; return "Internal Server Error";
        case;     return "OK";
    }
}

socket_send_all :: (client: Socket.Socket, data: string) {
    sent_total: s64 = 0;
    while sent_total < data.count {
        n := Socket.send(client, data.data + sent_total, cast(u64)(data.count - sent_total), 0);
        if n <= 0 break;
        sent_total += n;
    }
}

http_send_raw :: (
    client: Socket.Socket,
    status: s32,
    content_type: string,
    body: string,
    extra_headers: string = "",
) {
    sb: String_Builder;
    print_to_builder(*sb, "HTTP/1.1 % %\r\n", status, http_status_reason(status));
    if content_type.count > 0 {
        print_to_builder(*sb, "Content-Type: %\r\n", content_type);
    }
    print_to_builder(*sb, "Content-Length: %\r\n", body.count);
    append(*sb, "Access-Control-Allow-Origin: *\r\n");
    append(*sb, "Access-Control-Allow-Methods: GET,POST,PATCH,PUT,DELETE,OPTIONS\r\n");
    append(*sb, "Access-Control-Allow-Headers: Content-Type,Authorization\r\n");
    if extra_headers.count > 0 append(*sb, extra_headers);
    append(*sb, "Connection: close\r\n\r\n");
    socket_send_all(client, builder_to_string(*sb));
    if body.count > 0 socket_send_all(client, body);
}

http_send_json :: (client: Socket.Socket, status: s32, json_body: string) {
    http_send_raw(client, status, "application/json; charset=utf-8", json_body);
}

http_send_error :: (client: Socket.Socket, status: s32, code: string, message: string) {
    sb: String_Builder;
    append(*sb, "{\"error\":{\"code\":");
    json_append_escaped_string(*sb, code);
    append(*sb, ",\"message\":");
    json_append_escaped_string(*sb, message);
    append(*sb, "}}");
    http_send_json(client, status, builder_to_string(*sb));
}

http_read_request :: (client: Socket.Socket) -> Http_Request, bool {
    req: Http_Request;
    buf: [..] u8;
    array_reserve(*buf, 4096);
    chunk: [4096] u8;

    header_end: s64 = -1;
    content_length: s64 = 0;

    while true {
        n := Socket.recv(client, chunk.data, cast(u64) chunk.count, 0);
        if n <= 0 break;

        prev_len := buf.count;
        array_resize(*buf, prev_len + n);
        memcpy(buf.data + prev_len, chunk.data, n);

        if header_end < 0 {
            view := string.{ count = buf.count, data = buf.data };
            idx := find_index_from_left(view, "\r\n\r\n");
            if idx >= 0 {
                header_end = idx + 4;
                headers_str := slice(view, 0, idx);
                lines := split(headers_str, "\r\n");
                for li: 1..lines.count - 1 {
                    line := lines[li];
                    colon := find_index_from_left(line, ":");
                    if colon < 0 continue;
                    k := to_lower_copy(trim(slice(line, 0, colon)));
                    v := trim(slice(line, colon + 1, line.count - colon - 1));
                    if k == "content-length" {
                        cl, ok := string_to_int(v);
                        if ok && cl > 0 content_length = cl;
                    } else if k == "host" {
                        req.host = v;
                    }
                }
                if content_length > HTTP_MAX_BODY_BYTES return req, false;
            } else if buf.count > HTTP_MAX_HEADER_BYTES {
                return req, false;
            }
        }

        if header_end >= 0 && buf.count >= header_end + content_length break;
    }

    if header_end < 0 return req, false;
    full := string.{ count = buf.count, data = buf.data };
    header_block := slice(full, 0, header_end - 4);
    first_eol := find_index_from_left(header_block, "\r\n");
    req_line := ifx first_eol >= 0 then slice(header_block, 0, first_eol) else header_block;
    parts := split(req_line, " ");
    if parts.count < 2 return req, false;

    req.method = parts[0];
    req.target = parts[1];
    q_idx := find_index_from_left(req.target, "?");
    if q_idx >= 0 {
        req.pathname = slice(req.target, 0, q_idx);
        req.query_string = slice(req.target, q_idx + 1, req.target.count - q_idx - 1);
    } else {
        req.pathname = req.target;
    }

    while req.pathname.count > 1 && req.pathname[req.pathname.count - 1] == #char "/" {
        req.pathname.count -= 1;
    }

    body_len := min(content_length, buf.count - header_end);
    if body_len > 0 {
        req.body = slice(full, header_end, body_len);
    }
    return req, true;
}

parse_attachments_from_json :: (v: *Json_Value) -> [..] Task_Attachment {
    result: [..] Task_Attachment;
    if !v || v.kind != .ARRAY return result;
    for v.array_values {
        if !it || it.kind != .OBJECT continue;
        aid, ok1 := json_get_string(it, "id");
        aname, ok2 := json_get_string(it, "name");
        amime, ok3 := json_get_string(it, "mimeType");
        aurl, ok4 := json_get_string(it, "url");
        acreated, ok5 := json_get_string(it, "createdAt");
        asize := json_get(it, "size");
        if !ok1 || !ok2 || !ok3 || !ok4 || !ok5 || !asize || asize.kind != .NUMBER continue;
        att := Task_Attachment.{
            id = aid,
            name = aname,
            mime_type = amime,
            size = asize.number_value,
            url = aurl,
            created_at = acreated,
        };
        sfn, sfn_ok := json_get_string(it, "storageFileName");
        if sfn_ok && sfn.count > 0 {
            att.has_storage_file = true;
            att.storage_file_name = sfn;
        }
        durl, durl_ok := json_get_string(it, "dataUrl");
        if durl_ok && durl.count > 0 {
            att.has_data_url = true;
            att.data_url = durl;
        }
        array_add(*result, att);
    }
    return result;
}

parse_subtasks_from_json :: (v: *Json_Value) -> [..] Task_Subtask {
    result: [..] Task_Subtask;
    if !v || v.kind != .ARRAY return result;
    for v.array_values {
        if !it || it.kind != .OBJECT continue;
        sid, ok1 := json_get_string(it, "id");
        stitle, ok2 := json_get_string(it, "title");
        screated, ok3 := json_get_string(it, "createdAt");
        scomp := json_get(it, "completed");
        if !ok1 || !ok2 || !ok3 || !scomp || scomp.kind != .BOOL continue;
        array_add(*result, Task_Subtask.{
            id = sid,
            title = stitle,
            completed = scomp.bool_value,
            created_at = screated,
        });
    }
    return result;
}

encode_tasks_with_file_envelope :: (tasks: [] Schedule_Task, data_file: string) -> string {
    sb: String_Builder;
    append(*sb, "{\n  \"tasks\": [\n");
    for tasks {
        append_task_json(*sb, it, "    ");
        if it_index < tasks.count - 1 append(*sb, ",");
        append(*sb, "\n");
    }
    print_to_builder(*sb, "  ],\n  \"count\": %,\n  \"dataFile\": ", tasks.count);
    json_append_escaped_string(*sb, data_file);
    append(*sb, "\n}");
    return builder_to_string(*sb);
}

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

handle_http_request :: (client: Socket.Socket, rt: *Server_Runtime, req: Http_Request) {
    if req.method == "OPTIONS" {
        http_send_raw(client, 204, "", "");
        return;
    }

    now_ms := now_unix_ms();
    tz_offset_min := get_local_tz_offset_minutes();
    now_iso := format_utc_iso_from_ms(now_ms);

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
        return;
    }

    // Docs / OpenAPI
    if req.method == "GET" && req.pathname == "/docs" {
        http_send_raw(client, 200, "text/html; charset=utf-8", render_fallback_docs_html(rt));
        return;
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
        return;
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
            return;
        }
        if req.method == "PUT" {
            root, ok := json_parse(req.body);
            if !ok || !root || root.kind != .OBJECT {
                http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
                return;
            }
            df_val := json_get(root, "dataFile");
            if !df_val || (df_val.kind != .NULL && df_val.kind != .STRING) {
                http_send_error(client, 400, "VALIDATION_ERROR", "dataFile must be string or null");
                return;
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
            return;
        }
    }

    // Stats
    if req.method == "GET" && req.pathname == "/api/v1/stats" {
        tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
        stats := compute_stats(tasks, now_ms, tz_offset_min);
        http_send_json(client, 200, encode_stats_envelope(stats));
        return;
    }

    // Attachments upload
    if req.method == "POST" && req.pathname == "/api/v1/attachments" {
        root, ok := json_parse(req.body);
        if !ok || !root || root.kind != .OBJECT {
            http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
            return;
        }
        raw_name, ok_n := json_get_string(root, "name");
        raw_b64, ok_b := json_get_string(root, "dataBase64");
        if !ok_n || !ok_b || trim(raw_name).count == 0 || raw_b64.count == 0 {
            http_send_error(client, 400, "VALIDATION_ERROR", "name and dataBase64 are required");
            return;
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
            return;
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
        return;
    }

    // Attachments download
    if req.method == "GET" && begins_with(req.pathname, "/api/v1/attachments/") {
        raw_file := slice(req.pathname, "/api/v1/attachments/".count, req.pathname.count - "/api/v1/attachments/".count);
        file_name := url_decode(raw_file);
        if file_name.count == 0 || contains(file_name, "/") || contains(file_name, "\\") || contains(file_name, "..") {
            http_send_error(client, 404, "ATTACHMENT_NOT_FOUND", "Invalid attachment filename");
            return;
        }
        data_dir := trim_right(path_strip_filename(rt.data_file), "/\\");
        full_path := ifx data_dir.count > 0 then sprint("%/attachments/%", data_dir, file_name) else sprint("attachments/%", file_name);
        bytes, ok := read_entire_file(full_path, log_errors = false);
        if !ok {
            http_send_error(client, 404, "ATTACHMENT_NOT_FOUND", "Attachment not found");
            return;
        }
        http_send_raw(client, 200, content_type_for_path(file_name), bytes, "Cache-Control: public, max-age=31536000, immutable\r\n");
        return;
    }

    // Tasks collection: GET & POST
    if req.pathname == "/api/v1/tasks" {
        if req.method == "GET" {
            tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
            sort_tasks_for_schedule(tasks, tz_offset_min);

            filter_val, _ := query_param_get(req.query_string, "filter");
            status_val, _ := query_param_get(req.query_string, "status");
            queued_val, has_queued := query_param_get(req.query_string, "queued");
            q_val, _ := query_param_get(req.query_string, "q");
            proj_val, _ := query_param_get(req.query_string, "project");
            wi_val, wi_q_ok := query_param_get(req.query_string, "milestone");
            if !wi_q_ok || trim(wi_val).count == 0 {
                wi_val, _ = query_param_get(req.query_string, "workItem");
            }
            q_lower := to_lower_copy(trim(q_val));
            proj_lower := to_lower_copy(trim(proj_val));
            wi_lower := to_lower_copy(trim(wi_val));

            filtered: [..] Schedule_Task;
            for tasks {
                if status_val.count > 0 {
                    st, st_ok := parse_task_status(status_val);
                    if st_ok && it.status != st continue;
                }
                if filter_val == "active" && it.status == .DONE continue;
                if filter_val == "in_progress" && it.status != .IN_PROGRESS continue;
                if filter_val == "blocked" && it.status != .BLOCKED continue;
                if filter_val == "in_review" && it.status != .IN_REVIEW continue;
                if filter_val == "todo" && it.status != .TODO continue;
                if filter_val == "done" && it.status != .DONE continue;
                if has_queued {
                    want_q := queued_val == "true";
                    if queued_val == "true" || queued_val == "false" {
                        if is_task_queued(it) != want_q continue;
                    }
                }
                if proj_lower.count > 0 {
                    if proj_lower == "__none__" {
                        if it.has_project && trim(it.project).count > 0 continue;
                    } else if !it.has_project || to_lower_copy(trim(it.project)) != proj_lower {
                        continue;
                    }
                }
                if wi_lower.count > 0 {
                    if wi_lower == "__none__" {
                        if it.has_work_item && trim(it.work_item).count > 0 continue;
                    } else if !it.has_work_item || to_lower_copy(trim(it.work_item)) != wi_lower {
                        continue;
                    }
                }
                if q_lower.count > 0 {
                    t_lower := to_lower_copy(it.title);
                    found, _ := contains(t_lower, q_lower);
                    if !found continue;
                }
                array_add(*filtered, it);
            }
            http_send_json(client, 200, encode_tasks_with_file_envelope(filtered, rt.data_file));
            return;
        }

        if req.method == "POST" {
            root, ok := json_parse(req.body);
            if !ok || !root || root.kind != .OBJECT {
                http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
                return;
            }
            raw_title, ok_t := json_get_string(root, "title");
            title := trim(raw_title);
            if !ok_t || title.count == 0 {
                http_send_error(client, 400, "VALIDATION_ERROR", "title is required");
                return;
            }
            norm_dl: string;
            dl_val := json_get(root, "deadline");
            if dl_val && dl_val.kind != .NULL {
                if dl_val.kind != .STRING || trim(dl_val.string_value).count == 0 {
                    http_send_error(client, 400, "VALIDATION_ERROR", "Invalid deadline format");
                    return;
                }
                dl_ok: bool;
                norm_dl, dl_ok = normalize_deadline_input(dl_val.string_value, now_ms, tz_offset_min);
                if !dl_ok {
                    http_send_error(client, 400, "VALIDATION_ERROR", "Invalid deadline format");
                    return;
                }
            } else {
                norm_dl = format_local_iso_date_from_ms(now_ms, tz_offset_min);
            }
            active_status := Task_Status.TODO;
            st_str, st_has := json_get_string(root, "status");
            if st_has && st_str.count > 0 {
                st, st_ok := parse_task_status(st_str);
                if !st_ok || st == .DONE {
                    http_send_error(client, 400, "VALIDATION_ERROR", "status must be todo or in_progress");
                    return;
                }
                active_status = st;
            }
            jump := false;
            j_val := json_get(root, "jumpToFront");
            if j_val && j_val.kind == .BOOL jump = j_val.bool_value;
            proj_str, proj_has := json_get_string(root, "project");
            proj_clean := trim(proj_str);
            wi_str, wi_has := json_get_string(root, "workItem");
            if !wi_has {
                wi_str, wi_has = json_get_string(root, "milestone");
            }
            wi_clean := trim(wi_str);

            tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
            new_id := generate_task_id();
            new_task := Schedule_Task.{
                id = new_id,
                title = title,
                deadline = norm_dl,
                status = active_status,
                previous_active_status = active_status,
                has_queue_order = jump,
                queue_order = 0,
                has_project = proj_has && proj_clean.count > 0,
                project = proj_clean,
                has_work_item = wi_has && wi_clean.count > 0,
                work_item = wi_clean,
                created_at = now_iso,
                updated_at = now_iso,
            };
            det_str, det_ok := json_get_string(root, "details");
            if det_ok && trim(det_str).count > 0 {
                new_task.has_details = true;
                new_task.details = trim(det_str);
            }
            subs_val := json_get(root, "subtasks");
            if subs_val new_task.subtasks = parse_subtasks_from_json(subs_val);
            atts_val := json_get(root, "attachments");
            if atts_val new_task.attachments = parse_attachments_from_json(atts_val);

            add_task_with_queue_handling(*tasks, new_task, tz_offset_min);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);

            idx, _ := resolve_task_index(tasks, new_id);
            http_send_json(client, 201, encode_single_task_envelope("task", tasks[idx]));
            return;
        }
    }

    // Clear completed
    if req.method == "POST" && req.pathname == "/api/v1/tasks/clear-completed" {
        tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
        remaining: [..] Schedule_Task;
        for tasks {
            if it.status != .DONE array_add(*remaining, it);
        }
        removed := tasks.count - remaining.count;
        write_tasks_to_file(rt.data_file, remaining, now_ms, tz_offset_min);
        sort_tasks_for_schedule(remaining, tz_offset_min);
        http_send_json(client, 200, encode_clear_completed_envelope(removed, remaining));
        return;
    }

    // Bulk sync (used by Web UI!)
    if req.method == "PUT" && req.pathname == "/api/v1/tasks/sync" {
        root, ok := json_parse(req.body);
        if !ok || !root || root.kind != .OBJECT {
            http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
            return;
        }
        tasks_val := json_get(root, "tasks");
        if !tasks_val || tasks_val.kind != .ARRAY {
            http_send_error(client, 400, "VALIDATION_ERROR", "tasks array is required");
            return;
        }
        parsed: [..] Schedule_Task;
        for tasks_val.array_values {
            t, t_ok := parse_task_from_json(it, now_ms, tz_offset_min);
            if !t_ok {
                http_send_error(client, 400, "VALIDATION_ERROR", "Invalid task in sync payload");
                return;
            }
            array_add(*parsed, t);
        }
        write_tasks_to_file(rt.data_file, parsed, now_ms, tz_offset_min);
        sort_tasks_for_schedule(parsed, tz_offset_min);
        http_send_json(client, 200, encode_tasks_with_file_envelope(parsed, rt.data_file));
        return;
    }

    // Single task & actions: /api/v1/tasks/:id[/action]
    if begins_with(req.pathname, "/api/v1/tasks/") {
        rest := slice(req.pathname, "/api/v1/tasks/".count, req.pathname.count - "/api/v1/tasks/".count);
        slash := find_index_from_left(rest, "/");
        task_id := url_decode(ifx slash >= 0 then slice(rest, 0, slash) else rest);
        action := ifx slash >= 0 then slice(rest, slash + 1, rest.count - slash - 1) else "";

        tasks := read_tasks_from_file(rt.data_file, now_ms, tz_offset_min, rt.storage_source, true);
        idx, res := resolve_task_index(tasks, task_id);
        if res == .NOT_FOUND {
            http_send_error(client, 404, "TASK_NOT_FOUND", sprint("Task not found: %", task_id));
            return;
        }
        if res == .AMBIGUOUS {
            http_send_error(client, 409, "AMBIGUOUS_TASK_ID", sprint("Ambiguous task ID prefix: %", task_id));
            return;
        }
        target_id := tasks[idx].id;

        if action.count == 0 {
            if req.method == "GET" {
                http_send_json(client, 200, encode_single_task_envelope("task", tasks[idx]));
                return;
            }
            if req.method == "DELETE" {
                deleted := tasks[idx];
                array_ordered_remove_by_index(*tasks, idx);
                write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
                http_send_json(client, 200, encode_single_task_envelope("deleted", deleted));
                return;
            }
            if req.method == "PATCH" {
                root, ok := json_parse(req.body);
                if !ok || !root || root.kind != .OBJECT {
                    http_send_error(client, 400, "INVALID_JSON", "Invalid JSON body");
                    return;
                }
                target := *tasks[idx];
                t_str, has_t := json_get_string(root, "title");
                if has_t {
                    trimmed := trim(t_str);
                    if trimmed.count == 0 { http_send_error(client, 400, "VALIDATION_ERROR", "title cannot be empty"); return; }
                    target.title = trimmed;
                    target.updated_at = now_iso;
                }
                d_str, has_d := json_get_string(root, "deadline");
                if has_d {
                    norm, dl_ok := normalize_deadline_input(d_str, now_ms, tz_offset_min);
                    if !dl_ok { http_send_error(client, 400, "VALIDATION_ERROR", "Invalid deadline"); return; }
                    target.deadline = norm;
                    target.updated_at = now_iso;
                }
                s_str, has_s := json_get_string(root, "status");
                if has_s {
                    st, st_ok := parse_task_status(s_str);
                    if !st_ok { http_send_error(client, 400, "VALIDATION_ERROR", "Invalid status"); return; }
                    transition_task_status(target, st, now_iso);
                }
                proj_val := json_get(root, "project");
                if proj_val {
                    if proj_val.kind == .NULL {
                        target.has_project = false;
                        target.project = "";
                        target.updated_at = now_iso;
                    } else if proj_val.kind == .STRING {
                        trimmed_proj := trim(proj_val.string_value);
                        target.has_project = trimmed_proj.count > 0;
                        target.project = trimmed_proj;
                        target.updated_at = now_iso;
                    }
                }
                wi_val := json_get(root, "workItem");
                if !wi_val wi_val = json_get(root, "milestone");
                if wi_val {
                    if wi_val.kind == .NULL {
                        target.has_work_item = false;
                        target.work_item = "";
                        target.updated_at = now_iso;
                    } else if wi_val.kind == .STRING {
                        trimmed_wi := trim(wi_val.string_value);
                        target.has_work_item = trimmed_wi.count > 0;
                        target.work_item = trimmed_wi;
                        target.updated_at = now_iso;
                    }
                }
                det_val := json_get(root, "details");
                if det_val && det_val.kind == .STRING {
                    trimmed_det := trim(det_val.string_value);
                    target.has_details = trimmed_det.count > 0;
                    target.details = trimmed_det;
                    target.updated_at = now_iso;
                }
                subs_val := json_get(root, "subtasks");
                if subs_val && subs_val.kind == .ARRAY {
                    target.subtasks = parse_subtasks_from_json(subs_val);
                    target.updated_at = now_iso;
                }
                atts_val := json_get(root, "attachments");
                if atts_val && atts_val.kind == .ARRAY {
                    target.attachments = parse_attachments_from_json(atts_val);
                    target.updated_at = now_iso;
                }

                write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
                final_idx, _ := resolve_task_index(tasks, target_id);
                http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
                return;
            }
        }

        if req.method == "POST" && action == "status" {
            root, ok := json_parse(req.body);
            st_str, has_s := ifx ok && root then json_get_string(root, "status") else "", false;
            st, st_ok := parse_task_status(st_str);
            if !has_s || !st_ok { http_send_error(client, 400, "VALIDATION_ERROR", "Invalid status"); return; }
            transition_task_status(*tasks[idx], st, now_iso);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return;
        }
        if req.method == "POST" && action == "toggle" {
            toggle_task_completion(*tasks[idx], now_iso);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return;
        }
        if req.method == "POST" && action == "jump" {
            pos: s64 = 0;
            root, ok := json_parse(req.body);
            if ok && root && root.kind == .OBJECT {
                pv := json_get(root, "position");
                if pv && pv.kind == .NUMBER && pv.number_value >= 0 pos = pv.number_value;
            }
            jump_task_in_queue(tasks, target_id, pos, now_iso, tz_offset_min);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return;
        }
        if req.method == "POST" && action == "release" {
            release_task_from_queue(tasks, target_id, now_iso, tz_offset_min);
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return;
        }
        if req.method == "POST" && action == "move" {
            root, ok := json_parse(req.body);
            dv := ifx ok && root && root.kind == .OBJECT then json_get(root, "delta") else null;
            if !dv || dv.kind != .NUMBER || (dv.number_value != -1 && dv.number_value != 1) {
                http_send_error(client, 400, "VALIDATION_ERROR", "delta must be -1 or 1");
                return;
            }
            moved := move_queued_task(tasks, target_id, dv.number_value, now_iso, tz_offset_min);
            if !moved {
                http_send_error(client, 400, "TASK_NOT_QUEUED", "Task is not in priority queue");
                return;
            }
            write_tasks_to_file(rt.data_file, tasks, now_ms, tz_offset_min);
            final_idx, _ := resolve_task_index(tasks, target_id);
            http_send_json(client, 200, encode_single_task_envelope("task", tasks[final_idx]));
            return;
        }
    }

    // Static Web UI (non-/api routes)
    if req.method == "GET" && !begins_with(req.pathname, "/api/") {
        if try_serve_static_web(client, rt.web_dir, req.pathname) return;
        if req.pathname == "/" {
            http_send_raw(client, 200, "text/html; charset=utf-8", render_fallback_docs_html(rt));
            return;
        }
    }

    http_send_error(client, 404, "NOT_FOUND", sprint("Route not found: % %", req.method, req.pathname));
}

run_http_server_blocking :: (rt: *Server_Runtime, quiet: bool = false) -> bool {
    Socket.socket_init();

    listen_fd := Socket.socket(Socket.AF_INET, .STREAM, .TCP);
    if listen_fd == Socket.INVALID_SOCKET {
        if !quiet write_string("Failed to create TCP socket\n", to_standard_error = true);
        return false;
    }

    opt: s32 = 1;
    Socket.setsockopt(listen_fd, Socket.SOL_SOCKET, Socket.SO_REUSEADDR, *opt, size_of(s32));

    if Socket.bind(listen_fd, rt.host, cast(u16) rt.port) != 0 {
        if !quiet write_string(sprint("Failed to bind %:% (port may already be in use)\n", rt.host, rt.port), to_standard_error = true);
        Socket.close_and_reset(*listen_fd);
        return false;
    }

    if Socket.listen(listen_fd, 128) != 0 {
        if !quiet write_string("Failed to listen on socket\n", to_standard_error = true);
        Socket.close_and_reset(*listen_fd);
        return false;
    }

    if !quiet {
        base_url := sprint("http://%:%", rt.host, rt.port);
        print("Project Schedule (Jai Native v%) listening at %\n", APP_VERSION, base_url);
        if rt.web_dir.count > 0 print("Web UI:           %/\n", base_url);
        else print("Web UI:           not found (place built dist/ in ~/.project-schedule/web)\n");
        print("API docs:         %/docs\n", base_url);
        print("Data file:        %\n", rt.data_file);
    }

    while true {
        client, _ := Socket.accept(listen_fd);
        if client == Socket.INVALID_SOCKET continue;

        #if OS == .MACOS {
            no_sigpipe: s32 = 1;
            Socket.setsockopt(client, Socket.SOL_SOCKET, Socket.SO_NOSIGPIPE, *no_sigpipe, size_of(s32));
        }

        req, ok := http_read_request(client);
        if ok {
            handle_http_request(client, rt, req);
        }
        Socket.close_and_reset(*client);
        reset_temporary_storage();
    }

    return true;
}
