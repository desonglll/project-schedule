// Self-update support via GitHub Releases + SHA256 verification.

DEFAULT_GITHUB_REPO :: "desonglll/project-schedule";

compare_semver :: (a_in: string, b_in: string) -> s64 {
    a := trim(a_in);
    b := trim(b_in);
    if a.count > 0 && (a[0] == #char "v" || a[0] == #char "V") a = slice(a, 1, a.count - 1);
    if b.count > 0 && (b[0] == #char "v" || b[0] == #char "V") b = slice(b, 1, b.count - 1);

    a_parts := split(a, ".");
    b_parts := split(b, ".");
    for i: 0..2 {
        na: s64 = 0;
        nb: s64 = 0;
        if i < a_parts.count na, _ = string_to_int(a_parts[i]);
        if i < b_parts.count nb, _ = string_to_int(b_parts[i]);
        if na < nb return -1;
        if na > nb return 1;
    }
    return 0;
}

current_release_asset_name :: () -> (primary: string, fallback: string) {
    #if OS == .MACOS {
        #if CPU == .ARM64 { return "sch-jai-darwin-arm64", "sch-darwin-arm64"; }
        else { return "sch-jai-darwin-x64", "sch-darwin-x64"; }
    } else #if OS == .LINUX {
        #if CPU == .ARM64 { return "sch-jai-linux-arm64", "sch-linux-arm64"; }
        else { return "sch-jai-linux-x64", "sch-linux-x64"; }
    } else #if OS == .WINDOWS {
        return "sch-jai-windows-x64.exe", "sch-windows-x64.exe";
    } else {
        return "", "";
    }
}

run_self_update :: (
    check_only: bool,
    force: bool,
    target_version: string,
    repo_override: string,
    out_path_override: string,
    json_mode: bool,
) {
    primary_asset, fallback_asset := current_release_asset_name();
    if primary_asset.count == 0 {
        emit_error_and_exit("UNSUPPORTED_PLATFORM", "Self-update is not supported on this platform", json_mode);
    }

    repo := trim(repo_override);
    if repo.count == 0 {
        env_repo, ok := get_env_string("PROJECT_SCHEDULE_REPO");
        if ok && trim(env_repo).count > 0 repo = trim(env_repo);
        else repo = DEFAULT_GITHUB_REPO;
    }

    endpoint := ifx target_version.count > 0
        then sprint("https://api.github.com/repos/%/releases/tags/%", repo, ifx begins_with(target_version, "v") then target_version else sprint("v%", target_version))
        else sprint("https://api.github.com/repos/%/releases/latest", repo);

    res, stdout_str, stderr_str := Process.run_command(
        "curl", "-fsSL",
        "-H", "Accept: application/vnd.github+json",
        "-H", sprint("User-Agent: %/%", CLI_NAME, APP_VERSION),
        endpoint,
        capture_and_return_output = true,
    );
    if res.type != .EXITED || res.exit_code != 0 {
        msg := ifx trim(stderr_str).count > 0 then trim(stderr_str) else "Failed to query GitHub Release";
        emit_error_and_exit("RELEASE_FETCH_FAILED", msg, json_mode);
    }

    root, parsed_ok := json_parse(stdout_str);
    if !parsed_ok || !root || root.kind != .OBJECT {
        emit_error_and_exit("RELEASE_INVALID", "Failed to parse GitHub Release response", json_mode);
    }

    tag_name, tag_ok := json_get_string(root, "tag_name");
    if !tag_ok || tag_name.count == 0 {
        emit_error_and_exit("RELEASE_INVALID", "GitHub Release response is missing tag_name", json_mode);
    }
    latest_ver := ifx begins_with(tag_name, "v") || begins_with(tag_name, "V") then slice(tag_name, 1, tag_name.count - 1) else tag_name;
    release_url, url_ok := json_get_string(root, "html_url");
    if !url_ok release_url = sprint("https://github.com/%/releases/tag/%", repo, tag_name);

    cmp := compare_semver(APP_VERSION, latest_ver);
    up_to_date := ifx target_version.count > 0 then APP_VERSION == latest_ver else cmp >= 0;

    binary_path := ifx trim(out_path_override).count > 0 then trim(out_path_override) else System.get_path_of_running_executable();

    // Resolve which asset exists in this release (prefer lightweight Jai binary, fallback to Bun binary)
    assets_val := json_get(root, "assets");
    asset_name := primary_asset;
    download_url := "";
    fallback_url := "";
    checksums_url := "";
    if assets_val && assets_val.kind == .ARRAY {
        for assets_val.array_values {
            name, n_ok := json_get_string(it, "name");
            dl, d_ok := json_get_string(it, "browser_download_url");
            if n_ok && d_ok {
                if name == primary_asset download_url = dl;
                else if name == fallback_asset fallback_url = dl;
                else if name == "checksums.txt" checksums_url = dl;
            }
        }
    }
    if download_url.count == 0 && fallback_url.count > 0 {
        asset_name = fallback_asset;
        download_url = fallback_url;
    }

    if check_only || (up_to_date && !force) {
        if json_mode {
            sb: String_Builder;
            append(*sb, "{\n");
            print_to_builder(*sb, "  \"currentVersion\": \"%\",\n", APP_VERSION);
            print_to_builder(*sb, "  \"latestVersion\": \"%\",\n", latest_ver);
            print_to_builder(*sb, "  \"upToDate\": %,\n", ifx up_to_date then "true" else "false");
            append(*sb, "  \"updated\": false,\n");
            print_to_builder(*sb, "  \"checkedOnly\": %,\n", ifx check_only then "true" else "false");
            append(*sb, "  \"assetName\": "); json_append_escaped_string(*sb, asset_name); append(*sb, ",\n");
            append(*sb, "  \"binaryPath\": "); json_append_escaped_string(*sb, binary_path); append(*sb, ",\n");
            append(*sb, "  \"releaseUrl\": "); json_append_escaped_string(*sb, release_url); append(*sb, "\n}\n");
            write_string(builder_to_string(*sb));
        } else if check_only {
            if up_to_date {
                print("Already up to date (v%)\n", APP_VERSION);
            } else {
                print("Update available: v% -> v%\nRun `sch update` to upgrade (%)\n", APP_VERSION, latest_ver, release_url);
            }
        } else {
            print("Already up to date (v%; pass --force to reinstall)\n", APP_VERSION);
        }
        return;
    }

    if download_url.count == 0 {
        emit_error_and_exit("ASSET_NOT_FOUND", sprint("Asset % not found in release %", asset_name, tag_name), json_mode);
    }

    target_dir := path_strip_filename(binary_path);
    if target_dir.count > 0 {
        clean_dir := trim_right(target_dir, "/\\");
        if clean_dir.count > 0 make_directory_if_it_does_not_exist(clean_dir, recursive = true);
    }
    tmp_bin := sprint("%.update.tmp", binary_path);

    dl_res, _, dl_err := Process.run_command("curl", "-fsSL", download_url, "-o", tmp_bin, capture_and_return_output = true);
    if dl_res.type != .EXITED || dl_res.exit_code != 0 {
        file_delete(tmp_bin);
        emit_error_and_exit("DOWNLOAD_FAILED", ifx trim(dl_err).count > 0 then trim(dl_err) else "Failed to download release binary", json_mode);
    }

    if checksums_url.count > 0 {
        cs_res, cs_text, _ := Process.run_command("curl", "-fsSL", checksums_url, capture_and_return_output = true);
        if cs_res.type == .EXITED && cs_res.exit_code == 0 {
            expected := "";
            lines := split(cs_text, "\n");
            for lines {
                trimmed_line := trim(it);
                if trimmed_line.count == 0 continue;
                tokens := split(trimmed_line, " ");
                if tokens.count >= 2 && trim(tokens[tokens.count - 1]) == asset_name {
                    expected = to_lower_copy(trim(tokens[0]));
                    break;
                }
            }
            if expected.count > 0 {
                sh_res, sh_out, _ := Process.run_command("shasum", "-a", "256", tmp_bin, capture_and_return_output = true);
                if sh_res.type == .EXITED && sh_res.exit_code == 0 {
                    out_tokens := split(trim(sh_out), " ");
                    if out_tokens.count >= 1 {
                        actual := to_lower_copy(trim(out_tokens[0]));
                        if actual != expected {
                            file_delete(tmp_bin);
                            emit_error_and_exit("CHECKSUM_MISMATCH", "SHA256 checksum mismatch; update aborted", json_mode);
                        }
                    }
                }
            }
        }
    }

    #if OS != .WINDOWS {
        c_tmp := to_c_string(tmp_bin);
        defer free(c_tmp);
        POSIX.chmod(c_tmp, 0x1ed); // 0755
    }

    if !File_Utilities.atomic_file_replace_or_just_rename_if_destination_file_does_not_exist(tmp_bin, binary_path) {
        file_delete(tmp_bin);
        emit_error_and_exit("INSTALL_FAILED", sprint("Failed to replace binary: %", binary_path), json_mode);
    }

    if json_mode {
        sb: String_Builder;
        append(*sb, "{\n");
        print_to_builder(*sb, "  \"currentVersion\": \"%\",\n", APP_VERSION);
        print_to_builder(*sb, "  \"latestVersion\": \"%\",\n", latest_ver);
        append(*sb, "  \"upToDate\": false,\n  \"updated\": true,\n  \"checkedOnly\": false,\n");
        append(*sb, "  \"assetName\": "); json_append_escaped_string(*sb, asset_name); append(*sb, ",\n");
        append(*sb, "  \"binaryPath\": "); json_append_escaped_string(*sb, binary_path); append(*sb, ",\n");
        append(*sb, "  \"releaseUrl\": "); json_append_escaped_string(*sb, release_url); append(*sb, "\n}\n");
        write_string(builder_to_string(*sb));
    } else {
        print("Updated %: v% -> v%\nInstalled at: %\n", CLI_NAME, APP_VERSION, latest_ver, binary_path);
    }
}
