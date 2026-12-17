#![windows_subsystem = "windows"]

use std::fs::{self, File};
use std::io;
use std::path::Path;
use std::process::Command;
use zip::ZipArchive;

fn extract_entry(archive: &mut ZipArchive<File>, entry_name: &str, dest: &Path) -> io::Result<()> {
    let mut entry = archive
        .by_name(entry_name)
        .map_err(|e| io::Error::new(io::ErrorKind::NotFound, e.to_string()))?;
    let mut out = File::create(dest)?;
    io::copy(&mut entry, &mut out)?;
    Ok(())
}

fn main() {
    let Ok(exe_path) = std::env::current_exe() else {
        return;
    };
    let Ok(file) = File::open(&exe_path) else {
        return;
    };
    let Ok(mut archive) = ZipArchive::new(file) else {
        return;
    };

    let temp_dir = std::env::temp_dir().join(format!("mos-desk-setup-{}", std::process::id()));
    if fs::create_dir_all(&temp_dir).is_err() {
        return;
    }

    let installer_exe = temp_dir.join("mos-installer.exe");
    let webview_dll = temp_dir.join("WebView2Loader.dll");

    let ok = extract_entry(&mut archive, "_bootstrap/mos-installer.exe", &installer_exe).is_ok()
        && extract_entry(&mut archive, "WebView2Loader.dll", &webview_dll).is_ok();

    if ok {
        let mut cmd = Command::new(&installer_exe);
        cmd.current_dir(&temp_dir);
        cmd.arg("--payload").arg(&exe_path);
        for extra in std::env::args().skip(1) {
            cmd.arg(extra);
        }
        let _ = cmd.status();
    }

    let _ = fs::remove_dir_all(&temp_dir);
}
