use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;
use tauri::{Emitter, RunEvent};
use zip::ZipArchive;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const APP_NAME: &str = "MOS Desk";
const APP_EXE_NAME: &str = "MOS Desk.exe";
const APP_VERSION: &str = "1.0.0";
const APP_PUBLISHER: &str = "thanhtungg";
const UNINSTALL_REG_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\MOS Desk";
const PREVIEW_REQUIRED_BYTES: u64 = 153_500_000; // ~146.4 MB

static PENDING_CLEANUP_DIR: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

fn pending_cleanup_slot() -> &'static Mutex<Option<PathBuf>> {
    PENDING_CLEANUP_DIR.get_or_init(|| Mutex::new(None))
}

fn set_pending_cleanup_dir(dir: PathBuf) {
    if let Ok(mut guard) = pending_cleanup_slot().lock() {
        *guard = Some(dir);
    }
}

fn spawn_pending_uninstall_cleanup() {
    let dir = match pending_cleanup_slot().lock() {
        Ok(mut guard) => guard.take(),
        Err(_) => None,
    };
    let Some(install_dir) = dir else {
        return;
    };
    if !install_dir.exists() {
        return;
    }

    #[cfg(target_os = "windows")]
    {
        let script = r#"
$pidToWait = [int]$env:MOS_UNINSTALL_PID
$dir = $env:MOS_UNINSTALL_DIR
try { Wait-Process -Id $pidToWait -Timeout 15 -ErrorAction SilentlyContinue } catch {}
Start-Sleep -Milliseconds 350
foreach ($f in @('uninstall.exe', 'WebView2Loader.dll')) {
  $p = Join-Path $dir $f
  if (Test-Path -LiteralPath $p) {
    for ($i = 0; $i -lt 6; $i++) {
      try {
        Remove-Item -LiteralPath $p -Force -ErrorAction Stop
        break
      } catch {
        Start-Sleep -Milliseconds 300
      }
    }
  }
}
if (Test-Path -LiteralPath $dir) {
  $remaining = @(Get-ChildItem -LiteralPath $dir -Force -ErrorAction SilentlyContinue)
  if ($remaining.Count -eq 0) {
    Remove-Item -LiteralPath $dir -Force -ErrorAction SilentlyContinue
  }
}
"#;
        let _ = hidden_command("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .env("MOS_UNINSTALL_PID", std::process::id().to_string())
            .env("MOS_UNINSTALL_DIR", &install_dir)
            .spawn();
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficeStatus {
    pub has_word: bool,
    pub has_excel: bool,
    pub has_powerpoint: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallerInit {
    pub mode: String,
    pub has_embedded_payload: bool,
    pub app_version: String,
    pub default_install_dir: String,
    pub existing_install_dir: Option<String>,
    pub free_disk_bytes: u64,
    pub required_bytes: u64,
    pub office: OfficeStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOptions {
    pub install_dir: String,
    pub create_desktop_shortcut: bool,
    pub create_start_menu_shortcut: bool,
    pub launch_after: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub stage: u8,
    pub percent: u8,
    pub current_file: String,
    pub files_done: usize,
    pub total_files: usize,
    pub is_preview: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallOptions {
    pub install_dir: String,
    pub keep_user_data: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UninstallProgress {
    pub percent: u8,
    pub current_item: String,
    pub is_preview: bool,
}

fn is_uninstall_mode() -> bool {
    if std::env::args().any(|a| a.eq_ignore_ascii_case("--uninstall")) {
        return true;
    }
    std::env::current_exe()
        .ok()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()))
        .map(|name| name == "uninstall.exe")
        .unwrap_or(false)
}

fn payload_archive_path() -> Option<PathBuf> {
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg.eq_ignore_ascii_case("--payload") {
            if let Some(p) = args.next() {
                let pb = PathBuf::from(p);
                if pb.exists() {
                    return Some(pb);
                }
            }
        }
    }
    std::env::current_exe().ok()
}

fn open_embedded_archive() -> Option<ZipArchive<File>> {
    let archive_path = payload_archive_path()?;
    let file = File::open(archive_path).ok()?;
    ZipArchive::new(file).ok()
}

fn has_zip_payload() -> bool {
    open_embedded_archive().is_some()
}

fn compute_required_bytes() -> u64 {
    if let Some(mut archive) = open_embedded_archive() {
        let mut total: u64 = 0;
        for idx in 0..archive.len() {
            if let Ok(entry) = archive.by_index(idx) {
                total = total.saturating_add(entry.size());
            }
        }
        if total > 0 {
            return total;
        }
    }
    PREVIEW_REQUIRED_BYTES
}

#[cfg(target_os = "windows")]
fn get_free_disk_bytes(path: &str) -> u64 {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let mut candidate = PathBuf::from(path.trim());
    while !candidate.exists() {
        if !candidate.pop() {
            break;
        }
    }

    let check_path = if candidate.exists() {
        candidate
    } else if let Some(prefix) = Path::new(path.trim()).components().next() {
        let mut root = PathBuf::from(prefix.as_os_str());
        root.push(r"\");
        root
    } else {
        PathBuf::from(r"C:\")
    };

    let wide: Vec<u16> = OsStr::new(&check_path)
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let mut free_available: u64 = 0;
    let mut total_bytes: u64 = 0;
    let mut total_free: u64 = 0;

    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free_available,
            &mut total_bytes,
            &mut total_free,
        )
    };
    if ok != 0 {
        free_available
    } else {
        0
    }
}

#[cfg(not(target_os = "windows"))]
fn get_free_disk_bytes(_path: &str) -> u64 {
    50_000_000_000
}

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn expand_basic_windows_env(raw: &str) -> String {
    let mut out = raw.to_string();
    for var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA", "SystemDrive"] {
        if let Ok(val) = std::env::var(var) {
            let token = format!("%{}%", var);
            let lower_out = out.to_ascii_lowercase();
            let lower_tok = token.to_ascii_lowercase();
            if let Some(pos) = lower_out.find(&lower_tok) {
                out.replace_range(pos..pos + token.len(), &val);
            }
        }
    }
    out
}

fn parse_reg_query_default_path(stdout: &str) -> Option<PathBuf> {
    for line in stdout.lines() {
        for marker in ["REG_EXPAND_SZ", "REG_SZ"] {
            if let Some(idx) = line.find(marker) {
                let raw = line[idx + marker.len()..].trim().trim_matches('"').trim();
                if !raw.is_empty() {
                    return Some(PathBuf::from(expand_basic_windows_env(raw)));
                }
            }
        }
    }
    None
}

fn validate_and_normalize_install_dir(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim().trim_matches('"').trim();
    if trimmed.is_empty() {
        return Err("Thư mục cài đặt không được để trống.".to_string());
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() || matches!(c, '"' | '|' | '<' | '>' | '*' | '?'))
    {
        return Err("Đường dẫn thư mục cài đặt chứa ký tự không hợp lệ.".to_string());
    }

    let cleaned = trimmed.trim_end_matches(['\\', '/']);
    let mut pb = PathBuf::from(cleaned);

    // Must be an absolute Windows drive path like C:\... (not relative or bare drive letter)
    let bytes = cleaned.as_bytes();
    let has_drive = bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    if !has_drive {
        return Err("Đường dẫn cài đặt phải bắt đầu bằng ổ đĩa hợp lệ (ví dụ: C:\\Users\\...\\MOS Desk).".to_string());
    }

    // Never allow installing directly into a drive root or shared system/user root directory
    let is_drive_root = bytes.len() == 2 || (bytes.len() == 3 && matches!(bytes[2], b'\\' | b'/'));
    let lower = cleaned.replace('/', "\\").to_ascii_lowercase();
    let protected_exact = [
        r"c:\windows",
        r"c:\program files",
        r"c:\program files (x86)",
        r"c:\users",
    ];
    let is_protected = is_drive_root
        || protected_exact.contains(&lower.as_str())
        || dirs::home_dir()
            .map(|d| d.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(&lower))
            .unwrap_or(false)
        || dirs::desktop_dir()
            .map(|d| d.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(&lower))
            .unwrap_or(false)
        || dirs::document_dir()
            .map(|d| d.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(&lower))
            .unwrap_or(false)
        || dirs::download_dir()
            .map(|d| d.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(&lower))
            .unwrap_or(false)
        || dirs::data_local_dir()
            .map(|d| d.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(&lower))
            .unwrap_or(false)
        || dirs::data_dir()
            .map(|d| d.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(&lower))
            .unwrap_or(false);

    if is_protected {
        pb = if is_drive_root {
            PathBuf::from(format!(r"{}\{}", &cleaned[..2], APP_NAME))
        } else {
            pb.join(APP_NAME)
        };
    }

    Ok(pb)
}

fn detect_office_app(exe_name: &str) -> bool {
    let mut roots: Vec<PathBuf> = Vec::new();
    for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(val) = std::env::var(env_key) {
            let pb = PathBuf::from(val);
            if !roots.contains(&pb) {
                roots.push(pb);
            }
        }
    }
    for fallback in [r"C:\Program Files", r"C:\Program Files (x86)"] {
        let pb = PathBuf::from(fallback);
        if !roots.contains(&pb) {
            roots.push(pb);
        }
    }
    let subpaths = [
        r"Microsoft Office\root\Office16",
        r"Microsoft Office\Office16",
        r"Microsoft Office\Office15",
        r"Microsoft Office\root\Office15",
    ];
    for root in &roots {
        for sub in &subpaths {
            let full = root.join(sub).join(exe_name);
            if full.is_file() {
                return true;
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        for (hive, reg_view) in [("HKLM", None), ("HKLM", Some("/reg:32")), ("HKCU", None)] {
            let reg_path = format!(
                r"{}\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{}",
                hive, exe_name
            );
            let mut cmd = hidden_command("reg");
            cmd.args(["query", &reg_path, "/ve"]);
            if let Some(view) = reg_view {
                cmd.arg(view);
            }
            if let Ok(out) = cmd.output() {
                if out.status.success() {
                    let stdout = String::from_utf8_lossy(&out.stdout);
                    if let Some(reg_path_val) = parse_reg_query_default_path(&stdout) {
                        if reg_path_val.is_file() {
                            return true;
                        }
                        let lower = reg_path_val.to_string_lossy().to_ascii_lowercase();
                        if lower.ends_with(".exe") && lower.contains("\\windowsapps\\") {
                            return true;
                        }
                    }
                }
            }
        }
    }

    false
}

fn detect_office() -> OfficeStatus {
    OfficeStatus {
        has_word: detect_office_app("WINWORD.EXE"),
        has_excel: detect_office_app("EXCEL.EXE"),
        has_powerpoint: detect_office_app("POWERPNT.EXE"),
    }
}

fn read_existing_install_dir() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let out = hidden_command("reg")
            .args(["query", UNINSTALL_REG_KEY, "/v", "InstallLocation"])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        for line in text.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with("InstallLocation") {
                if let Some(idx) = trimmed.find("REG_SZ") {
                    let val = trimmed[idx + "REG_SZ".len()..].trim();
                    if !val.is_empty() {
                        return Some(val.to_string());
                    }
                }
            }
        }
    }
    None
}

fn default_install_directory() -> PathBuf {
    if let Some(base) = dirs::data_local_dir() {
        base.join(APP_NAME)
    } else {
        PathBuf::from(r"C:\MOS Desk")
    }
}

fn classify_stage(rel_path: &str) -> u8 {
    let lower = rel_path.replace('\\', "/").to_lowercase();
    if lower.starts_with("resources/vault/") {
        2
    } else if lower.starts_with("resources/") {
        1
    } else {
        0
    }
}

fn ps_escape(s: &str) -> String {
    s.replace('\'', "''")
}

fn run_powershell(script: &str) -> Result<(), String> {
    let out = hidden_command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .map_err(|e| format!("Failed to invoke PowerShell: {}", e))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.trim().to_string());
    }
    Ok(())
}

fn create_shortcut(
    lnk_path: &Path,
    target_exe: &Path,
    working_dir: &Path,
    arguments: Option<&str>,
) -> Result<(), String> {
    if let Some(parent) = lnk_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let args_line = arguments
        .map(|a| format!("$s.Arguments = '{}'; ", ps_escape(a)))
        .unwrap_or_default();
    let script = format!(
        "$ws = New-Object -ComObject WScript.Shell; \
         $s = $ws.CreateShortcut('{}'); \
         $s.TargetPath = '{}'; \
         {}\
         $s.WorkingDirectory = '{}'; \
         $s.IconLocation = '{},0'; \
         $s.Description = '{}'; \
         $s.Save()",
        ps_escape(&lnk_path.to_string_lossy()),
        ps_escape(&target_exe.to_string_lossy()),
        args_line,
        ps_escape(&working_dir.to_string_lossy()),
        ps_escape(&target_exe.to_string_lossy()),
        ps_escape(APP_NAME),
    );
    run_powershell(&script)
}

fn desktop_shortcut_path() -> Option<PathBuf> {
    dirs::desktop_dir().map(|d| d.join(format!("{}.lnk", APP_NAME)))
}

fn start_menu_dir_path() -> Option<PathBuf> {
    dirs::data_dir().map(|d| d.join(r"Microsoft\Windows\Start Menu\Programs").join(APP_NAME))
}

fn write_uninstall_registry(install_dir: &Path, estimated_kb: u64) -> Result<(), String> {
    let exe_path = install_dir.join(APP_EXE_NAME);
    let uninstall_exe = install_dir.join("uninstall.exe");
    let uninstall_cmd = format!("\"{}\" --uninstall", uninstall_exe.to_string_lossy());
    let install_loc = install_dir.to_string_lossy().to_string();
    let display_icon = format!("{},0", exe_path.to_string_lossy());
    let size_str = estimated_kb.max(1024).to_string();

    let entries: [(&str, &str, &str); 8] = [
        ("DisplayName", "REG_SZ", APP_NAME),
        ("DisplayVersion", "REG_SZ", APP_VERSION),
        ("Publisher", "REG_SZ", APP_PUBLISHER),
        ("InstallLocation", "REG_SZ", &install_loc),
        ("DisplayIcon", "REG_SZ", &display_icon),
        ("UninstallString", "REG_SZ", &uninstall_cmd),
        ("EstimatedSize", "REG_DWORD", &size_str),
        ("NoModify", "REG_DWORD", "1"),
    ];

    for (name, reg_type, value) in entries {
        let out = hidden_command("reg")
            .args([
                "add",
                UNINSTALL_REG_KEY,
                "/v",
                name,
                "/t",
                reg_type,
                "/d",
                value,
                "/f",
            ])
            .output()
            .map_err(|e| format!("Registry write failed: {}", e))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).to_string());
        }
    }

    let _ = hidden_command("reg")
        .args([
            "add",
            UNINSTALL_REG_KEY,
            "/v",
            "NoRepair",
            "/t",
            "REG_DWORD",
            "/d",
            "1",
            "/f",
        ])
        .output();

    Ok(())
}

fn kill_running_app() {
    for exe_name in [APP_EXE_NAME, "mos-studio.exe"] {
        let _ = hidden_command("taskkill")
            .args(["/F", "/IM", exe_name])
            .output();
    }
    thread::sleep(Duration::from_millis(250));
}

#[tauri::command]
fn get_installer_init() -> InstallerInit {
    let is_uninstall = is_uninstall_mode();
    let existing = read_existing_install_dir();
    let default_dir = existing
        .clone()
        .unwrap_or_else(|| default_install_directory().to_string_lossy().to_string());
    let has_payload = has_zip_payload();
    let required_bytes = compute_required_bytes();
    let free_disk_bytes = get_free_disk_bytes(&default_dir);

    InstallerInit {
        mode: if is_uninstall {
            "uninstall".to_string()
        } else {
            "install".to_string()
        },
        has_embedded_payload: has_payload,
        app_version: APP_VERSION.to_string(),
        default_install_dir: default_dir,
        existing_install_dir: existing,
        free_disk_bytes,
        required_bytes,
        office: detect_office(),
    }
}

#[tauri::command]
fn check_disk_space(path: String) -> u64 {
    get_free_disk_bytes(&path)
}

#[tauri::command]
async fn start_install(app: tauri::AppHandle, options: InstallOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let has_payload = has_zip_payload();

        if !has_payload {
            // Preview simulation mode: never touches files, shortcuts, or registry
            let steps: &[(u8, u8, &str, usize, usize)] = &[
                (0, 6, "MOS Desk.exe", 1, 248),
                (0, 12, "WebView2Loader.dll", 2, 248),
                (0, 18, "uninstall.exe", 3, 248),
                (1, 25, "resources/gmetrix_packs/word_gm_01.zip", 18, 248),
                (1, 33, "resources/gmetrix_packs/excel_gm_02.zip", 42, 248),
                (1, 41, "resources/gmetrix_packs/ppt_gm_03.zip", 74, 248),
                (1, 49, "resources/sheetdrill/mo210_exam_04.zip", 116, 248),
                (1, 56, "resources/sheetdrill/mo210_exam_09.zip", 158, 248),
                (1, 63, "resources/gmetrix_packs/word_gm_04.zip", 182, 248),
                (1, 70, "resources/sheetdrill/mo210_exam_11.zip", 204, 248),
                (2, 76, "resources/vault/Tuan 2 - Lam quen Word.pdf", 218, 248),
                (2, 82, "resources/vault/Tuan 5 - Dinh dang doan & Danh sach.pdf", 229, 248),
                (2, 88, "resources/vault/Excel - Ham tra cuu & Thong ke.pdf", 241, 248),
                (2, 92, "resources/vault/PowerPoint - Slide Master & Transition.pdf", 245, 248),
                (3, 95, "Desktop Shortcut (MOS Desk.lnk)", 246, 248),
                (3, 98, "HKCU\\...\\Uninstall\\MOS Desk", 248, 248),
                (4, 100, "MOS Desk v1.0.0", 248, 248),
            ];

            for (stage, percent, current_file, files_done, total_files) in steps {
                let _ = app.emit(
                    "install-progress",
                    InstallProgress {
                        stage: *stage,
                        percent: *percent,
                        current_file: (*current_file).to_string(),
                        files_done: *files_done,
                        total_files: *total_files,
                        is_preview: true,
                    },
                );
                thread::sleep(Duration::from_millis(220));
            }
            return Ok(options.install_dir);
        }

        let target_dir = validate_and_normalize_install_dir(&options.install_dir)?;
        let target_str = target_dir.to_string_lossy().to_string();

        let required = compute_required_bytes();
        let free = get_free_disk_bytes(&target_str);
        if free > 0 && free < required {
            return Err("Insufficient disk space on target drive.".to_string());
        }

        kill_running_app();
        fs::create_dir_all(&target_dir)
            .map_err(|e| format!("Failed to create install folder: {}", e))?;

        let mut archive = open_embedded_archive()
            .ok_or_else(|| "Embedded archive payload not found.".to_string())?;
        let total_files = archive.len().max(1);
        let mut total_uncompressed: u64 = 0;

        for idx in 0..archive.len() {
            let mut entry = archive
                .by_index(idx)
                .map_err(|e| format!("Archive read error: {}", e))?;
            let rel_path = match entry.enclosed_name() {
                Some(p) => p.to_path_buf(),
                None => continue,
            };
            let rel_display = rel_path.to_string_lossy().replace('\\', "/");
            let dest_path = if rel_display.eq_ignore_ascii_case("_bootstrap/mos-installer.exe") {
                target_dir.join("uninstall.exe")
            } else if rel_display.to_lowercase().starts_with("_bootstrap") {
                continue;
            } else {
                target_dir.join(&rel_path)
            };

            if entry.is_dir() {
                fs::create_dir_all(&dest_path).map_err(|e| e.to_string())?;
            } else {
                if let Some(parent) = dest_path.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                let mut outfile = File::create(&dest_path)
                    .map_err(|e| format!("Cannot write {}: {}", rel_display, e))?;
                io::copy(&mut entry, &mut outfile)
                    .map_err(|e| format!("Failed extracting {}: {}", rel_display, e))?;
                total_uncompressed = total_uncompressed.saturating_add(entry.size());
            }

            let pct = (((idx + 1) as f64 / total_files as f64) * 90.0).round() as u8;
            let stage = classify_stage(&rel_display);
            let _ = app.emit(
                "install-progress",
                InstallProgress {
                    stage,
                    percent: pct.min(90),
                    current_file: if rel_display.eq_ignore_ascii_case("_bootstrap/mos-installer.exe") {
                        "uninstall.exe".to_string()
                    } else {
                        rel_display
                    },
                    files_done: idx + 1,
                    total_files,
                    is_preview: false,
                },
            );
        }

        let _ = app.emit(
            "install-progress",
            InstallProgress {
                stage: 3,
                percent: 93,
                current_file: "MOS Desk.lnk".to_string(),
                files_done: total_files,
                total_files,
                is_preview: false,
            },
        );

        let main_exe = target_dir.join(APP_EXE_NAME);
        let uninstall_exe = target_dir.join("uninstall.exe");
        if !uninstall_exe.exists() {
            if let Ok(curr_exe) = std::env::current_exe() {
                let _ = fs::copy(curr_exe, &uninstall_exe);
            }
        }

        if options.create_desktop_shortcut {
            if let Some(desk_lnk) = desktop_shortcut_path() {
                let _ = create_shortcut(&desk_lnk, &main_exe, &target_dir, None);
            }
        }

        if options.create_start_menu_shortcut {
            if let Some(sm_dir) = start_menu_dir_path() {
                let sm_lnk = sm_dir.join(format!("{}.lnk", APP_NAME));
                let _ = create_shortcut(&sm_lnk, &main_exe, &target_dir, None);
                if uninstall_exe.exists() {
                    let uninst_lnk = sm_dir.join("Uninstall MOS Desk.lnk");
                    let _ = create_shortcut(
                        &uninst_lnk,
                        &uninstall_exe,
                        &target_dir,
                        Some("--uninstall"),
                    );
                }
            }
        }

        let _ = app.emit(
            "install-progress",
            InstallProgress {
                stage: 3,
                percent: 97,
                current_file: UNINSTALL_REG_KEY.to_string(),
                files_done: total_files,
                total_files,
                is_preview: false,
            },
        );

        write_uninstall_registry(&target_dir, total_uncompressed / 1024)?;

        let _ = app.emit(
            "install-progress",
            InstallProgress {
                stage: 4,
                percent: 100,
                current_file: format!("{} v{}", APP_NAME, APP_VERSION),
                files_done: total_files,
                total_files,
                is_preview: false,
            },
        );

        Ok(target_dir.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
async fn start_uninstall(app: tauri::AppHandle, options: UninstallOptions) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let install_dir = PathBuf::from(options.install_dir.trim());
        let is_real_uninstall = is_uninstall_mode()
            || (has_zip_payload()
                && (install_dir.join(APP_EXE_NAME).exists()
                    || install_dir.join("mos-studio.exe").exists()));

        if !is_real_uninstall {
            let steps: &[(u8, &str)] = &[
                (15, "MOS Desk.exe"),
                (38, "Desktop & Start Menu shortcuts"),
                (62, "HKCU\\...\\Uninstall\\MOS Desk"),
                (84, "resources/gmetrix_packs & resources/vault"),
                (100, "MOS Desk"),
            ];
            for (pct, item) in steps {
                let _ = app.emit(
                    "uninstall-progress",
                    UninstallProgress {
                        percent: *pct,
                        current_item: (*item).to_string(),
                        is_preview: true,
                    },
                );
                thread::sleep(Duration::from_millis(380));
            }
            return Ok(options.install_dir);
        }

        kill_running_app();
        let _ = app.emit(
            "uninstall-progress",
            UninstallProgress {
                percent: 20,
                current_item: "Desktop & Start Menu shortcuts".to_string(),
                is_preview: false,
            },
        );

        if let Some(desk_lnk) = desktop_shortcut_path() {
            let _ = fs::remove_file(desk_lnk);
        }
        if let Some(sm_dir) = start_menu_dir_path() {
            let _ = fs::remove_dir_all(sm_dir);
        }

        let _ = app.emit(
            "uninstall-progress",
            UninstallProgress {
                percent: 45,
                current_item: UNINSTALL_REG_KEY.to_string(),
                is_preview: false,
            },
        );
        let _ = hidden_command("reg")
            .args(["delete", UNINSTALL_REG_KEY, "/f"])
            .output();

        let _ = app.emit(
            "uninstall-progress",
            UninstallProgress {
                percent: 70,
                current_item: format!("resources/ & {}", APP_EXE_NAME),
                is_preview: false,
            },
        );
        let resources_dir = install_dir.join("resources");
        if resources_dir.exists() {
            let _ = fs::remove_dir_all(&resources_dir);
        }
        for exe_name in [APP_EXE_NAME, "mos-studio.exe"] {
            let main_exe = install_dir.join(exe_name);
            if main_exe.exists() {
                let _ = fs::remove_file(&main_exe);
            }
        }
        let webview_dll = install_dir.join("WebView2Loader.dll");
        if webview_dll.exists() {
            let _ = fs::remove_file(&webview_dll);
        }

        if !options.keep_user_data {
            if let Some(roaming) = dirs::data_dir() {
                let user_data = roaming.join(APP_NAME);
                if user_data.exists() {
                    let _ = fs::remove_dir_all(&user_data);
                }
            }
            if let Some(local) = dirs::data_local_dir() {
                for legacy_dir in ["MOSStudio", "com.thanhtungg.mosdesk", "com.mosstudio.desktop"] {
                    let dir = local.join(legacy_dir);
                    if dir.exists() {
                        let _ = fs::remove_dir_all(&dir);
                    }
                }
            }
        }

        if install_dir.exists() {
            set_pending_cleanup_dir(install_dir.clone());
        }

        let _ = app.emit(
            "uninstall-progress",
            UninstallProgress {
                percent: 100,
                current_item: APP_NAME.to_string(),
                is_preview: false,
            },
        );

        Ok(options.install_dir)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
fn launch_installed_app(install_dir: String) -> Result<bool, String> {
    let exe = Path::new(install_dir.trim()).join(APP_EXE_NAME);
    if !exe.exists() {
        return Ok(false);
    }
    Command::new(&exe)
        .current_dir(install_dir.trim())
        .spawn()
        .map_err(|e| format!("Cannot launch MOS Desk: {}", e))?;
    Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_installer_init,
            check_disk_space,
            start_install,
            start_uninstall,
            launch_installed_app
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application");

    app.run(|_app_handle, event| {
        if let RunEvent::Exit = event {
            spawn_pending_uninstall_cleanup();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::ZipArchive;
    use std::io::{Cursor, Read, Write};
    use zip::write::SimpleFileOptions;

    #[test]
    fn zip_archive_reads_payload_after_pe_prefix() {
        let mut buf: Vec<u8> = b"MZ_DUMMY_PE_PREFIX_BYTES".to_vec();
        {
            let cursor = Cursor::new(&mut buf);
            let mut writer = zip::ZipWriter::new(cursor);
            writer
                .start_file("hello.txt", SimpleFileOptions::default())
                .unwrap();
            writer.write_all(b"MOS Desk").unwrap();
            writer.finish().unwrap();
        }
        let mut archive = ZipArchive::new(Cursor::new(buf)).unwrap();
        let mut entry = archive.by_name("hello.txt").unwrap();
        let mut out = String::new();
        entry.read_to_string(&mut out).unwrap();
        assert_eq!(out, "MOS Desk");
    }

    #[test]
    fn install_dir_validation_protects_roots_and_invalid_chars() {
        use super::{parse_reg_query_default_path, validate_and_normalize_install_dir};
        use std::path::PathBuf;

        assert!(validate_and_normalize_install_dir("").is_err());
        assert!(validate_and_normalize_install_dir("relative/path").is_err());
        assert!(validate_and_normalize_install_dir(r#"C:\Bad"Path"#).is_err());
        assert_eq!(
            validate_and_normalize_install_dir(r"D:\").unwrap(),
            PathBuf::from(r"D:\MOS Desk")
        );
        assert_eq!(
            validate_and_normalize_install_dir(r"C:\Program Files").unwrap(),
            PathBuf::from(r"C:\Program Files\MOS Desk")
        );
        assert_eq!(
            validate_and_normalize_install_dir(r"D:\Apps\MOS Desk").unwrap(),
            PathBuf::from(r"D:\Apps\MOS Desk")
        );

        let reg_sample = "HKEY_LOCAL_MACHINE\\...\\WINWORD.EXE\n    (Default)    REG_SZ    D:\\Office\\WINWORD.EXE\n";
        assert_eq!(
            parse_reg_query_default_path(reg_sample),
            Some(PathBuf::from(r"D:\Office\WINWORD.EXE"))
        );
        assert_eq!(parse_reg_query_default_path("ERROR: not found"), None);
    }
}
