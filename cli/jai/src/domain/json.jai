// Minimal, zero-dependency JSON parser and serializer for sch-jai.

Json_Kind :: enum u8 {
    NULL;
    BOOL;
    NUMBER;
    STRING;
    ARRAY;
    OBJECT;
}

Json_Field :: struct {
    key:   string;
    value: *Json_Value;
}

Json_Value :: struct {
    kind:         Json_Kind;
    bool_value:   bool;
    number_value: s64;
    string_value: string;
    array_values: [..] *Json_Value;
    object_fields:[..] Json_Field;
}

Json_Parser :: struct {
    src: string;
    pos: s64;
}

json_skip_ws :: (p: *Json_Parser) {
    while p.pos < p.src.count {
        c := p.src[p.pos];
        if c == #char " " || c == #char "\t" || c == #char "\r" || c == #char "\n" {
            p.pos += 1;
        } else {
            break;
        }
    }
}

json_hex_value :: (c: u8) -> s32, bool {
    if c >= #char "0" && c <= #char "9" return cast(s32)(c - #char "0"), true;
    if c >= #char "a" && c <= #char "f" return cast(s32)(c - #char "a" + 10), true;
    if c >= #char "A" && c <= #char "F" return cast(s32)(c - #char "A" + 10), true;
    return 0, false;
}

append_utf8_codepoint :: (sb: *String_Builder, cp: u32) {
    if cp <= 0x7F {
        append(sb, cast(u8) cp);
    } else if cp <= 0x7FF {
        append(sb, cast(u8)(0xC0 | ((cp >> 6) & 0x1F)));
        append(sb, cast(u8)(0x80 | (cp & 0x3F)));
    } else if cp <= 0xFFFF {
        append(sb, cast(u8)(0xE0 | ((cp >> 12) & 0x0F)));
        append(sb, cast(u8)(0x80 | ((cp >> 6) & 0x3F)));
        append(sb, cast(u8)(0x80 | (cp & 0x3F)));
    } else {
        append(sb, cast(u8)(0xF0 | ((cp >> 18) & 0x07)));
        append(sb, cast(u8)(0x80 | ((cp >> 12) & 0x3F)));
        append(sb, cast(u8)(0x80 | ((cp >> 6) & 0x3F)));
        append(sb, cast(u8)(0x80 | (cp & 0x3F)));
    }
}

json_parse_hex4 :: (p: *Json_Parser) -> u32, bool {
    if p.pos + 4 > p.src.count return 0, false;
    val: u32 = 0;
    for 0..3 {
        d, ok := json_hex_value(p.src[p.pos + it]);
        if !ok return 0, false;
        val = (val << 4) | cast(u32) d;
    }
    p.pos += 4;
    return val, true;
}

json_parse_string_raw :: (p: *Json_Parser) -> string, bool {
    json_skip_ws(p);
    if p.pos >= p.src.count || p.src[p.pos] != #char "\"" return "", false;
    p.pos += 1;

    sb: String_Builder;
    while p.pos < p.src.count {
        c := p.src[p.pos];
        p.pos += 1;
        if c == #char "\"" {
            return builder_to_string(*sb), true;
        }
        if c == #char "\\" {
            if p.pos >= p.src.count return "", false;
            esc := p.src[p.pos];
            p.pos += 1;
            if esc == {
                case #char "\""; append(*sb, #char "\"");
                case #char "\\"; append(*sb, #char "\\");
                case #char "/";  append(*sb, #char "/");
                case #char "b";  append(*sb, 8);
                case #char "f";  append(*sb, 12);
                case #char "n";  append(*sb, #char "\n");
                case #char "r";  append(*sb, #char "\r");
                case #char "t";  append(*sb, #char "\t");
                case #char "u";
                    cp, ok := json_parse_hex4(p);
                    if !ok return "", false;
                    // Handle UTF-16 surrogate pairs
                    if cp >= 0xD800 && cp <= 0xDBFF && p.pos + 2 <= p.src.count && p.src[p.pos] == #char "\\" && p.src[p.pos + 1] == #char "u" {
                        p.pos += 2;
                        low, low_ok := json_parse_hex4(p);
                        if !low_ok return "", false;
                        if low >= 0xDC00 && low <= 0xDFFF {
                            cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                        }
                    }
                    append_utf8_codepoint(*sb, cp);
                case;
                    return "", false;
            }
        } else {
            append(*sb, c);
        }
    }
    return "", false;
}

json_parse_value :: (p: *Json_Parser) -> *Json_Value, bool {
    json_skip_ws(p);
    if p.pos >= p.src.count return null, false;

    c := p.src[p.pos];

    if c == #char "\"" {
        s, ok := json_parse_string_raw(p);
        if !ok return null, false;
        v := New(Json_Value);
        v.kind = .STRING;
        v.string_value = s;
        return v, true;
    }

    if c == #char "{" {
        p.pos += 1;
        v := New(Json_Value);
        v.kind = .OBJECT;
        json_skip_ws(p);
        if p.pos < p.src.count && p.src[p.pos] == #char "}" {
            p.pos += 1;
            return v, true;
        }
        while p.pos < p.src.count {
            key, key_ok := json_parse_string_raw(p);
            if !key_ok return null, false;
            json_skip_ws(p);
            if p.pos >= p.src.count || p.src[p.pos] != #char ":" return null, false;
            p.pos += 1;
            val, val_ok := json_parse_value(p);
            if !val_ok return null, false;
            array_add(*v.object_fields, .{key = key, value = val});
            json_skip_ws(p);
            if p.pos >= p.src.count return null, false;
            if p.src[p.pos] == #char "}" {
                p.pos += 1;
                return v, true;
            }
            if p.src[p.pos] != #char "," return null, false;
            p.pos += 1;
        }
        return null, false;
    }

    if c == #char "[" {
        p.pos += 1;
        v := New(Json_Value);
        v.kind = .ARRAY;
        json_skip_ws(p);
        if p.pos < p.src.count && p.src[p.pos] == #char "]" {
            p.pos += 1;
            return v, true;
        }
        while p.pos < p.src.count {
            item, ok := json_parse_value(p);
            if !ok return null, false;
            array_add(*v.array_values, item);
            json_skip_ws(p);
            if p.pos >= p.src.count return null, false;
            if p.src[p.pos] == #char "]" {
                p.pos += 1;
                return v, true;
            }
            if p.src[p.pos] != #char "," return null, false;
            p.pos += 1;
        }
        return null, false;
    }

    if p.pos + 4 <= p.src.count && slice(p.src, p.pos, 4) == "true" {
        p.pos += 4;
        v := New(Json_Value);
        v.kind = .BOOL;
        v.bool_value = true;
        return v, true;
    }

    if p.pos + 5 <= p.src.count && slice(p.src, p.pos, 5) == "false" {
        p.pos += 5;
        v := New(Json_Value);
        v.kind = .BOOL;
        v.bool_value = false;
        return v, true;
    }

    if p.pos + 4 <= p.src.count && slice(p.src, p.pos, 4) == "null" {
        p.pos += 4;
        v := New(Json_Value);
        v.kind = .NULL;
        return v, true;
    }

    // Number (supports integer and skips optional fractional/exponent part)
    if c == #char "-" || (c >= #char "0" && c <= #char "9") {
        start := p.pos;
        if c == #char "-" p.pos += 1;
        if p.pos >= p.src.count || p.src[p.pos] < #char "0" || p.src[p.pos] > #char "9" return null, false;
        while p.pos < p.src.count && p.src[p.pos] >= #char "0" && p.src[p.pos] <= #char "9" p.pos += 1;
        int_end := p.pos;
        if p.pos < p.src.count && p.src[p.pos] == #char "." {
            p.pos += 1;
            while p.pos < p.src.count && p.src[p.pos] >= #char "0" && p.src[p.pos] <= #char "9" p.pos += 1;
        }
        if p.pos < p.src.count && (p.src[p.pos] == #char "e" || p.src[p.pos] == #char "E") {
            p.pos += 1;
            if p.pos < p.src.count && (p.src[p.pos] == #char "+" || p.src[p.pos] == #char "-") p.pos += 1;
            while p.pos < p.src.count && p.src[p.pos] >= #char "0" && p.src[p.pos] <= #char "9" p.pos += 1;
        }
        int_slice := slice(p.src, start, int_end - start);
        num, ok := string_to_int(int_slice);
        if !ok return null, false;
        v := New(Json_Value);
        v.kind = .NUMBER;
        v.number_value = num;
        return v, true;
    }

    return null, false;
}

json_parse :: (src: string) -> *Json_Value, bool {
    p := Json_Parser.{src = src, pos = 0};
    val, ok := json_parse_value(*p);
    if !ok return null, false;
    json_skip_ws(*p);
    if p.pos != p.src.count return null, false;
    return val, true;
}

json_get :: (obj: *Json_Value, key: string) -> *Json_Value {
    if !obj || obj.kind != .OBJECT return null;
    for obj.object_fields {
        if it.key == key return it.value;
    }
    return null;
}

json_get_string :: (obj: *Json_Value, key: string, default_val := "") -> string, bool {
    v := json_get(obj, key);
    if !v || v.kind != .STRING return default_val, false;
    return v.string_value, true;
}

json_append_escaped_string :: (sb: *String_Builder, s: string) {
    append(sb, #char "\"");
    for i: 0..s.count - 1 {
        c := s[i];
        if c == {
            case #char "\""; append(sb, "\\\"");
            case #char "\\"; append(sb, "\\\\");
            case #char "\n"; append(sb, "\\n");
            case #char "\r"; append(sb, "\\r");
            case #char "\t"; append(sb, "\\t");
            case 8;          append(sb, "\\b");
            case 12;         append(sb, "\\f");
            case;
                if c < 0x20 {
                    print_to_builder(sb, "\\u%", formatInt(c, base = 16, minimum_digits = 4));
                } else {
                    append(sb, c);
                }
        }
    }
    append(sb, #char "\"");
}
