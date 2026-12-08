// Milestone & task skill helpers and remote `sch skill` command for sch-jai.

append_skill_ref_json :: (sb: *String_Builder, raw: string, path_override: string = "", note_override: string = "") {
    trimmed := trim(raw);
    name := trimmed;
    skill_path := trim(path_override);
    skill_note := trim(note_override);

    if skill_path.count == 0 && skill_note.count == 0 {
        idx := find_index_from_left(trimmed, "::");
        if idx >= 0 {
            name = trim(slice(trimmed, 0, idx));
            rest := slice(trimmed, idx + 2, trimmed.count - idx - 2);
            idx2 := find_index_from_left(rest, "::");
            if idx2 >= 0 {
                skill_path = trim(slice(rest, 0, idx2));
                skill_note = trim(slice(rest, idx2 + 2, rest.count - idx2 - 2));
            } else {
                skill_path = trim(rest);
            }
        }
    }

    append(sb, "{\"name\":");
    json_append_escaped_string(sb, name);
    if skill_path.count > 0 {
        append(sb, ",\"path\":");
        json_append_escaped_string(sb, skill_path);
    }
    if skill_note.count > 0 {
        append(sb, ",\"note\":");
        json_append_escaped_string(sb, skill_note);
    }
    append(sb, "}");
}

append_skill_list_json :: (sb: *String_Builder, raw_skills: [] string) {
    append(sb, "[");
    first := true;
    for raw_skills {
        trimmed := trim(it);
        if trimmed.count == 0 continue;
        if !first append(sb, ",");
        append_skill_ref_json(sb, trimmed);
        first = false;
    }
    append(sb, "]");
}

print_effective_skills_from_envelope :: (resp: string) {
    root, ok := json_parse(resp);
    if !ok || !root || root.kind != .OBJECT return;
    eff := json_get(root, "effectiveSkills");
    if !eff || eff.kind != .OBJECT return;

    skills_val := json_get(eff, "skills");
    if skills_val && skills_val.kind == .ARRAY && skills_val.array_values.count > 0 {
        mode, has_mode := json_get_string(eff, "mode");
        sb: String_Builder;
        append(*sb, "Skills");
        if has_mode && mode == "override" append(*sb, " [override]");
        append(*sb, ": ");
        for skills_val.array_values {
            if it_index > 0 append(*sb, ", ");
            name, _ := json_get_string(it, "name");
            source, has_src := json_get_string(it, "source");
            spath, has_path := json_get_string(it, "path");
            snote, has_note := json_get_string(it, "note");
            append(*sb, name);
            if has_src print_to_builder(*sb, "(%)", source);
            if has_path && has_note {
                print_to_builder(*sb, " [% — %]", spath, snote);
            } else if has_path {
                print_to_builder(*sb, " [%]", spath);
            } else if has_note {
                print_to_builder(*sb, " [%]", snote);
            }
        }
        print("%\n", builder_to_string(*sb));
    }

    rules, has_rules := json_get_string(eff, "rules");
    if has_rules && trim(rules).count > 0 {
        print("Rules:\n%\n", rules);
    }
}

print_milestone_skill_item :: (item: *Json_Value) {
    if !item || item.kind != .OBJECT return;
    proj, has_proj := json_get_string(item, "project");
    wi, _ := json_get_string(item, "workItem");
    scope := ifx has_proj && proj.count > 0 then sprint("% / %", proj, wi) else wi;

    sb: String_Builder;
    print_to_builder(*sb, "[%] Skills: ", scope);
    skills_val := json_get(item, "skills");
    if skills_val && skills_val.kind == .ARRAY && skills_val.array_values.count > 0 {
        for skills_val.array_values {
            if it_index > 0 append(*sb, ", ");
            name, _ := json_get_string(it, "name");
            spath, has_path := json_get_string(it, "path");
            snote, has_note := json_get_string(it, "note");
            append(*sb, name);
            if has_path && has_note {
                print_to_builder(*sb, " (% — %)", spath, snote);
            } else if has_path {
                print_to_builder(*sb, " (%)", spath);
            } else if has_note {
                print_to_builder(*sb, " (%)", snote);
            }
        }
    } else {
        append(*sb, "(none)");
    }
    print("%\n", builder_to_string(*sb));
    rules, has_rules := json_get_string(item, "rules");
    if has_rules && trim(rules).count > 0 {
        print("  Rules: %\n", rules);
    }
}

build_milestone_skill_query :: (project: string, milestone: string) -> string {
    q_sb: String_Builder;
    first := true;
    if trim(project).count > 0 {
        append(*q_sb, "?");
        first = false;
        print_to_builder(*q_sb, "project=%", url_encode_component(trim(project)));
    }
    if trim(milestone).count > 0 {
        append(*q_sb, ifx first then "?" else "&");
        print_to_builder(*q_sb, "milestone=%", url_encode_component(trim(milestone)));
    }
    return builder_to_string(*q_sb);
}

handle_remote_skill_command :: (
    cmd: string,
    opts: Cli_Options,
    conn: Remote_Connection,
) -> bool {
    if cmd != "skill" && cmd != "skills" return false;

    sub := ifx opts.positionals.count > 1 then to_lower_copy(opts.positionals[1]) else "list";
    project := ifx opts.has_project then trim(opts.project) else "";
    milestone := ifx opts.has_work_item then trim(opts.work_item) else "";

    if sub == "list" || sub == "ls" {
        q := build_milestone_skill_query(project, milestone);
        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/milestones/skills%", q), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            arr := json_get(root, "items");
            if arr && arr.kind == .ARRAY && arr.array_values.count > 0 {
                for arr.array_values {
                    if it_index > 0 print("\n");
                    print_milestone_skill_item(it);
                }
                return true;
            }
        }
        print("No milestone skills configured.\n");
        return true;
    }

    if milestone.count == 0 && opts.positionals.count > 2 {
        milestone = trim(opts.positionals[2]);
    }
    if milestone.count == 0 {
        emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: milestone (-M <name>)", opts.json);
    }

    if sub == "show" || sub == "get" {
        q := build_milestone_skill_query(project, milestone);
        resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/milestones/skills%", q), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            arr := json_get(root, "items");
            if arr && arr.kind == .ARRAY && arr.array_values.count > 0 {
                print_milestone_skill_item(arr.array_values[0]);
                return true;
            }
        }
        print("No skills configured for \"%\".\n", milestone);
        return true;
    }

    if sub == "clear" || sub == "delete" || sub == "rm-all" {
        q := build_milestone_skill_query(project, milestone);
        resp, _, _ := remote_http_request(conn.api_url, "DELETE", sprint("/api/v1/milestones/skills%", q), "", conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        print("Cleared skills for milestone \"%\".\n", milestone);
        return true;
    }

    if sub == "set" || sub == "add" || sub == "remove" || sub == "rm" {
        // Read existing config first so partial updates / add / remove preserve existing fields
        q := build_milestone_skill_query(project, milestone);
        existing_resp, _, _ := remote_http_request(conn.api_url, "GET", sprint("/api/v1/milestones/skills%", q), "", conn.token, opts.json);
        existing_root, existing_ok := json_parse(existing_resp);
        existing_item: *Json_Value = null;
        if existing_ok && existing_root && existing_root.kind == .OBJECT {
            arr := json_get(existing_root, "items");
            if arr && arr.kind == .ARRAY && arr.array_values.count > 0 {
                existing_item = arr.array_values[0];
            }
        }

        existing_rules := "";
        if existing_item {
            r, ok_r := json_get_string(existing_item, "rules");
            if ok_r existing_rules = r;
        }

        final_rules := existing_rules;
        if opts.has_rules {
            final_rules = opts.rules;
        } else if opts.has_skill_rules {
            final_rules = opts.skill_rules;
        } else if opts.rules_file.count > 0 {
            content, f_ok := read_entire_file(opts.rules_file);
            if !f_ok emit_error_and_exit("IO_ERROR", sprint("Failed to read rules file: %", opts.rules_file), opts.json);
            final_rules = content;
        }

        body_sb: String_Builder;
        append(*body_sb, "{\"workItem\":");
        json_append_escaped_string(*body_sb, milestone);
        if project.count > 0 {
            append(*body_sb, ",\"project\":");
            json_append_escaped_string(*body_sb, project);
        }

        append(*body_sb, ",\"skills\":[");
        wrote_any := false;

        if sub == "set" {
            if opts.has_skills {
                for opts.skills {
                    trimmed := trim(it);
                    if trimmed.count == 0 continue;
                    if wrote_any append(*body_sb, ",");
                    append_skill_ref_json(*body_sb, trimmed);
                    wrote_any = true;
                }
            } else if existing_item {
                ex_arr := json_get(existing_item, "skills");
                if ex_arr && ex_arr.kind == .ARRAY {
                    for ex_arr.array_values {
                        n, _ := json_get_string(it, "name");
                        p, _ := json_get_string(it, "path");
                        nt, _ := json_get_string(it, "note");
                        if wrote_any append(*body_sb, ",");
                        append_skill_ref_json(*body_sb, n, p, nt);
                        wrote_any = true;
                    }
                }
            }
        } else {
            arg_idx := ifx opts.has_work_item then 2 else 3;
            if opts.positionals.count <= arg_idx {
                emit_error_and_exit("MISSING_ARGUMENT", "Missing required argument: skill name", opts.json);
            }
            target_name := trim(opts.positionals[arg_idx]);
            target_lower := to_lower_copy(target_name);
            if existing_item {
                ex_arr := json_get(existing_item, "skills");
                if ex_arr && ex_arr.kind == .ARRAY {
                    for ex_arr.array_values {
                        n, _ := json_get_string(it, "name");
                        if to_lower_copy(n) == target_lower continue;
                        p, _ := json_get_string(it, "path");
                        nt, _ := json_get_string(it, "note");
                        if wrote_any append(*body_sb, ",");
                        append_skill_ref_json(*body_sb, n, p, nt);
                        wrote_any = true;
                    }
                }
            }
            if sub == "add" {
                if wrote_any append(*body_sb, ",");
                append_skill_ref_json(*body_sb, target_name, opts.skill_path, opts.note);
                wrote_any = true;
            }
        }
        append(*body_sb, "]");

        if trim(final_rules).count > 0 {
            append(*body_sb, ",\"rules\":");
            json_append_escaped_string(*body_sb, final_rules);
        } else {
            append(*body_sb, ",\"rules\":null");
        }
        append(*body_sb, "}");

        resp, _, _ := remote_http_request(conn.api_url, "PUT", "/api/v1/milestones/skills", builder_to_string(*body_sb), conn.token, opts.json);
        if opts.json { print("%\n", resp); return true; }
        root, ok := json_parse(resp);
        if ok && root && root.kind == .OBJECT {
            item := json_get(root, "item");
            if item && item.kind == .OBJECT {
                print("Updated milestone skills:\n");
                print_milestone_skill_item(item);
                return true;
            }
        }
        print("Cleared skills for milestone \"%\".\n", milestone);
        return true;
    }

    emit_error_and_exit("UNKNOWN_COMMAND", sprint("Unknown skill subcommand \"%\". Use: list, show, set, add, remove, clear", sub), opts.json);
    return true;
}
