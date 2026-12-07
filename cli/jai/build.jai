#import "Basic";
#import "Compiler";
#import "File";
#import "String";

build :: () {
    set_build_options_dc(.{do_output = false});

    w := compiler_create_workspace("sch-jai");
    options := get_build_options(w);

    args := options.compile_time_command_line;
    is_release := true;
    output_name := "sch-jai";
    output_dir := "../../dist-cli";

    for args {
        if it == "-debug" || it == "debug" {
            is_release = false;
        } else if it == "-release" || it == "release" {
            is_release = true;
        } else if begins_with(it, "-out=") {
            output_name = slice(it, 5, it.count - 5);
        } else if begins_with(it, "-dir=") {
            output_dir = slice(it, 5, it.count - 5);
        }
    }

    make_directory_if_it_does_not_exist(output_dir, recursive = true);

    options.output_executable_name = output_name;
    options.output_path = output_dir;
    options.output_type = .EXECUTABLE;

    if is_release {
        set_optimization(*options, .OPTIMIZED);
        options.emit_debug_info = .NONE;
    } else {
        set_optimization(*options, .DEBUG);
    }

    set_build_options(options, w);
    add_build_file("src/main.jai", w);
}

#run build();
