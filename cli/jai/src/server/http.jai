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


handle_http_request :: (client: Socket.Socket, rt: *Server_Runtime, req: Http_Request) {
    if req.method == "OPTIONS" {
        http_send_raw(client, 204, "", "");
        return;
    }

    now_ms := now_unix_ms();
    tz_offset_min := get_local_tz_offset_minutes();
    now_iso := format_utc_iso_from_ms(now_ms);

    if handle_meta_http_routes(client, rt, req, now_ms, tz_offset_min, now_iso) return;
    if handle_task_http_routes(client, rt, req, now_ms, tz_offset_min, now_iso) return;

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
