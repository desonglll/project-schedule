// Deadline parsing, normalization, sorting timestamps, and human-friendly Chinese descriptions.

Deadline_Urgency :: enum u8 {
    OVERDUE;
    TODAY;
    SOON;
    UPCOMING;
}

Deadline_Meta :: struct {
    urgency:          Deadline_Urgency;
    has_time:         bool;
    diff_ms:          s64;
    days_diff:        s64;
    relative_label:   string;
    short_date_label: string;
    compact_label:    string;
}

MS_PER_MINUTE :: 60 * 1000;
MS_PER_HOUR   :: 60 * MS_PER_MINUTE;
MS_PER_DAY    :: 24 * MS_PER_HOUR;

is_leap_year :: (year: s64) -> bool {
    return (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
}

days_in_month :: (year: s64, month: s64) -> s64 {
    if month == {
        case 1;  return 31;
        case 2;  return ifx is_leap_year(year) then 29 else 28;
        case 3;  return 31;
        case 4;  return 30;
        case 5;  return 31;
        case 6;  return 30;
        case 7;  return 31;
        case 8;  return 31;
        case 9;  return 30;
        case 10; return 31;
        case 11; return 30;
        case 12; return 31;
        case;    return 0;
    }
}

// Howard Hinnant's civil-to-days algorithm (days since 1970-01-01).
days_from_civil :: (y_in: s64, m: s64, d: s64) -> s64 {
    y := y_in;
    if m <= 2 y -= 1;
    era := ifx y >= 0 then y / 400 else (y - 399) / 400;
    yoe := y - era * 400;
    doy := (153 * (m + (ifx m > 2 then -3 else 9)) + 2) / 5 + d - 1;
    doe := yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return era * 146097 + doe - 719468;
}

civil_from_days :: (z_in: s64) -> (year: s64, month: s64, day: s64) {
    z := z_in + 719468;
    era := ifx z >= 0 then z / 146097 else (z - 146096) / 146097;
    doe := z - era * 146097;
    yoe := (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    y := yoe + era * 400;
    doy := doe - (365 * yoe + yoe / 4 - yoe / 100);
    mp := (5 * doy + 2) / 153;
    d := doy - (153 * mp + 2) / 5 + 1;
    m := mp + (ifx mp < 10 then 3 else -9);
    if m <= 2 y += 1;
    return y, m, d;
}

get_local_tz_offset_minutes :: () -> s64 {
    now_at := current_time_consensus();
    local_ct := to_calendar(now_at, .LOCAL);
    utc_ct := to_calendar(now_at, .UTC);
    local_secs := days_from_civil(local_ct.year, cast(s64) local_ct.month_starting_at_0 + 1, cast(s64) local_ct.day_of_month_starting_at_0) * 86400
                + cast(s64) local_ct.hour * 3600 + cast(s64) local_ct.minute * 60 + cast(s64) local_ct.second;
    utc_secs   := days_from_civil(utc_ct.year, cast(s64) utc_ct.month_starting_at_0 + 1, cast(s64) utc_ct.day_of_month_starting_at_0) * 86400
                + cast(s64) utc_ct.hour * 3600 + cast(s64) utc_ct.minute * 60 + cast(s64) utc_ct.second;
    return (local_secs - utc_secs) / 60;
}

now_unix_ms :: () -> s64 {
    now_at := current_time_consensus();
    diff := now_at - APOLLO_TIME_FOR_JAN_1_1970;
    ms, _ := to_milliseconds(diff);
    return ms;
}

format_utc_iso_from_ms :: (unix_ms: s64) -> string {
    total_secs := unix_ms / 1000;
    rem_ms := unix_ms % 1000;
    if rem_ms < 0 {
        rem_ms += 1000;
        total_secs -= 1;
    }
    days := ifx total_secs >= 0 then total_secs / 86400 else (total_secs - 86399) / 86400;
    day_secs := total_secs - days * 86400;
    year, month, day := civil_from_days(days);
    hour := day_secs / 3600;
    minute := (day_secs % 3600) / 60;
    second := day_secs % 60;

    return sprint(
        "%-%-%T%:%:%.%Z",
        formatInt(year, minimum_digits = 4),
        formatInt(month, minimum_digits = 2),
        formatInt(day, minimum_digits = 2),
        formatInt(hour, minimum_digits = 2),
        formatInt(minute, minimum_digits = 2),
        formatInt(second, minimum_digits = 2),
        formatInt(rem_ms, minimum_digits = 3),
    );
}

format_local_iso_date_from_ms :: (unix_ms: s64, tz_offset_min: s64) -> string {
    local_secs := unix_ms / 1000 + tz_offset_min * 60;
    days := ifx local_secs >= 0 then local_secs / 86400 else (local_secs - 86399) / 86400;
    year, month, day := civil_from_days(days);
    return sprint(
        "%-%-%",
        formatInt(year, minimum_digits = 4),
        formatInt(month, minimum_digits = 2),
        formatInt(day, minimum_digits = 2),
    );
}

format_local_iso_datetime_from_ms :: (unix_ms: s64, tz_offset_min: s64) -> string {
    local_secs := unix_ms / 1000 + tz_offset_min * 60;
    days := ifx local_secs >= 0 then local_secs / 86400 else (local_secs - 86399) / 86400;
    day_secs := local_secs - days * 86400;
    year, month, day := civil_from_days(days);
    hour := day_secs / 3600;
    minute := (day_secs % 3600) / 60;
    second := day_secs % 60;

    sign := ifx tz_offset_min >= 0 then "+" else "-";
    abs_off := ifx tz_offset_min >= 0 then tz_offset_min else -tz_offset_min;
    off_h := abs_off / 60;
    off_m := abs_off % 60;

    return sprint(
        "%-%-%T%:%:%%%:%",
        formatInt(year, minimum_digits = 4),
        formatInt(month, minimum_digits = 2),
        formatInt(day, minimum_digits = 2),
        formatInt(hour, minimum_digits = 2),
        formatInt(minute, minimum_digits = 2),
        formatInt(second, minimum_digits = 2),
        sign,
        formatInt(off_h, minimum_digits = 2),
        formatInt(off_m, minimum_digits = 2),
    );
}

parse_fixed_digits :: (s: string, start: s64, len: s64) -> s64, bool {
    if start + len > s.count return 0, false;
    val: s64 = 0;
    for i: 0..len - 1 {
        c := s[start + i];
        if c < #char "0" || c > #char "9" return 0, false;
        val = val * 10 + cast(s64)(c - #char "0");
    }
    return val, true;
}

is_valid_date_parts :: (y: s64, m: s64, d: s64) -> bool {
    if y < 1970 || y > 9999 || m < 1 || m > 12 return false;
    return d >= 1 && d <= days_in_month(y, m);
}

parse_date_only :: (s: string) -> (y: s64, m: s64, d: s64, ok: bool) {
    if s.count != 10 return 0, 0, 0, false;
    if s[4] != #char "-" || s[7] != #char "-" return 0, 0, 0, false;
    y, y_ok := parse_fixed_digits(s, 0, 4);
    m, m_ok := parse_fixed_digits(s, 5, 2);
    d, d_ok := parse_fixed_digits(s, 8, 2);
    if !y_ok || !m_ok || !d_ok || !is_valid_date_parts(y, m, d) return 0, 0, 0, false;
    return y, m, d, true;
}

has_deadline_time :: (deadline: string) -> bool {
    trimmed := trim(deadline);
    _, _, _, is_date_only := parse_date_only(trimmed);
    return !is_date_only;
}

parse_deadline_unix_ms :: (deadline: string, tz_offset_min: s64) -> s64, bool {
    s := trim(deadline);
    y, m, d, is_date_only := parse_date_only(s);
    if is_date_only {
        local_end_secs := days_from_civil(y, m, d) * 86400 + 23 * 3600 + 59 * 60 + 59;
        utc_secs := local_end_secs - tz_offset_min * 60;
        return utc_secs * 1000 + 999, true;
    }

    if s.count < 16 return 0, false;
    if s[4] != #char "-" || s[7] != #char "-" return 0, false;
    if s[10] != #char "T" && s[10] != #char " " return 0, false;
    if s[13] != #char ":" return 0, false;

    dy, ok1 := parse_fixed_digits(s, 0, 4);
    dm, ok2 := parse_fixed_digits(s, 5, 2);
    dd, ok3 := parse_fixed_digits(s, 8, 2);
    hh, ok4 := parse_fixed_digits(s, 11, 2);
    mm, ok5 := parse_fixed_digits(s, 14, 2);
    if !ok1 || !ok2 || !ok3 || !ok4 || !ok5 return 0, false;
    if !is_valid_date_parts(dy, dm, dd) || hh > 23 || mm > 59 return 0, false;

    ss: s64 = 0;
    pos: s64 = 16;
    if pos < s.count && s[pos] == #char ":" {
        sval, ok6 := parse_fixed_digits(s, pos + 1, 2);
        if !ok6 || sval > 59 return 0, false;
        ss = sval;
        pos += 3;
    }
    ms_part: s64 = 0;
    if pos < s.count && s[pos] == #char "." {
        pos += 1;
        digits := 0;
        while pos < s.count && s[pos] >= #char "0" && s[pos] <= #char "9" {
            if digits < 3 {
                ms_part = ms_part * 10 + cast(s64)(s[pos] - #char "0");
            }
            digits += 1;
            pos += 1;
        }
        while digits < 3 {
            ms_part *= 10;
            digits += 1;
        }
    }

    used_tz_min := tz_offset_min;
    if pos < s.count {
        if s[pos] == #char "Z" || s[pos] == #char "z" {
            used_tz_min = 0;
            pos += 1;
        } else if s[pos] == #char "+" || s[pos] == #char "-" {
            sign: s64 = ifx s[pos] == #char "+" then 1 else -1;
            oh, ok7 := parse_fixed_digits(s, pos + 1, 2);
            if !ok7 || oh > 23 return 0, false;
            pos += 3;
            if pos < s.count && s[pos] == #char ":" pos += 1;
            om, ok8 := parse_fixed_digits(s, pos, 2);
            if !ok8 || om > 59 return 0, false;
            pos += 2;
            used_tz_min = sign * (oh * 60 + om);
        }
    }

    if pos != s.count return 0, false;

    wall_secs := days_from_civil(dy, dm, dd) * 86400 + hh * 3600 + mm * 60 + ss;
    utc_secs := wall_secs - used_tz_min * 60;
    return utc_secs * 1000 + ms_part, true;
}

normalize_deadline_input :: (raw: string, now_ms: s64, tz_offset_min: s64) -> string, bool {
    s := trim(raw);
    if s.count == 0 return "", false;

    // 1. Relative shorthand: +30m, +2h, +1.5h, +3d, +1w
    rel := s;
    if rel[0] == #char "+" rel = slice(rel, 1, rel.count - 1);
    num_end: s64 = 0;
    has_dot := false;
    while num_end < rel.count {
        c := rel[num_end];
        if c >= #char "0" && c <= #char "9" {
            num_end += 1;
        } else if c == #char "." && !has_dot {
            has_dot = true;
            num_end += 1;
        } else {
            break;
        }
    }
    if num_end > 0 && num_end < rel.count {
        unit := to_lower_copy(trim(slice(rel, num_end, rel.count - num_end)));
        num_str := slice(rel, 0, num_end);
        amount, ok := string_to_float64(num_str);
        if ok && amount > 0.0 {
            if unit == "d" || unit == "day" || unit == "days" {
                add_days := cast(s64)(amount + 0.5);
                today_secs := now_ms / 1000 + tz_offset_min * 60;
                today_days := ifx today_secs >= 0 then today_secs / 86400 else (today_secs - 86399) / 86400;
                y, m, d := civil_from_days(today_days + add_days);
                return sprint("%-%-%", formatInt(y, minimum_digits = 4), formatInt(m, minimum_digits = 2), formatInt(d, minimum_digits = 2)), true;
            }
            if unit == "w" {
                add_days := cast(s64)(amount * 7.0 + 0.5);
                today_secs := now_ms / 1000 + tz_offset_min * 60;
                today_days := ifx today_secs >= 0 then today_secs / 86400 else (today_secs - 86399) / 86400;
                y, m, d := civil_from_days(today_days + add_days);
                return sprint("%-%-%", formatInt(y, minimum_digits = 4), formatInt(m, minimum_digits = 2), formatInt(d, minimum_digits = 2)), true;
            }
            if unit == "m" || unit == "min" || unit == "mins" || unit == "h" || unit == "hr" || unit == "hrs" {
                mins := ifx begins_with(unit, "m") then cast(s64)(amount + 0.5) else cast(s64)(amount * 60.0 + 0.5);
                if mins <= 0 return "", false;
                target_ms := ((now_ms + mins * MS_PER_MINUTE) / MS_PER_MINUTE) * MS_PER_MINUTE;
                return format_local_iso_datetime_from_ms(target_ms, tz_offset_min), true;
            }
        }
    }

    // 2. Date-only YYYY-MM-DD (preserved!)
    _, _, _, is_date_only := parse_date_only(s);
    if is_date_only return copy_string(s), true;

    // 3. Datetime (local or with offset/Z) -> canonical local RFC 3339
    ms, ok := parse_deadline_unix_ms(s, tz_offset_min);
    if !ok return "", false;
    return format_local_iso_datetime_from_ms(ms, tz_offset_min), true;
}

describe_deadline :: (deadline: string, now_ms: s64, tz_offset_min: s64) -> Deadline_Meta {
    meta: Deadline_Meta;
    with_time := has_deadline_time(deadline);
    meta.has_time = with_time;

    target_ms, ok := parse_deadline_unix_ms(deadline, tz_offset_min);
    if !ok {
        meta.urgency = .UPCOMING;
        meta.compact_label = deadline;
        meta.relative_label = "";
        return meta;
    }

    diff_ms := target_ms - now_ms;
    meta.diff_ms = diff_ms;

    now_local_secs := now_ms / 1000 + tz_offset_min * 60;
    now_days := ifx now_local_secs >= 0 then now_local_secs / 86400 else (now_local_secs - 86399) / 86400;
    now_y, _, _ := civil_from_days(now_days);

    target_local_secs := target_ms / 1000 + tz_offset_min * 60;
    target_days := ifx target_local_secs >= 0 then target_local_secs / 86400 else (target_local_secs - 86399) / 86400;
    ty, tm, td := civil_from_days(target_days);

    days_diff := target_days - now_days;
    meta.days_diff = days_diff;

    MONTH_NAMES :: string.[ "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" ];
    m_name := ifx tm >= 1 && tm <= 12 then MONTH_NAMES[tm - 1] else sprint("%", tm);

    if days_diff == 0 {
        meta.short_date_label = "Today";
    } else if days_diff == 1 {
        meta.short_date_label = "Tomorrow";
    } else if days_diff == -1 {
        meta.short_date_label = "Yesterday";
    } else if ty == now_y {
        meta.short_date_label = sprint("% %", m_name, td);
    } else {
        meta.short_date_label = sprint("% %, %", m_name, td, ty);
    }

    if !with_time {
        meta.compact_label = meta.short_date_label;
        if days_diff < 0 {
            meta.urgency = .OVERDUE;
            meta.relative_label = sprint("%d overdue", -days_diff);
        } else if days_diff == 0 {
            meta.urgency = .TODAY;
            meta.relative_label = "Due today";
        } else if days_diff == 1 {
            meta.urgency = .SOON;
            meta.relative_label = "Due tomorrow";
        } else if days_diff <= 3 {
            meta.urgency = .SOON;
            meta.relative_label = sprint("in %d", days_diff);
        } else {
            meta.urgency = .UPCOMING;
            meta.relative_label = sprint("in %d", days_diff);
        }
        return meta;
    }

    day_secs := target_local_secs - target_days * 86400;
    th := day_secs / 3600;
    tmin := (day_secs % 3600) / 60;
    meta.compact_label = sprint("% %:%", meta.short_date_label, formatInt(th, minimum_digits = 2), formatInt(tmin, minimum_digits = 2));

    if diff_ms < 0 {
        meta.urgency = .OVERDUE;
        over := -diff_ms;
        if over < MS_PER_HOUR {
            mins := max(cast(s64) 1, over / MS_PER_MINUTE);
            meta.relative_label = sprint("%m overdue", mins);
        } else if over < MS_PER_DAY {
            meta.relative_label = sprint("%h overdue", over / MS_PER_HOUR);
        } else {
            meta.relative_label = sprint("%d overdue", max(cast(s64) 1, over / MS_PER_DAY));
        }
        return meta;
    }

    if diff_ms < MS_PER_HOUR {
        meta.urgency = .TODAY;
        mins := max(cast(s64) 1, (diff_ms + MS_PER_MINUTE - 1) / MS_PER_MINUTE);
        meta.relative_label = sprint("in %m", mins);
    } else if diff_ms < 12 * MS_PER_HOUR && days_diff == 0 {
        meta.urgency = .TODAY;
        hrs := (diff_ms + MS_PER_HOUR / 2) / MS_PER_HOUR;
        meta.relative_label = sprint("in %h", hrs);
    } else if days_diff == 0 {
        meta.urgency = .TODAY;
        meta.relative_label = "Due today";
    } else if days_diff == 1 {
        meta.urgency = .SOON;
        meta.relative_label = "Due tomorrow";
    } else if days_diff <= 3 {
        meta.urgency = .SOON;
        meta.relative_label = sprint("in %d", days_diff);
    } else {
        meta.urgency = .UPCOMING;
        meta.relative_label = sprint("in %d", days_diff);
    }
    return meta;
}
