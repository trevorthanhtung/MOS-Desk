mod grader;
mod office_bridge;
mod rule_grader;

use grader::{
    grade_full_exam, grade_project, grade_single_task, ExamGradeItemInput, FullExamGradeReport,
    ProjectGradeReport, TaskGradeResult,
};
use office_bridge::{
    apply_split_screen, com_close_office_session, com_focus_excel_sheet, com_save_office_document,
    detect_office_ui_language, detect_windows_list_separator, detect_windows_uses_metric,
    ComFocusResult, ComSaveResult, SplitSnapResult,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentInfo {
    pub app_version: String,
    pub has_word: bool,
    pub has_excel: bool,
    pub has_powerpoint: bool,
    pub has_unrar: bool,
    pub list_separator: String,
    pub uses_metric_units: bool,
    pub office_ui_lang: String,
    pub workspace_dir: String,
    pub detected_vault_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultItem {
    pub id: String,
    pub subject: String,
    pub category: String,
    pub name: String,
    pub path: String,
    pub ext: String,
    pub size_kb: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultScanResult {
    pub root_dir: Option<String>,
    pub items: Vec<VaultItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedFile {
    pub name: String,
    pub path: String,
    pub ext: String,
}

fn app_data_root() -> PathBuf {
    let base = dirs::data_dir()
        .or_else(dirs::data_local_dir)
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("."));
    let root = base.join("MOS Desk");
    let _ = fs::create_dir_all(&root);

    // Non-destructive one-time migration from legacy %LOCALAPPDATA%\MOSStudio\progress.json
    let new_progress = root.join("progress.json");
    if !new_progress.exists() {
        if let Some(local_base) = dirs::data_local_dir() {
            let legacy_progress = local_base.join("MOSStudio").join("progress.json");
            if legacy_progress.exists() {
                let _ = fs::copy(legacy_progress, &new_progress);
            }
        }
    }

    root
}

fn workspace_root() -> PathBuf {
    let dir = app_data_root().join("workspace");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn expand_basic_windows_env(raw: &str) -> String {
    let mut out = raw.to_string();
    for var in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA", "SystemDrive"] {
        if let Ok(val) = std::env::var(var) {
            let token = format!("%{}%", var);
            if out.to_ascii_lowercase().contains(&token.to_ascii_lowercase()) {
                let lower_out = out.to_ascii_lowercase();
                let lower_tok = token.to_ascii_lowercase();
                if let Some(pos) = lower_out.find(&lower_tok) {
                    out.replace_range(pos..pos + token.len(), &val);
                }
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
                    let expanded = expand_basic_windows_env(raw);
                    return Some(PathBuf::from(expanded));
                }
            }
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn query_office_app_path_reg(exe_name: &str) -> Option<PathBuf> {
    let queries: [(&str, Option<&str>); 3] = [
        ("HKLM", None),
        ("HKLM", Some("/reg:32")),
        ("HKCU", None),
    ];
    for (hive, reg_view) in queries {
        let reg_path = format!(
            r"{}\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{}",
            hive, exe_name
        );
        let mut cmd = Command::new("reg");
        cmd.args(["query", &reg_path, "/ve"]);
        if let Some(view) = reg_view {
            cmd.arg(view);
        }
        cmd.creation_flags(CREATE_NO_WINDOW);
        if let Ok(out) = cmd.output() {
            if out.status.success() {
                let stdout = String::from_utf8_lossy(&out.stdout);
                if let Some(path) = parse_reg_query_default_path(&stdout) {
                    return Some(path);
                }
            }
        }
    }
    None
}

fn find_office_exe_path(exe_name: &str) -> Option<PathBuf> {
    let mut base_roots: Vec<PathBuf> = Vec::new();
    for env_key in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Ok(val) = std::env::var(env_key) {
            let pb = PathBuf::from(val);
            if !base_roots.contains(&pb) {
                base_roots.push(pb);
            }
        }
    }
    for fallback in [r"C:\Program Files", r"C:\Program Files (x86)"] {
        let pb = PathBuf::from(fallback);
        if !base_roots.contains(&pb) {
            base_roots.push(pb);
        }
    }
    let subpaths = [
        r"Microsoft Office\root\Office16",
        r"Microsoft Office\Office16",
        r"Microsoft Office\root\Office15",
        r"Microsoft Office\Office15",
    ];
    for root in &base_roots {
        for sub in &subpaths {
            let p = root.join(sub).join(exe_name);
            if p.is_file() {
                return Some(p);
            }
        }
    }

    #[cfg(target_os = "windows")]
    if let Some(reg_path) = query_office_app_path_reg(exe_name) {
        if reg_path.is_file() {
            return Some(reg_path);
        }
    }

    None
}

fn find_office_binary(exe_name: &str) -> bool {
    if find_office_exe_path(exe_name).is_some() {
        return true;
    }
    #[cfg(target_os = "windows")]
    if let Some(reg_path) = query_office_app_path_reg(exe_name) {
        let lower = reg_path.to_string_lossy().to_ascii_lowercase();
        if lower.ends_with(".exe") && lower.contains("\\windowsapps\\") {
            return true;
        }
    }
    false
}

fn find_unrar_binary() -> Option<PathBuf> {
    let candidates = [
        r"C:\Program Files\WinRAR\UnRAR.exe",
        r"C:\Program Files (x86)\WinRAR\UnRAR.exe",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn detect_default_vault_dir(app: Option<&AppHandle>) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Some(app_handle) = app {
        if let Ok(res_dir) = app_handle.path().resource_dir() {
            candidates.push(res_dir.join("resources").join("vault"));
            candidates.push(res_dir.join("vault"));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(p1) = exe.parent() {
            candidates.push(p1.join("resources").join("vault"));
            candidates.push(p1.to_path_buf());
            if let Some(p2) = p1.parent() {
                candidates.push(p2.to_path_buf());
                if let Some(p3) = p2.parent() {
                    candidates.push(p3.to_path_buf());
                }
            }
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("vault"),
    );
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.clone());
        if let Some(p) = cwd.parent() {
            candidates.push(p.to_path_buf());
            if let Some(p2) = p.parent() {
                candidates.push(p2.to_path_buf());
            }
        }
    }
    #[cfg(debug_assertions)]
    candidates.push(PathBuf::from(
        r"D:\01_STUDY_TDTU\KHÁC\MOS\MOS\GIAO TRINH MOS 2016",
    ));

    for cand in candidates {
        if cand.join("MOS 1 WORD").is_dir() || cand.join("MOS 2 EXCEL").is_dir() {
            return Some(cand);
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn to_wide_null(s: &std::ffi::OsStr) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    s.encode_wide().chain(std::iter::once(0)).collect()
}

fn launch_path_safely(target: &Path) -> Result<(), String> {
    if !target.exists() {
        return Err(format!("Không tìm thấy tập tin: {}", target.display()));
    }
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let op = to_wide_null(OsStr::new("open"));
        let file = to_wide_null(target.as_os_str());
        let res = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res as isize) <= 32 {
            return Err(format!(
                "Windows không thể mở tập tin '{}' (mã lỗi ShellExecute: {}).",
                target.display(),
                res as isize
            ));
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = target;
        Ok(())
    }
}

fn launch_office_file(subject: &str, target: &Path) -> Result<(), String> {
    if !target.exists() {
        return Err(format!("Không tìm thấy file bài tập: {}", target.display()));
    }
    let exe_name = match subject.to_lowercase().as_str() {
        "word" => Some("WINWORD.EXE"),
        "excel" => Some("EXCEL.EXE"),
        "powerpoint" => Some("POWERPNT.EXE"),
        _ => None,
    };
    if let Some(name) = exe_name {
        if let Some(exe_path) = find_office_exe_path(name) {
            if Command::new(&exe_path).arg(target).spawn().is_ok() {
                return Ok(());
            }
        }
    }
    launch_path_safely(target)
}

fn sanitize_project_id(project_id: &str) -> String {
    project_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect()
}

fn project_subdir_path(project_id: &str) -> PathBuf {
    workspace_root().join(sanitize_project_id(project_id))
}

fn resolve_resource_path(app: &AppHandle, rel_path: &str) -> Result<PathBuf, String> {
    let clean = rel_path.trim().replace('\\', "/");
    if clean.is_empty()
        || clean.contains("..")
        || clean.starts_with('/')
        || clean.contains(':')
    {
        return Err(format!("Đường dẫn tài nguyên không hợp lệ: {}", rel_path));
    }

    let mut roots: Vec<PathBuf> = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        roots.push(res_dir.join("resources"));
        roots.push(res_dir);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            roots.push(dir.join("resources"));
        }
    }
    roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources"));

    let rel_buf: PathBuf = clean.split('/').filter(|s| !s.is_empty()).collect();
    for root in &roots {
        let cand = root.join(&rel_buf);
        if cand.is_file() {
            return Ok(cand);
        }
    }

    Err(format!(
        "Không tìm thấy tài nguyên '{}' trong gói ứng dụng.",
        rel_path
    ))
}

fn resolve_template_source(app: &AppHandle, template_filename: &str) -> Result<PathBuf, String> {
    resolve_resource_path(app, template_filename)
}

fn working_file_path(project_id: &str, template_filename: &str) -> PathBuf {
    let base = Path::new(template_filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(template_filename);
    workspace_root().join(format!("{}_{}", sanitize_project_id(project_id), base))
}

fn extract_zip_to_dir(zip_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let file = fs::File::open(zip_path).map_err(|e| format!("Không thể mở gói đề: {}", e))?;
    let mut archive =
        zip::ZipArchive::new(file).map_err(|e| format!("Gói đề .zip không hợp lệ: {}", e))?;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Lỗi đọc tệp #{}: {}", i, e))?;
        let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            continue;
        };
        let out_path = dest_dir.join(rel);
        if entry.is_dir() {
            let _ = fs::create_dir_all(&out_path);
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out_file = fs::File::create(&out_path).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out_file).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
async fn get_environment_info(app: AppHandle) -> EnvironmentInfo {
    tauri::async_runtime::spawn_blocking(move || EnvironmentInfo {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        has_word: find_office_binary("WINWORD.EXE"),
        has_excel: find_office_binary("EXCEL.EXE"),
        has_powerpoint: find_office_binary("POWERPNT.EXE"),
        has_unrar: true,
        list_separator: detect_windows_list_separator(),
        uses_metric_units: detect_windows_uses_metric(),
        office_ui_lang: detect_office_ui_language(),
        workspace_dir: workspace_root().to_string_lossy().to_string(),
        detected_vault_dir: detect_default_vault_dir(Some(&app))
            .map(|p| p.to_string_lossy().to_string()),
    })
    .await
    .unwrap_or_else(|_| EnvironmentInfo {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        has_word: false,
        has_excel: false,
        has_powerpoint: false,
        has_unrar: true,
        list_separator: ",".to_string(),
        uses_metric_units: false,
        office_ui_lang: String::new(),
        workspace_dir: workspace_root().to_string_lossy().to_string(),
        detected_vault_dir: None,
    })
}

#[tauri::command]
async fn check_office_health() -> Result<office_bridge::OfficeHealthReport, String> {
    tauri::async_runtime::spawn_blocking(office_bridge::probe_office_health)
        .await
        .map_err(|e| format!("Lỗi kiểm tra Office: {}", e))
}

/// True GMetrix / Certiport Win32 Auto-Split Screen:
/// Docks MOS Studio to the bottom 29% and snaps Word/Excel/PowerPoint strictly to the top 71%.
#[tauri::command]
async fn set_exam_dock_mode(
    window: WebviewWindow,
    docked: bool,
    subject: Option<String>,
    title_hint: Option<String>,
) -> Result<SplitSnapResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        apply_split_screen(
            &window,
            docked,
            subject.as_deref(),
            title_hint.as_deref(),
            if docked { 900 } else { 0 },
        )
    })
    .await
    .map_err(|e| format!("Lỗi chia đôi màn hình: {}", e))?
}

#[tauri::command]
async fn snap_office_split(
    window: WebviewWindow,
    subject: String,
    title_hint: Option<String>,
) -> Result<SplitSnapResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        apply_split_screen(&window, true, Some(&subject), title_hint.as_deref(), 1400)
    })
    .await
    .map_err(|e| format!("Lỗi căn cửa sổ Office: {}", e))?
}

#[tauri::command]
async fn prepare_and_open_project(
    app: AppHandle,
    window: WebviewWindow,
    project_id: String,
    subject: String,
    template_filename: String,
    reset: bool,
    auto_split: bool,
    source_zip: Option<String>,
    extra_files: Option<Vec<String>>,
    use_project_subdir: Option<bool>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let template_base = Path::new(&template_filename)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&template_filename)
            .to_string();

        let dest = if let Some(zip_rel) = source_zip.filter(|z| !z.trim().is_empty()) {
            let proj_dir = project_subdir_path(&project_id);
            let target = proj_dir.join(&template_base);
            if reset && proj_dir.exists() {
                let _ = com_save_office_document(&subject, &target, true);
                if let Err(e) = fs::remove_dir_all(&proj_dir) {
                    return Err(format!(
                        "Không thể đặt lại thư mục đề ({}). Hãy đóng tất cả file bài tập đang mở trong Office rồi thử Reset lại.",
                        e
                    ));
                }
            }
            if reset || !target.exists() {
                let zip_src = resolve_resource_path(&app, &zip_rel)?;
                fs::create_dir_all(&proj_dir).map_err(|e| e.to_string())?;
                extract_zip_to_dir(&zip_src, &proj_dir).map_err(|e| {
                    format!(
                        "Không thể giải nén lại gói đề ({}). Hãy đóng file bài tập trong Office rồi bấm Reset lại.",
                        e
                    )
                })?;
            }
            if target.exists() {
                target
            } else {
                fs::read_dir(&proj_dir)
                    .ok()
                    .and_then(|rd| {
                        rd.flatten()
                            .map(|e| e.path())
                            .find(|p| {
                                p.is_file()
                                    && p.file_name()
                                        .and_then(|n| n.to_str())
                                        .map(|n| n.eq_ignore_ascii_case(&template_base))
                                        .unwrap_or(false)
                            })
                    })
                    .unwrap_or(target)
            }
        } else if use_project_subdir.unwrap_or(false) {
            let proj_dir = project_subdir_path(&project_id);
            let target = proj_dir.join(&template_base);
            if reset && target.exists() {
                let _ = com_save_office_document(&subject, &target, true);
            }
            fs::create_dir_all(&proj_dir).map_err(|e| e.to_string())?;
            if reset || !target.exists() {
                let source = resolve_template_source(&app, &template_filename)?;
                fs::copy(&source, &target).map_err(|e| {
                    format!(
                        "Không thể tạo lại file gốc ({}). Hãy đóng file này trong Office rồi bấm Reset lại.",
                        e
                    )
                })?;
            }
            for ef in extra_files.unwrap_or_default() {
                let ef_base = Path::new(&ef)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&ef);
                let ef_dest = proj_dir.join(ef_base);
                if reset || !ef_dest.exists() {
                    if let Ok(ef_src) = resolve_resource_path(&app, &ef) {
                        let _ = fs::copy(&ef_src, &ef_dest);
                    }
                }
            }
            target
        } else {
            let source = resolve_template_source(&app, &template_filename)?;
            let target = working_file_path(&project_id, &template_filename);
            if reset && target.exists() {
                let _ = com_save_office_document(&subject, &target, true);
            }
            if reset || !target.exists() {
                fs::copy(&source, &target).map_err(|e| {
                    format!(
                        "Không thể tạo lại file gốc ({}). Hãy đóng file này trong Office rồi bấm Reset lại.",
                        e
                    )
                })?;
            }
            target
        };

        launch_office_file(&subject, &dest)?;

        if auto_split {
            let stem = dest
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(&project_id);
            let _ = apply_split_screen(&window, true, Some(&subject), Some(stem), 8000);
        }

        Ok(dest.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| format!("Lỗi mở Project: {}", e))?
}

#[tauri::command]
async fn save_office_via_com(
    subject: String,
    file_path: String,
    close_after: bool,
) -> ComSaveResult {
    tauri::async_runtime::spawn_blocking(move || {
        com_save_office_document(&subject, Path::new(&file_path), close_after)
    })
    .await
    .unwrap_or_else(|e| ComSaveResult {
        saved: false,
        closed: false,
        detail: e.to_string(),
    })
}

#[tauri::command]
async fn close_office_session(subject: String, filenames: Vec<String>) -> ComSaveResult {
    tauri::async_runtime::spawn_blocking(move || com_close_office_session(&subject, &filenames))
        .await
        .unwrap_or_else(|e| ComSaveResult {
            saved: false,
            closed: false,
            detail: e.to_string(),
        })
}

#[tauri::command]
async fn focus_excel_sheet(file_path: String, sheet_name: String) -> ComFocusResult {
    let sheet_copy = sheet_name.clone();
    tauri::async_runtime::spawn_blocking(move || {
        com_focus_excel_sheet(Path::new(&file_path), &sheet_name)
    })
    .await
    .unwrap_or_else(|e| ComFocusResult {
        focused: false,
        sheet_name: sheet_copy,
        detail: e.to_string(),
    })
}

#[tauri::command]
fn get_project_working_path(
    project_id: String,
    template_filename: String,
    use_project_subdir: Option<bool>,
) -> String {
    if use_project_subdir.unwrap_or(false) {
        let base = Path::new(&template_filename)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(&template_filename);
        return project_subdir_path(&project_id)
            .join(base)
            .to_string_lossy()
            .to_string();
    }
    working_file_path(&project_id, &template_filename)
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
fn open_project_folder(project_id: String) -> Result<(), String> {
    let sub = project_subdir_path(&project_id);
    if sub.is_dir() {
        launch_path_safely(&sub)
    } else {
        launch_path_safely(&workspace_root())
    }
}

/// Auto-saves the active Office document via COM first (forcing Excel recalculation),
/// then grades a single task immediately for Training Mode instant feedback!
#[tauri::command]
async fn grade_single_task_file(
    project_id: String,
    task_id: String,
    subject: String,
    file_path: String,
) -> Result<TaskGradeResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&file_path);
        let _ = com_save_office_document(&subject, path, false);
        grade_single_task(&project_id, &task_id, path)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Auto-saves the active Office document via COM first, then grades its OpenXML deterministically in Rust!
#[tauri::command]
async fn grade_project_file(
    project_id: String,
    subject: String,
    file_path: String,
) -> Result<ProjectGradeReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&file_path);
        let _ = com_save_office_document(&subject, path, false);
        grade_project(&project_id, path)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Auto-saves and closes all open Office projects for this Full Mock Exam via COM,
/// then computes the complete Certiport 1000-point report + Official Objective Domain breakdown!
#[tauri::command]
async fn grade_full_mock_exam(
    subject: String,
    items: Vec<ExamGradeItemInput>,
    close_after: bool,
) -> Result<FullExamGradeReport, String> {
    tauri::async_runtime::spawn_blocking(move || {
        for item in &items {
            let p = Path::new(&item.file_path);
            if p.exists() {
                let _ = com_save_office_document(&subject, p, close_after);
            }
        }
        if close_after {
            let _ = com_close_office_session(&subject, &[]);
        }
        grade_full_exam(&subject, &items)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
fn open_workspace_folder() -> Result<(), String> {
    launch_path_safely(&workspace_root())
}

fn collect_vault_recursive(root: &Path, dir: &Path, out: &mut Vec<VaultItem>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name == "mos-studio"
                || name == "node_modules"
                || name == "target"
                || name == ".git"
                || name == "english"
            {
                continue;
            }
            collect_vault_recursive(root, &path, out);
        } else if path.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("")
                .to_lowercase();
            if !matches!(ext.as_str(), "pdf" | "rar" | "docx" | "xlsx" | "pptx") {
                continue;
            }
            let rel = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let rel_lower = rel.to_lowercase();

            if ext == "pdf" && rel_lower.contains("english") {
                continue;
            }

            let subject = if rel_lower.contains("word") {
                "word"
            } else if rel_lower.contains("excel") {
                "excel"
            } else if rel_lower.contains("powerpoint") || rel_lower.contains("pow") {
                "powerpoint"
            } else {
                continue;
            };

            let category = if ext == "pdf" {
                "theory_vi"
            } else if rel_lower.contains("/clc/") {
                "practice_clc"
            } else if rel_lower.contains("nang cao") {
                "practice_advanced"
            } else {
                "practice_standard"
            };

            let size_kb = fs::metadata(&path).map(|m| m.len() / 1024).unwrap_or(0);
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("file")
                .to_string();

            out.push(VaultItem {
                id: rel,
                subject: subject.to_string(),
                category: category.to_string(),
                name,
                path: path.to_string_lossy().to_string(),
                ext,
                size_kb,
            });
        }
    }
}

#[tauri::command]
async fn scan_local_vault(app: AppHandle, custom_root: Option<String>) -> VaultScanResult {
    tauri::async_runtime::spawn_blocking(move || {
        let root = custom_root
            .and_then(|s| {
                let trimmed = s.trim().to_string();
                if trimmed.is_empty() {
                    None
                } else {
                    let p = PathBuf::from(trimmed);
                    if p.is_dir() { Some(p) } else { None }
                }
            })
            .or_else(|| detect_default_vault_dir(Some(&app)));

        let Some(root_path) = root else {
            return VaultScanResult {
                root_dir: None,
                items: Vec::new(),
            };
        };

        let mut items = Vec::new();
        collect_vault_recursive(&root_path, &root_path, &mut items);
        items.sort_by(|a, b| a.subject.cmp(&b.subject).then(a.category.cmp(&b.category)).then(a.name.cmp(&b.name)));

        VaultScanResult {
            root_dir: Some(root_path.to_string_lossy().to_string()),
            items,
        }
    })
    .await
    .unwrap_or(VaultScanResult {
        root_dir: None,
        items: Vec::new(),
    })
}

#[tauri::command]
fn open_local_file(file_path: String) -> Result<(), String> {
    let path = PathBuf::from(&file_path);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !matches!(
        ext.as_str(),
        "pdf" | "docx" | "xlsx" | "pptx" | "doc" | "xls" | "ppt" | "thmx" | "jpg" | "png"
    ) {
        return Err("Định dạng tập tin không được phép mở trực tiếp.".to_string());
    }
    launch_path_safely(&path)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("mailto:"))
        || trimmed.contains('\0')
        || trimmed.contains('\r')
        || trimmed.contains('\n')
    {
        return Err("Đường dẫn không hợp lệ hoặc không được phép mở.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let op = to_wide_null(OsStr::new("open"));
        let target = to_wide_null(OsStr::new(trimmed));
        let res = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (res as isize) <= 32 {
            return Err(format!("Không thể mở liên kết (mã lỗi: {}).", res as isize));
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = trimmed;
        Ok(())
    }
}

fn extract_rar_pure_rust(src: &Path, dest_dir: &Path) -> Result<(), String> {
    let file = fs::File::open(src).map_err(|e| format!("Không thể mở file .rar: {}", e))?;
    let mut archive = unrar_rs::RarArchive::open(file)
        .map_err(|e| format!("Không thể đọc cấu trúc file .rar: {}", e))?;
    let total = archive.len();
    for idx in 0..total {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("Lỗi đọc mục #{}: {}", idx, e))?;
        entry
            .unpack_in(dest_dir)
            .map_err(|e| format!("Lỗi giải nén mục #{}: {}", idx, e))?;
    }
    Ok(())
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

#[tauri::command]
async fn extract_and_list_rar(rar_path: String) -> Result<Vec<ExtractedFile>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let src = PathBuf::from(&rar_path);
        if !src.is_file() {
            return Err("Không tìm thấy tập tin nén .rar.".to_string());
        }
        let stem = src
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("archive")
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .collect::<String>();
        let path_hash = fnv1a_64(src.to_string_lossy().to_lowercase().as_bytes());
        let folder_name = format!("{}_{:08x}", stem, (path_hash & 0xffff_ffff) as u32);

        let dest_dir = app_data_root().join("vault_extracted").join(&folder_name);
        let _ = fs::remove_dir_all(&dest_dir);
        fs::create_dir_all(&dest_dir).map_err(|e| e.to_string())?;

        if let Err(rust_err) = extract_rar_pure_rust(&src, &dest_dir) {
            // Silent fallback to WinRAR's UnRAR.exe only if pure-Rust decoder hits an unsupported edge case
            if let Some(unrar) = find_unrar_binary() {
                let mut cmd = Command::new(unrar);
                cmd.args(["x", "-o+", "-y"])
                    .arg(&src)
                    .arg(format!("{}\\", dest_dir.display()));
                #[cfg(target_os = "windows")]
                cmd.creation_flags(CREATE_NO_WINDOW);

                let output = cmd
                    .output()
                    .map_err(|e| format!("Giải nén .rar thất bại ({}; fallback UnRAR: {}).", rust_err, e))?;
                if !output.status.success() {
                    return Err(format!("Giải nén .rar thất bại ({}). Kiểm tra lại file nén.", rust_err));
                }
            } else {
                return Err(format!("Giải nén .rar thất bại ({}). Kiểm tra lại file nén.", rust_err));
            }
        }

        let mut extracted = Vec::new();
        fn walk_extracted(dir: &Path, out: &mut Vec<ExtractedFile>) {
            if let Ok(entries) = fs::read_dir(dir) {
                for e in entries.flatten() {
                    let p = e.path();
                    if p.is_dir() {
                        walk_extracted(&p, out);
                    } else if p.is_file() {
                        let ext = p
                            .extension()
                            .and_then(|x| x.to_str())
                            .unwrap_or("")
                            .to_lowercase();
                        if matches!(ext.as_str(), "pdf" | "docx" | "xlsx" | "pptx" | "doc" | "xls" | "ppt") {
                            out.push(ExtractedFile {
                                name: p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string(),
                                path: p.to_string_lossy().to_string(),
                                ext,
                            });
                        }
                    }
                }
            }
        }
        walk_extracted(&dest_dir, &mut extracted);
        extracted.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(extracted)
    })
    .await
    .map_err(|e| format!("Lỗi giải nén .rar: {}", e))?
}

#[tauri::command]
fn load_user_state() -> Result<Option<String>, String> {
    let path = app_data_root().join("progress.json");
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(Some(content))
}

#[tauri::command]
fn save_user_state(state_json: String) -> Result<(), String> {
    let path = app_data_root().join("progress.json");
    fs::write(&path, state_json).map_err(|e| e.to_string())
}

const DEFAULT_UPDATE_MANIFEST_URL: &str =
    "https://github.com/trevorthanhtung/MOS-Desk-Releases/releases/latest/download/latest.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub download_url: String,
    pub notes_vi: String,
    pub notes_en: String,
    pub sha256: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateManifestPayload {
    version: String,
    download_url: String,
    #[serde(default)]
    notes_vi: String,
    #[serde(default)]
    notes_en: String,
    #[serde(default)]
    sha256: Option<String>,
}

fn validate_json_backup_path(file_path: &str) -> Result<PathBuf, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("Đường dẫn tệp trống.".to_string());
    }
    let p = PathBuf::from(trimmed);
    let is_json = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("json"))
        .unwrap_or(false);
    if !is_json {
        return Err("Chỉ hỗ trợ tệp định dạng .json.".to_string());
    }
    Ok(p)
}

#[tauri::command]
fn export_progress_file(file_path: String, state_json: String) -> Result<(), String> {
    let path = validate_json_backup_path(&file_path)?;
    let parsed: serde_json::Value =
        serde_json::from_str(&state_json).map_err(|_| "Dữ liệu sao lưu không phải JSON hợp lệ.".to_string())?;
    if !parsed.is_object() {
        return Err("Dữ liệu sao lưu phải là một đối tượng JSON.".to_string());
    }
    fs::write(&path, state_json).map_err(|e| format!("Không thể ghi file sao lưu: {}", e))
}

#[tauri::command]
fn import_progress_file(file_path: String) -> Result<String, String> {
    let path = validate_json_backup_path(&file_path)?;
    let meta = fs::metadata(&path).map_err(|_| "Không tìm thấy tệp sao lưu.".to_string())?;
    if !meta.is_file() {
        return Err("Đường dẫn không phải là một tệp hợp lệ.".to_string());
    }
    if meta.len() > 10 * 1024 * 1024 {
        return Err("Tệp sao lưu vượt quá giới hạn 10 MB.".to_string());
    }
    let content = fs::read_to_string(&path).map_err(|_| "Không thể đọc tệp sao lưu UTF-8.".to_string())?;
    let parsed: serde_json::Value =
        serde_json::from_str(&content).map_err(|_| "Tệp không phải định dạng JSON hợp lệ.".to_string())?;
    if !parsed.is_object() {
        return Err("Cấu trúc tệp sao lưu không hợp lệ.".to_string());
    }
    Ok(content)
}

fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split(['-', '+']).next()?.trim();
    if core.is_empty() {
        return None;
    }
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = match parts.next() {
        Some(p) => p.parse::<u64>().ok()?,
        None => 0,
    };
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver_tuple(current), parse_semver_tuple(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

const TRUSTED_REPO_PREFIX: &str = "/trevorthanhtung/mos-desk-releases/";

fn validate_update_https_url(raw: &str, allow_asset_cdn: bool) -> Result<String, String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with("https://") || trimmed.len() <= 8 || trimmed.len() > 512 {
        return Err("URL cập nhật phải sử dụng giao thức HTTPS hợp lệ.".to_string());
    }
    if trimmed
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || matches!(c, '"' | '\'' | '$' | '`'))
    {
        return Err("URL cập nhật chứa ký tự không hợp lệ.".to_string());
    }
    let rest = &trimmed[8..];
    let (host_raw, path_raw) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, ""),
    };
    if host_raw.is_empty() || !host_raw.contains('.') || host_raw.contains('@') || host_raw.contains(':') {
        return Err("Tên miền cập nhật không hợp lệ.".to_string());
    }
    let host = host_raw.to_ascii_lowercase();
    let path_lower = path_raw.to_ascii_lowercase();
    let trusted = match host.as_str() {
        "github.com" | "raw.githubusercontent.com" => path_lower.starts_with(TRUSTED_REPO_PREFIX),
        "objects.githubusercontent.com"
        | "release-assets.githubusercontent.com"
        | "github-releases.githubusercontent.com" => allow_asset_cdn,
        _ => false,
    };
    if !trusted {
        return Err("Chỉ cho phép tải bản cập nhật từ máy chủ phát hành chính thức trên GitHub.".to_string());
    }
    Ok(trimmed.to_string())
}

fn validate_required_sha256(expected_sha256: Option<&str>) -> Result<String, String> {
    let raw = expected_sha256
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Thiếu mã kiểm tra toàn vẹn SHA-256 cho bản cập nhật.".to_string())?;
    if raw.len() != 64 || !raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Mã kiểm tra SHA-256 không hợp lệ.".to_string());
    }
    Ok(raw.to_ascii_lowercase())
}

#[tauri::command]
async fn check_for_update(manifest_url: Option<String>) -> Result<UpdateCheckResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target_url = manifest_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(DEFAULT_UPDATE_MANIFEST_URL);
        let validated_url = validate_update_https_url(target_url, false)?;

        let mut cmd = Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $ProgressPreference = 'SilentlyContinue'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 12 -Headers @{ 'User-Agent' = 'MOS-Desk-Updater/1.0' } -Uri $env:MOS_UPDATE_URL; $ms = New-Object System.IO.MemoryStream; $r.RawContentStream.CopyTo($ms); $json = [System.Text.Encoding]::UTF8.GetString($ms.ToArray()).TrimStart([char]0xFEFF); Write-Output $json } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }",
        ])
        .env("MOS_UPDATE_URL", &validated_url);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let output = cmd
            .output()
            .map_err(|_| "Không thể khởi chạy tiến trình kiểm tra cập nhật.".to_string())?;
        if !output.status.success() {
            return Err("Không thể kết nối máy chủ cập nhật.".to_string());
        }

        let raw_json = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let manifest: UpdateManifestPayload = serde_json::from_str(&raw_json)
            .map_err(|_| "Dữ liệu thông tin bản cập nhật không hợp lệ.".to_string())?;
        let download_url = validate_update_https_url(&manifest.download_url, true)?;
        let validated_sha = match manifest.sha256.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(s) => Some(validate_required_sha256(Some(s))?),
            None => None,
        };
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        let has_update = is_newer_version(&current_version, &manifest.version);

        Ok(UpdateCheckResult {
            current_version,
            latest_version: manifest.version.trim().trim_start_matches(['v', 'V']).to_string(),
            has_update,
            download_url,
            notes_vi: manifest.notes_vi,
            notes_en: manifest.notes_en,
            sha256: validated_sha,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateDownloadProgress {
    stage: String,
    downloaded_bytes: u64,
    total_bytes: u64,
    percent: u8,
}

fn parse_update_progress_line(line: &str) -> Option<UpdateDownloadProgress> {
    let trimmed = line.trim();
    if let Some(rest) = trimmed.strip_prefix("PROGRESS:") {
        let mut parts = rest.split(':');
        let downloaded = parts.next()?.parse::<u64>().ok()?;
        let total = parts.next()?.parse::<u64>().ok()?;
        let percent = if total > 0 {
            ((downloaded.saturating_mul(100)) / total).min(100) as u8
        } else {
            0
        };
        return Some(UpdateDownloadProgress {
            stage: "downloading".to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total,
            percent,
        });
    }
    match trimmed {
        "STATUS:verifying" => Some(UpdateDownloadProgress {
            stage: "verifying".to_string(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 100,
        }),
        "STATUS:launching" => Some(UpdateDownloadProgress {
            stage: "launching".to_string(),
            downloaded_bytes: 0,
            total_bytes: 0,
            percent: 100,
        }),
        _ => None,
    }
}

#[tauri::command]
async fn download_and_run_update(
    app: AppHandle,
    download_url: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let validated_url = validate_update_https_url(&download_url, true)?;
        let normalized_sha = validate_required_sha256(expected_sha256.as_deref())?;

        let part_path = std::env::temp_dir().join(format!(
            "MOS-Desk-Setup-Update-{}.part",
            &normalized_sha[..12]
        ));
        let dest = std::env::temp_dir().join("MOS-Desk-Setup-Update.exe");
        let _ = fs::remove_file(&dest);

        let initial_bytes = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);
        let _ = app.emit(
            "update-download-progress",
            UpdateDownloadProgress {
                stage: "downloading".to_string(),
                downloaded_bytes: initial_bytes,
                total_bytes: 0,
                percent: 0,
            },
        );

        let ps_script = r#"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
$resp = $null
$inStream = $null
$outStream = $null
$deletePartOnError = $false
try {
  $existing = [int64]0
  if (Test-Path -LiteralPath $env:MOS_DL_PART) {
    $existing = [int64](Get-Item -LiteralPath $env:MOS_DL_PART).Length
  }

  $req = [System.Net.HttpWebRequest]::Create($env:MOS_DL_URL)
  $req.Method = 'GET'
  $req.AllowAutoRedirect = $true
  $req.Timeout = 30000
  $req.ReadWriteTimeout = 30000
  $req.UserAgent = 'MOS-Desk-Updater/1.0'
  if ($existing -gt 0) { $req.AddRange($existing) }

  try {
    $resp = $req.GetResponse()
  } catch [System.Net.WebException] {
    $webResp = $_.Exception.Response
    if ($webResp -and ([int]$webResp.StatusCode -eq 416) -and ($existing -gt 0)) {
      $webResp.Close()
      $h416 = (Get-FileHash -LiteralPath $env:MOS_DL_PART -Algorithm SHA256).Hash.ToLowerInvariant()
      if ($h416 -eq $env:MOS_DL_SHA) {
        [Console]::Out.WriteLine("PROGRESS:${existing}:${existing}")
        [Console]::Out.WriteLine('STATUS:verifying')
        [Console]::Out.Flush()
        exit 0
      }
      Remove-Item -LiteralPath $env:MOS_DL_PART -Force -ErrorAction SilentlyContinue
      $existing = [int64]0
      $req = [System.Net.HttpWebRequest]::Create($env:MOS_DL_URL)
      $req.Method = 'GET'
      $req.AllowAutoRedirect = $true
      $req.Timeout = 30000
      $req.ReadWriteTimeout = 30000
      $req.UserAgent = 'MOS-Desk-Updater/1.0'
      $resp = $req.GetResponse()
    } else {
      throw
    }
  }

  $finalUri = $resp.ResponseUri
  $finalHost = $finalUri.Host.ToLowerInvariant()
  if ($finalUri.Scheme -ne 'https' -or -not ($finalHost -eq 'github.com' -or $finalHost.EndsWith('.github.com') -or $finalHost.EndsWith('.githubusercontent.com'))) {
    $deletePartOnError = $true
    throw 'Untrusted redirect host'
  }

  $isPartial = ([int]$resp.StatusCode -eq 206) -and ($existing -gt 0)
  $contentLen = [int64]$resp.ContentLength
  if ($contentLen -lt 0) { $contentLen = 0 }

  if ($isPartial) {
    $received = $existing
    $total = if ($contentLen -gt 0) { $existing + $contentLen } else { [int64]0 }
    $outStream = [System.IO.File]::Open($env:MOS_DL_PART, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write)
  } else {
    $received = [int64]0
    $total = $contentLen
    $outStream = [System.IO.File]::Create($env:MOS_DL_PART)
  }

  $inStream = $resp.GetResponseStream()
  $buffer = New-Object byte[] 65536
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  [Console]::Out.WriteLine("PROGRESS:${received}:${total}")
  [Console]::Out.Flush()
  while (($read = $inStream.Read($buffer, 0, $buffer.Length)) -gt 0) {
    $outStream.Write($buffer, 0, $read)
    $received += $read
    if ($sw.ElapsedMilliseconds -ge 120) {
      [Console]::Out.WriteLine("PROGRESS:${received}:${total}")
      [Console]::Out.Flush()
      $sw.Restart()
    }
  }
  $outStream.Flush()
  $outStream.Close()
  $outStream = $null
  $inStream.Close()
  $inStream = $null
  $resp.Close()
  $resp = $null
  [Console]::Out.WriteLine("PROGRESS:${received}:${received}")
  [Console]::Out.WriteLine('STATUS:verifying')
  [Console]::Out.Flush()
  $h = (Get-FileHash -LiteralPath $env:MOS_DL_PART -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($h -ne $env:MOS_DL_SHA) {
    $deletePartOnError = $true
    throw 'SHA256 mismatch'
  }
} catch {
  if ($outStream) { try { $outStream.Close() } catch {} }
  if ($inStream) { try { $inStream.Close() } catch {} }
  if ($resp) { try { $resp.Close() } catch {} }
  if ($deletePartOnError) {
    Remove-Item -LiteralPath $env:MOS_DL_PART -Force -ErrorAction SilentlyContinue
  }
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
} finally {
  if ($outStream) { try { $outStream.Close() } catch {} }
  if ($inStream) { try { $inStream.Close() } catch {} }
  if ($resp) { try { $resp.Close() } catch {} }
}
"#;

        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .env("MOS_DL_URL", &validated_url)
            .env("MOS_DL_PART", &part_path)
            .env("MOS_DL_SHA", &normalized_sha)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd
            .spawn()
            .map_err(|_| "Không thể khởi chạy tiến trình tải bản cập nhật.".to_string())?;

        let stderr_handle = child.stderr.take().map(|err| {
            std::thread::spawn(move || {
                let mut buf = String::new();
                let _ = std::io::Read::read_to_string(&mut BufReader::new(err), &mut buf);
                buf
            })
        });

        let mut last_total: u64 = 0;
        let mut last_downloaded: u64 = initial_bytes;
        if let Some(stdout) = child.stdout.take() {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Some(mut progress) = parse_update_progress_line(&line) {
                    if progress.stage == "downloading" {
                        last_downloaded = progress.downloaded_bytes;
                        last_total = progress.total_bytes;
                    } else if progress.stage == "verifying" {
                        progress.downloaded_bytes = last_downloaded;
                        progress.total_bytes = last_total.max(last_downloaded);
                    }
                    let _ = app.emit("update-download-progress", progress);
                }
            }
        }

        let status = child
            .wait()
            .map_err(|_| "Không thể chờ tiến trình tải bản cập nhật.".to_string())?;
        let stderr_text = stderr_handle
            .and_then(|h| h.join().ok())
            .unwrap_or_default();

        if !status.success() {
            if stderr_text.to_ascii_lowercase().contains("sha256") {
                let _ = fs::remove_file(&part_path);
                return Err("Tệp cập nhật không khớp mã kiểm tra SHA-256.".to_string());
            }
            return Err("Tải bộ cài bị gián đoạn. Bấm Tải tiếp để tiếp tục.".to_string());
        }

        if let Err(_) = fs::rename(&part_path, &dest) {
            fs::copy(&part_path, &dest)
                .map_err(|_| "Không thể chuẩn bị tệp cài đặt cập nhật.".to_string())?;
            let _ = fs::remove_file(&part_path);
        }

        // Verify PE executable header ("MZ") before executing
        let mut magic = [0u8; 2];
        let is_valid_pe = fs::File::open(&dest)
            .and_then(|mut f| std::io::Read::read_exact(&mut f, &mut magic))
            .map(|_| &magic == b"MZ")
            .unwrap_or(false);
        if !is_valid_pe {
            let _ = fs::remove_file(&dest);
            return Err("Tệp cập nhật tải về không phải bộ cài đặt hợp lệ.".to_string());
        }

        let _ = app.emit(
            "update-download-progress",
            UpdateDownloadProgress {
                stage: "launching".to_string(),
                downloaded_bytes: last_downloaded,
                total_bytes: last_total.max(last_downloaded),
                percent: 100,
            },
        );

        Command::new(&dest)
            .spawn()
            .map_err(|_| "Không thể khởi chạy bộ cài cập nhật.".to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                office_bridge::fit_window_to_work_area(&win, 1280.0, 820.0);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_environment_info,
            check_office_health,
            set_exam_dock_mode,
            snap_office_split,
            prepare_and_open_project,
            save_office_via_com,
            close_office_session,
            focus_excel_sheet,
            get_project_working_path,
            grade_single_task_file,
            grade_project_file,
            grade_full_mock_exam,
            open_workspace_folder,
            open_project_folder,
            scan_local_vault,
            open_local_file,
            open_external_url,
            extract_and_list_rar,
            load_user_state,
            save_user_state,
            export_progress_file,
            import_progress_file,
            check_for_update,
            download_and_run_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running MOS Studio");
}

#[cfg(test)]
mod lib_tests {
    use super::*;

    #[test]
    fn pure_rust_rar_extracts_real_tdtu_archive_if_present() {
        let sample = PathBuf::from(r"D:\01_STUDY_TDTU\KHÁC\MOS\MOS\GIAO TRINH MOS 2016\MOS 3 POWERPOINT\BT_Powerpoint1.rar");
        if !sample.is_file() {
            return;
        }
        let tmp = std::env::temp_dir().join("mos_studio_rar_test_verify");
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let res = extract_rar_pure_rust(&sample, &tmp);
        assert!(res.is_ok(), "Pure-Rust RAR extraction failed: {:?}", res);
        let count = fs::read_dir(&tmp).map(|it| it.count()).unwrap_or(0);
        let _ = fs::remove_dir_all(&tmp);
        assert!(count > 0, "Expected at least 1 extracted entry from TDTU .rar");
    }

    #[test]
    fn windows_list_separator_is_non_empty() {
        let sep = detect_windows_list_separator();
        assert!(!sep.is_empty(), "List separator must not be empty");
    }

    #[test]
    fn semver_comparison_detects_newer_versions() {
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.0", "v1.1.0"));
        assert!(is_newer_version("1.0.0", "2.0.0"));
        assert!(!is_newer_version("1.0.0", "1.0.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
        assert!(!is_newer_version("1.0.0", "invalid"));
    }

    #[test]
    fn validate_update_url_enforces_trusted_github_hosts_and_sha256() {
        assert!(validate_update_https_url(
            "https://github.com/trevorthanhtung/MOS-Desk-Releases/releases/latest/download/latest.json",
            false
        )
        .is_ok());
        assert!(validate_update_https_url(
            "https://objects.githubusercontent.com/github-production-release-asset/123",
            true
        )
        .is_ok());
        assert!(validate_update_https_url(
            "https://objects.githubusercontent.com/github-production-release-asset/123",
            false
        )
        .is_err());
        assert!(validate_update_https_url("https://github.com/otheruser/evil/releases/latest/download/a.exe", true).is_err());
        assert!(validate_update_https_url("https://evil.example.com/setup.exe", true).is_err());
        assert!(validate_update_https_url("http://github.com/trevorthanhtung/MOS-Desk-Releases/releases/latest/download/latest.json", false).is_err());
        assert!(validate_update_https_url("https://github.com:444/trevorthanhtung/MOS-Desk-Releases/latest.json", false).is_err());
        assert!(validate_update_https_url("https://github.com/trevorthanhtung/MOS-Desk-Releases/$(whoami)", false).is_err());

        assert!(validate_required_sha256(None).is_err());
        assert!(validate_required_sha256(Some("")).is_err());
        assert!(validate_required_sha256(Some("not-a-sha")).is_err());
        assert!(validate_required_sha256(Some(
            "cfd8cb9fedc47c69f3a241391ffaa9910d469460e028a8c3f8a3eb3a2e5ee20f"
        ))
        .is_ok());
    }

    #[test]
    fn parse_reg_query_extracts_office_exe_paths() {
        let standard = r#"
HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\WINWORD.EXE
    (Default)    REG_SZ    D:\Office\Microsoft Office\root\Office16\WINWORD.EXE
"#;
        assert_eq!(
            parse_reg_query_default_path(standard),
            Some(PathBuf::from(r"D:\Office\Microsoft Office\root\Office16\WINWORD.EXE"))
        );

        let quoted = r#"
HKEY_CURRENT_USER\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\EXCEL.EXE
    (Default)    REG_EXPAND_SZ    "C:\Custom Office\Office16\EXCEL.EXE"
"#;
        assert_eq!(
            parse_reg_query_default_path(quoted),
            Some(PathBuf::from(r"C:\Custom Office\Office16\EXCEL.EXE"))
        );

        assert_eq!(parse_reg_query_default_path("ERROR: The system was unable to find the specified registry key."), None);
    }

    #[test]
    fn parse_update_progress_line_parses_stages_and_percent() {
        let p = parse_update_progress_line("PROGRESS:50:200").unwrap();
        assert_eq!(p.stage, "downloading");
        assert_eq!(p.downloaded_bytes, 50);
        assert_eq!(p.total_bytes, 200);
        assert_eq!(p.percent, 25);

        let unknown_total = parse_update_progress_line("PROGRESS:1024:0").unwrap();
        assert_eq!(unknown_total.percent, 0);

        let verify = parse_update_progress_line("STATUS:verifying").unwrap();
        assert_eq!(verify.stage, "verifying");
        assert_eq!(verify.percent, 100);

        assert!(parse_update_progress_line("noise").is_none());
    }
}
