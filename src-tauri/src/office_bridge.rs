use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;
use std::thread;
use std::time::Duration;
use tauri::{LogicalSize, PhysicalPosition, PhysicalSize, WebviewWindow};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitSnapResult {
    pub docked: bool,
    pub office_snapped: bool,
    pub work_width: i32,
    pub work_height: i32,
    pub top_height: i32,
    pub dock_height: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComSaveResult {
    pub saved: bool,
    pub closed: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComFocusResult {
    pub focused: bool,
    pub sheet_name: String,
    pub detail: String,
}

/// Detects the current Windows Regional List Separator ("," or ";") used by Excel formulas.
pub fn detect_windows_list_separator() -> String {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::Globalization::{
            GetLocaleInfoW, LOCALE_SLIST, LOCALE_USER_DEFAULT,
        };
        let mut buf = [0u16; 16];
        let len = unsafe {
            GetLocaleInfoW(
                LOCALE_USER_DEFAULT,
                LOCALE_SLIST,
                buf.as_mut_ptr(),
                buf.len() as i32,
            )
        };
        if len > 1 {
            let s = String::from_utf16_lossy(&buf[..(len as usize - 1)])
                .trim()
                .to_string();
            if !s.is_empty() {
                return s;
            }
        }
    }
    ",".to_string()
}

#[cfg(target_os = "windows")]
mod win32_split {
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, IsWindowVisible, SetForegroundWindow,
        SetWindowPos, ShowWindow, SystemParametersInfoW, HWND_TOP, HWND_TOPMOST, SPI_GETWORKAREA,
        SWP_SHOWWINDOW, SW_RESTORE,
    };

    pub fn get_work_area() -> RECT {
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 1366,
            bottom: 720,
        };
        unsafe {
            SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut rect as *mut RECT as *mut _, 0);
        }
        rect
    }

    struct SearchCtx {
        target_class: String,
        title_hint: String,
        best_exact: Option<HWND>,
        best_fallback: Option<HWND>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam as *mut SearchCtx);
        if IsWindowVisible(hwnd) == 0 {
            return 1;
        }
        let mut class_buf = [0u16; 128];
        let clen = GetClassNameW(hwnd, class_buf.as_mut_ptr(), class_buf.len() as i32);
        if clen <= 0 {
            return 1;
        }
        let cls = String::from_utf16_lossy(&class_buf[..clen as usize]);
        if !cls.eq_ignore_ascii_case(&ctx.target_class) {
            return 1;
        }
        let mut title_buf = [0u16; 512];
        let tlen = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        let title = if tlen > 0 {
            String::from_utf16_lossy(&title_buf[..tlen as usize]).to_lowercase()
        } else {
            String::new()
        };

        if !ctx.title_hint.is_empty() && title.contains(&ctx.title_hint) {
            ctx.best_exact = Some(hwnd);
            return 0; // Found exact document window
        }
        if ctx.best_fallback.is_none() {
            ctx.best_fallback = Some(hwnd);
        }
        1
    }

    pub fn class_for_subject(subject: &str) -> &'static str {
        match subject.to_lowercase().as_str() {
            "word" => "OpusApp",
            "excel" => "XLMAIN",
            "powerpoint" => "PPTFrameClass",
            _ => "OpusApp",
        }
    }

    pub fn snap_office_window(
        subject: &str,
        title_hint: &str,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
    ) -> bool {
        let mut ctx = SearchCtx {
            target_class: class_for_subject(subject).to_string(),
            title_hint: title_hint.to_lowercase(),
            best_exact: None,
            best_fallback: None,
        };
        unsafe {
            EnumWindows(Some(enum_proc), &mut ctx as *mut SearchCtx as LPARAM);
            let target = ctx.best_exact.or(ctx.best_fallback);
            if let Some(hwnd) = target {
                ShowWindow(hwnd, SW_RESTORE);
                SetWindowPos(hwnd, HWND_TOP, x, y, w, h, SWP_SHOWWINDOW);
                let _ = SetForegroundWindow(hwnd);
                return true;
            }
        }
        false
    }

    pub fn pin_dock_over_taskbar(hwnd: HWND, x: i32, y: i32, w: i32, h: i32) {
        unsafe {
            SetWindowPos(hwnd, HWND_TOPMOST, x, y, w, h, SWP_SHOWWINDOW);
        }
    }

    pub fn focus_office_window(subject: &str, title_hint: &str) -> bool {
        let mut ctx = SearchCtx {
            target_class: class_for_subject(subject).to_string(),
            title_hint: title_hint.to_lowercase(),
            best_exact: None,
            best_fallback: None,
        };
        unsafe {
            EnumWindows(Some(enum_proc), &mut ctx as *mut SearchCtx as LPARAM);
            let target = ctx.best_exact.or(ctx.best_fallback);
            if let Some(hwnd) = target {
                let _ = SetForegroundWindow(hwnd);
                return true;
            }
        }
        false
    }
}

pub fn apply_split_screen(
    window: &WebviewWindow,
    docked: bool,
    subject: Option<&str>,
    title_hint: Option<&str>,
    wait_for_office_ms: u64,
) -> Result<SplitSnapResult, String> {
    if !docked {
        window
            .set_always_on_top(false)
            .map_err(|e| e.to_string())?;
        let _ = window.set_resizable(true);
        let _ = window.set_maximizable(true);
        let _ = window.set_min_size(Some(LogicalSize::new(1280.0, 820.0)));
        window
            .set_size(LogicalSize::new(1280.0, 820.0))
            .map_err(|e| e.to_string())?;
        let _ = window.center();
        return Ok(SplitSnapResult {
            docked: false,
            office_snapped: false,
            work_width: 1280,
            work_height: 820,
            top_height: 0,
            dock_height: 0,
        });
    }

    let _ = window.unmaximize();
    let _ = window.set_resizable(true);
    let _ = window.set_min_size(Some(LogicalSize::new(720.0, 220.0)));

    #[cfg(target_os = "windows")]
    {
        let (mon_left, mon_top, mon_w, mon_h) = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten())
            .map(|m| {
                let p = m.position();
                let s = m.size();
                (
                    p.x,
                    p.y,
                    (s.width as i32).max(800),
                    (s.height as i32).max(600),
                )
            })
            .unwrap_or_else(|| {
                let rect = win32_split::get_work_area();
                (
                    rect.left,
                    rect.top,
                    (rect.right - rect.left).max(800),
                    (rect.bottom - rect.top).max(600),
                )
            });
        let scale = window.scale_factor().unwrap_or(1.0);

        // Certiport Compass ratio: bottom 29% across full monitor height (including taskbar)
        let logical_dock = ((mon_h as f64 / scale) * 0.29).clamp(244.0, 310.0);
        let dock_h = (logical_dock * scale).round() as i32;
        let top_h = (mon_h - dock_h).max(320);
        let actual_dock_h = (mon_h - top_h).max(dock_h);

        // Place MOS Desk Exam Bar strictly at the bottom strip over the taskbar
        window
            .set_size(PhysicalSize::new(mon_w as u32, actual_dock_h as u32))
            .map_err(|e| e.to_string())?;
        window
            .set_position(PhysicalPosition::new(mon_left, mon_top + top_h))
            .map_err(|e| e.to_string())?;
        window
            .set_always_on_top(true)
            .map_err(|e| e.to_string())?;
        let _ = window.set_resizable(false);

        // Snap Microsoft Word / Excel / PowerPoint strictly into top 71%
        let mut office_snapped = false;
        if let Some(sub) = subject {
            let hint = title_hint.unwrap_or("");
            let attempts = (wait_for_office_ms / 180).max(1);
            for i in 0..attempts {
                if win32_split::snap_office_window(sub, hint, mon_left, mon_top, mon_w, top_h) {
                    office_snapped = true;
                    // Re-apply after 450ms in case Office auto-maximizes on document finish
                    thread::sleep(Duration::from_millis(450));
                    let _ = win32_split::snap_office_window(
                        sub, hint, mon_left, mon_top, mon_w, top_h,
                    );
                    break;
                }
                if i + 1 < attempts {
                    thread::sleep(Duration::from_millis(180));
                }
            }
        }

        // Re-assert topmost bounds over the Windows Taskbar after Office finishes opening
        if let Ok(raw_hwnd) = window.hwnd() {
            win32_split::pin_dock_over_taskbar(
                raw_hwnd.0 as _,
                mon_left,
                mon_top + top_h,
                mon_w,
                actual_dock_h,
            );
        }

        Ok(SplitSnapResult {
            docked: true,
            office_snapped,
            work_width: mon_w,
            work_height: mon_h,
            top_height: top_h,
            dock_height: actual_dock_h,
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (subject, title_hint, wait_for_office_ms);
        Ok(SplitSnapResult {
            docked: true,
            office_snapped: false,
            work_width: 1280,
            work_height: 720,
            top_height: 480,
            dock_height: 240,
        })
    }
}

/// Automatically triggers .Save() (and optional .Close()) on the running Office COM instance
/// for the active working document before Rust OpenXML grading or project switching.
pub fn com_save_office_document(
    subject: &str,
    file_path: &Path,
    close_after: bool,
) -> ComSaveResult {
    let filename = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();
    if filename.is_empty() {
        return ComSaveResult {
            saved: false,
            closed: false,
            detail: "Empty filename".to_string(),
        };
    }

    #[cfg(target_os = "windows")]
    {
        let ps_script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$sub = $env:MOS_COM_SUBJECT
$fname = $env:MOS_COM_FILENAME
$closeAfter = $env:MOS_COM_CLOSE -eq '1'
$saved = $false
$closed = $false
$msg = 'NotOpen'

try {
  if ($sub -eq 'word') {
    $app = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
    if ($app) {
      foreach ($doc in @($app.Documents)) {
        if ($doc.Name -ieq $fname) {
          $doc.Save()
          $saved = $true
          $msg = 'SavedWord'
          if ($closeAfter) {
            $doc.Close(0)
            $closed = $true
          }
          break
        }
      }
    }
  } elseif ($sub -eq 'excel') {
    $app = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
    if ($app) {
      $prevAlerts = $app.DisplayAlerts
      $app.DisplayAlerts = $false
      foreach ($wb in @($app.Workbooks)) {
        if ($wb.Name -ieq $fname) {
          try { $app.CalculateFull() } catch {}
          $wb.Save()
          $saved = $true
          $msg = 'SavedExcel'
          if ($closeAfter) {
            $wb.Close($false)
            $closed = $true
          }
          break
        }
      }
      $app.DisplayAlerts = $prevAlerts
    }
  } elseif ($sub -eq 'powerpoint') {
    $app = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
    if ($app) {
      foreach ($prs in @($app.Presentations)) {
        if ($prs.Name -ieq $fname) {
          $prs.Save()
          $saved = $true
          $msg = 'SavedPowerPoint'
          if ($closeAfter) {
            $prs.Close()
            $closed = $true
          }
          break
        }
      }
    }
  }
} catch {
  $msg = $_.Exception.Message
}
Write-Output "$saved|$closed|$msg"
"#;

        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .env("MOS_COM_SUBJECT", subject.to_lowercase())
            .env("MOS_COM_FILENAME", &filename)
            .env("MOS_COM_CLOSE", if close_after { "1" } else { "0" })
            .creation_flags(CREATE_NO_WINDOW);

        match cmd.output() {
            Ok(out) => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let parts: Vec<&str> = text.splitn(3, '|').collect();
                let saved = parts.first().map(|s| s.eq_ignore_ascii_case("True")).unwrap_or(false);
                let closed = parts.get(1).map(|s| s.eq_ignore_ascii_case("True")).unwrap_or(false);
                let detail = parts.get(2).copied().unwrap_or("OK").to_string();
                if saved || closed {
                    // Brief settle delay so Office finishes flushing the zip archive to NTFS
                    thread::sleep(Duration::from_millis(250));
                }
                ComSaveResult {
                    saved,
                    closed,
                    detail,
                }
            }
            Err(e) => ComSaveResult {
                saved: false,
                closed: false,
                detail: e.to_string(),
            },
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (subject, close_after);
        ComSaveResult {
            saved: false,
            closed: false,
            detail: "Non-Windows".to_string(),
        }
    }
}

/// Closes any open MOS workspace documents belonging to the active exam session,
/// and quits the Office application if no other personal user documents remain open.
pub fn com_close_office_session(subject: &str, filenames: &[String]) -> ComSaveResult {
    #[cfg(target_os = "windows")]
    {
        let joined_names = filenames
            .iter()
            .filter_map(|f| Path::new(f).file_name().and_then(|n| n.to_str()))
            .filter(|n| !n.trim().is_empty())
            .collect::<Vec<_>>()
            .join("|");

        let ps_script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$sub = $env:MOS_COM_SUBJECT
$rawNames = $env:MOS_COM_FILENAMES
$targets = @()
if ($rawNames) {
  $targets = @($rawNames.Split('|') | Where-Object { $_ -and $_.Trim() -ne '' } | ForEach-Object { $_.Trim().ToLowerInvariant() })
}
$saved = $false
$closed = $false
$msg = 'NotOpen'

try {
  if ($sub -eq 'word') {
    $app = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
    if ($app) {
      foreach ($doc in @($app.Documents)) {
        $dName = ''
        $dFull = ''
        try { $dName = ([string]$doc.Name).ToLowerInvariant() } catch {}
        try { $dFull = [string]$doc.FullName } catch {}
        if (($targets -contains $dName) -or ($dFull -like '*MOS_Workspace*')) {
          try { $doc.Save(); $saved = $true } catch {}
          try { $doc.Close(0); $closed = $true } catch {}
        }
      }
      if ($app.Documents.Count -eq 0) {
        try { $app.Quit(0); $closed = $true; $msg = 'QuitWord' } catch {}
      } else {
        $msg = 'ClosedSessionDocsOnly'
      }
      try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) } catch {}
    }
  } elseif ($sub -eq 'excel') {
    $app = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
    if ($app) {
      $prevAlerts = $app.DisplayAlerts
      $app.DisplayAlerts = $false
      foreach ($wb in @($app.Workbooks)) {
        $wName = ''
        $wFull = ''
        try { $wName = ([string]$wb.Name).ToLowerInvariant() } catch {}
        try { $wFull = [string]$wb.FullName } catch {}
        if (($targets -contains $wName) -or ($wFull -like '*MOS_Workspace*')) {
          try { $wb.Save(); $saved = $true } catch {}
          try { $wb.Close($false); $closed = $true } catch {}
        }
      }
      if ($app.Workbooks.Count -eq 0) {
        try { $app.Quit(); $closed = $true; $msg = 'QuitExcel' } catch {}
      } else {
        try { $app.DisplayAlerts = $prevAlerts } catch {}
        $msg = 'ClosedSessionWorkbooksOnly'
      }
      try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) } catch {}
    }
  } elseif ($sub -eq 'powerpoint') {
    $app = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
    if ($app) {
      foreach ($prs in @($app.Presentations)) {
        $pName = ''
        $pFull = ''
        try { $pName = ([string]$prs.Name).ToLowerInvariant() } catch {}
        try { $pFull = [string]$prs.FullName } catch {}
        if (($targets -contains $pName) -or ($pFull -like '*MOS_Workspace*')) {
          try { $prs.Save(); $saved = $true } catch {}
          try { $prs.Close(); $closed = $true } catch {}
        }
      }
      if ($app.Presentations.Count -eq 0) {
        try { $app.Quit(); $closed = $true; $msg = 'QuitPowerPoint' } catch {}
      } else {
        $msg = 'ClosedSessionPresentationsOnly'
      }
      try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) } catch {}
    }
  }
} catch {
  $msg = $_.Exception.Message
}
Write-Output "$saved|$closed|$msg"
"#;

        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .env("MOS_COM_SUBJECT", subject.to_lowercase())
            .env("MOS_COM_FILENAMES", &joined_names)
            .creation_flags(CREATE_NO_WINDOW);

        match cmd.output() {
            Ok(out) => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let parts: Vec<&str> = text.splitn(3, '|').collect();
                let saved = parts.first().map(|s| s.eq_ignore_ascii_case("True")).unwrap_or(false);
                let closed = parts.get(1).map(|s| s.eq_ignore_ascii_case("True")).unwrap_or(false);
                let detail = parts.get(2).copied().unwrap_or("OK").to_string();
                ComSaveResult {
                    saved,
                    closed,
                    detail,
                }
            }
            Err(e) => ComSaveResult {
                saved: false,
                closed: false,
                detail: e.to_string(),
            },
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (subject, filenames);
        ComSaveResult {
            saved: false,
            closed: false,
            detail: "Non-Windows".to_string(),
        }
    }
}

/// Activates a specific worksheet inside the running Microsoft Excel workbook (Training Mode "Go to Sheet").
pub fn com_focus_excel_sheet(file_path: &Path, sheet_name: &str) -> ComFocusResult {
    let filename = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();
    let stem = file_path
        .file_stem()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();
    let target = sheet_name.trim().to_string();
    if target.is_empty() {
        return ComFocusResult {
            focused: false,
            sheet_name: target,
            detail: "Empty sheet name".to_string(),
        };
    }

    #[cfg(target_os = "windows")]
    {
        let ps_script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$fname = $env:MOS_COM_FILENAME
$sheetTarget = $env:MOS_COM_SHEET
$focused = $false
$msg = 'NotOpen'

try {
  $app = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
  if ($app) {
    $wbMatch = $null
    foreach ($wb in @($app.Workbooks)) {
      if ($wb.Name -ieq $fname) {
        $wbMatch = $wb
        break
      }
    }
    if (-not $wbMatch) {
      $wbMatch = $app.ActiveWorkbook
    }
    if ($wbMatch) {
      $wbMatch.Activate()
      foreach ($ws in @($wbMatch.Worksheets)) {
        if ($ws.Name -ieq $sheetTarget) {
          $ws.Activate()
          $focused = $true
          $msg = 'Focused'
          break
        }
      }
      if (-not $focused) {
        $msg = 'SheetNotFound'
      }
    }
  }
} catch {
  $msg = $_.Exception.Message
}
Write-Output "$focused|$msg"
"#;

        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .env("MOS_COM_FILENAME", &filename)
            .env("MOS_COM_SHEET", &target)
            .creation_flags(CREATE_NO_WINDOW);

        match cmd.output() {
            Ok(out) => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let parts: Vec<&str> = text.splitn(2, '|').collect();
                let focused = parts
                    .first()
                    .map(|s| s.eq_ignore_ascii_case("True"))
                    .unwrap_or(false);
                let detail = parts.get(1).copied().unwrap_or("OK").to_string();
                if focused {
                    let _ = win32_split::focus_office_window("excel", &stem);
                }
                ComFocusResult {
                    focused,
                    sheet_name: target,
                    detail,
                }
            }
            Err(e) => ComFocusResult {
                focused: false,
                sheet_name: target,
                detail: e.to_string(),
            },
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (filename, stem);
        ComFocusResult {
            focused: false,
            sheet_name: target,
            detail: "Non-Windows".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficeAppHealth {
    pub subject: String,
    pub installed: bool,
    pub com_verified: bool,
    pub running: bool,
    pub version: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfficeHealthReport {
    pub word: OfficeAppHealth,
    pub excel: OfficeAppHealth,
    pub powerpoint: OfficeAppHealth,
}

fn empty_app_health(subject: &str, detail: &str) -> OfficeAppHealth {
    OfficeAppHealth {
        subject: subject.to_string(),
        installed: false,
        com_verified: false,
        running: false,
        version: String::new(),
        detail: detail.to_string(),
    }
}

/// Performs a real live COM + binary probe for Word, Excel, and PowerPoint on Windows.
/// Binds to already-open instances via GetActiveObject without closing user documents,
/// or briefly instantiates and cleanly quits a headless COM instance to verify it works.
pub fn probe_office_health() -> OfficeHealthReport {
    #[cfg(target_os = "windows")]
    {
        let ps_script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

function Test-OfficeApp([string]$subject, [string]$progId) {
  $installed = $false
  $comVerified = $false
  $running = $false
  $version = ''
  $detail = ''

  try {
    $t = [Type]::GetTypeFromProgID($progId)
    if ($t) {
      $clsid = $t.GUID.ToString('B')
      $srv = (Get-ItemProperty -Path "Registry::HKEY_CLASSES_ROOT\CLSID\$clsid\LocalServer32" -ErrorAction SilentlyContinue).'(default)'
      if ($srv) {
        $exe = $srv.Trim()
        if ($exe.StartsWith('"')) {
          $endQ = $exe.IndexOf('"', 1)
          if ($endQ -gt 1) { $exe = $exe.Substring(1, $endQ - 1) }
        } else {
          $idx = $exe.ToLower().IndexOf('.exe')
          if ($idx -gt 0) { $exe = $exe.Substring(0, $idx + 4) }
        }
        if ($exe -and (Test-Path -LiteralPath $exe)) {
          $installed = $true
        }
      }
    }
  } catch {}

  try {
    $app = $null
    try {
      $app = [Runtime.InteropServices.Marshal]::GetActiveObject($progId)
      $running = $true
    } catch {
      $app = New-Object -ComObject $progId
      $running = $false
    }
    if ($app) {
      $version = [string]$app.Version
      $comVerified = $true
      $installed = $true
      if (-not $running) {
        try { $app.Quit() } catch {}
      }
      try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app) } catch {}
    }
  } catch {
    $detail = $_.Exception.Message
  }

  return [PSCustomObject]@{
    subject = $subject
    installed = $installed
    comVerified = $comVerified
    running = $running
    version = $version
    detail = $detail
  }
}

$report = [PSCustomObject]@{
  word = Test-OfficeApp 'word' 'Word.Application'
  excel = Test-OfficeApp 'excel' 'Excel.Application'
  powerpoint = Test-OfficeApp 'powerpoint' 'PowerPoint.Application'
}
$report | ConvertTo-Json -Depth 4 -Compress
"#;

        let mut cmd = Command::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps_script])
            .creation_flags(CREATE_NO_WINDOW);

        match cmd.output() {
            Ok(out) => {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if let Ok(report) = serde_json::from_str::<OfficeHealthReport>(&text) {
                    return report;
                }
                let err_msg = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let fallback_msg = if err_msg.is_empty() {
                    "Không thể phân tích kết quả kiểm tra Office.".to_string()
                } else {
                    err_msg
                };
                OfficeHealthReport {
                    word: empty_app_health("word", &fallback_msg),
                    excel: empty_app_health("excel", &fallback_msg),
                    powerpoint: empty_app_health("powerpoint", &fallback_msg),
                }
            }
            Err(e) => {
                let msg = e.to_string();
                OfficeHealthReport {
                    word: empty_app_health("word", &msg),
                    excel: empty_app_health("excel", &msg),
                    powerpoint: empty_app_health("powerpoint", &msg),
                }
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        OfficeHealthReport {
            word: empty_app_health("word", "Non-Windows"),
            excel: empty_app_health("excel", "Non-Windows"),
            powerpoint: empty_app_health("powerpoint", "Non-Windows"),
        }
    }
}
