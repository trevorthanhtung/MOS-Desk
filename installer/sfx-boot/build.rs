use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=app.rc");
    println!("cargo:rerun-if-changed=../src-tauri/icons/icon.ico");

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    let res_obj = out_dir.join("app_res.o");

    let status = Command::new("x86_64-w64-mingw32-windres")
        .args([
            "-i",
            "app.rc",
            "-o",
            res_obj.to_str().expect("invalid OUT_DIR path"),
            "-O",
            "coff",
        ])
        .status()
        .expect("failed to execute x86_64-w64-mingw32-windres");

    if !status.success() {
        panic!("windres failed compiling app.rc");
    }

    println!("cargo:rustc-link-arg={}", res_obj.display());
}
