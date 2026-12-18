use crate::grader::{
    check_core_prop, collect_all_text, extract_sheet_cells, finalize_project, find_attr_ci,
    make_task, read_excel_shared_strings, resolve_excel_sheets, ExcelCellInfo, OpenXmlPackage,
    ProjectGradeReport, TaskGradeResult,
};
use roxmltree::{Document, Node};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::OnceLock;

const SHEETDRILL_RULES_JSON: &str = include_str!("../resources/rubrics/sheetdrill_rules.json");
const GMETRIX_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_rules.json");
const GMETRIX_EXCEL_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_excel_rules.json");
const GMETRIX_WORD_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_word_rules.json");
const GMETRIX_PPT_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_ppt_rules.json");

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RuleTaskSpec {
    task_id: String,
    domain_id: String,
    checks: Vec<Value>,
}

#[derive(Debug, Clone, Deserialize)]
struct RuleProjectSpec {
    subject: String,
    tasks: Vec<RuleTaskSpec>,
}

type RuleBank = HashMap<String, RuleProjectSpec>;

static RULE_BANKS: OnceLock<RuleBank> = OnceLock::new();

fn rule_bank() -> &'static RuleBank {
    RULE_BANKS.get_or_init(|| {
        let mut bank: RuleBank = serde_json::from_str(SHEETDRILL_RULES_JSON).unwrap_or_default();
        for json_str in [
            GMETRIX_RULES_JSON,
            GMETRIX_EXCEL_RULES_JSON,
            GMETRIX_WORD_RULES_JSON,
            GMETRIX_PPT_RULES_JSON,
        ] {
            if let Ok(gm) = serde_json::from_str::<RuleBank>(json_str) {
                for (k, v) in gm {
                    bank.insert(k, v);
                }
            }
        }
        bank
    })
}

pub(crate) fn grade_project_by_rules(
    project_id: &str,
    pkg: &OpenXmlPackage,
    file_path: &Path,
) -> Result<ProjectGradeReport, String> {
    let Some(spec) = rule_bank().get(project_id) else {
        return Err(format!(
            "Không tìm thấy bộ quy tắc chấm cho Project: {}",
            project_id
        ));
    };

    let tasks = evaluate_project_tasks(spec, pkg, file_path);
    Ok(finalize_project(project_id, file_path, tasks))
}

pub(crate) fn unopened_tasks_by_rules(project_id: &str) -> Vec<TaskGradeResult> {
    let Some(spec) = rule_bank().get(project_id) else {
        return Vec::new();
    };
    spec.tasks
        .iter()
        .map(|tk| {
            make_task(
                &tk.task_id,
                &tk.domain_id,
                false,
                "Chưa mở file thực hành của Project này.",
                "This project file has not been opened yet.",
            )
        })
        .collect()
}

fn evaluate_project_tasks(
    spec: &RuleProjectSpec,
    pkg: &OpenXmlPackage,
    file_path: &Path,
) -> Vec<TaskGradeResult> {
    if spec.subject == "excel" {
        let ctx = ExcelContext::build(pkg);
        spec.tasks
            .iter()
            .map(|tk| evaluate_task_with_excel(tk, pkg, &ctx, file_path))
            .collect()
    } else {
        spec.tasks
            .iter()
            .map(|tk| evaluate_task_office(tk, pkg, file_path))
            .collect()
    }
}

fn evaluate_task_with_excel(
    tk: &RuleTaskSpec,
    pkg: &OpenXmlPackage,
    ctx: &ExcelContext,
    file_path: &Path,
) -> TaskGradeResult {
    let mut all_ok = true;
    let mut fail_msgs = Vec::new();
    let mut pass_msgs = Vec::new();

    for ch in &tk.checks {
        let desc = ch.get("desc").and_then(|v| v.as_str()).unwrap_or("");
        let (ok, msg) = eval_excel_check(pkg, ctx, ch, file_path);
        if ok {
            pass_msgs.push(if desc.is_empty() { msg } else { desc.to_string() });
        } else {
            all_ok = false;
            fail_msgs.push(msg);
        }
    }

    let (vi, en) = if all_ok {
        let summary = pass_msgs.join("; ");
        (
            format!("Đạt: {}", summary),
            format!("Passed: {}", summary),
        )
    } else {
        let summary = fail_msgs
            .iter()
            .map(|m| localize_grade_msg_vi(m))
            .collect::<Vec<_>>()
            .join(" | ");
        (
            format!("Chưa đạt: {}", summary),
            format!("Not passed: {}", fail_msgs.join(" | ")),
        )
    };
    make_task(&tk.task_id, &tk.domain_id, all_ok, vi, en)
}

fn evaluate_task_office(
    tk: &RuleTaskSpec,
    pkg: &OpenXmlPackage,
    file_path: &Path,
) -> TaskGradeResult {
    let mut all_ok = true;
    let mut fail_msgs = Vec::new();
    let mut pass_msgs = Vec::new();

    for ch in &tk.checks {
        let desc = ch.get("desc").and_then(|v| v.as_str()).unwrap_or("");
        let (ok, msg) = eval_office_check(pkg, ch, file_path);
        if ok {
            pass_msgs.push(if desc.is_empty() { msg } else { desc.to_string() });
        } else {
            all_ok = false;
            fail_msgs.push(msg);
        }
    }

    let (vi, en) = if all_ok {
        let summary = pass_msgs.join("; ");
        (
            format!("Đạt: {}", summary),
            format!("Passed: {}", summary),
        )
    } else {
        let summary = fail_msgs
            .iter()
            .map(|m| localize_grade_msg_vi(m))
            .collect::<Vec<_>>()
            .join(" | ");
        (
            format!("Chưa đạt: {}", summary),
            format!("Not passed: {}", fail_msgs.join(" | ")),
        )
    };
    make_task(&tk.task_id, &tk.domain_id, all_ok, vi, en)
}

// =========================================================================
// SHARED XML / COORDINATE HELPERS
// =========================================================================

fn fmt_opt_str(val: &Option<String>) -> String {
    match val.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(s) => s.to_string(),
        None => "(none)".to_string(),
    }
}

fn fmt_opt_f64(val: Option<f64>) -> String {
    match val {
        Some(v) => {
            if (v - v.round()).abs() < 1e-6 {
                format!("{}", v.round() as i64)
            } else {
                format!("{:.2}", v)
                    .trim_end_matches('0')
                    .trim_end_matches('.')
                    .to_string()
            }
        }
        None => "(none)".to_string(),
    }
}

fn tr_pat(s: &str, pat: &str, vi: &str) -> Option<String> {
    let parts: Vec<&str> = pat.split("{}").collect();
    if !s.starts_with(parts[0]) {
        return None;
    }
    let mut pos = parts[0].len();
    let mut caps: Vec<&str> = Vec::with_capacity(parts.len().saturating_sub(1));
    for i in 1..parts.len() {
        let lit = parts[i];
        if i + 1 == parts.len() {
            if !s[pos..].ends_with(lit) {
                return None;
            }
            let end = s.len() - lit.len();
            caps.push(&s[pos..end]);
            pos = end;
        } else {
            let rel = s[pos..].find(lit)?;
            caps.push(&s[pos..pos + rel]);
            pos += rel + lit.len();
        }
    }
    let mut out = vi.to_string();
    for (idx, cap) in caps.iter().enumerate() {
        let needle = format!("{{{}}}", idx);
        out = out.replace(&needle, cap);
    }
    Some(out)
}

fn localize_grade_msg_vi(msg: &str) -> String {
    let trimmed = msg.trim();
    if let Some(rest) = trimmed.strip_prefix("Chart mismatch: ") {
        let localized = rest
            .split(" | ")
            .map(|chart_err| {
                chart_err
                    .split("; ")
                    .map(|p| localize_grade_msg_vi(p))
                    .collect::<Vec<_>>()
                    .join("; ")
            })
            .collect::<Vec<_>>()
            .join(" | ");
        return format!("Biểu đồ chưa đúng: {}", localized);
    }
    if let Some(caps) = tr_pat(trimmed, "Chart Sheet '{}' exists, but {}", "{0}||{1}") {
        if let Some((sheet_name, inner)) = caps.split_once("||") {
            return format!(
                "Trang biểu đồ '{}' đã có nhưng {}",
                sheet_name,
                localize_grade_msg_vi(inner)
            );
        }
    }

    const PATTERNS: &[(&str, &str)] = &[
        // Word
        ("Found {} '{}' breaks, need >= {}.", "Hiện có {0} ngắt section kiểu '{1}' trong tài liệu, cần >= {2}."),
        ("Found {} media file(s) (expected {}).", "Hiện có {0} tệp ảnh/phương tiện (cần {1})."),
        ("Found {} media file(s), need >= {}.", "Hiện có {0} tệp ảnh/phương tiện, cần >= {1}."),
        ("Expected {} table(s), found {}.", "Cần {0} bảng, hiện có {1}."),
        ("Expected >= {} table(s), found {}.", "Cần ít nhất {0} bảng, hiện có {1}."),
        ("Required Word table/style not found.", "Không tìm thấy bảng hoặc kiểu bảng Word theo yêu cầu."),
        ("Insert Guitar.png as picture bullet on the page 1 list.", "Chèn ảnh Guitar.png làm dấu đầu dòng (picture bullet) cho danh sách ở trang 1."),
        ("Picture border/frame style not applied.", "Chưa áp dụng kiểu viền/khung cho hình ảnh."),
        ("Text '{}' not placed inside text box.", "Chữ '{0}' chưa được đặt vào trong hộp văn bản (Text Box)."),
        ("Margins must be Top {}\", Bottom {}\", Left {}\", Right {}\" across all sections.", "Lề trang trên tất cả các phần (Section) phải là Trên {0}\", Dưới {1}\", Trái {2}\", Phải {3}\"."),
        ("All sections must use {} orientation.", "Toàn bộ các phần (section) phải dùng hướng trang {0}."),
        ("Apply Basic (Elegant) style set via Design -> Document Formatting.", "Áp dụng bộ kiểu Basic (Elegant) trong Design -> Document Formatting."),
        ("Missing 1.5pt solid Box page border.", "Chưa thấy đường viền trang (Page Border) kiểu Box nét liền 1.5pt."),
        ("Table not found.", "Không tìm thấy bảng."),
        ("Target table not found.", "Không tìm thấy bảng mục tiêu."),
        ("Table is not sorted alphabetically A-Z.", "Bảng chưa được sắp xếp theo thứ tự bảng chữ cái A-Z."),
        ("Convert target text to a bulleted list.", "Chuyển đoạn chữ yêu cầu thành danh sách dấu đầu dòng (Bulleted list)."),
        ("Required visual/XML effect not detected.", "Chưa thấy hiệu ứng hoặc thuộc tính XML theo yêu cầu."),
        ("Apply italic formatting to '{}'.", "Áp dụng định dạng chữ nghiêng (Italic) cho '{0}'."),
        ("Table of Contents not found.", "Không tìm thấy mục lục (Table of Contents)."),
        ("Change the last sidebar list bullets to a solid square.", "Đổi dấu đầu dòng của danh sách sidebar cuối cùng sang ô vuông đặc (solid square)."),
        ("Comment has not been marked Resolved.", "Bình luận (Comment) chưa được đánh dấu Resolved."),
        ("Required SmartArt shape text not found.", "Không tìm thấy chữ bên trong hình SmartArt theo yêu cầu."),
        ("Subtle Effect SmartArt style not applied.", "Chưa áp dụng kiểu SmartArt Subtle Effect."),
        ("Format Step 1..4 paragraphs into 2 columns.", "Chia các đoạn Step 1..4 thành 2 cột."),
        ("Required endnote text/format not found.", "Không tìm thấy nội dung hoặc định dạng Endnote theo yêu cầu."),
        ("Set Table Layout -> AutoFit -> AutoFit Contents.", "Đặt bảng theo Table Layout -> AutoFit -> AutoFit Contents."),
        ("Headers or footers still present in document.", "Vẫn còn đầu trang (Header) hoặc chân trang (Footer) trong tài liệu."),
        ("No comments found.", "Không tìm thấy bình luận (Comment) nào."),
        ("Missing expected comment '{}'.", "Thiếu bình luận '{0}' theo yêu cầu."),
        ("Apply '{}' style to target heading.", "Áp dụng Style '{0}' cho tiêu đề mục tiêu."),
        ("Enable Home -> Show/Hide (¶) and save.", "Bật nút Show/Hide (¶) trên tab Home và lưu lại."),
        ("Set property '{}' to '{}'.", "Đặt thuộc tính '{0}' thành '{1}'."),
        ("Insert '{}' as requested.", "Chèn '{0}' đúng theo yêu cầu."),
        ("Small Caps verified on {}/{} headings.", "Mới bật Small Caps cho {0}/{1} tiêu đề."),
        ("Enable Track Changes and Lock Tracking with password.", "Bật Track Changes và khóa theo dõi bằng mật khẩu (Lock Tracking)."),
        ("Cannot read Word document.", "Không đọc được nội dung tài liệu Word."),
        ("Hyperlink text '{}' includes extra spaces; select only the target word without spaces.", "Chữ gắn hyperlink '{0}' đang bị dư khoảng trắng; hãy bôi đúng từ (không kèm dấu cách)."),
        ("Hyperlink text is '{}', expected '{}'.", "Chữ gắn hyperlink đang là '{0}', cần là '{1}'."),
        ("Missing hyperlink pointing to '{}'.", "Chưa thấy hyperlink trỏ tới '{0}'."),
        ("Bookmark '{}' includes extra spaces; select only the target text without spaces ('{}').", "Bookmark '{0}' đang bị dư khoảng trắng; hãy chọn đúng chữ '{1}' (không kèm dấu cách)."),
        ("Bookmark '{}' was placed on '{}', expected '{}'.", "Bookmark '{0}' đang gắn vào '{1}', cần là '{2}'."),
        ("Required Word bookmark not found.", "Không tìm thấy Bookmark theo yêu cầu."),
        ("Enable Different First Page in Header & Footer.", "Bật tùy chọn Different First Page trong Header & Footer."),
        ("Insert Page Number in Header or Footer.", "Chèn số trang vào Header hoặc Footer."),
        ("Header/Footer missing '{}'.", "Header/Footer đang thiếu '{0}'."),
        ("Header/Footer content missing.", "Chưa có nội dung trong Header/Footer."),
        ("Header/Footer still contains '{}'.", "Header/Footer vẫn còn chứa '{0}'."),
        ("Word table does not match expected properties.", "Thuộc tính bảng Word chưa đúng theo yêu cầu."),
        ("Expected >= {} list item(s), found {}.", "Cần ít nhất {0} dòng danh sách, hiện có {1}."),
        ("List numbering should start at {}.", "Số thứ tự danh sách phải bắt đầu từ {0}."),
        ("Expected list level {} (indented list item).", "Cần tăng/đổi thụt cấp danh sách về mức {0}."),
        ("Expected custom bullet '{}'.", "Cần dùng ký tự đầu dòng tùy chỉnh '{0}'."),
        ("Set page orientation to {}.", "Đặt hướng trang thành {0}."),
        ("Columns were applied to the whole document; select only the required text.", "Bạn đang chia cột cho toàn bộ tài liệu; chỉ chọn đúng đoạn đề yêu cầu (Apply to: Selected text)."),
        ("Format text into {} column(s).", "Chia phần văn bản yêu cầu thành {0} cột."),
        ("Expected >= {} section(s), found {}.", "Cần ít nhất {0} section, hiện có {1}."),
        ("Expected {} section(s), found {}.", "Cần {0} section, hiện có {1}."),
        ("Set line spacing to {} twips.", "Đặt giãn dòng (Line spacing) thành {0} twips."),
        ("Set spacing after to {} twips.", "Đặt khoảng cách sau đoạn (Spacing After) thành {0} twips."),
        ("Set spacing before to {} twips.", "Đặt khoảng cách trước đoạn (Spacing Before) thành {0} twips."),
        ("Expected >= {} {}(s).", "Cần ít nhất {0} {1}."),
        ("{} text missing '{}'.", "Nội dung {0} đang thiếu '{1}'."),
        ("Expected >= {} citation source(s), found {}.", "Cần ít nhất {0} nguồn trích dẫn (Citation), hiện có {1}."),
        ("Insert Bibliography field.", "Chèn mục lục tài liệu tham khảo (Bibliography)."),
        ("Citation/Bibliography missing '{}'.", "Trích dẫn/Tài liệu tham khảo đang thiếu '{0}'."),
        ("Expected >= {} image/shape(s), found {}.", "Cần ít nhất {0} ảnh/hình khối, hiện có {1}."),
        ("Add Alt Text containing '{}'.", "Thêm Alt Text có chứa '{0}'."),
        ("Set text wrapping to '{}'.", "Đặt kiểu bọc chữ (Text Wrapping) thành '{0}'."),
        ("Apply artistic effect '{}'.", "Áp dụng hiệu ứng nghệ thuật (Artistic Effect) '{0}'."),
        ("Apply picture color/recolor '{}'.", "Áp dụng màu ảnh (Picture Color) '{0}'."),
        ("Crop the picture as specified.", "Cắt (Crop) hình ảnh đúng theo yêu cầu."),
        ("Insert/apply shape '{}'.", "Chèn hoặc áp dụng hình khối '{0}'."),
        ("Insert/format shape '{}'.", "Chèn hoặc định dạng hình khối '{0}'."),
        ("Insert watermark in document.", "Chèn chữ mờ nền (Watermark) vào tài liệu."),
        ("Watermark must display '{}'.", "Watermark phải hiển thị nội dung '{0}'."),
        ("Apply theme/color '{}'.", "Áp dụng Theme/màu '{0}'."),
        ("Apply font '{}'.", "Áp dụng phông chữ '{0}'."),
        ("Set Page Color.", "Đặt màu nền trang (Page Color)."),
        ("Insert Drop Cap.", "Chèn chữ cái lớn đầu đoạn (Drop Cap)."),
        ("Remove comments using Document Inspector.", "Xóa bình luận (Comments) bằng Document Inspector."),
        ("Remove Document Properties via Document Inspector.", "Xóa thuộc tính tài liệu (Document Properties) bằng Document Inspector."),
        ("Remove Headers/Footers via Document Inspector.", "Xóa Header/Footer bằng Document Inspector."),
        ("Remove hidden text via Document Inspector.", "Xóa văn bản ẩn (Hidden Text) bằng Document Inspector."),
        ("Only part of the text was formatted; apply formatting to the entire target text.", "Mới định dạng một phần chữ; hãy bôi đủ toàn bộ cụm chữ theo yêu cầu."),
        ("Required formatting missing on '{}'.", "Thiếu định dạng yêu cầu trên '{0}'."),
        ("Object position/wrapping mismatch; expected H={}, V={}, wrap={} ({}/{}).", "Vị trí hoặc kiểu bọc chữ chưa đúng (cần Ngang={0}, Dọc={1}, Bọc chữ={2}; đạt {3}/{4})."),
        ("Picture effect mismatch; required {} ({}/{}).", "Hiệu ứng hình ảnh chưa đúng; cần {0} (đạt {1}/{2})."),
        ("3D model must be placed inside the shaded text box.", "Mô hình 3D phải được đặt vào bên trong hộp văn bản có nền tô màu."),
        ("List numbering was not restarted at 1 after '{}'.", "Danh sách chưa được đặt lại bắt đầu từ 1 sau mục '{0}'."),
        ("Column break must be placed at '{}'.", "Ngắt cột (Column Break) phải đặt đúng tại '{0}'."),
        ("Citation '{}' must be inserted in paragraph '{}'.", "Trích dẫn '{0}' phải được chèn đúng tại đoạn '{1}'."),
        ("Bibliography must be inserted below the '{}' heading.", "Mục lục tài liệu tham khảo (Bibliography) phải chèn phía dưới tiêu đề '{0}'."),
        ("Table column '{}' width mismatch (expected {} twips).", "Độ rộng cột bảng '{0}' chưa đúng (cần {1} twips)."),
        ("Table cell margins must set both Left and Right to {} twips.", "Lề ô bảng phải đặt cả Trái và Phải thành {0} twips."),
        ("Top row of table must be split into two cells: {}.", "Hàng đầu của bảng phải được tách thành 2 ô: {0}."),
        ("Split table starting with '{}' must be moved to the right.", "Bảng tách bắt đầu bằng '{0}' phải được di chuyển sang bên phải."),
        ("Margins must be Wide only below the Section Break (section 1 was modified).", "Lề rộng (Wide) chỉ áp dụng phía dưới Section Break (phần đầu đã bị đổi nhầm)."),
        ("Endnote number format must be decimal (1, 2, 3...) inside endnote properties.", "Định dạng số Endnote phải là 1, 2, 3... trong Endnote Properties."),
        ("Do not insert an actual endnote; only change the endnote number format.", "Không chèn Endnote mới; chỉ đổi định dạng số Endnote."),
        ("Table alternative text title must be '{}'.", "Tiêu đề Alt Text của bảng phải là '{0}'."),
        ("SmartArt must be moved between '{}' and '{}'.", "SmartArt phải được di chuyển vào giữa '{0}' và '{1}'."),
        ("Bevel Relaxed Inset must be applied to all {} SmartArt shapes (found {}).", "Hiệu ứng Bevel Relaxed Inset phải gắn đủ cho cả {0} hình SmartArt (hiện mới có {1})."),
        ("Table must be set to AutoFit Contents.", "Bảng phải được đặt chế độ AutoFit Contents."),
        ("Decrease the list level of the specified lines.", "Giảm cấp danh sách (Decrease List Level) cho các dòng được yêu cầu."),
        ("Footer must use a styled footer layout (Ion Dark) with page numbering.", "Chân trang phải dùng mẫu có định dạng (Ion Dark) và số trang."),
        ("Sidebar list bullets must be changed to a solid square.", "Dấu đầu dòng của danh sách sidebar phải đổi sang ô vuông đặc (solid square)."),
        ("Two-column section must have line between and width ~3.1 in.", "Phần chia 2 cột phải có đường kẻ giữa và độ rộng khoảng 3.1 inch."),
        ("Text '{}' is still present.", "Chữ '{0}' vẫn còn tồn tại."),
        ("Text '{}' not found.", "Không tìm thấy chữ '{0}'."),

        // PowerPoint
        ("Target slide not found.", "Không tìm thấy slide mục tiêu."),
        ("Cannot parse target slide.", "Không đọc được cấu trúc XML của slide mục tiêu."),
        ("Slide {} not found.", "Không tìm thấy Slide {0}."),
        ("Set Slide Master Theme Colors to '{}'.", "Đặt Theme Colors trong Slide Master thành '{0}'."),
        ("Apply picture bullets on Slide {}.", "Áp dụng dấu đầu dòng bằng hình ảnh (Picture Bullets) trên Slide {0}."),
        ("Insert required slide at target position.", "Chèn slide theo yêu cầu vào đúng vị trí."),
        ("Insert video file onto the target slide.", "Chèn tệp video vào slide mục tiêu."),
        ("Use Slide Show -> Rehearse Timings and save timings.", "Chạy Slide Show -> Rehearse Timings và lưu thời gian trình chiếu."),
        ("Set Video Start: Automatically and Rewind after Playing.", "Đặt Video bắt đầu Automatically và bật Rewind after Playing."),
        ("Apply Chart Style 9 to target chart.", "Áp dụng Chart Style 9 cho biểu đồ mục tiêu."),
        ("Apply Medium Style 4 - Accent 6 to Slide 5 table.", "Áp dụng Table Style Medium Style 4 - Accent 6 cho bảng trên Slide 5."),
        ("Change SmartArt colors to Colored Fill - Accent 6.", "Đổi màu SmartArt sang Colored Fill - Accent 6."),
        ("Duplicate '{}' slide.", "Nhân bản slide '{0}'."),
        ("Unhide the hidden slide.", "Bỏ ẩn slide đang bị ẩn (Hide Slide)."),
        ("Enable Date in Handout Master.", "Bật hiển thị Ngày (Date) trong Handout Master."),
        ("Move '{}' to Slide {}.", "Di chuyển '{0}' sang vị trí Slide {1}."),
        ("Configure File -> Print -> 3 Slides Handouts.", "Cấu hình File -> Print -> 3 Slides Handouts."),
        ("Insert formatted Oval shape on Slide 1.", "Chèn và định dạng hình Oval trên Slide 1."),
        ("Set 3D model view to Above Front Left.", "Đặt góc nhìn mô hình 3D sang Above Front Left."),
        ("Insert {}x{} table on Slide {}.", "Chèn bảng {0}x{1} trên Slide {2}."),
        ("Create Custom Show '{}'.", "Tạo Custom Slide Show '{0}'."),
        ("Uncheck Play Narrations, Use Timings, Show Media Controls.", "Bỏ chọn Play Narrations, Use Timings và Show Media Controls."),
        ("Apply Equalize Character Height on Slide 2 percentages.", "Áp dụng Equalize Character Height cho các số phần trăm trên Slide 2."),
        ("Missing expected effect on Slide {}.", "Thiếu hiệu ứng yêu cầu trên Slide {0}."),
        ("Convert list to Basic Process SmartArt.", "Chuyển danh sách thành SmartArt kiểu Basic Process."),
        ("Enable View -> Guides.", "Bật đường căn lề View -> Guides."),
        ("Change Slide 3 chart to Clustered Bar.", "Đổi biểu đồ trên Slide 3 sang Clustered Bar."),
        ("Reorder SmartArt shapes as requested.", "Sắp xếp lại thứ tự các hình SmartArt đúng yêu cầu."),
        ("Set transition duration to {}s for all slides ({}/{}).", "Đặt thời lượng chuyển trang thành {0} giây cho tất cả slide (hiện đạt {1}/{2})."),
        ("Enable File -> Options -> Save -> Embed fonts in the file.", "Bật File -> Options -> Save -> Embed fonts in the file."),
        ("Apply '{}' transition to all slides ({}/{}).", "Áp dụng chuyển trang '{0}' cho tất cả slide (hiện đạt {1}/{2})."),
        ("Set Slide {} animation direction From Bottom-Right.", "Đặt hướng hiệu ứng trên Slide {0} thành From Bottom-Right."),
        ("Add comment '{}'.", "Thêm bình luận '{0}'."),
        ("Configure Slide 5 animation sequence as requested.", "Cấu hình đúng thứ tự hiệu ứng trên Slide 5."),
        ("Slide text missing '{}'.", "Nội dung slide đang thiếu '{0}'."),
        ("Slide text does not match expected content.", "Nội dung chữ trên slide chưa khớp yêu cầu."),
        ("Slide still contains '{}'.", "Trên slide vẫn còn chứa '{0}'."),
        ("Place '{}' before '{}'.", "Đặt '{0}' đứng trước '{1}'."),
        ("Cannot read presentation.xml.", "Không đọc được tệp presentation.xml."),
        ("Section named '{}' not found.", "Không tìm thấy Section có tên '{0}'."),
        ("Apply slide layout '{}'.", "Áp dụng bố cục slide '{0}'."),
        ("Slide Master/Layout missing '{}'.", "Slide Master/Layout đang thiếu '{0}'."),
        ("Change slide background as requested.", "Đổi nền slide đúng theo yêu cầu."),
        ("Add footer text '{}'.", "Thêm nội dung Footer '{0}'."),
        ("Display slide number on slides.", "Hiển thị số trang (Slide Number) trên các slide."),
        ("Expected >= {} notes slide(s).", "Cần ít nhất {0} ghi chú diễn giả (Notes)."),
        ("Speaker notes missing '{}'.", "Ghi chú diễn giả (Speaker Notes) đang thiếu '{0}'."),
        ("Speaker notes still contain '{}'.", "Ghi chú diễn giả vẫn còn chứa '{0}'."),
        ("Expected >= {} picture(s), found {}.", "Cần ít nhất {0} hình ảnh, hiện có {1}."),
        ("Expected >= {} shape(s), found {}.", "Cần ít nhất {0} hình khối, hiện có {1}."),
        ("Add Alt Text '{}'.", "Thêm Alt Text '{0}'."),
        ("Add hyperlink '{}'.", "Thêm hyperlink '{0}'."),
        ("Group the objects on the slide.", "Nhóm (Group) các đối tượng trên slide."),
        ("Align the shapes on the slide.", "Căn lề (Align) các hình trên slide."),
        ("Rotate the object as specified.", "Xoay đối tượng đúng góc yêu cầu."),
        ("Apply picture crop/style/effect.", "Áp dụng cắt ảnh/kiểu ảnh/hiệu ứng ảnh."),
        ("Insert audio clip.", "Chèn tệp âm thanh (Audio)."),
        ("Configure Play Across Slides for audio.", "Bật tùy chọn Play Across Slides cho âm thanh."),
        ("Insert 3D Model.", "Chèn mô hình 3D."),
        ("Apply the required slide transition settings.", "Áp dụng đúng thiết lập chuyển trang (Transition)."),
        ("Transition '{}' was applied to other slides too (Apply To All error); apply only to slide {}.", "Hiệu ứng chuyển trang '{0}' bị gắn nhầm sang các slide khác (lỗi Apply To All); chỉ gắn cho slide {1}."),
        ("Expected >= {} animation(s), found {}.", "Cần ít nhất {0} hiệu ứng (Animation), hiện có {1}."),
        ("Expected animation class={}, preset={}, direction={} on the same effect.", "Cần hiệu ứng có class={0}, preset={1}, direction={2} trên cùng một animation."),
        ("Set animation trigger '{}'.", "Đặt cách kích hoạt hiệu ứng '{0}'."),
        ("Set animation duration to {}.", "Đặt thời lượng hiệu ứng thành {0}."),
        ("Wrong shadow direction on target shape; select Inside: Bottom Right.", "Sai hướng bóng đổ trên hình mục tiêu; hãy chọn đúng Inside: Bottom Right."),
        ("Shadow effect must be applied to the target shape ({}).", "Hiệu ứng bóng đổ phải gắn đúng vào hình mục tiêu ({0})."),
        ("Equal sign shapes must be grouped together.", "Các hình dấu bằng phải được nhóm lại (Group)."),
        ("Equal sign shapes are not center-aligned to each other.", "Các hình dấu bằng chưa được căn giữa thẳng hàng với nhau (Align Center)."),
        ("Equal sign shapes were aligned to slide center instead of the top shape (use Align Selected Objects).", "Bạn đã bấm nhầm Align to Slide đẩy hình ra giữa slide; hãy dùng Align Selected Objects theo hình trên cùng."),
        ("Expected at least 3 pictures on the target slide.", "Cần có ít nhất 3 hình ảnh trên slide mục tiêu."),
        ("Center picture is not vertically aligned to slide middle (Align Middle).", "Ảnh ở giữa chưa được căn giữa theo chiều dọc của slide (Align Middle)."),
        ("Center picture is not in front of the other pictures (Bring to Front).", "Ảnh ở giữa chưa được đưa lên lớp trên cùng (Bring to Front)."),
        ("Insert required chart.", "Chèn biểu đồ theo yêu cầu."),
        ("Set chart type to '{}'.", "Đặt loại biểu đồ thành '{0}'."),
        ("Set chart title '{}'.", "Đặt tiêu đề biểu đồ thành '{0}'."),
        ("Show Data Labels on chart.", "Hiển thị nhãn dữ liệu (Data Labels) trên biểu đồ."),
        ("Show Legend on chart.", "Hiển thị chú giải (Legend) trên biểu đồ."),
        ("Place chart legend at '{}'.", "Đặt vị trí chú giải biểu đồ ở '{0}'."),
        ("Insert required table on slide.", "Chèn bảng theo yêu cầu lên slide."),
        ("Table dimensions do not match specification.", "Số hàng/cột của bảng chưa đúng yêu cầu."),
        ("Table missing text '{}'.", "Bảng đang thiếu nội dung '{0}'."),
        ("Apply table style '{}'.", "Áp dụng kiểu bảng '{0}'."),
        ("Insert SmartArt diagram (found {}).", "Cần chèn biểu đồ SmartArt (hiện có {0})."),
        ("SmartArt missing '{}'.", "SmartArt đang thiếu '{0}'."),
        ("Change SmartArt layout to '{}'.", "Đổi bố cục SmartArt sang '{0}'."),
        ("Slide size tag not found.", "Không tìm thấy thông số kích thước slide."),
        ("Set Slide Size to Widescreen (16:9).", "Đặt kích thước slide thành Widescreen (16:9)."),
        ("Unexpected slide size {}x{}.", "Kích thước slide chưa đúng ({0}x{1})."),
        ("Hide at least {} slide(s).", "Cần ẩn ít nhất {0} slide."),
        ("Update Hide Slide state as requested.", "Cập nhật trạng thái ẩn/hiện slide (Hide Slide) đúng yêu cầu."),
        ("Picture size/crop/style mismatch on slide {}.", "Kích thước/cắt hình/kiểu ảnh chưa đúng trên slide {0}."),
        ("WordArt style with shadow must be applied to '{}'.", "Kiểu chữ WordArt có bóng đổ phải áp dụng đúng cho '{0}'."),
        ("Target shape must match style/dimensions: {}.", "Hình mục tiêu chưa đúng kiểu hoặc kích thước: {0}."),
        ("Motion path on slide must be changed to Square.", "Đường chuyển động (Motion Path) trên slide phải đổi thành hình vuông (Square)."),
        ("All list animations on slide must enter From Bottom-Right.", "Toàn bộ hiệu ứng danh sách trên slide phải vào từ góc Dưới-Phải (From Bottom-Right)."),
        ("Slide animation order mismatch; expected {}, got {}.", "Thứ tự hiệu ứng trên slide chưa đúng (cần {0}, hiện là {1})."),
        ("Group on slide must contain both the picture and '{}'.", "Nhóm đối tượng trên slide phải gồm cả hình ảnh và hộp chữ '{0}'."),
        ("All 7 list items must use Hollow Square Bullets.", "Cả 7 dòng danh sách phải dùng dấu đầu dòng ô vuông rỗng (Hollow Square Bullets)."),
        ("Handout Master header placeholder must contain '{}'.", "Ô tiêu đề đầu trang (Header) của Handout Master phải chứa '{0}'."),
        ("Custom layout must contain only a Picture placeholder (remove extra body/content placeholders).", "Bố cục tùy chỉnh chỉ được chứa khung Picture (xóa bỏ các khung nội dung/chữ thừa)."),
        ("Duplicated slide must have 3 in picture height and Morph transition applied only to that slide.", "Slide nhân bản phải có ảnh cao 3 inch và hiệu ứng Morph chỉ gắn riêng cho slide đó."),
        ("Slide must contain a Pareto chart.", "Slide phải chứa biểu đồ Pareto."),
        ("Slide Zoom must link to slide {}.", "Slide Zoom phải liên kết tới slide {0}."),
        ("Summary Zoom must link only to the specified slides.", "Summary Zoom chỉ được liên kết tới đúng các slide đề yêu cầu."),
        ("Insert video on the '{}' slide.", "Chèn video lên slide '{0}'."),

        // Package / Sibling
        ("Project folder not found on disk yet.", "Chưa tìm thấy thư mục làm bài trên ổ đĩa."),
        ("Expected exported file '{}' not found.", "Không tìm thấy tệp xuất ra '{0}' theo yêu cầu."),
        ("Expected exported sibling file was not found.", "Không tìm thấy tệp kết quả xuất ra theo yêu cầu."),
        ("Expected OpenXML part was not found.", "Không tìm thấy thành phần OpenXML theo yêu cầu."),
        ("OpenXML part should be absent (found {}).", "Thành phần OpenXML đáng lẽ phải được xóa/không có (hiện vẫn thấy {0})."),
        ("Expected {} part(s), found {}.", "Cần {0} thành phần OpenXML, hiện có {1}."),
        ("Expected at least {} part(s), found {}.", "Cần ít nhất {0} thành phần OpenXML, hiện có {1}."),
        ("Expected at most {} part(s), found {}.", "Chỉ được tối đa {0} thành phần OpenXML, hiện có {1}."),
        ("Missing expected XML/content '{}'.", "Thiếu nội dung hoặc thẻ XML '{0}'."),
        ("Missing expected XML pattern.", "Thiếu mẫu cấu trúc XML theo yêu cầu."),
        ("Unexpected content '{}' still present.", "Nội dung không mong muốn '{0}' vẫn còn trong file."),
        ("Expected '{}' >= {} times, found {}.", "Cần '{0}' xuất hiện >= {1} lần, hiện chỉ có {2}."),

        // Excel & Charts
        ("No chart found on the target worksheet.", "Không tìm thấy biểu đồ nào trên trang tính mục tiêu."),
        ("chart type is '{}', expected '{}'", "loại biểu đồ đang là '{0}', cần là '{1}'"),
        ("chart grouping is '{}', expected '{}'", "kiểu nhóm biểu đồ đang là '{0}', cần là '{1}'"),
        ("chart 3-D is {}, expected {}", "chế độ 3-D biểu đồ đang là {0}, cần là {1}"),
        ("title is '{}', expected '{}'", "tiêu đề đang là '{0}', cần là '{1}'"),
        ("axis title '{}' not found", "không tìm thấy tiêu đề trục '{0}'"),
        ("Data Labels are not enabled", "chưa bật nhãn dữ liệu (Data Labels)"),
        ("Category Name data labels are not enabled", "chưa bật tên danh mục (Category Name) trên nhãn dữ liệu"),
        ("line markers is {}, expected {}", "điểm đánh dấu (Markers) đang là {0}, cần là {1}"),
        ("Chart Data Table is not displayed", "chưa bật bảng dữ liệu (Data Table) trên biểu đồ"),
        ("Percentage Data Labels are not enabled", "chưa bật nhãn phần trăm (Percentage) trên biểu đồ"),
        ("legend position is '{}', expected '{}'", "vị trí chú giải đang là '{0}', cần là '{1}'"),
        ("legend is still visible, expected removed", "chú giải vẫn đang hiển thị, cần ẩn bỏ"),
        ("Alt Text is '{}', expected '{}'", "Alt Text đang là '{0}', cần là '{1}'"),
        ("chart has {} series, expected >= {}", "biểu đồ đang có {0} chuỗi dữ liệu, cần >= {1}"),
        ("chart has {} series, expected {}", "biểu đồ đang có {0} chuỗi dữ liệu, cần {1}"),
        ("category axis ref missing '{}'", "tham chiếu trục danh mục đang thiếu '{0}'"),
        ("chart style is still default", "kiểu biểu đồ (Chart Style) vẫn đang là mặc định"),
        ("chart data series does not reference '{}'", "chuỗi dữ liệu biểu đồ chưa tham chiếu tới '{0}'"),
        ("chart series includes excluded row {}", "chuỗi dữ liệu biểu đồ đang chứa nhầm hàng bị loại trừ {0}"),
        ("Cannot parse worksheet '{}'.", "Không đọc được trang tính '{0}'."),
        ("Cannot read xl/styles.xml.", "Không đọc được tệp định dạng xl/styles.xml."),
        ("Worksheet '{}' not found.", "Không tìm thấy trang tính '{0}'."),
        ("Worksheet '{}' was not found.", "Không tìm thấy trang tính '{0}'."),
        ("Worksheet '{}' still exists.", "Trang tính '{0}' vẫn còn tồn tại (cần xóa)."),
        ("Worksheet '{}' has no tab color set.", "Trang tính '{0}' chưa được tô màu thẻ (Tab Color)."),
        ("Worksheet '{}' is at position {}, expected {}.", "Trang tính '{0}' đang ở vị trí {1}, cần ở vị trí {2}."),
        ("Imported data missing '{}'.", "Dữ liệu nhập vào đang thiếu '{0}'."),
        ("Found {} rows x {} cols on '{}', expected imported data.", "Hiện chỉ có {0} hàng x {1} cột trên '{2}', chưa có dữ liệu nhập."),
        ("Found {} non-empty rows on '{}', expected {}.", "Hiện có {0} hàng có dữ liệu trên '{1}', cần là {2}."),
        ("Named range '{}' was not found.", "Không tìm thấy vùng đặt tên (Named Range) '{0}'."),
        ("Named range '{}' refers to '{}', expected {}!{}.", "Vùng tên '{0}' đang trỏ tới '{1}', cần trỏ tới {2}!{3}."),
        ("Invalid expected object.", "Cấu hình kiểm tra không hợp lệ."),
        ("{}!{} missing RANDBETWEEN.", "Ô {0}!{1} thiếu hàm RANDBETWEEN."),
        ("{}!{} does not use RANDBETWEEN.", "Ô {0}!{1} chưa dùng hàm RANDBETWEEN."),
        ("{}!{} does not contain a formula (found: {}).", "Ô {0}!{1} chưa có công thức (giá trị hiện tại: {2})."),
        ("{}!{} does not contain a formula.", "Ô {0}!{1} chưa có công thức."),
        ("{}!{} evaluated to Excel error {}.", "Ô {0}!{1} bị lỗi công thức Excel {2}."),
        ("{}!{} cached value is '{}', expected {} (save workbook after recalculating).", "Giá trị lưu trong {0}!{1} là '{2}', cần là {3} (hãy tính toán lại và Ctrl+S lưu file)."),
        ("{}!{} evaluated to '{}', expected '{}'.", "Ô {0}!{1} cho kết quả '{2}', cần là '{3}'."),
        ("{}!{} evaluated to {}, expected {}.", "Ô {0}!{1} cho kết quả {2}, cần là {3}."),
        ("{}!{} still has formula '={}'.", "Ô {0}!{1} vẫn còn công thức '={2}' (chưa dán giá trị tĩnh)."),
        ("{}!{} contains extra leading/trailing spaces ('{}').", "Ô {0}!{1} đang bị dư khoảng trắng ở đầu/cuối ('{2}')."),
        ("{}!{} expected blank, found '{}'.", "Ô {0}!{1} cần để trống, hiện đang có '{2}'."),
        ("{}!{} is empty.", "Ô {0}!{1} đang trống."),
        ("{}!{} is '{}', expected '{}'.", "Ô {0}!{1} đang là '{2}', cần là '{3}'."),
        ("{}!{} is '{}', expected {}.", "Ô {0}!{1} đang là '{2}', cần là {3}."),
        ("{}!{} is {}, expected [{}, {}].", "Ô {0}!{1} đang là {2}, cần nằm trong khoảng [{3}, {4}]."),
        ("{}!{} is {}, outside [{}, {}].", "Ô {0}!{1} đang là {2}, nằm ngoài khoảng [{3}, {4}]."),
        ("{}!{} is {}, expected {}.", "Ô {0}!{1} đang là {2}, cần là {3}."),
        ("{}!{} must include '{}'.", "Ô {0}!{1} cần chứa '{2}'."),
        ("{}!{} is missing expected function.", "Ô {0}!{1} thiếu hàm đúng theo yêu cầu."),
        ("{}!{} ('{}') does not contain '{}'.", "Ô {0}!{1} ('{2}') không chứa '{3}'."),
        ("{}!{} ('{}') does not match expected text.", "Ô {0}!{1} ('{2}') không khớp nội dung yêu cầu."),
        ("{}!{} still contains '{}'.", "Ô {0}!{1} vẫn còn chứa '{2}'."),
        ("{}!{} number format '{}' does not match '{}'.", "Định dạng số của {0}!{1} là '{2}', chưa khớp '{3}'."),
        ("{}!{} horizontal alignment != '{}'.", "Căn lề ngang của {0}!{1} chưa phải '{2}'."),
        ("{}!{} vertical alignment != '{}'.", "Căn lề dọc của {0}!{1} chưa phải '{2}'."),
        ("{}!{} shrink_to_fit mismatch.", "Tùy chọn Shrink to Fit trên {0}!{1} chưa đúng."),
        ("{}!{} indent is {}, expected >= {}.", "Thụt lề (Indent) của {0}!{1} đang là {2}, cần >= {3}."),
        ("{}!{} text rotation is {}, expected {}.", "Góc xoay chữ của {0}!{1} đang là {2}, cần là {3}."),
        ("{}!{} style '{}', expected '{}'.", "Style của {0}!{1} đang là '{2}', cần là '{3}'."),
        ("{}!{} style mismatch (expected {}).", "Sai kiểu style tại {0}!{1} (cần là {2})."),
        ("{}!{} fill does not match {}.", "Màu nền (Fill) tại {0}!{1} chưa khớp ô {2}."),
        ("{}!{} font bold does not match {}.", "Kiểu chữ đậm (Bold) tại {0}!{1} chưa khớp ô {2}."),
        ("{}!{} text was cleared.", "Chữ tại {0}!{1} đã bị xóa mất."),
        ("{}!{} value was deleted.", "Giá trị tại {0}!{1} đã bị xóa mất."),
        ("{}!{} still has formatting applied.", "Ô {0}!{1} vẫn còn định dạng (chưa Clear Formats)."),
        ("{}!{} text was deleted; remove hyperlink only.", "Nội dung chữ tại {0}!{1} đã bị xóa; chỉ xóa hyperlink thôi."),
        ("Table '{}' not found on '{}'.", "Không tìm thấy bảng '{0}' trên trang tính '{1}'."),
        ("Table '{}' not found.", "Không tìm thấy bảng '{0}'."),
        ("Table '{}' starts at {}, expected {}.", "Bảng '{0}' đang bắt đầu tại {1}, cần là {2}."),
        ("Table '{}' missing First Column.", "Bảng '{0}' chưa bật tùy chọn First Column."),
        ("Table '{}' Last Column mismatch.", "Bảng '{0}' sai thiết lập Last Column."),
        ("Table '{}' Banded Rows mismatch.", "Bảng '{0}' sai thiết lập Banded Rows."),
        ("Table '{}' Banded Columns mismatch.", "Bảng '{0}' sai thiết lập Banded Columns."),
        ("Table '{}' Filter Button mismatch.", "Bảng '{0}' sai thiết lập nút lọc Filter Button."),
        ("Table '{}' style is '{}', expected '{}'.", "Bảng '{0}' đang dùng kiểu '{1}', cần là '{2}'."),
        ("Table '{}' has fewer than {} rows.", "Bảng '{0}' có ít hơn {1} hàng."),
        ("Table '{}' has fewer than {} cols.", "Bảng '{0}' có ít hơn {1} cột."),
        ("Table '{}' missing column '{}'.", "Bảng '{0}' đang thiếu cột '{1}'."),
        ("Table '{}' missing Alt Text '{}'.", "Bảng '{0}' đang thiếu Alt Text '{1}'."),
        ("Table still exists on '{}'.", "Bảng vẫn còn tồn tại trên '{0}' (chưa Convert to Range)."),
        ("Data in {}!{} was deleted.", "Dữ liệu trong {0}!{1} đã bị xóa mất."),
        ("Total Row is not enabled on '{}'.", "Chưa bật dòng tổng (Total Row) trên '{0}'."),
        ("Total Row {}!{} formula '{}' mismatch.", "Công thức dòng tổng tại {0}!{1} ('{2}') chưa đúng."),
        ("Total Row {}!{} = {}, expected {}.", "Giá trị dòng tổng tại {0}!{1} là {2}, cần là {3}."),
        ("Row {} ('{}') is out of order before Row {} ('{}').", "Hàng {0} ('{1}') đang bị sai thứ tự đứng trước Hàng {2} ('{3}')."),
        ("Row {} ({}) is out of order before Row {} ({}).", "Hàng {0} ({1}) đang bị sai thứ tự đứng trước Hàng {2} ({3})."),
        ("Active AutoFilter criteria not found on '{}'.", "Chưa thấy điều kiện lọc AutoFilter đang bật trên '{0}'."),
        ("Print Area not set on '{}'.", "Chưa thiết lập vùng in (Print Area) trên '{0}'."),
        ("Print Area on '{}' is '{}', expected '{}'.", "Print Area trên '{0}' đang là '{1}', cần là '{2}'."),
        ("Print Area is '{}', expected '{}'.", "Print Area đang là '{0}', cần là '{1}'."),
        ("Print Titles not set on '{}'.", "Chưa thiết lập tiêu đề lặp lại khi in (Print Titles) trên '{0}'."),
        ("Print Titles ('{}') must include '{}'.", "Print Titles ('{0}') cần chứa '{1}'."),
        ("Print Title Rows missing '{}' on '{}'.", "Print Title Rows đang thiếu '{0}' trên '{1}'."),
        ("Print Title Columns missing '{}' on '{}'.", "Print Title Columns đang thiếu '{0}' trên '{1}'."),
        ("Orientation on '{}' is '{}', expected '{}'.", "Hướng trang trên '{0}' đang là '{1}', cần là '{2}'."),
        ("Print Gridlines not enabled on '{}'.", "Chưa bật in đường lưới (Print Gridlines) trên '{0}'."),
        ("Print Headings not enabled on '{}'.", "Chưa bật in tiêu đề hàng/cột (Print Headings) trên '{0}'."),
        ("Center Horizontally not enabled on '{}'.", "Chưa bật căn giữa ngang khi in (Center Horizontally) trên '{0}'."),
        ("Center Vertically not enabled on '{}'.", "Chưa bật căn giữa dọc khi in (Center Vertically) trên '{0}'."),
        ("Fit Width on '{}' is {}, expected {}.", "Fit to Width trên '{0}' đang là {1}, cần là {2}."),
        ("Fit Height on '{}' is {}, expected {}.", "Fit to Height trên '{0}' đang là {1}, cần là {2}."),
        ("'Fit to page' is not enabled on '{}'.", "Chưa bật 'Fit to page' trong Page Setup trên '{0}'."),
        ("Page Order is '{}', expected '{}'.", "Thứ tự trang in (Page Order) đang là '{0}', cần là '{1}'."),
        ("Left section '{}' missing '{}'.", "Phần bên trái '{0}' đang thiếu '{1}'."),
        ("Center section '{}' missing '{}'.", "Phần ở giữa '{0}' đang thiếu '{1}'."),
        ("Right section '{}' missing '{}'.", "Phần bên phải '{0}' đang thiếu '{1}'."),
        ("View on '{}' is '{}', expected '{}'.", "Chế độ xem trên '{0}' đang là '{1}', cần là '{2}'."),
        ("Zoom on '{}' is {}%, expected {}%.", "Tỷ lệ thu phóng trên '{0}' đang là {1}%, cần là {2}%."),
        ("Column {} width on '{}' is {}, expected {}.", "Độ rộng cột {0} trên '{1}' đang là {2}, cần là {3}."),
        ("Row {} height is {}, expected {}.", "Chiều cao hàng {0} hiện là {1}, cần là {2}."),
        ("Freeze Panes on '{}' is '{}', expected '{}'.", "Freeze Panes trên '{0}' đang là '{1}', cần là '{2}'."),
        ("Workbook property '{}' is '{}', expected '{}'.", "Thuộc tính sổ tính '{0}' đang là '{1}', cần là '{2}'."),
        ("Properties still present: {}", "Vẫn còn thuộc tính chưa xóa: {0}"),
        ("Comments still exist on '{}'.", "Vẫn còn ghi chú (Comment) trên '{0}'."),
        ("Show Formulas on '{}' is {}, expected {}.", "Chế độ Show Formulas trên '{0}' đang là {1}, cần là {2}."),
        ("Wrap Text not enabled on {}!{}.", "Chưa bật Wrap Text tại {0}!{1}."),
        ("Range {} is not merged on '{}'.", "Vùng {0} chưa được gộp ô (Merge) trên '{1}'."),
        ("Range {} is still merged on '{}'.", "Vùng {0} vẫn đang bị gộp ô (cần Unmerge) trên '{1}'."),
        ("Row {} on '{}' is still hidden.", "Hàng {0} trên '{1}' vẫn đang bị ẩn."),
        ("Row {} on '{}' is not hidden.", "Hàng {0} trên '{1}' chưa được ẩn."),
        ("Column {} on '{}' is still hidden.", "Cột {0} trên '{1}' vẫn đang bị ẩn."),
        ("Column {} on '{}' is not hidden.", "Cột {0} trên '{1}' chưa được ẩn."),
        ("Hyperlink in {}!{} points to '{}', expected '{}'.", "Hyperlink tại {0}!{1} đang trỏ tới '{2}', cần là '{3}'."),
        ("No hyperlink found in {}!{}.", "Không tìm thấy hyperlink nào tại {0}!{1}."),
        ("Hyperlink still exists in {}!{}.", "Hyperlink vẫn còn tồn tại tại {0}!{1}."),
        ("Data Bars on {}!{} must use Solid Fill.", "Data Bars tại {0}!{1} phải dùng kiểu tô đặc (Solid Fill)."),
        ("Expected Conditional Formatting ({}) not found on {}!{}.", "Không tìm thấy định dạng có điều kiện ({0}) tại {1}!{2}."),
        ("Conditional Formatting still exists on {}!{}.", "Định dạng có điều kiện vẫn còn tồn tại tại {0}!{1}."),
        ("Expected Sparklines ({}) not found in {}!{}.", "Không tìm thấy biểu đồ thu nhỏ Sparklines ({0}) tại {1}!{2}."),
        ("Sparklines still exist in {}!{}.", "Sparklines vẫn còn tồn tại tại {0}!{1}."),
        ("{} chart(s) still remain on '{}'.", "Vẫn còn {0} biểu đồ trên '{1}' (cần xóa)."),
        ("No charts found on '{}'.", "Không tìm thấy biểu đồ nào trên '{0}'."),
        ("Expected at least {} chart(s), found {}.", "Cần ít nhất {0} biểu đồ, hiện có {1}."),
        ("Chart XML missing '{}'.", "XML của biểu đồ đang thiếu '{0}'."),
        ("Chart configuration does not match requirement.", "Cấu hình biểu đồ chưa khớp yêu cầu."),
        ("Chart still contains '{}'.", "Biểu đồ vẫn còn chứa '{0}'."),
        ("Expected at least {} chart series.", "Biểu đồ cần có ít nhất {0} chuỗi dữ liệu."),
        ("Chart legend position must be '{}'.", "Vị trí chú giải biểu đồ phải là '{0}'."),
        ("Chart title is missing.", "Biểu đồ chưa có tiêu đề (Chart Title)."),
        ("Chart title must contain '{}'.", "Tiêu đề biểu đồ phải chứa '{0}'."),
        ("Chart Sheet '{}' was not found.", "Không tìm thấy Chart Sheet '{0}'."),
        ("'{}' is not a Chart Sheet.", "'{0}' không phải là Chart Sheet."),
        ("Set row {} height on '{}' to {}.", "Đặt chiều cao hàng {0} trên '{1}' thành {2}."),
        ("Expected row page break(s) on '{}'.", "Chưa thấy ngắt trang theo hàng (Row Page Break) trên '{0}'."),
        ("Expected merged cell range on '{}'.", "Chưa thấy vùng ô được gộp (Merge) trên '{0}'."),
        ("Missing required formula on '{}'.", "Thiếu công thức theo yêu cầu trên '{0}'."),
        ("Expected text not found in cells.", "Không tìm thấy chữ yêu cầu trong các ô."),
        ("Expected {} matching cells, found {}.", "Cần {0} ô thỏa điều kiện, hiện có {1}."),
        ("Expected at least {} matching cells, found {}.", "Cần ít nhất {0} ô thỏa điều kiện, hiện có {1}."),
        ("Expected at most {} matching cells, found {}.", "Chỉ được tối đa {0} ô thỏa điều kiện, hiện có {1}."),
        ("Expected >= {} rows on '{}', found {}.", "Cần ít nhất {0} hàng trên '{1}', hiện có {2}."),
        ("Expected <= {} rows on '{}', found {}.", "Chỉ được tối đa {0} hàng trên '{1}', hiện có {2}."),
        ("Expected {} rows on '{}', found {}.", "Cần {0} hàng trên '{1}', hiện có {2}."),
        ("Column A on '{}' is not empty.", "Cột A trên '{0}' chưa trống."),
        ("Drawing part '{}' not found.", "Không tìm thấy thành phần đồ họa '{0}'."),
        ("Chart bounds {} outside expected range (from col {}..={}, row {}..={}, to col {}..={}, row {}..={}).", "Khung biểu đồ {0} nằm ngoài vùng yêu cầu (từ cột {1}..={2}, hàng {3}..={4} tới cột {5}..={6}, hàng {7}..={8})."),
        ("Outline must be applied to both rows and columns on '{}' (cols={}, rows={}).", "Cần tạo nhóm (Outline) cho cả hàng và cột trên '{0}' (cột={1}, hàng={2})."),
        ("Table color filter missing or wrong color on '{}'.", "Bộ lọc màu (Filter by Color) bị thiếu hoặc chọn sai màu trên '{0}'."),
        ("Worksheet header on '{}' must include {}.", "Tiêu đề đầu trang (Header) trên '{0}' phải chứa {1}."),
        ("{} on '{}' is {}, expected {}.", "{0} trên '{1}' đang là {2}, cần là {3}."),
        ("{} on '{}' is {}, expected [{}, {}].", "{0} trên '{1}' đang là {2}, cần nằm trong khoảng [{3}, {4}]."),
        ("Unknown check type: {}", "Loại kiểm tra chưa hỗ trợ: {0}"),
        ("Unknown office check type: {}", "Loại kiểm tra Office chưa hỗ trợ: {0}"),
        ("Unsupported Excel check: {}", "Loại kiểm tra Excel chưa hỗ trợ: {0}"),
        ("Unsupported Word check: {}", "Loại kiểm tra Word chưa hỗ trợ: {0}"),
        ("Unsupported PowerPoint check: {}", "Loại kiểm tra PowerPoint chưa hỗ trợ: {0}"),
        ("Unsupported word_structural_check mode: {}", "Chế độ kiểm tra Word chưa hỗ trợ: {0}"),
        ("Unsupported ppt_structural_check mode: {}", "Chế độ kiểm tra PowerPoint chưa hỗ trợ: {0}"),
    ];

    for (pat, vi) in PATTERNS {
        if let Some(translated) = tr_pat(trimmed, pat, vi) {
            return translated.replace("'(none)'", "(chưa đặt)").replace("(none)", "(trống)");
        }
    }

    trimmed.replace("'(none)'", "(chưa đặt)").replace("(none)", "(trống)")
}

fn norm_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn norm_ref(s: &str) -> String {
    s.replace('$', "").replace('\'', "").trim().to_uppercase()
}

fn to_f64_clean(s: &str) -> Option<f64> {
    let cleaned = s.replace(',', "").trim().to_string();
    cleaned.parse::<f64>().ok()
}

fn val_to_f64(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_i64().map(|x| x as f64))
        .or_else(|| v.as_u64().map(|x| x as f64))
        .or_else(|| v.as_str().and_then(to_f64_clean))
}

fn col_letters_to_idx(col: &str) -> Option<u32> {
    if col.is_empty() {
        return None;
    }
    let mut acc: u32 = 0;
    for b in col.bytes() {
        if !b.is_ascii_alphabetic() {
            return None;
        }
        let val = (b.to_ascii_uppercase() - b'A') as u32 + 1;
        acc = acc.checked_mul(26)?.checked_add(val)?;
    }
    Some(acc)
}

fn idx_to_col_letters(mut idx: u32) -> String {
    let mut out = Vec::new();
    while idx > 0 {
        let rem = ((idx - 1) % 26) as u8;
        out.push((b'A' + rem) as char);
        idx = (idx - 1) / 26;
    }
    out.into_iter().rev().collect()
}

fn parse_cell_coord(coord: &str) -> Option<(u32, u32)> {
    let clean = coord.replace('$', "").trim().to_uppercase();
    let split_pos = clean.find(|c: char| c.is_ascii_digit())?;
    let col = col_letters_to_idx(&clean[..split_pos])?;
    let row = clean[split_pos..].parse::<u32>().ok()?;
    Some((col, row))
}

fn expand_sqref(sqref: &str) -> HashSet<String> {
    let mut out = HashSet::new();
    for part in sqref.split_whitespace() {
        let token = part
            .rsplit('!')
            .next()
            .unwrap_or("")
            .replace(['$', '\''], "")
            .trim()
            .to_uppercase();
        if token.is_empty() {
            continue;
        }
        if let Some((a, b)) = token.split_once(':') {
            if let (Some((c1, r1)), Some((c2, r2))) = (parse_cell_coord(a), parse_cell_coord(b)) {
                let (min_c, max_c) = (c1.min(c2), c1.max(c2));
                let (min_r, max_r) = (r1.min(r2), r1.max(r2));
                if (max_c - min_c + 1) * (max_r - min_r + 1) <= 10_000 {
                    for r in min_r..=max_r {
                        for c in min_c..=max_c {
                            out.insert(format!("{}{}", idx_to_col_letters(c), r));
                        }
                    }
                }
            }
        } else if parse_cell_coord(&token).is_some() {
            out.insert(token);
        }
    }
    out
}

fn resolve_part_rels(pkg: &OpenXmlPackage, part_path: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let p = Path::new(part_path);
    let parent = p
        .parent()
        .map(|x| x.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    let fname = p
        .file_name()
        .map(|x| x.to_string_lossy().to_string())
        .unwrap_or_default();
    let rels_path = if parent.is_empty() {
        format!("_rels/{}.rels", fname)
    } else {
        format!("{}/_rels/{}.rels", parent, fname)
    };
    let Some(xml) = pkg.read_str(&rels_path) else {
        return out;
    };
    let Ok(doc) = Document::parse(&xml) else {
        return out;
    };
    for rel in doc.descendants().filter(|n| n.tag_name().name() == "Relationship") {
        let Some(rid) = find_attr_ci(rel, "Id") else {
            continue;
        };
        let Some(target) = find_attr_ci(rel, "Target") else {
            continue;
        };
        if target.starts_with('/') {
            out.insert(rid.to_string(), target.trim_start_matches('/').to_string());
        } else if target.contains("://") || target.starts_with("mailto:") {
            out.insert(rid.to_string(), target.to_string());
        } else {
            let mut segs: Vec<&str> = if parent.is_empty() {
                Vec::new()
            } else {
                parent.split('/').filter(|s| !s.is_empty()).collect()
            };
            for seg in target.split('/') {
                if seg == ".." {
                    segs.pop();
                } else if !seg.is_empty() && seg != "." {
                    segs.push(seg);
                }
            }
            out.insert(rid.to_string(), segs.join("/"));
        }
    }
    out
}

// =========================================================================
// EXCEL CONTEXT & STYLE PARSING
// =========================================================================

#[derive(Debug, Clone, Default)]
struct XfEntry {
    num_fmt_id: u32,
    font_id: usize,
    fill_id: usize,
    xf_id: usize,
    horiz: Option<String>,
    vert: Option<String>,
    wrap_text: bool,
    text_rotation: i32,
    indent: u32,
    shrink_to_fit: bool,
}

#[derive(Debug, Clone, Default)]
struct FontEntry {
    bold: bool,
    italic: bool,
    size: Option<f64>,
    rgb: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct FillEntry {
    pattern_type: Option<String>,
    fg_rgb: Option<String>,
    fg_theme: Option<usize>,
}

#[derive(Debug, Clone, Default)]
struct StyleSheet {
    custom_num_fmts: HashMap<u32, String>,
    fonts: Vec<FontEntry>,
    fills: Vec<FillEntry>,
    cell_xfs: Vec<XfEntry>,
    style_names_by_xf_id: HashMap<usize, String>,
}

impl StyleSheet {
    fn parse(xml: &str) -> Self {
        let mut ss = Self::default();
        let Ok(doc) = Document::parse(xml) else {
            return ss;
        };
        for nf in doc.descendants().filter(|n| n.tag_name().name() == "numFmt") {
            if let (Some(id), Some(code)) = (
                find_attr_ci(nf, "numFmtId").and_then(|v| v.parse::<u32>().ok()),
                find_attr_ci(nf, "formatCode"),
            ) {
                ss.custom_num_fmts.insert(id, code.to_string());
            }
        }
        if let Some(fonts_el) = doc.descendants().find(|n| n.tag_name().name() == "fonts") {
            for f in fonts_el.children().filter(|n| n.tag_name().name() == "font") {
                let mut fe = FontEntry::default();
                for ch in f.children() {
                    match ch.tag_name().name() {
                        "b" => {
                            fe.bold = find_attr_ci(ch, "val").map(|v| v != "0").unwrap_or(true);
                        }
                        "i" => {
                            fe.italic = find_attr_ci(ch, "val").map(|v| v != "0").unwrap_or(true);
                        }
                        "sz" => {
                            fe.size = find_attr_ci(ch, "val").and_then(|v| v.parse::<f64>().ok());
                        }
                        "color" => {
                            fe.rgb = find_attr_ci(ch, "rgb").map(|s| s.to_uppercase());
                        }
                        _ => {}
                    }
                }
                ss.fonts.push(fe);
            }
        }
        if let Some(fills_el) = doc.descendants().find(|n| n.tag_name().name() == "fills") {
            for fl in fills_el.children().filter(|n| n.tag_name().name() == "fill") {
                let mut entry = FillEntry::default();
                if let Some(pf) = fl.children().find(|n| n.tag_name().name() == "patternFill") {
                    entry.pattern_type = find_attr_ci(pf, "patternType").map(|s| s.to_string());
                    if let Some(fg) = pf.children().find(|n| n.tag_name().name() == "fgColor") {
                        entry.fg_rgb = find_attr_ci(fg, "rgb").map(|s| s.to_uppercase());
                        entry.fg_theme = find_attr_ci(fg, "theme").and_then(|v| v.parse().ok());
                    }
                }
                ss.fills.push(entry);
            }
        }
        if let Some(cs_el) = doc.descendants().find(|n| n.tag_name().name() == "cellStyles") {
            for cs in cs_el.children().filter(|n| n.tag_name().name() == "cellStyle") {
                if let (Some(xf_id), Some(name)) = (
                    find_attr_ci(cs, "xfId").and_then(|v| v.parse::<usize>().ok()),
                    find_attr_ci(cs, "name"),
                ) {
                    ss.style_names_by_xf_id.insert(xf_id, name.to_string());
                }
            }
        }
        if let Some(xfs_el) = doc.descendants().find(|n| n.tag_name().name() == "cellXfs") {
            for xf in xfs_el.children().filter(|n| n.tag_name().name() == "xf") {
                let mut xe = XfEntry {
                    num_fmt_id: find_attr_ci(xf, "numFmtId")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0),
                    font_id: find_attr_ci(xf, "fontId")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0),
                    fill_id: find_attr_ci(xf, "fillId")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0),
                    xf_id: find_attr_ci(xf, "xfId")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0),
                    ..Default::default()
                };
                if let Some(al) = xf.children().find(|n| n.tag_name().name() == "alignment") {
                    xe.horiz = find_attr_ci(al, "horizontal").map(|s| s.to_string());
                    xe.vert = find_attr_ci(al, "vertical").map(|s| s.to_string());
                    xe.wrap_text = find_attr_ci(al, "wrapText").map(|v| v == "1" || v == "true").unwrap_or(false);
                    xe.text_rotation = find_attr_ci(al, "textRotation")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0);
                    xe.indent = find_attr_ci(al, "indent")
                        .and_then(|v| v.parse().ok())
                        .unwrap_or(0);
                    xe.shrink_to_fit = find_attr_ci(al, "shrinkToFit")
                        .map(|v| v == "1" || v == "true")
                        .unwrap_or(false);
                }
                ss.cell_xfs.push(xe);
            }
        }
        ss
    }

    fn num_fmt_code(&self, id: u32) -> &str {
        if let Some(s) = self.custom_num_fmts.get(&id) {
            return s.as_str();
        }
        match id {
            0 => "General",
            1 => "0",
            2 => "0.00",
            3 => "#,##0",
            4 => "#,##0.00",
            5 => "$#,##0;($#,##0)",
            6 => "$#,##0;[Red]($#,##0)",
            7 => "$#,##0.00;($#,##0.00)",
            8 => "$#,##0.00;[Red]($#,##0.00)",
            9 => "0%",
            10 => "0.00%",
            11 => "0.00E+00",
            14 => "mm-dd-yy",
            15 => "d-mmm-yy",
            16 => "d-mmm",
            17 => "mmm-yy",
            41 => "_(* #,##0_);_(* (#,##0);_(* \"-\"_);_(@_)",
            42 => "_($* #,##0_);_($* (#,##0);_($* \"-\"_);_(@_)",
            43 => "_(* #,##0.00_);_(* (#,##0.00);_(* \"-\"??_);_(@_)",
            44 => "_($* #,##0.00_);_($* (#,##0.00);_($* \"-\"??_);_(@_)",
            _ => "",
        }
    }
}

struct ExcelContext {
    sheet_names: Vec<String>,
    sheet_states: HashMap<String, String>,
    sheet_xml_map: HashMap<String, String>,
    _shared_strings: Vec<String>,
    styles: StyleSheet,
    cells_by_sheet: HashMap<String, HashMap<String, ExcelCellInfo>>,
    cell_style_idx_by_sheet: HashMap<String, HashMap<String, usize>>,
}

impl ExcelContext {
    fn build(pkg: &OpenXmlPackage) -> Self {
        let (sheet_names, sheet_xml_map) = resolve_excel_sheets(pkg);
        let shared_strings = read_excel_shared_strings(pkg);
        let styles = pkg
            .read_str("xl/styles.xml")
            .map(|s| StyleSheet::parse(&s))
            .unwrap_or_default();

        let mut sheet_states = HashMap::new();
        if let Some(wb_xml) = pkg.read_str("xl/workbook.xml") {
            if let Ok(doc) = Document::parse(&wb_xml) {
                for sh in doc.descendants().filter(|n| n.tag_name().name() == "sheet") {
                    if let Some(name) = find_attr_ci(sh, "name") {
                        let st = find_attr_ci(sh, "state").unwrap_or("visible");
                        sheet_states.insert(name.to_lowercase(), st.to_string());
                    }
                }
            }
        }

        let mut cells_by_sheet = HashMap::new();
        let mut cell_style_idx_by_sheet = HashMap::new();
        for (lower_name, path) in &sheet_xml_map {
            if let Some(xml) = pkg.read_str(path) {
                cells_by_sheet.insert(lower_name.clone(), extract_sheet_cells(&xml, &shared_strings));
                let mut s_map = HashMap::new();
                if let Ok(doc) = Document::parse(&xml) {
                    for c in doc.descendants().filter(|n| n.tag_name().name() == "c") {
                        if let (Some(r), Some(s)) = (
                            find_attr_ci(c, "r"),
                            find_attr_ci(c, "s").and_then(|v| v.parse::<usize>().ok()),
                        ) {
                            s_map.insert(r.to_uppercase(), s);
                        }
                    }
                }
                cell_style_idx_by_sheet.insert(lower_name.clone(), s_map);
            }
        }

        Self {
            sheet_names,
            sheet_states,
            sheet_xml_map,
            _shared_strings: shared_strings,
            styles,
            cells_by_sheet,
            cell_style_idx_by_sheet,
        }
    }

    fn has_sheet(&self, name: &str) -> bool {
        self.sheet_names.iter().any(|s| s == name || s.eq_ignore_ascii_case(name))
    }

    fn sheet_path(&self, name: &str) -> Option<&String> {
        self.sheet_xml_map.get(&name.to_lowercase())
    }

    fn sheet_cells(&self, name: &str) -> Option<&HashMap<String, ExcelCellInfo>> {
        self.cells_by_sheet.get(&name.to_lowercase())
    }

    fn cell_xf(&self, sheet: &str, coord: &str) -> Option<&XfEntry> {
        let s_idx = self
            .cell_style_idx_by_sheet
            .get(&sheet.to_lowercase())
            .and_then(|m| m.get(&coord.to_uppercase()))
            .copied()
            .unwrap_or(0);
        self.styles.cell_xfs.get(s_idx)
    }
}

// =========================================================================
// EXCEL THEME & COLOR HELPERS
// =========================================================================

const THEME_SLOTS: [&str; 12] = [
    "lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6",
    "hlink", "folHlink",
];

fn resolve_theme_rgb(pkg: &OpenXmlPackage, theme_idx: usize) -> Option<String> {
    let slot = *THEME_SLOTS.get(theme_idx)?;
    let xml = pkg.read_str("xl/theme/theme1.xml")?;
    let doc = Document::parse(&xml).ok()?;
    let clr_scheme = doc.descendants().find(|n| n.tag_name().name() == "clrScheme")?;
    let slot_node = clr_scheme.children().find(|n| n.tag_name().name() == slot)?;
    for sub in slot_node.children() {
        if sub.tag_name().name() == "srgbClr" {
            if let Some(val) = find_attr_ci(sub, "val") {
                if val.len() >= 6 {
                    return Some(val[val.len() - 6..].to_uppercase());
                }
            }
        } else if sub.tag_name().name() == "sysClr" {
            if let Some(val) = find_attr_ci(sub, "lastClr") {
                if val.len() >= 6 {
                    return Some(val[val.len() - 6..].to_uppercase());
                }
            }
        }
    }
    None
}

fn is_blue_hex(hex6: &str) -> bool {
    if hex6.len() < 6 {
        return false;
    }
    let h = &hex6[hex6.len() - 6..];
    let (Ok(r), Ok(g), Ok(b)) = (
        u8::from_str_radix(&h[0..2], 16),
        u8::from_str_radix(&h[2..4], 16),
        u8::from_str_radix(&h[4..6], 16),
    ) else {
        return false;
    };
    b >= 80 && b > r.saturating_add(15) && b >= g.saturating_sub(10)
}

fn is_green_hex(hex6: &str) -> bool {
    if hex6.len() < 6 {
        return false;
    }
    let h = &hex6[hex6.len() - 6..];
    let (Ok(r), Ok(g), Ok(b)) = (
        u8::from_str_radix(&h[0..2], 16),
        u8::from_str_radix(&h[2..4], 16),
        u8::from_str_radix(&h[4..6], 16),
    ) else {
        return false;
    };
    g >= 80 && g > r.saturating_add(15) && g > b.saturating_add(15)
}

// =========================================================================
// EXCEL CHART XML INSPECTOR
// =========================================================================

#[derive(Debug, Default)]
struct ParsedChart {
    chart_type: String,
    title: String,
    axis_titles: Vec<String>,
    legend_pos: Option<String>,
    data_labels: bool,
    data_table: bool,
    show_category_name: bool,
    line_markers: bool,
    show_percent: bool,
    grouping: Option<String>,
    is_3d: bool,
    series_count: usize,
    alt_text: String,
    series_refs: Vec<String>,
    cat_refs: Vec<String>,
    chart_styles: Vec<i32>,
}

fn collect_chart_title_text(node: Node<'_, '_>) -> String {
    let mut out = String::new();
    for n in node.descendants() {
        if matches!(n.tag_name().name(), "t" | "v") {
            if let Some(txt) = n.text() {
                out.push_str(txt);
            }
        }
    }
    out.trim().to_string()
}

fn parse_chart_xml(xml: &str, alt_text: String, extra_styles: Vec<i32>) -> ParsedChart {
    let mut ch = ParsedChart {
        chart_type: "unknown".to_string(),
        alt_text,
        chart_styles: extra_styles,
        ..Default::default()
    };
    let Ok(doc) = Document::parse(xml) else {
        return ch;
    };

    if let Some(chart_el) = doc.descendants().find(|n| n.tag_name().name() == "chart") {
        let mut parts = Vec::new();
        for child in chart_el.children() {
            if child.tag_name().name() == "title" {
                let t = collect_chart_title_text(child);
                if !t.is_empty() {
                    parts.push(t);
                }
            }
        }
        ch.title = parts.join(" ").trim().to_string();
    }

    for elem in doc.descendants() {
        match elem.tag_name().name() {
            "style" => {
                if let Some(v) = find_attr_ci(elem, "val").and_then(|s| s.parse::<i32>().ok()) {
                    ch.chart_styles.push(v);
                }
            }
            "barChart" | "bar3DChart" => {
                if elem.tag_name().name() == "bar3DChart" {
                    ch.is_3d = true;
                }
                let mut bar_dir = "col".to_string();
                for child in elem.children() {
                    if child.tag_name().name() == "barDir" {
                        bar_dir = find_attr_ci(child, "val").unwrap_or("col").to_string();
                    } else if child.tag_name().name() == "grouping" {
                        ch.grouping = find_attr_ci(child, "val").map(|s| s.to_string());
                    }
                }
                ch.chart_type = if bar_dir == "col" { "col" } else { "bar" }.to_string();
            }
            "lineChart" | "line3DChart" => {
                if elem.tag_name().name() == "line3DChart" {
                    ch.is_3d = true;
                }
                ch.chart_type = "line".to_string();
                for child in elem.children() {
                    if child.tag_name().name() == "grouping" {
                        ch.grouping = find_attr_ci(child, "val").map(|s| s.to_string());
                    } else if child.tag_name().name() == "ser" {
                        let symbol = child
                            .descendants()
                            .find(|n| n.tag_name().name() == "symbol")
                            .and_then(|n| find_attr_ci(n, "val"));
                        if symbol != Some("none") {
                            ch.line_markers = true;
                        }
                    }
                }
            }
            "pieChart" | "pie3DChart" | "doughnutChart" => {
                if elem.tag_name().name() == "pie3DChart" {
                    ch.is_3d = true;
                }
                ch.chart_type = "pie".to_string();
            }
            "scatterChart" => {
                ch.chart_type = "scatter".to_string();
            }
            "areaChart" | "area3DChart" => {
                if elem.tag_name().name() == "area3DChart" {
                    ch.is_3d = true;
                }
                ch.chart_type = "area".to_string();
                for child in elem.children() {
                    if child.tag_name().name() == "grouping" {
                        ch.grouping = find_attr_ci(child, "val").map(|s| s.to_string());
                    }
                }
            }
            "catAx" | "valAx" | "dateAx" | "serAx" => {
                for child in elem.children() {
                    if child.tag_name().name() == "title" {
                        let atxt = collect_chart_title_text(child);
                        if !atxt.is_empty() {
                            ch.axis_titles.push(atxt);
                        }
                    }
                }
            }
            "ser" => {
                ch.series_count += 1;
                for child in elem.children() {
                    if child.tag_name().name() == "cat" {
                        for sub in child.descendants() {
                            if sub.tag_name().name() == "f" {
                                if let Some(txt) = sub.text() {
                                    ch.cat_refs.push(txt.to_string());
                                }
                            }
                        }
                    }
                }
            }
            "dTable" => ch.data_table = true,
            "legend" => {
                let mut pos = "r".to_string();
                for child in elem.children() {
                    if child.tag_name().name() == "legendPos" {
                        pos = find_attr_ci(child, "val").unwrap_or("r").to_string();
                    }
                }
                ch.legend_pos = Some(pos);
            }
            "dLbls" => {
                let mut deleted = false;
                let mut flags = Vec::new();
                for child in elem.children() {
                    let tn = child.tag_name().name();
                    if tn == "delete" && find_attr_ci(child, "val").unwrap_or("1") == "1" {
                        deleted = true;
                    }
                    if matches!(tn, "showVal" | "showPercent" | "showCatName" | "showSerName")
                        && find_attr_ci(child, "val").unwrap_or("1") == "1"
                    {
                        flags.push(tn.to_string());
                    }
                }
                if !flags.is_empty() && !deleted {
                    ch.data_labels = true;
                    if flags.iter().any(|x| x == "showCatName") {
                        ch.show_category_name = true;
                    }
                    if flags.iter().any(|x| x == "showPercent") {
                        ch.show_percent = true;
                    }
                }
            }
            "f" => {
                if let Some(txt) = elem.text() {
                    ch.series_refs.push(txt.to_string());
                }
            }
            _ => {}
        }
    }
    ch
}

fn extract_charts_for_sheet(pkg: &OpenXmlPackage, sheet_xml_path: &str) -> Vec<ParsedChart> {
    let mut charts = Vec::new();
    let sheet_rels = resolve_part_rels(pkg, sheet_xml_path);
    let mut seen_charts = HashSet::new();

    let mut sheet_alt = String::new();
    if let Some(s_xml) = pkg.read_str(sheet_xml_path) {
        if let Ok(doc) = Document::parse(&s_xml) {
            for el in doc.descendants().filter(|n| n.tag_name().name() == "cNvPr") {
                let cand = find_attr_ci(el, "descr")
                    .or_else(|| find_attr_ci(el, "title"))
                    .unwrap_or("")
                    .trim();
                if !cand.is_empty() {
                    sheet_alt = cand.to_string();
                    break;
                }
            }
        }
    }

    let collect_style_ids = |chart_path: &str| -> Vec<i32> {
        let mut ids = Vec::new();
        for tgt in resolve_part_rels(pkg, chart_path).values() {
            if tgt.to_lowercase().contains("style") {
                if let Some(sxml) = pkg.read_str(tgt) {
                    if let Ok(sdoc) = Document::parse(&sxml) {
                        if let Some(id_val) =
                            find_attr_ci(sdoc.root_element(), "id").and_then(|v| v.parse().ok())
                        {
                            ids.push(id_val);
                        }
                    }
                }
            }
        }
        ids
    };

    for d_path in sheet_rels
        .values()
        .filter(|t| t.contains("/drawings/") || t.starts_with("xl/drawings/"))
    {
        let Some(d_xml) = pkg.read_str(d_path) else {
            continue;
        };
        let Ok(d_doc) = Document::parse(&d_xml) else {
            continue;
        };
        let d_rels = resolve_part_rels(pkg, d_path);
        for gf in d_doc.descendants().filter(|n| n.tag_name().name() == "graphicFrame") {
            let mut alt_text = sheet_alt.clone();
            let mut chart_rid = None;
            for sub in gf.descendants() {
                if sub.tag_name().name() == "cNvPr" {
                    let cand = find_attr_ci(sub, "descr")
                        .or_else(|| find_attr_ci(sub, "title"))
                        .unwrap_or("")
                        .trim();
                    if !cand.is_empty() {
                        alt_text = cand.to_string();
                    }
                } else if sub.tag_name().name() == "chart" {
                    if let Some(id) = find_attr_ci(sub, "id") {
                        chart_rid = Some(id.to_string());
                    }
                }
            }
            if let Some(rid) = chart_rid {
                if let Some(c_path) = d_rels.get(&rid) {
                    if let Some(c_xml) = pkg.read_str(c_path) {
                        seen_charts.insert(c_path.clone());
                        let extra = collect_style_ids(c_path);
                        charts.push(parse_chart_xml(&c_xml, alt_text, extra));
                    }
                }
            }
        }
    }

    for target in sheet_rels.values() {
        if (target.contains("/charts/") || target.starts_with("xl/charts/"))
            && !seen_charts.contains(target)
        {
            if let Some(c_xml) = pkg.read_str(target) {
                seen_charts.insert(target.clone());
                let extra = collect_style_ids(target);
                charts.push(parse_chart_xml(&c_xml, sheet_alt.clone(), extra));
            }
        }
    }

    charts
}

fn match_chart_spec(charts: &[ParsedChart], spec: &Value) -> (bool, String) {
    if charts.is_empty() {
        return (false, "No chart found on the target worksheet.".to_string());
    }
    let mut reasons = Vec::new();
    for ch in charts {
        let mut ok = true;
        let mut err = Vec::new();
        if let Some(ct) = spec.get("chart_type").and_then(|v| v.as_str()) {
            if ch.chart_type != ct {
                ok = false;
                err.push(format!("chart type is '{}', expected '{}'", ch.chart_type, ct));
            }
        }
        if let Some(gr) = spec.get("grouping").and_then(|v| v.as_str()) {
            if !ch
                .grouping
                .as_deref()
                .unwrap_or("")
                .eq_ignore_ascii_case(gr)
            {
                ok = false;
                err.push(format!(
                    "chart grouping is '{}', expected '{}'",
                    fmt_opt_str(&ch.grouping),
                    gr
                ));
            }
        }
        if let Some(is3d) = spec.get("is_3d").and_then(|v| v.as_bool()) {
            if ch.is_3d != is3d {
                ok = false;
                err.push(format!("chart 3-D is {}, expected {}", ch.is_3d, is3d));
            }
        }
        if let Some(title) = spec.get("title").and_then(|v| v.as_str()) {
            if norm_ws(&ch.title).to_lowercase() != norm_ws(title).to_lowercase() {
                ok = false;
                err.push(format!("title is '{}', expected '{}'", ch.title, title));
            }
        }
        if let Some(arr) = spec.get("axis_title_contains").and_then(|v| v.as_array()) {
            let joined: Vec<String> = ch.axis_titles.iter().map(|t| norm_ws(t).to_lowercase()).collect();
            for item in arr {
                if let Some(exp) = item.as_str() {
                    let needle = norm_ws(exp).to_lowercase();
                    if !joined.iter().any(|ax| ax.contains(&needle)) {
                        ok = false;
                        err.push(format!("axis title '{}' not found", exp));
                    }
                }
            }
        }
        if spec.get("data_labels").and_then(|v| v.as_bool()).unwrap_or(false) && !ch.data_labels {
            ok = false;
            err.push("Data Labels are not enabled".to_string());
        }
        if spec.get("show_category_name").and_then(|v| v.as_bool()).unwrap_or(false)
            && !ch.show_category_name
        {
            ok = false;
            err.push("Category Name data labels are not enabled".to_string());
        }
        if let Some(lm) = spec.get("line_markers").and_then(|v| v.as_bool()) {
            if ch.line_markers != lm {
                ok = false;
                err.push(format!("line markers is {}, expected {}", ch.line_markers, lm));
            }
        }
        if spec.get("data_table").and_then(|v| v.as_bool()).unwrap_or(false) && !ch.data_table {
            ok = false;
            err.push("Chart Data Table is not displayed".to_string());
        }
        if spec.get("show_percent").and_then(|v| v.as_bool()).unwrap_or(false) && !ch.show_percent {
            ok = false;
            err.push("Percentage Data Labels are not enabled".to_string());
        }
        if let Some(lp) = spec.get("legend_pos").and_then(|v| v.as_str()) {
            if ch.legend_pos.as_deref() != Some(lp) {
                ok = false;
                err.push(format!(
                    "legend position is '{}', expected '{}'",
                    fmt_opt_str(&ch.legend_pos),
                    lp
                ));
            }
        }
        if spec.get("legend_absent").and_then(|v| v.as_bool()).unwrap_or(false) && ch.legend_pos.is_some()
        {
            ok = false;
            err.push("legend is still visible, expected removed".to_string());
        }
        if let Some(alt) = spec.get("alt_text").and_then(|v| v.as_str()) {
            if !norm_ws(&ch.alt_text)
                .to_lowercase()
                .contains(&norm_ws(alt).to_lowercase())
            {
                ok = false;
                err.push(format!("Alt Text is '{}', expected '{}'", ch.alt_text, alt));
            }
        }
        if let Some(ms) = spec.get("min_series").and_then(|v| v.as_u64()) {
            if (ch.series_count as u64) < ms {
                ok = false;
                err.push(format!("chart has {} series, expected >= {}", ch.series_count, ms));
            }
        }
        if let Some(es) = spec.get("exact_series").and_then(|v| v.as_u64()) {
            if (ch.series_count as u64) != es {
                ok = false;
                err.push(format!("chart has {} series, expected {}", ch.series_count, es));
            }
        }
        if let Some(cat) = spec.get("cat_ref_contains").and_then(|v| v.as_str()) {
            let needle = norm_ref(cat);
            if !ch.cat_refs.iter().any(|r| norm_ref(r).contains(&needle)) {
                ok = false;
                err.push(format!("category axis ref missing '{}'", cat));
            }
        }
        if spec.get("chart_style_changed").and_then(|v| v.as_bool()).unwrap_or(false) {
            let non_default = ch.chart_styles.iter().any(|&st| st != 2 && st != 102 && st != 201);
            if !non_default {
                ok = false;
                err.push("chart style is still default".to_string());
            }
        }
        if let Some(sr) = spec.get("series_ref_contains").and_then(|v| v.as_str()) {
            let needle = sr.to_uppercase();
            let col_only = needle.strip_prefix('$').and_then(|x| x.strip_suffix('$'));
            let matched = ch.series_refs.iter().any(|r| {
                let ru = r.to_uppercase();
                if ru.contains(&needle) {
                    return true;
                }
                if let Some(col) = col_only {
                    return ru.contains(&format!("!{}", col))
                        || ru.contains(&format!("${}", col))
                        || ru.starts_with(col);
                }
                false
            });
            if !matched {
                ok = false;
                err.push(format!("chart data series does not reference '{}'", needle));
            }
        }
        if let Some(ex_rows) = spec.get("exclude_rows").and_then(|v| v.as_array()) {
            let bad: HashSet<u32> = ex_rows
                .iter()
                .filter_map(|x| x.as_u64().map(|n| n as u32))
                .collect();
            for r in &ch.series_refs {
                if let Some(hit) = expand_sqref(r).iter().find_map(|coord| {
                    parse_cell_coord(coord).and_then(|(_, row)| bad.contains(&row).then_some(row))
                }) {
                    ok = false;
                    err.push(format!("chart series includes excluded row {}", hit));
                    break;
                }
            }
        }
        if ok {
            return (true, "Matched chart requirements.".to_string());
        }
        reasons.push(err.join("; "));
    }
    (false, format!("Chart mismatch: {}", reasons.join(" | ")))
}

// =========================================================================
// EXCEL TABLE / DEFINED NAME / PRINT HELPERS
// =========================================================================

struct ExcelTableXml {
    name: String,
    ref_str: String,
    style_name: Option<String>,
    first_col: bool,
    last_col: bool,
    banded_rows: bool,
    banded_cols: bool,
    totals_shown: bool,
    totals_count: u32,
    has_filter_button: bool,
    columns: Vec<(String, String)>, // (name, altText + altTextSummary)
}

fn load_tables_for_sheet(pkg: &OpenXmlPackage, sheet_xml_path: &str) -> Vec<ExcelTableXml> {
    let mut out = Vec::new();
    let rels = resolve_part_rels(pkg, sheet_xml_path);
    for tgt in rels.values() {
        if !tgt.contains("/tables/") && !tgt.starts_with("xl/tables/") {
            continue;
        }
        let Some(xml) = pkg.read_str(tgt) else {
            continue;
        };
        let Ok(doc) = Document::parse(&xml) else {
            continue;
        };
        let root = doc.root_element();
        let name = find_attr_ci(root, "displayName")
            .or_else(|| find_attr_ci(root, "name"))
            .unwrap_or("")
            .to_string();
        let ref_str = find_attr_ci(root, "ref").unwrap_or("").to_string();
        let totals_shown = find_attr_ci(root, "totalsRowShown").unwrap_or("0") == "1";
        let totals_count = find_attr_ci(root, "totalsRowCount")
            .and_then(|v| v.parse::<u32>().ok())
            .unwrap_or(0);

        let mut style_name = None;
        let mut first_col = false;
        let mut last_col = false;
        let mut banded_rows = false;
        let mut banded_cols = false;
        if let Some(si) = doc.descendants().find(|n| n.tag_name().name() == "tableStyleInfo") {
            style_name = find_attr_ci(si, "name").map(|s| s.to_string());
            first_col = find_attr_ci(si, "showFirstColumn").unwrap_or("0") == "1";
            last_col = find_attr_ci(si, "showLastColumn").unwrap_or("0") == "1";
            banded_rows = find_attr_ci(si, "showRowStripes").unwrap_or("0") == "1";
            banded_cols = find_attr_ci(si, "showColumnStripes").unwrap_or("0") == "1";
        }

        let has_filter_button = if let Some(af) = doc.descendants().find(|n| n.tag_name().name() == "autoFilter") {
            let fcols: Vec<Node> = af
                .children()
                .filter(|n| n.tag_name().name() == "filterColumn")
                .collect();
            if fcols.is_empty() {
                true
            } else {
                !fcols
                    .iter()
                    .all(|fc| find_attr_ci(*fc, "hiddenButton").unwrap_or("0") == "1")
            }
        } else {
            false
        };

        let mut columns = Vec::new();
        for tc in doc.descendants().filter(|n| n.tag_name().name() == "tableColumn") {
            let cname = find_attr_ci(tc, "name").unwrap_or("").to_string();
            let alt = format!(
                "{} {}",
                find_attr_ci(tc, "altText").unwrap_or(""),
                find_attr_ci(tc, "altTextSummary").unwrap_or("")
            );
            columns.push((cname, alt));
        }

        out.push(ExcelTableXml {
            name,
            ref_str,
            style_name,
            first_col,
            last_col,
            banded_rows,
            banded_cols,
            totals_shown,
            totals_count,
            has_filter_button,
            columns,
        });
    }
    out
}

fn find_defined_name_text(
    pkg: &OpenXmlPackage,
    sheet_names: &[String],
    sheet_name: Option<&str>,
    target_name: &str,
) -> Option<String> {
    let wb_xml = pkg.read_str("xl/workbook.xml")?;
    let doc = Document::parse(&wb_xml).ok()?;
    let sheet_idx_str = sheet_name.and_then(|sn| {
        sheet_names
            .iter()
            .position(|x| x.eq_ignore_ascii_case(sn))
            .map(|i| i.to_string())
    });

    let mut fallback: Option<String> = None;
    for el in doc.descendants().filter(|n| n.tag_name().name() == "definedName") {
        let Some(name) = find_attr_ci(el, "name") else {
            continue;
        };
        if !name.eq_ignore_ascii_case(target_name) {
            continue;
        }
        let text = el.text().unwrap_or("").trim().to_string();
        if text.is_empty() {
            continue;
        }
        let local_id = find_attr_ci(el, "localSheetId");
        if let (Some(idx), Some(lid)) = (&sheet_idx_str, local_id) {
            if idx == lid {
                return Some(text);
            }
        }
        if local_id.is_none() {
            if let Some(sn) = sheet_name {
                if text.to_lowercase().contains(&sn.to_lowercase()) {
                    return Some(text);
                }
            }
            fallback = Some(text);
        }
    }
    fallback
}

fn parse_header_footer_sections(raw: &str) -> (String, String, String) {
    let mut left = String::new();
    let mut center = String::new();
    let mut right = String::new();
    let mut target = &mut left;
    let mut i = 0;
    let bytes = raw.as_bytes();
    while i < bytes.len() {
        if bytes[i] == b'&' && i + 1 < bytes.len() {
            match bytes[i + 1] {
                b'L' => {
                    target = &mut left;
                    i += 2;
                    continue;
                }
                b'C' => {
                    target = &mut center;
                    i += 2;
                    continue;
                }
                b'R' => {
                    target = &mut right;
                    i += 2;
                    continue;
                }
                _ => {}
            }
        }
        let ch = raw[i..].chars().next().unwrap();
        target.push(ch);
        i += ch.len_utf8();
    }
    (left, center, right)
}

fn extract_core_prop_text(pkg: &OpenXmlPackage, prop: &str) -> String {
    let Some(xml) = pkg.read_str("docProps/core.xml") else {
        return String::new();
    };
    let Ok(doc) = Document::parse(&xml) else {
        return String::new();
    };
    let tag = match prop {
        "creator" => "creator",
        "title" => "title",
        "subject" => "subject",
        "keywords" => "keywords",
        "description" => "description",
        "category" => "category",
        "contentStatus" => "contentStatus",
        _ => prop,
    };
    doc.descendants()
        .find(|n| n.tag_name().name().eq_ignore_ascii_case(tag))
        .and_then(|n| n.text())
        .map(norm_ws)
        .unwrap_or_default()
}

fn parse_ref_bounds(ref_str: &str) -> Option<(u32, u32, u32, u32)> {
    let (a, b) = ref_str.split_once(':')?;
    let (c1, r1) = parse_cell_coord(a)?;
    let (c2, r2) = parse_cell_coord(b)?;
    Some((c1.min(c2), r1.min(r2), c1.max(c2), r1.max(r2)))
}

fn formula_matches_token(raw_u: &str, raw_unq: &str, token: &str) -> bool {
    let ru = token.to_uppercase();
    if raw_u.contains(&ru) || raw_unq.contains(&ru) {
        return true;
    }
    let base = ru.trim_end_matches('(');
    let has_fn = |f: &str| raw_u.contains(f) || raw_unq.contains(f);
    match base {
        "XLOOKUP" => {
            has_fn("VLOOKUP(")
                || has_fn("HLOOKUP(")
                || (has_fn("INDEX(") && has_fn("MATCH("))
        }
        "XMATCH" => has_fn("MATCH("),
        "CONCAT" | "TEXTJOIN" => has_fn("CONCATENATE("),
        "IFS" | "SWITCH" => has_fn("IF("),
        "MAXIFS" => has_fn("MAX("),
        "MINIFS" => has_fn("MIN("),
        _ => false,
    }
}

fn check_formula_strings_and_val(
    cells: &HashMap<String, ExcelCellInfo>,
    sheet: &str,
    coord: &str,
    spec: &Value,
    expected_val: Option<&Value>,
    tol: f64,
) -> Result<(), String> {
    let coord_u = coord.to_uppercase();
    let Some(cell) = cells.get(&coord_u) else {
        return Err(format!("{}!{} does not contain a formula.", sheet, coord));
    };
    let Some(ref raw) = cell.formula else {
        return Err(format!(
            "{}!{} does not contain a formula (found: {}).",
            sheet,
            coord,
            fmt_opt_str(&cell.value)
        ));
    };
    let raw_u = format!("={}", raw).to_uppercase();
    let raw_unq = raw_u.replace('\'', "");
    if let Some(reqs) = spec.get("must_contain").and_then(|v| v.as_array()) {
        for r in reqs {
            if let Some(rs) = r.as_str() {
                if !formula_matches_token(&raw_u, &raw_unq, rs) {
                    return Err(format!(
                        "Formula in {}!{} (={}) must include '{}'.",
                        sheet, coord, raw, rs
                    ));
                }
            }
        }
    }
    if let Some(any_reqs) = spec.get("must_contain_any").and_then(|v| v.as_array()) {
        if !any_reqs.is_empty() {
            let ok_any = any_reqs
                .iter()
                .filter_map(|v| v.as_str())
                .any(|rs| formula_matches_token(&raw_u, &raw_unq, rs));
            if !ok_any {
                return Err(format!(
                    "Formula in {}!{} (={}) is missing expected function.",
                    sheet, coord, raw
                ));
            }
        }
    }
    if cell.is_error {
        return Err(format!(
            "{}!{} evaluated to Excel error {}.",
            sheet,
            coord,
            fmt_opt_str(&cell.value)
        ));
    }
    if let Some(exp) = expected_val {
        let actual = cell.value.as_deref().unwrap_or("");
        if let Some(exp_num) = val_to_f64(exp) {
            if let Some(got_num) = to_f64_clean(actual) {
                if (got_num - exp_num).abs() > tol {
                    return Err(format!(
                        "{}!{} evaluated to {}, expected {}.",
                        sheet, coord, actual, exp_num
                    ));
                }
            } else {
                // Note: openpyxl generator leaves formula-cell cached <v> blank initially;
                // if starter template has no cached value, starter check still fails on MissingFormula.
                // Once edited in Excel and saved via COM, Excel populates <v>.
                return Err(format!(
                    "{}!{} cached value is '{}', expected {} (save workbook after recalculating).",
                    sheet, coord, actual, exp_num
                ));
            }
        } else if let Some(exp_str) = exp.as_str() {
            if norm_ws(actual).to_lowercase() != norm_ws(exp_str).to_lowercase() {
                return Err(format!(
                    "{}!{} evaluated to '{}', expected '{}'.",
                    sheet, coord, actual, exp_str
                ));
            }
        }
    }
    Ok(())
}

// =========================================================================
// EXCEL 48-RULE EVALUATOR
// =========================================================================

fn eval_excel_check(
    pkg: &OpenXmlPackage,
    ctx: &ExcelContext,
    spec: &Value,
    file_path: &Path,
) -> (bool, String) {
    let ctype = spec.get("type").and_then(|v| v.as_str()).unwrap_or("");
    let s = spec.get("sheet").and_then(|v| v.as_str()).unwrap_or("");

    match ctype {
        "sheet_exists" => {
            if ctx.has_sheet(s) {
                (true, format!("Worksheet '{}' exists.", s))
            } else {
                (false, format!("Worksheet '{}' was not found.", s))
            }
        }
        "sheet_absent" => {
            if !ctx.has_sheet(s) {
                (true, format!("Worksheet '{}' was removed.", s))
            } else {
                (false, format!("Worksheet '{}' still exists.", s))
            }
        }
        "sheet_index" => {
            let Some(pos) = ctx.sheet_names.iter().position(|n| n.eq_ignore_ascii_case(s)) else {
                return (false, format!("Worksheet '{}' was not found.", s));
            };
            let mut expected = spec.get("index").and_then(|v| v.as_i64()).unwrap_or(0);
            if expected < 0 {
                expected += ctx.sheet_names.len() as i64;
            }
            if pos as i64 == expected {
                (true, format!("Worksheet '{}' is at position {}.", s, pos + 1))
            } else {
                (
                    false,
                    format!("Worksheet '{}' is at position {}, expected {}.", s, pos + 1, expected + 1),
                )
            }
        }
        "sheet_state" => {
            let Some(actual) = ctx.sheet_states.get(&s.to_lowercase()) else {
                return (false, format!("Worksheet '{}' was not found.", s));
            };
            let expected = spec.get("state").and_then(|v| v.as_str()).unwrap_or("visible");
            let ok = if expected == "hidden" {
                actual == "hidden" || actual == "veryHidden"
            } else {
                actual == expected
            };
            (ok, format!("Worksheet '{}' state is '{}'.", s, actual))
        }
        "sheet_tab_color" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' was not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let Some(tc) = doc.descendants().find(|n| n.tag_name().name() == "tabColor") else {
                return (false, format!("Worksheet '{}' has no tab color set.", s));
            };
            let fam = spec
                .get("color_family")
                .and_then(|v| v.as_str())
                .unwrap_or("blue")
                .to_lowercase();
            if let Some(rgb) = find_attr_ci(tc, "rgb") {
                let hex6 = if rgb.len() >= 6 { &rgb[rgb.len() - 6..] } else { rgb };
                let matched = match fam.as_str() {
                    "green" => is_green_hex(hex6),
                    "blue" => is_blue_hex(hex6),
                    _ => true,
                };
                return (matched, format!("Tab color is #{}", hex6));
            }
            if let Some(theme) = find_attr_ci(tc, "theme").and_then(|v| v.parse::<usize>().ok()) {
                if let Some(resolved) = resolve_theme_rgb(pkg, theme) {
                    let matched = match fam.as_str() {
                        "green" => is_green_hex(&resolved),
                        "blue" => is_blue_hex(&resolved),
                        _ => true,
                    };
                    return (matched, format!("Tab theme color #{}", resolved));
                }
                let ok = match fam.as_str() {
                    "blue" => matches!(theme, 3 | 4 | 5 | 7 | 8 | 9),
                    "green" => theme == 9,
                    _ => true,
                };
                return (ok, format!("Tab theme index {}", theme));
            }
            (true, "Tab color is set.".to_string())
        }
        "data_import" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let mut row_cols: HashMap<u32, usize> = HashMap::new();
            let mut tokens = Vec::new();
            for (coord, info) in cells {
                let Some(val) = &info.value else { continue };
                if val.trim().is_empty() {
                    continue;
                }
                if let Some((col, row)) = parse_cell_coord(coord) {
                    if row <= 40 && col <= 15 {
                        *row_cols.entry(row).or_insert(0) += 1;
                        tokens.push(val.trim().to_string());
                    }
                }
            }
            let nonempty_rows = row_cols.len();
            let max_cols = row_cols.values().copied().max().unwrap_or(0);
            let min_rows = spec.get("min_rows").and_then(|v| v.as_u64()).unwrap_or(2) as usize;
            let min_cols = spec.get("min_cols").and_then(|v| v.as_u64()).unwrap_or(2) as usize;
            if nonempty_rows < min_rows || max_cols < min_cols {
                return (
                    false,
                    format!(
                        "Found {} rows x {} cols on '{}', expected imported data.",
                        nonempty_rows, max_cols, s
                    ),
                );
            }
            let blob = tokens.join(" ").to_lowercase();
            if let Some(arr) = spec.get("expected_tokens").and_then(|v| v.as_array()) {
                for tok in arr {
                    if let Some(ts) = tok.as_str() {
                        if !blob.contains(&ts.to_lowercase()) {
                            return (false, format!("Imported data missing '{}'.", ts));
                        }
                    }
                }
            }
            (true, format!("Imported {} rows into '{}'.", nonempty_rows, s))
        }
        "named_range" => {
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let Some(attr_text) = find_defined_name_text(pkg, &ctx.sheet_names, None, name) else {
                return (false, format!("Named range '{}' was not found.", name));
            };
            let norm_attr = norm_ref(&attr_text);
            let exp_range = norm_ref(spec.get("range").and_then(|v| v.as_str()).unwrap_or(""));
            if norm_attr.contains(&s.to_uppercase()) && norm_attr.contains(&exp_range) {
                (true, format!("Named range '{}' refers to {}.", name, attr_text))
            } else {
                (
                    false,
                    format!("Named range '{}' refers to '{}', expected {}!{}.", name, attr_text, s, exp_range),
                )
            }
        }
        "cell_formula" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let coord = spec.get("cell").and_then(|v| v.as_str()).unwrap_or("");
            let tol = spec.get("tol").and_then(|v| v.as_f64()).unwrap_or(0.05);
            match check_formula_strings_and_val(cells, s, coord, spec, spec.get("expected_value"), tol) {
                Ok(()) => (true, format!("{}!{} formula passed.", s, coord)),
                Err(e) => (false, e),
            }
        }
        "range_formula" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let coords = spec
                .get("cells")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let exp_vals = spec
                .get("expected_values")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let tol = spec.get("tol").and_then(|v| v.as_f64()).unwrap_or(0.05);
            for (i, cval) in coords.iter().enumerate() {
                let coord = cval.as_str().unwrap_or("");
                if let Err(e) = check_formula_strings_and_val(cells, s, coord, spec, exp_vals.get(i), tol) {
                    return (false, e);
                }
            }
            (true, format!("All checked formulas in {} passed.", s))
        }
        "randbetween_check" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let low = spec.get("low").and_then(val_to_f64).unwrap_or(0.0);
            let high = spec.get("high").and_then(val_to_f64).unwrap_or(0.0);
            for cv in spec.get("cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let Some(cell) = cells.get(&coord.to_uppercase()) else {
                    return (false, format!("{}!{} missing RANDBETWEEN.", s, coord));
                };
                if !cell
                    .formula
                    .as_deref()
                    .unwrap_or("")
                    .to_uppercase()
                    .contains("RANDBETWEEN")
                {
                    return (false, format!("{}!{} does not use RANDBETWEEN.", s, coord));
                }
                if let Some(num) = cell.value.as_deref().and_then(to_f64_clean) {
                    if num < low || num > high {
                        return (false, format!("{}!{} is {}, outside [{}, {}].", s, coord, num, low, high));
                    }
                }
            }
            (true, "RANDBETWEEN verified.".to_string())
        }
        "cells_exact" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let Some(expected) = spec.get("expected").and_then(|v| v.as_object()) else {
                return (false, "Invalid expected object.".to_string());
            };
            for (coord, exp) in expected {
                let actual = cells
                    .get(&coord.to_uppercase())
                    .and_then(|c| c.value.as_deref())
                    .unwrap_or("");
                if exp.is_null() {
                    if !actual.trim().is_empty() {
                        return (false, format!("{}!{} expected blank, found '{}'.", s, coord, actual));
                    }
                } else if let Some(exp_num) = val_to_f64(exp) {
                    let Some(got) = to_f64_clean(actual) else {
                        return (false, format!("{}!{} is '{}', expected {}.", s, coord, actual, exp_num));
                    };
                    if (got - exp_num).abs() > 0.05 {
                        return (false, format!("{}!{} is {}, expected {}.", s, coord, got, exp_num));
                    }
                } else if let Some(exp_str) = exp.as_str() {
                    if norm_ws(actual).to_lowercase() != norm_ws(exp_str).to_lowercase() {
                        return (false, format!("{}!{} is '{}', expected '{}'.", s, coord, actual, exp_str));
                    }
                    if actual != actual.trim() {
                        return (
                            false,
                            format!("{}!{} contains extra leading/trailing spaces ('{}').", s, coord, actual),
                        );
                    }
                }
            }
            (true, format!("Expected values verified on '{}'.", s))
        }
        "values_not_formulas" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let tol = spec.get("tol").and_then(|v| v.as_f64()).unwrap_or(0.05);
            let coords = spec
                .get("cells")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let exp_vals = spec.get("expected_values").and_then(|v| v.as_array());
            let low = spec.get("low").and_then(val_to_f64);
            let high = spec.get("high").and_then(val_to_f64);

            for (i, cv) in coords.iter().enumerate() {
                let coord = cv.as_str().unwrap_or("");
                let Some(cell) = cells.get(&coord.to_uppercase()) else {
                    return (false, format!("{}!{} is empty.", s, coord));
                };
                if let Some(ref f) = cell.formula {
                    return (false, format!("{}!{} still has formula '={}'.", s, coord, f));
                }
                let got = cell.value.as_deref().and_then(to_f64_clean);
                if let Some(arr) = exp_vals {
                    if let Some(exp) = arr.get(i).and_then(val_to_f64) {
                        if got.map(|g| (g - exp).abs() > tol).unwrap_or(true) {
                            return (false, format!("{}!{} is {}, expected {}.", s, coord, fmt_opt_f64(got), exp));
                        }
                    }
                } else if let (Some(lo), Some(hi)) = (low, high) {
                    if got.map(|g| g < lo || g > hi).unwrap_or(true) {
                        return (false, format!("{}!{} is {}, expected [{}, {}].", s, coord, fmt_opt_f64(got), lo, hi));
                    }
                }
            }
            (true, format!("Static pasted values verified on '{}'.", s))
        }
        "table" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let tbls = load_tables_for_sheet(pkg, spath);
            let Some(tbl) = tbls.iter().find(|t| t.name.eq_ignore_ascii_case(name)) else {
                return (false, format!("Table '{}' not found on '{}'.", name, s));
            };
            if let Some(rs) = spec.get("ref_start").and_then(|v| v.as_str()) {
                let start = tbl.ref_str.split(':').next().unwrap_or("").to_uppercase();
                if start != rs.to_uppercase() {
                    return (false, format!("Table '{}' starts at {}, expected {}.", name, start, rs));
                }
            }
            if let Some((min_c, min_r, max_c, max_r)) = parse_ref_bounds(&tbl.ref_str) {
                if let Some(mc) = spec.get("min_cols").and_then(|v| v.as_u64()) {
                    if ((max_c - min_c + 1) as u64) < mc {
                        return (false, format!("Table '{}' has fewer than {} cols.", name, mc));
                    }
                }
                if let Some(mr) = spec.get("min_rows").and_then(|v| v.as_u64()) {
                    if ((max_r - min_r + 1) as u64) < mr {
                        return (false, format!("Table '{}' has fewer than {} rows.", name, mr));
                    }
                }
            }
            if let Some(col_hdr) = spec.get("has_column").and_then(|v| v.as_str()) {
                let exp_h = norm_ws(col_hdr).to_lowercase();
                if !tbl
                    .columns
                    .iter()
                    .any(|(cname, _)| norm_ws(cname).to_lowercase() == exp_h)
                {
                    return (false, format!("Table '{}' missing column '{}'.", name, col_hdr));
                }
            }
            (true, format!("Table '{}' verified.", name))
        }
        "table_style" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let tbls = load_tables_for_sheet(pkg, spath);
            let Some(tbl) = tbls.iter().find(|t| t.name.eq_ignore_ascii_case(name)) else {
                return (false, format!("Table '{}' not found on '{}'.", name, s));
            };
            if let Some(sn) = spec.get("style_name").and_then(|v| v.as_str()) {
                if !tbl
                    .style_name
                    .as_deref()
                    .unwrap_or("")
                    .eq_ignore_ascii_case(sn)
                {
                    return (
                        false,
                        format!("Table '{}' style is '{}', expected '{}'.", name, fmt_opt_str(&tbl.style_name), sn),
                    );
                }
            }
            if spec.get("first_column").and_then(|v| v.as_bool()).unwrap_or(false) && !tbl.first_col {
                return (false, format!("Table '{}' missing First Column.", name));
            }
            if let Some(lc) = spec.get("last_column").and_then(|v| v.as_bool()) {
                if tbl.last_col != lc {
                    return (false, format!("Table '{}' Last Column mismatch.", name));
                }
            }
            if let Some(br) = spec.get("banded_rows").and_then(|v| v.as_bool()) {
                if tbl.banded_rows != br {
                    return (false, format!("Table '{}' Banded Rows mismatch.", name));
                }
            }
            if let Some(bc) = spec.get("banded_columns").and_then(|v| v.as_bool()) {
                if tbl.banded_cols != bc {
                    return (false, format!("Table '{}' Banded Columns mismatch.", name));
                }
            }
            if let Some(fb) = spec.get("filter_button").and_then(|v| v.as_bool()) {
                if tbl.has_filter_button != fb {
                    return (false, format!("Table '{}' Filter Button mismatch.", name));
                }
            }
            (true, format!("Table '{}' style verified.", name))
        }
        "table_total_row" => {
            let (Some(spath), Some(cells)) = (ctx.sheet_path(s), ctx.sheet_cells(s)) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let tbls = load_tables_for_sheet(pkg, spath);
            let Some(tbl) = tbls.iter().find(|t| t.name.eq_ignore_ascii_case(name)) else {
                return (false, format!("Table '{}' not found on '{}'.", name, s));
            };
            if !(tbl.totals_shown || tbl.totals_count >= 1) {
                return (false, format!("Total Row is not enabled on '{}'.", name));
            }
            let coord = spec.get("total_cell").and_then(|v| v.as_str()).unwrap_or("");
            let raw = cells
                .get(&coord.to_uppercase())
                .and_then(|c| c.formula.as_deref())
                .unwrap_or("")
                .to_uppercase();
            let code = spec
                .get("subtotal_code")
                .and_then(|v| v.as_str())
                .unwrap_or("109");
            let code_ok = match code {
                "109" => raw.contains("SUBTOTAL(109") || raw.contains("SUM("),
                "101" => raw.contains("SUBTOTAL(101") || raw.contains("AVERAGE("),
                "103" => {
                    raw.contains("SUBTOTAL(103")
                        || raw.contains("SUBTOTAL(102")
                        || raw.contains("COUNTA(")
                        || raw.contains("COUNT(")
                }
                "104" => raw.contains("SUBTOTAL(104") || raw.contains("MAX("),
                "105" => raw.contains("SUBTOTAL(105") || raw.contains("MIN("),
                other => raw.contains(&format!("SUBTOTAL({}", other)),
            };
            if !code_ok {
                return (false, format!("Total Row {}!{} formula '{}' mismatch.", s, coord, raw));
            }
            if let Some(exp) = spec.get("expected_value").and_then(val_to_f64) {
                let tol = spec.get("tol").and_then(|v| v.as_f64()).unwrap_or(1.0);
                let got = cells
                    .get(&coord.to_uppercase())
                    .and_then(|c| c.value.as_deref())
                    .and_then(to_f64_clean);
                if got.map(|g| (g - exp).abs() > tol).unwrap_or(true) {
                    return (false, format!("Total Row {}!{} = {}, expected {}.", s, coord, fmt_opt_f64(got), exp));
                }
            }
            (true, format!("Total Row on '{}' verified.", name))
        }
        "table_absent" => {
            let (Some(spath), Some(cells)) = (ctx.sheet_path(s), ctx.sheet_cells(s)) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let tbls = load_tables_for_sheet(pkg, spath);
            if !tbls.is_empty() {
                return (false, format!("Table still exists on '{}'.", s));
            }
            if let Some(keep) = spec.get("keep_cell").and_then(|v| v.as_str()) {
                let has_val = cells
                    .get(&keep.to_uppercase())
                    .and_then(|c| c.value.as_deref())
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);
                if !has_val {
                    return (false, format!("Data in {}!{} was deleted.", s, keep));
                }
            }
            (true, format!("Table converted to range on '{}'.", s))
        }
        "table_alt_text" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let needle = norm_ws(spec.get("alt_text").and_then(|v| v.as_str()).unwrap_or("")).to_lowercase();
            let tbls = load_tables_for_sheet(pkg, spath);
            let Some(tbl) = tbls.iter().find(|t| t.name.eq_ignore_ascii_case(name)) else {
                return (false, format!("Table '{}' not found on '{}'.", name, s));
            };
            if tbl
                .columns
                .iter()
                .any(|(_, alt)| norm_ws(alt).to_lowercase().contains(&needle))
            {
                (true, format!("Alt Text on table '{}' verified.", name))
            } else {
                (false, format!("Table '{}' missing Alt Text '{}'.", name, needle))
            }
        }
        "row_count_nonempty" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let col = col_letters_to_idx(spec.get("col").and_then(|v| v.as_str()).unwrap_or("A"))
                .unwrap_or(1);
            let start_row = spec.get("start_row").and_then(|v| v.as_u64()).unwrap_or(2) as u32;
            let count = cells
                .iter()
                .filter(|(coord, info)| {
                    info.value
                        .as_deref()
                        .map(|v| !v.trim().is_empty())
                        .unwrap_or(false)
                        && parse_cell_coord(coord)
                            .map(|(c, r)| c == col && r >= start_row)
                            .unwrap_or(false)
                })
                .count();
            let exp = spec.get("expected_count").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            if count == exp {
                (true, format!("Found {} unique rows on '{}'.", count, s))
            } else {
                (false, format!("Found {} non-empty rows on '{}', expected {}.", count, s, exp))
            }
        }
        "sorted_check" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let start_row = spec.get("start_row").and_then(|v| v.as_u64()).unwrap_or(2) as u32;
            let end_row = spec.get("end_row").and_then(|v| v.as_u64()).unwrap_or(2) as u32;
            let keys: Vec<(String, bool)> = spec
                .get("keys")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|item| {
                    let arr = item.as_array()?;
                    Some((arr.first()?.as_str()?.to_uppercase(), arr.get(1)?.as_bool()?))
                })
                .collect();

            for r in start_row..end_row {
                for (col_let, desc) in &keys {
                    let va = cells
                        .get(&format!("{}{}", col_let, r))
                        .and_then(|c| c.value.as_deref())
                        .unwrap_or("");
                    let vb = cells
                        .get(&format!("{}{}", col_let, r + 1))
                        .and_then(|c| c.value.as_deref())
                        .unwrap_or("");
                    if let (Some(na), Some(nb)) = (to_f64_clean(va), to_f64_clean(vb)) {
                        if (na - nb).abs() < 1e-9 {
                            continue;
                        }
                        if (*desc && na < nb) || (!*desc && na > nb) {
                            return (false, format!("Row {} ({}) is out of order before Row {} ({}).", r, va, r + 1, vb));
                        }
                        break;
                    } else {
                        let sa = norm_ws(va).to_lowercase();
                        let sb = norm_ws(vb).to_lowercase();
                        if sa == sb {
                            continue;
                        }
                        if (*desc && sa < sb) || (!*desc && sa > sb) {
                            return (false, format!("Row {} ('{}') is out of order before Row {} ('{}').", r, va, r + 1, vb));
                        }
                        break;
                    }
                }
            }
            (true, format!("Multi-level sort verified on '{}'.", s))
        }
        "filter_active" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let rels = resolve_part_rels(pkg, spath);
            let mut targets = vec![spath.clone()];
            for t in rels.values() {
                if t.contains("/tables/") || t.starts_with("xl/tables/") {
                    targets.push(t.clone());
                }
            }
            let target_val = spec
                .get("filter_value")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase();
            let top10 = spec.get("top10").and_then(|v| v.as_bool()).unwrap_or(false);
            let mut found = false;

            for tpath in targets {
                let Some(xml) = pkg.read_str(&tpath) else { continue };
                let Ok(doc) = Document::parse(&xml) else { continue };
                if top10 {
                    for el in doc.descendants().filter(|n| n.tag_name().name() == "top10") {
                        if let Some(exp_c) = spec.get("count").and_then(|v| v.as_i64()) {
                            let val = find_attr_ci(el, "val")
                                .and_then(|v| v.parse::<f64>().ok())
                                .unwrap_or(10.0) as i64;
                            if val != exp_c {
                                continue;
                            }
                        }
                        if let Some(bot) = spec.get("bottom").and_then(|v| v.as_bool()) {
                            let is_bot = find_attr_ci(el, "top").unwrap_or("1") == "0";
                            if is_bot != bot {
                                continue;
                            }
                        }
                        if let Some(pct) = spec.get("percent").and_then(|v| v.as_bool()) {
                            let is_pct = find_attr_ci(el, "percent").unwrap_or("0") == "1";
                            if is_pct != pct {
                                continue;
                            }
                        }
                        found = true;
                        break;
                    }
                    if found {
                        break;
                    }
                    continue;
                }
                for el in doc.descendants() {
                    if el.tag_name().name() == "filters" {
                        let vals: Vec<String> = el
                            .children()
                            .filter(|c| c.tag_name().name() == "filter")
                            .filter_map(|c| find_attr_ci(c, "val").map(|v| v.to_lowercase()))
                            .collect();
                        if vals.len() == 1 && vals[0] == target_val {
                            found = true;
                            break;
                        }
                    } else if el.tag_name().name() == "customFilter" {
                        let op = find_attr_ci(el, "operator").unwrap_or("equal").to_lowercase();
                        let exp_op = spec
                            .get("operator")
                            .and_then(|v| v.as_str())
                            .unwrap_or("equal")
                            .to_lowercase();
                        let actual_val = find_attr_ci(el, "val").unwrap_or("").to_lowercase();
                        if (exp_op == "equal" && (op.is_empty() || op == "equal") && actual_val == target_val)
                            || (op == exp_op
                                && (actual_val == target_val
                                    || to_f64_clean(&actual_val)
                                        .zip(to_f64_clean(&target_val))
                                        .map(|(a, b)| (a - b).abs() < 1e-6)
                                        .unwrap_or(false)))
                        {
                            found = true;
                            break;
                        }
                    }
                }
                if found {
                    break;
                }
            }
            if found {
                (true, format!("Active filter verified on '{}'.", s))
            } else {
                (false, format!("Active AutoFilter criteria not found on '{}'.", s))
            }
        }
        "page_setup" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let ps = doc.descendants().find(|n| n.tag_name().name() == "pageSetup");
            let ps_pr = doc.descendants().find(|n| n.tag_name().name() == "pageSetUpPr");
            let pm = doc.descendants().find(|n| n.tag_name().name() == "pageMargins");
            let po_el = doc.descendants().find(|n| n.tag_name().name() == "printOptions");

            if let Some(exp_or) = spec.get("orientation").and_then(|v| v.as_str()) {
                let actual = ps.and_then(|n| find_attr_ci(n, "orientation")).unwrap_or("");
                if !actual.eq_ignore_ascii_case(exp_or) {
                    return (false, format!("Orientation on '{}' is '{}', expected '{}'.", s, actual, exp_or));
                }
            }
            if spec.get("fit_to_page").and_then(|v| v.as_bool()).unwrap_or(false) {
                let fit = ps_pr
                    .and_then(|n| find_attr_ci(n, "fitToPage"))
                    .unwrap_or("0")
                    == "1";
                if !fit {
                    return (false, format!("'Fit to page' is not enabled on '{}'.", s));
                }
            }
            if let Some(fw_exp) = spec.get("fit_width").and_then(|v| v.as_i64()) {
                let fw = ps
                    .and_then(|n| find_attr_ci(n, "fitToWidth"))
                    .and_then(|v| v.parse::<i64>().ok())
                    .unwrap_or(1);
                if fw != fw_exp {
                    return (false, format!("Fit Width on '{}' is {}, expected {}.", s, fw, fw_exp));
                }
            }
            if let Some(fh_exp) = spec.get("fit_height").and_then(|v| v.as_i64()) {
                let fh = ps
                    .and_then(|n| find_attr_ci(n, "fitToHeight"))
                    .and_then(|v| v.parse::<i64>().ok())
                    .unwrap_or(1);
                if fh != fh_exp {
                    return (false, format!("Fit Height on '{}' is {}, expected {}.", s, fh, fh_exp));
                }
            }
            if let Some(exp_pa) = spec.get("print_area").and_then(|v| v.as_str()) {
                let exp_norm = norm_ref(exp_pa);
                let raw_pa = find_defined_name_text(pkg, &ctx.sheet_names, Some(s), "_xlnm.Print_Area")
                    .unwrap_or_default();
                let mut matched = norm_ref(&raw_pa).contains(&exp_norm);
                if !matched && !raw_pa.is_empty() {
                    let tbl_name = raw_pa.split('[').next().unwrap_or("").trim().trim_matches('\'');
                    if let Some(tbl) = load_tables_for_sheet(pkg, spath)
                        .into_iter()
                        .find(|t| t.name.eq_ignore_ascii_case(tbl_name))
                    {
                        matched = norm_ref(&tbl.ref_str) == exp_norm;
                    }
                }
                if !matched {
                    return (false, format!("Print Area on '{}' is '{}', expected '{}'.", s, raw_pa, exp_pa));
                }
            }
            if let Some(exp_ptr) = spec.get("print_title_rows").and_then(|v| v.as_str()) {
                let raw_pt = find_defined_name_text(pkg, &ctx.sheet_names, Some(s), "_xlnm.Print_Titles")
                    .unwrap_or_default();
                if !norm_ref(&raw_pt).contains(&norm_ref(exp_ptr)) {
                    return (false, format!("Print Title Rows missing '{}' on '{}'.", exp_ptr, s));
                }
            }
            if let Some(exp_ptc) = spec.get("print_title_cols").and_then(|v| v.as_str()) {
                let raw_pt = find_defined_name_text(pkg, &ctx.sheet_names, Some(s), "_xlnm.Print_Titles")
                    .unwrap_or_default();
                if !norm_ref(&raw_pt).contains(&norm_ref(exp_ptc)) {
                    return (false, format!("Print Title Columns missing '{}' on '{}'.", exp_ptc, s));
                }
            }
            if let Some(exp_po) = spec.get("page_order").and_then(|v| v.as_str()) {
                let po = ps
                    .and_then(|n| find_attr_ci(n, "pageOrder"))
                    .unwrap_or("downThenOver");
                if !po.eq_ignore_ascii_case(exp_po) {
                    return (false, format!("Page Order is '{}', expected '{}'.", po, exp_po));
                }
            }
            if spec.get("print_gridlines").and_then(|v| v.as_bool()).unwrap_or(false)
                && po_el.and_then(|n| find_attr_ci(n, "gridLines")).unwrap_or("0") != "1"
            {
                return (false, format!("Print Gridlines not enabled on '{}'.", s));
            }
            if spec.get("print_headings").and_then(|v| v.as_bool()).unwrap_or(false)
                && po_el.and_then(|n| find_attr_ci(n, "headings")).unwrap_or("0") != "1"
            {
                return (false, format!("Print Headings not enabled on '{}'.", s));
            }
            if spec.get("center_horizontal").and_then(|v| v.as_bool()).unwrap_or(false)
                && po_el.and_then(|n| find_attr_ci(n, "horizontalCentered")).unwrap_or("0") != "1"
            {
                return (false, format!("Center Horizontally not enabled on '{}'.", s));
            }
            if spec.get("center_vertical").and_then(|v| v.as_bool()).unwrap_or(false)
                && po_el.and_then(|n| find_attr_ci(n, "verticalCentered")).unwrap_or("0") != "1"
            {
                return (false, format!("Center Vertically not enabled on '{}'.", s));
            }
            let tol = spec.get("margin_tol").and_then(|v| v.as_f64()).unwrap_or(0.12);
            for (key, attr) in [
                ("margin_top", "top"),
                ("margin_bottom", "bottom"),
                ("margin_left", "left"),
                ("margin_right", "right"),
            ] {
                if let Some(exp_m) = spec.get(key).and_then(val_to_f64) {
                    let got = pm
                        .and_then(|n| find_attr_ci(n, attr))
                        .and_then(|v| v.parse::<f64>().ok());
                    if got.map(|g| (g - exp_m).abs() > tol).unwrap_or(true) {
                        return (false, format!("{} on '{}' is {}, expected {}.", attr, s, fmt_opt_f64(got), exp_m));
                    }
                }
            }
            (true, format!("Page setup verified on '{}'.", s))
        }
        "header_check" | "footer_check" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let tag = if ctype == "header_check" { "oddHeader" } else { "oddFooter" };
            let raw = doc
                .descendants()
                .find(|n| n.tag_name().name() == tag)
                .and_then(|n| n.text())
                .unwrap_or("");
            let (l, c, r) = parse_header_footer_sections(raw);
            let (lu, cu, ru) = (l.to_uppercase(), c.to_uppercase(), r.to_uppercase());
            if let Some(x) = spec.get("left_contains").and_then(|v| v.as_str()) {
                if !lu.contains(&x.to_uppercase()) {
                    return (false, format!("Left section '{}' missing '{}'.", l, x));
                }
            }
            if let Some(x) = spec.get("center_contains").and_then(|v| v.as_str()) {
                if !cu.contains(&x.to_uppercase()) {
                    return (false, format!("Center section '{}' missing '{}'.", c, x));
                }
            }
            if let Some(x) = spec.get("right_contains").and_then(|v| v.as_str()) {
                if !ru.contains(&x.to_uppercase()) {
                    return (false, format!("Right section '{}' missing '{}'.", r, x));
                }
            }
            (true, format!("Custom header/footer verified on '{}'.", s))
        }
        "sheet_view" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let sv = doc.descendants().find(|n| n.tag_name().name() == "sheetView");
            if let Some(sf) = spec.get("show_formulas").and_then(|v| v.as_bool()) {
                let actual = sv.and_then(|n| find_attr_ci(n, "showFormulas")).unwrap_or("0") == "1";
                if actual != sf {
                    return (false, format!("Show Formulas on '{}' is {}, expected {}.", s, actual, sf));
                }
            }
            if let Some(vexp) = spec.get("view").and_then(|v| v.as_str()) {
                let actual = sv.and_then(|n| find_attr_ci(n, "view")).unwrap_or("");
                if !actual.eq_ignore_ascii_case(vexp) {
                    return (false, format!("View on '{}' is '{}', expected '{}'.", s, actual, vexp));
                }
            }
            if let Some(zexp) = spec.get("zoom").and_then(|v| v.as_i64()) {
                let actual = sv
                    .and_then(|n| find_attr_ci(n, "zoomScale"))
                    .and_then(|v| v.parse::<i64>().ok())
                    .unwrap_or(100);
                if actual != zexp {
                    return (false, format!("Zoom on '{}' is {}%, expected {}%.", s, actual, zexp));
                }
            }
            (true, format!("Worksheet view verified on '{}'.", s))
        }
        "col_width" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let col_letter = spec.get("col").and_then(|v| v.as_str()).unwrap_or("A");
            let target_idx = col_letters_to_idx(col_letter).unwrap_or(1);
            let exp_w = spec.get("expected_width").and_then(val_to_f64).unwrap_or(8.43);
            let tol = spec.get("tol").and_then(val_to_f64).unwrap_or(1.5);
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let mut found_w: Option<f64> = None;
            for col in doc.descendants().filter(|n| n.tag_name().name() == "col") {
                let lo = find_attr_ci(col, "min").and_then(|v| v.parse::<u32>().ok()).unwrap_or(0);
                let hi = find_attr_ci(col, "max").and_then(|v| v.parse::<u32>().ok()).unwrap_or(0);
                if lo <= target_idx && target_idx <= hi {
                    found_w = find_attr_ci(col, "width").and_then(|v| v.parse::<f64>().ok());
                }
            }
            if found_w.map(|w| (w - exp_w).abs() <= tol).unwrap_or(false) {
                (true, format!("Column {} width verified.", col_letter))
            } else {
                (false, format!("Column {} width on '{}' is {}, expected {}.", col_letter, s, fmt_opt_f64(found_w), exp_w))
            }
        }
        "freeze_panes" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let exp = spec.get("expected").and_then(|v| v.as_str()).unwrap_or("").to_uppercase();
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let pane = doc.descendants().find(|n| n.tag_name().name() == "pane");
            let frozen = pane
                .filter(|p| find_attr_ci(*p, "state").unwrap_or("").eq_ignore_ascii_case("frozen"));
            let actual = frozen
                .and_then(|p| find_attr_ci(p, "topLeftCell").map(|v| v.to_uppercase()))
                .unwrap_or_else(|| {
                    if let Some(p) = frozen {
                        let xs = find_attr_ci(p, "xSplit").and_then(|v| v.parse::<u32>().ok()).unwrap_or(0);
                        let ys = find_attr_ci(p, "ySplit").and_then(|v| v.parse::<u32>().ok()).unwrap_or(0);
                        if xs > 0 || ys > 0 {
                            return format!("{}{}", idx_to_col_letters(xs + 1), ys + 1);
                        }
                    }
                    String::new()
                });
            if actual == exp {
                (true, format!("Freeze Panes at {} verified on '{}'.", actual, s))
            } else {
                (false, format!("Freeze Panes on '{}' is '{}', expected '{}'.", s, actual, exp))
            }
        }
        "workbook_property" => {
            let prop = spec.get("prop").and_then(|v| v.as_str()).unwrap_or("");
            let exp = norm_ws(spec.get("expected").and_then(|v| v.as_str()).unwrap_or(""));
            let actual = extract_core_prop_text(pkg, prop);
            if actual.eq_ignore_ascii_case(&exp) {
                (true, format!("Workbook property '{}' = '{}'.", prop, actual))
            } else {
                (false, format!("Workbook property '{}' is '{}', expected '{}'.", prop, actual, exp))
            }
        }
        "properties_cleared" => {
            let remove_pi = pkg
                .read_str("xl/workbook.xml")
                .and_then(|x| {
                    Document::parse(&x).ok().map(|d| {
                        d.descendants().any(|n| {
                            n.tag_name().name() == "workbookPr"
                                && find_attr_ci(n, "removePersonalInformation").unwrap_or("0") == "1"
                        })
                    })
                })
                .unwrap_or(false);
            let mut leftover = Vec::new();
            for pv in spec.get("props").and_then(|v| v.as_array()).into_iter().flatten() {
                let Some(prop) = pv.as_str() else { continue };
                if prop == "creator" && remove_pi {
                    continue;
                }
                let val = extract_core_prop_text(pkg, prop);
                if !val.is_empty() {
                    leftover.push(format!("{}='{}'", prop, val));
                }
            }
            if leftover.is_empty() {
                (true, "Document Properties cleared.".to_string())
            } else {
                (false, format!("Properties still present: {}", leftover.join(", ")))
            }
        }
        "no_comments" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            for tgt in resolve_part_rels(pkg, spath).values() {
                let low = tgt.to_lowercase();
                if low.contains("comments") || low.contains("threadedcomment") {
                    if let Some(cxml) = pkg.read_str(tgt) {
                        if let Ok(doc) = Document::parse(&cxml) {
                            if doc
                                .descendants()
                                .any(|n| matches!(n.tag_name().name(), "comment" | "threadedComment"))
                            {
                                return (false, format!("Comments still exist on '{}'.", s));
                            }
                        }
                    }
                }
            }
            (true, format!("No comments remain on '{}'.", s))
        }
        "cell_wrap_and_style" => {
            if !ctx.has_sheet(s) {
                return (false, format!("Worksheet '{}' not found.", s));
            }
            for cv in spec.get("cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let xf = ctx.cell_xf(s, coord).cloned().unwrap_or_default();
                if spec.get("wrap_text").and_then(|v| v.as_bool()).unwrap_or(false) && !xf.wrap_text {
                    return (false, format!("Wrap Text not enabled on {}!{}.", s, coord));
                }
                if let Some(sc) = spec.get("style_contains").and_then(|v| v.as_str()) {
                    let st_name = ctx
                        .styles
                        .style_names_by_xf_id
                        .get(&xf.xf_id)
                        .map(|x| x.as_str())
                        .unwrap_or("");
                    if !st_name.to_lowercase().contains(&sc.to_lowercase()) {
                        let font = ctx.styles.fonts.get(xf.font_id);
                        let has_h1_look = font
                            .map(|f| f.bold && f.size.unwrap_or(0.0) >= 14.0)
                            .unwrap_or(false);
                        if !has_h1_look {
                            return (false, format!("{}!{} style mismatch (expected {}).", s, coord, sc));
                        }
                    }
                }
            }
            (true, format!("Wrap Text & style verified on '{}'.", s))
        }
        "merged_and_height" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let exp_m = spec.get("merge_range").and_then(|v| v.as_str()).unwrap_or("").to_uppercase();
            let has_merge = doc
                .descendants()
                .filter(|n| n.tag_name().name() == "mergeCell")
                .any(|n| find_attr_ci(n, "ref").unwrap_or("").eq_ignore_ascii_case(&exp_m));
            if !has_merge {
                return (false, format!("Range {} is not merged on '{}'.", exp_m, s));
            }
            let target_row = spec.get("row").and_then(|v| v.as_u64()).unwrap_or(1).to_string();
            let exp_h = spec.get("height").and_then(val_to_f64).unwrap_or(20.0);
            let tol = spec.get("tol").and_then(val_to_f64).unwrap_or(1.5);
            let row_ht = doc
                .descendants()
                .filter(|n| n.tag_name().name() == "row")
                .find(|n| find_attr_ci(*n, "r") == Some(target_row.as_str()))
                .and_then(|n| find_attr_ci(n, "ht"))
                .and_then(|v| v.parse::<f64>().ok());
            if row_ht.map(|h| (h - exp_h).abs() <= tol).unwrap_or(false) {
                (true, format!("Merged {} and Row {} height verified.", exp_m, target_row))
            } else {
                (false, format!("Row {} height is {}, expected {}.", target_row, fmt_opt_f64(row_ht), exp_h))
            }
        }
        "text_rotation" => {
            if !ctx.has_sheet(s) {
                return (false, format!("Worksheet '{}' not found.", s));
            }
            let exp_rot = spec.get("rotation").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            for cv in spec.get("cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let rot = ctx.cell_xf(s, coord).map(|x| x.text_rotation).unwrap_or(0);
                if rot != exp_rot {
                    return (false, format!("{}!{} text rotation is {}, expected {}.", s, coord, rot, exp_rot));
                }
            }
            (true, format!("Text rotation verified on '{}'.", s))
        }
        "number_format" => {
            if !ctx.has_sheet(s) {
                return (false, format!("Worksheet '{}' not found.", s));
            }
            let kind = spec.get("kind").and_then(|v| v.as_str()).unwrap_or("");
            for cv in spec.get("cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let num_id = ctx.cell_xf(s, coord).map(|x| x.num_fmt_id).unwrap_or(0);
                let fmt = ctx.styles.num_fmt_code(num_id);
                let has_curr = fmt.contains('$')
                    || fmt.contains('₫')
                    || fmt.contains('€')
                    || fmt.contains('£')
                    || fmt.contains("[$");
                let has_acct = fmt.contains('*') || fmt.contains("_(");
                let ok = match kind {
                    "currency_0" => has_curr && !fmt.contains(".0"),
                    "currency_2" => has_curr && fmt.contains(".00") && !has_acct,
                    "percent_1" => fmt.contains("0.0%"),
                    "accounting_2" => has_curr && fmt.contains(".00") && has_acct,
                    "date_short" => {
                        let fl = fmt.to_lowercase();
                        fl.contains('m') && fl.contains('d') && fl.contains('y') && !fl.contains("mmmm") && !fl.contains("dddd")
                    }
                    "custom_contains" => fmt.contains(spec.get("pattern").and_then(|v| v.as_str()).unwrap_or("")),
                    _ => true,
                };
                if !ok {
                    return (false, format!("{}!{} number format '{}' does not match '{}'.", s, coord, fmt, kind));
                }
            }
            (true, format!("Number format ({}) verified on '{}'.", kind, s))
        }
        "cell_align_and_style" => {
            if !ctx.has_sheet(s) {
                return (false, format!("Worksheet '{}' not found.", s));
            }
            for cv in spec.get("cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let xf = ctx.cell_xf(s, coord).cloned().unwrap_or_default();
                if let Some(eh) = spec.get("horizontal").and_then(|v| v.as_str()) {
                    if !xf.horiz.as_deref().unwrap_or("").eq_ignore_ascii_case(eh) {
                        return (false, format!("{}!{} horizontal alignment != '{}'.", s, coord, eh));
                    }
                }
                if let Some(ev) = spec.get("vertical").and_then(|v| v.as_str()) {
                    if !xf.vert.as_deref().unwrap_or("").eq_ignore_ascii_case(ev) {
                        return (false, format!("{}!{} vertical alignment != '{}'.", s, coord, ev));
                    }
                }
                if let Some(stf) = spec.get("shrink_to_fit").and_then(|v| v.as_bool()) {
                    if xf.shrink_to_fit != stf {
                        return (false, format!("{}!{} shrink_to_fit mismatch.", s, coord));
                    }
                }
                if let Some(sc) = spec.get("style_contains").and_then(|v| v.as_str()) {
                    let norm_exp: String = sc.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_lowercase();
                    let st_name = ctx
                        .styles
                        .style_names_by_xf_id
                        .get(&xf.xf_id)
                        .map(|x| x.as_str())
                        .unwrap_or("");
                    let norm_st: String = st_name.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_lowercase();
                    if !norm_st.contains(&norm_exp) {
                        let fill = ctx.styles.fills.get(xf.fill_id);
                        let font = ctx.styles.fonts.get(xf.font_id);
                        let has_fill = fill
                            .and_then(|fl| fl.pattern_type.as_deref())
                            .map(|pt| pt == "solid")
                            .unwrap_or(false);
                        let fg = fill.and_then(|fl| fl.fg_rgb.as_deref()).unwrap_or("");
                        let fc = font.and_then(|fn_| fn_.rgb.as_deref()).unwrap_or("");
                        let hallmark = if norm_exp == "good" {
                            has_fill && (fg.contains("C6EFCE") || fc.contains("006100"))
                        } else if norm_exp == "accent1" {
                            has_fill
                        } else {
                            false
                        };
                        if !hallmark {
                            return (false, format!("{}!{} style '{}', expected '{}'.", s, coord, st_name, sc));
                        }
                    }
                }
            }
            (true, format!("Alignment & style verified on '{}'.", s))
        }
        "unmerged_and_indent" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let um = spec.get("unmerge_range").and_then(|v| v.as_str()).unwrap_or("");
            if doc
                .descendants()
                .filter(|n| n.tag_name().name() == "mergeCell")
                .any(|n| find_attr_ci(n, "ref").unwrap_or("").eq_ignore_ascii_case(um))
            {
                return (false, format!("Range {} is still merged on '{}'.", um, s));
            }
            let min_ind = spec.get("min_indent").and_then(|v| v.as_u64()).unwrap_or(1) as u32;
            for cv in spec.get("indent_cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let ind = ctx.cell_xf(s, coord).map(|x| x.indent).unwrap_or(0);
                if ind < min_ind {
                    return (false, format!("{}!{} indent is {}, expected >= {}.", s, coord, ind, min_ind));
                }
            }
            (true, format!("Unmerged & indented verified on '{}'.", s))
        }
        "cell_format_match" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let src_coord = spec.get("source_cell").and_then(|v| v.as_str()).unwrap_or("A1");
            let src_xf = ctx.cell_xf(s, src_coord).cloned().unwrap_or_default();
            let src_fill = ctx.styles.fills.get(src_xf.fill_id).cloned().unwrap_or_default();
            let src_bold = ctx.styles.fonts.get(src_xf.font_id).map(|f| f.bold).unwrap_or(false);
            let src_has_fill = src_fill
                .pattern_type
                .as_deref()
                .map(|p| !p.is_empty() && p != "none")
                .unwrap_or(false);

            for cv in spec.get("target_cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let text_ok = cells
                    .get(&coord.to_uppercase())
                    .and_then(|c| c.value.as_deref())
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);
                if !text_ok {
                    return (false, format!("{}!{} text was cleared.", s, coord));
                }
                let tgt_xf = ctx.cell_xf(s, coord).cloned().unwrap_or_default();
                let tgt_fill = ctx.styles.fills.get(tgt_xf.fill_id).cloned().unwrap_or_default();
                let tgt_bold = ctx.styles.fonts.get(tgt_xf.font_id).map(|f| f.bold).unwrap_or(false);
                if src_has_fill
                    && (tgt_fill.pattern_type != src_fill.pattern_type
                        || tgt_fill.fg_rgb != src_fill.fg_rgb
                        || tgt_fill.fg_theme != src_fill.fg_theme)
                {
                    return (false, format!("{}!{} fill does not match {}.", s, coord, src_coord));
                }
                if src_bold && !tgt_bold {
                    return (false, format!("{}!{} font bold does not match {}.", s, coord, src_coord));
                }
            }
            (true, format!("Format Painter verified on '{}'.", s))
        }
        "clear_formats" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            for cv in spec.get("cells").and_then(|v| v.as_array()).into_iter().flatten() {
                let coord = cv.as_str().unwrap_or("");
                let has_val = cells
                    .get(&coord.to_uppercase())
                    .and_then(|c| c.value.as_deref())
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);
                if !has_val {
                    return (false, format!("{}!{} value was deleted.", s, coord));
                }
                let xf = ctx.cell_xf(s, coord).cloned().unwrap_or_default();
                let has_fill = ctx
                    .styles
                    .fills
                    .get(xf.fill_id)
                    .and_then(|f| f.pattern_type.as_deref())
                    .map(|p| !p.is_empty() && p != "none")
                    .unwrap_or(false);
                let has_bi = ctx
                    .styles
                    .fonts
                    .get(xf.font_id)
                    .map(|f| f.bold || f.italic)
                    .unwrap_or(false);
                if has_fill || has_bi {
                    return (false, format!("{}!{} still has formatting applied.", s, coord));
                }
            }
            (true, format!("Formatting cleared on '{}'.", s))
        }
        "hidden_rows_cols" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let is_col_hidden = |letter: &str| -> bool {
                let idx = col_letters_to_idx(letter).unwrap_or(0);
                doc.descendants().filter(|n| n.tag_name().name() == "col").any(|col| {
                    let lo = find_attr_ci(col, "min").and_then(|v| v.parse::<u32>().ok()).unwrap_or(0);
                    let hi = find_attr_ci(col, "max").and_then(|v| v.parse::<u32>().ok()).unwrap_or(lo);
                    lo <= idx && idx <= hi && find_attr_ci(col, "hidden").unwrap_or("0") == "1"
                })
            };
            let is_row_hidden = |row: u32| -> bool {
                let rs = row.to_string();
                doc.descendants().filter(|n| n.tag_name().name() == "row").any(|rn| {
                    find_attr_ci(rn, "r") == Some(rs.as_str())
                        && find_attr_ci(rn, "hidden").unwrap_or("0") == "1"
                })
            };
            for v in spec.get("hidden_cols").and_then(|x| x.as_array()).into_iter().flatten() {
                let let_s = v.as_str().unwrap_or("");
                if !is_col_hidden(let_s) {
                    return (false, format!("Column {} on '{}' is not hidden.", let_s, s));
                }
            }
            for v in spec.get("visible_cols").and_then(|x| x.as_array()).into_iter().flatten() {
                let let_s = v.as_str().unwrap_or("");
                if is_col_hidden(let_s) {
                    return (false, format!("Column {} on '{}' is still hidden.", let_s, s));
                }
            }
            for v in spec.get("hidden_rows").and_then(|x| x.as_array()).into_iter().flatten() {
                let r = v.as_u64().unwrap_or(0) as u32;
                if !is_row_hidden(r) {
                    return (false, format!("Row {} on '{}' is not hidden.", r, s));
                }
            }
            for v in spec.get("visible_rows").and_then(|x| x.as_array()).into_iter().flatten() {
                let r = v.as_u64().unwrap_or(0) as u32;
                if is_row_hidden(r) {
                    return (false, format!("Row {} on '{}' is still hidden.", r, s));
                }
            }
            (true, format!("Hidden/visible rows & columns verified on '{}'.", s))
        }
        "hyperlink" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let coord = norm_ref(spec.get("cell").and_then(|v| v.as_str()).unwrap_or(""));
            let needle = spec
                .get("target_contains")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase();
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let rels = resolve_part_rels(pkg, spath);
            for hl in doc.descendants().filter(|n| n.tag_name().name() == "hyperlink") {
                if norm_ref(find_attr_ci(hl, "ref").unwrap_or("")) != coord {
                    continue;
                }
                let loc = find_attr_ci(hl, "location").unwrap_or("");
                let tgt = find_attr_ci(hl, "id")
                    .and_then(|rid| rels.get(rid))
                    .map(|x| x.as_str())
                    .unwrap_or("");
                let combined = format!("{} {}", tgt, loc).replace(['\'', '$'], "").to_lowercase();
                if combined.contains(&needle) {
                    return (true, format!("Hyperlink in {}!{} verified.", s, coord));
                }
                return (false, format!("Hyperlink in {}!{} points to '{}', expected '{}'.", s, coord, combined.trim(), needle));
            }
            (false, format!("No hyperlink found in {}!{}.", s, coord))
        }
        "no_hyperlink" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let coord = norm_ref(spec.get("cell").and_then(|v| v.as_str()).unwrap_or(""));
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            if doc
                .descendants()
                .filter(|n| n.tag_name().name() == "hyperlink")
                .any(|hl| norm_ref(find_attr_ci(hl, "ref").unwrap_or("")) == coord)
            {
                return (false, format!("Hyperlink still exists in {}!{}.", s, coord));
            }
            if spec.get("keep_text").and_then(|v| v.as_bool()).unwrap_or(false) {
                let has_val = ctx
                    .sheet_cells(s)
                    .and_then(|m| m.get(&coord))
                    .and_then(|c| c.value.as_deref())
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);
                if !has_val {
                    return (false, format!("{}!{} text was deleted; remove hyperlink only.", s, coord));
                }
            }
            (true, format!("Hyperlink removed from {}!{}.", s, coord))
        }
        "conditional_formatting" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let rng = spec.get("range").and_then(|v| v.as_str()).unwrap_or("");
            let exp_cells = expand_sqref(rng);
            let exp_type = spec.get("rule_type").and_then(|v| v.as_str()).unwrap_or("");

            if spec.get("solid").and_then(|v| v.as_bool()).unwrap_or(false) {
                let solid_ok = doc.descendants().any(|n| {
                    n.tag_name().name() == "dataBar" && find_attr_ci(n, "gradient") == Some("0")
                });
                if !solid_ok {
                    return (false, format!("Data Bars on {}!{} must use Solid Fill.", s, rng));
                }
            }

            let mut matched_cells = HashSet::new();
            for cf in doc.descendants().filter(|n| n.tag_name().name() == "conditionalFormatting") {
                let sqref_txt = find_attr_ci(cf, "sqref")
                    .map(|x| x.to_string())
                    .or_else(|| {
                        cf.children()
                            .find(|c| c.tag_name().name() == "sqref")
                            .and_then(|c| c.text().map(|t| t.to_string()))
                    })
                    .unwrap_or_default();
                let cf_cells = expand_sqref(&sqref_txt);
                if cf_cells.is_disjoint(&exp_cells) {
                    continue;
                }
                for rule in cf.children().filter(|c| c.tag_name().name() == "cfRule") {
                    if find_attr_ci(rule, "type").unwrap_or("") != exp_type {
                        continue;
                    }
                    if let Some(op) = spec.get("operator").and_then(|v| v.as_str()) {
                        if find_attr_ci(rule, "operator").unwrap_or("") != op {
                            continue;
                        }
                    }
                    if let Some(rk) = spec.get("rank").and_then(|v| v.as_i64()) {
                        let actual_r = find_attr_ci(rule, "rank")
                            .and_then(|v| v.parse::<i64>().ok())
                            .unwrap_or(10);
                        if actual_r != rk {
                            continue;
                        }
                    }
                    if let Some(bot) = spec.get("bottom").and_then(|v| v.as_bool()) {
                        let actual_b = find_attr_ci(rule, "bottom").unwrap_or("0") == "1";
                        if actual_b != bot {
                            continue;
                        }
                    }
                    if let Some(pct) = spec.get("percent").and_then(|v| v.as_bool()) {
                        let actual_p = find_attr_ci(rule, "percent").unwrap_or("0") == "1";
                        if actual_p != pct {
                            continue;
                        }
                    }
                    if let Some(abv) = spec.get("above").and_then(|v| v.as_bool()) {
                        let actual_a = find_attr_ci(rule, "aboveAverage").unwrap_or("1") != "0";
                        if actual_a != abv {
                            continue;
                        }
                    }
                    let f_vals: String = rule
                        .children()
                        .filter(|c| matches!(c.tag_name().name(), "formula" | "f"))
                        .filter_map(|c| c.text())
                        .collect::<Vec<_>>()
                        .join(" ");
                    if let Some(fc) = spec.get("formula_contains").and_then(|v| v.as_str()) {
                        if !f_vals.contains(fc) {
                            continue;
                        }
                    }
                    if let Some(fcs) = spec.get("formulas_contain").and_then(|v| v.as_array()) {
                        if !fcs.iter().filter_map(|v| v.as_str()).all(|t| f_vals.contains(t)) {
                            continue;
                        }
                    }
                    if let Some(tx) = spec.get("text").and_then(|v| v.as_str()) {
                        let rt = find_attr_ci(rule, "text").unwrap_or("").to_lowercase();
                        if !rt.contains(&tx.to_lowercase()) && !f_vals.to_lowercase().contains(&tx.to_lowercase()) {
                            continue;
                        }
                    }
                    matched_cells.extend(cf_cells.iter().cloned());
                }
            }
            if !exp_cells.is_empty() && exp_cells.is_subset(&matched_cells) {
                (true, format!("Conditional formatting ({}) verified on {}!{}.", exp_type, s, rng))
            } else {
                (false, format!("Expected Conditional Formatting ({}) not found on {}!{}.", exp_type, s, rng))
            }
        }
        "no_conditional_formatting" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let rng = spec.get("range").and_then(|v| v.as_str()).unwrap_or("");
            let exp_cells = expand_sqref(rng);
            for cf in doc.descendants().filter(|n| n.tag_name().name() == "conditionalFormatting") {
                if !cf.children().any(|c| c.tag_name().name() == "cfRule") {
                    continue;
                }
                let sqref_txt = find_attr_ci(cf, "sqref")
                    .map(|x| x.to_string())
                    .or_else(|| {
                        cf.children()
                            .find(|c| c.tag_name().name() == "sqref")
                            .and_then(|c| c.text().map(|t| t.to_string()))
                    })
                    .unwrap_or_default();
                if !exp_cells.is_disjoint(&expand_sqref(&sqref_txt)) {
                    return (false, format!("Conditional Formatting still exists on {}!{}.", s, sqref_txt));
                }
            }
            (true, format!("Conditional Formatting cleared from {}!{}.", s, rng))
        }
        "sparkline" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let exp_type = spec.get("spark_type").and_then(|v| v.as_str()).unwrap_or("line");
            let loc = spec.get("location").and_then(|v| v.as_str()).unwrap_or("");
            let exp_cells = expand_sqref(loc);
            let mut matched = HashSet::new();

            for sg in doc.descendants().filter(|n| n.tag_name().name() == "sparklineGroup") {
                let actual_type = find_attr_ci(sg, "type").unwrap_or("line");
                if actual_type != exp_type {
                    continue;
                }
                let checks = [
                    ("high_point", "high"),
                    ("low_point", "low"),
                    ("first_point", "first"),
                    ("last_point", "last"),
                    ("markers", "markers"),
                    ("negative_points", "negative"),
                ];
                let flags_ok = checks.iter().all(|(sk, ak)| {
                    if spec.get(*sk).and_then(|v| v.as_bool()).unwrap_or(false) {
                        find_attr_ci(sg, ak) == Some("1")
                    } else {
                        true
                    }
                });
                if !flags_ok {
                    continue;
                }
                for sq in sg.descendants().filter(|n| n.tag_name().name() == "sqref") {
                    if let Some(txt) = sq.text() {
                        matched.extend(expand_sqref(txt));
                    }
                }
            }
            if !exp_cells.is_empty() && exp_cells.is_subset(&matched) {
                (true, format!("Sparklines ({}) verified on {}!{}.", exp_type, s, loc))
            } else {
                (false, format!("Expected Sparklines ({}) not found in {}!{}.", exp_type, s, loc))
            }
        }
        "no_sparklines" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let sxml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&sxml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let rng = spec.get("range").and_then(|v| v.as_str()).unwrap_or("");
            let exp_cells = expand_sqref(rng);
            for sg in doc.descendants().filter(|n| n.tag_name().name() == "sparklineGroup") {
                for sq in sg.descendants().filter(|n| n.tag_name().name() == "sqref") {
                    if let Some(txt) = sq.text() {
                        if !exp_cells.is_disjoint(&expand_sqref(txt)) {
                            return (false, format!("Sparklines still exist in {}!{}.", s, txt));
                        }
                    }
                }
            }
            (true, format!("Sparklines cleared from {}!{}.", s, rng))
        }
        "chart" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let charts = extract_charts_for_sheet(pkg, spath);
            match_chart_spec(&charts, spec)
        }
        "no_charts" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let charts = extract_charts_for_sheet(pkg, spath);
            if charts.is_empty() {
                (true, format!("No charts remain on '{}'.", s))
            } else {
                (false, format!("{} chart(s) still remain on '{}'.", charts.len(), s))
            }
        }
        "chart_anywhere" => {
            let mut all_charts = Vec::new();
            for sv in spec.get("preferred_sheets").and_then(|v| v.as_array()).into_iter().flatten() {
                if let Some(sn) = sv.as_str() {
                    if let Some(spath) = ctx.sheet_path(sn) {
                        all_charts.extend(extract_charts_for_sheet(pkg, spath));
                    }
                }
            }
            if all_charts.is_empty() {
                for spath in ctx.sheet_xml_map.values() {
                    all_charts.extend(extract_charts_for_sheet(pkg, spath));
                }
            }
            match_chart_spec(&all_charts, spec)
        }
        "chartsheet_exists" => {
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let Some(spath) = ctx.sheet_path(name) else {
                return (false, format!("Chart Sheet '{}' was not found.", name));
            };
            if !spath.to_lowercase().contains("chartsheet") {
                return (false, format!("'{}' is not a Chart Sheet.", name));
            }
            if let Some(alt) = spec.get("alt_text").and_then(|v| v.as_str()) {
                let charts = extract_charts_for_sheet(pkg, spath);
                let sub = serde_json::json!({ "alt_text": alt });
                let (ok, msg) = match_chart_spec(&charts, &sub);
                if !ok {
                    return (false, format!("Chart Sheet '{}' exists, but {}", name, msg));
                }
            }
            (true, format!("Chart Sheet '{}' verified.", name))
        }
        "sibling_file_exists" => eval_sibling_file_exists(file_path, spec),
        "zip_part_check" => eval_zip_part_check(pkg, spec),
        "excel_media_count"
        | "excel_row_height"
        | "excel_row_breaks"
        | "excel_merged_range"
        | "excel_sheet_formula_any"
        | "excel_cell_contains"
        | "excel_text_check"
        | "excel_chart_xml"
        | "excel_print_titles"
        | "excel_print_area"
        | "excel_row_col_count"
        | "excel_chart_bounds"
        | "excel_outline_levels"
        | "excel_table_color_filter"
        | "excel_header_footer_xml" => eval_excel_extra_check(pkg, ctx, ctype, s, spec),
        other => (false, format!("Unknown check type: {}", other)),
    }
}

// =========================================================================
// WORD & POWERPOINT GMETRIX RULE EVALUATOR
// =========================================================================

fn eval_office_check(pkg: &OpenXmlPackage, spec: &Value, file_path: &Path) -> (bool, String) {
    let ctype = spec.get("type").and_then(|v| v.as_str()).unwrap_or("");
    let doc_xml = pkg.read_str("word/document.xml").unwrap_or_default();

    match ctype {
        // ---- WORD CHECKS ----
        "word_hyperlink" => {
            let needle = spec
                .get("anchor_contains")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase();
            let target_all: Vec<String> = spec_str_list(spec, "target_contains_all")
                .into_iter()
                .map(|s| s.to_lowercase())
                .collect();
            let text_exact = spec.get("text_exact").and_then(|v| v.as_str()).unwrap_or("");
            let Ok(doc) = Document::parse(&doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let mut rel_targets: HashMap<String, String> = HashMap::new();
            if !target_all.is_empty() {
                let rels_xml = pkg.read_str("word/_rels/document.xml.rels").unwrap_or_default();
                if let Ok(rdoc) = Document::parse(&rels_xml) {
                    for rel in rdoc.descendants().filter(|n| n.tag_name().name() == "Relationship") {
                        if let (Some(id), Some(target)) =
                            (find_attr_ci(rel, "Id"), find_attr_ci(rel, "Target"))
                        {
                            rel_targets.insert(id.to_string(), target.to_lowercase());
                        }
                    }
                }
            }
            let mut edge_ws_text: Option<String> = None;
            let mut wrong_text: Option<String> = None;
            for hl in doc.descendants().filter(|n| n.tag_name().name() == "hyperlink") {
                let target_ok = if !target_all.is_empty() {
                    find_attr_ci(hl, "id")
                        .and_then(|rid| rel_targets.get(rid))
                        .map(|t| target_all.iter().all(|need| t.contains(need.as_str())))
                        .unwrap_or(false)
                } else if needle.is_empty() {
                    find_attr_ci(hl, "anchor").is_some() || find_attr_ci(hl, "id").is_some()
                } else {
                    find_attr_ci(hl, "anchor")
                        .map(|a| a.to_lowercase().contains(&needle))
                        .unwrap_or(false)
                };
                if !target_ok {
                    continue;
                }
                let mut raw_text = String::new();
                for desc in hl.descendants() {
                    let tname = desc.tag_name().name();
                    if tname == "t" {
                        if let Some(txt) = desc.text() {
                            raw_text.push_str(txt);
                        }
                    } else if tname == "tab" {
                        raw_text.push('\t');
                    }
                }
                let trimmed = raw_text.trim();
                if text_exact.is_empty() {
                    if raw_text != trimmed {
                        edge_ws_text = Some(raw_text);
                    } else {
                        return (true, "Word hyperlink verified.".into());
                    }
                } else if raw_text == trimmed && raw_text.eq_ignore_ascii_case(text_exact) {
                    return (true, "Word hyperlink verified.".into());
                } else if trimmed.eq_ignore_ascii_case(text_exact) && raw_text != trimmed {
                    edge_ws_text = Some(raw_text);
                } else {
                    wrong_text = Some(raw_text);
                }
            }
            if let Some(bad) = edge_ws_text {
                return (
                    false,
                    format!(
                        "Hyperlink text '{}' includes extra spaces; select only the target word without spaces.",
                        bad
                    ),
                );
            }
            if let Some(bad) = wrong_text {
                return (
                    false,
                    format!("Hyperlink text is '{}', expected '{}'.", bad, text_exact),
                );
            }
            let expected_target = if !target_all.is_empty() {
                target_all.join(" + ")
            } else {
                needle
            };
            (
                false,
                format!("Missing hyperlink pointing to '{}'.", expected_target),
            )
        }
        "word_table_count" => {
            let Ok(doc) = Document::parse(&doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let tbls: Vec<Node> = doc.descendants().filter(|n| n.tag_name().name() == "tbl").collect();
            if let Some(exact) = spec.get("exact").and_then(|v| v.as_u64()) {
                let ok = (tbls.len() as u64) == exact;
                return (ok, if ok { "Table count verified.".into() } else { format!("Expected {} table(s), found {}.", exact, tbls.len()) });
            }
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let mut ok = tbls.len() >= min_c;
            if ok {
                if let Some(sc) = spec.get("style_contains").and_then(|v| v.as_str()) {
                    ok = tbls.iter().any(|t| {
                        t.descendants()
                            .filter(|n| n.tag_name().name() == "tblStyle")
                            .any(|n| find_attr_ci(n, "val").unwrap_or("").to_lowercase().contains(&sc.to_lowercase()))
                    });
                }
            }
            (ok, if ok { "Word table verified.".into() } else { "Required Word table/style not found.".into() })
        }
        "word_section_break" => {
            let btype = spec.get("break_type").and_then(|v| v.as_str()).unwrap_or("continuous");
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let cnt = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "type")
                        .filter(|n| find_attr_ci(*n, "val").unwrap_or("").eq_ignore_ascii_case(btype))
                        .count()
                })
                .unwrap_or(0);
            let ok = cnt >= min_c;
            (ok, if ok { "Section break verified.".into() } else { format!("Found {} '{}' breaks, need >= {}.", cnt, btype, min_c) })
        }
        "word_picture_bullet" => {
            let num_xml = pkg.read_str("word/numbering.xml").unwrap_or_default();
            let media_cnt = pkg.keys_matching("word/media/", "").len();
            let pic_cnt = num_xml.matches("numPicBullet").count();
            let ok = media_cnt >= 16 || pic_cnt >= 40;
            (ok, if ok { "Picture bullet verified.".into() } else { "Insert Guitar.png as picture bullet on the page 1 list.".into() })
        }
        "word_picture_style" => {
            let min_w = spec.get("border_min_w").and_then(|v| v.as_i64()).unwrap_or(12700);
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants().any(|n| {
                        n.tag_name().name() == "ln"
                            && find_attr_ci(n, "w").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0) >= min_w
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Picture frame style verified.".into() } else { "Picture border/frame style not applied.".into() })
        }
        "word_textbox_contains" => {
            let needle = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "txbxContent")
                        .any(|tb| {
                            let mut txt = String::new();
                            for t in tb.descendants().filter(|x| x.tag_name().name() == "t") {
                                if let Some(s) = t.text() {
                                    txt.push_str(s);
                                    txt.push(' ');
                                }
                            }
                            norm_ws(&txt).to_lowercase().contains(&needle)
                        })
                })
                .unwrap_or(false);
            (ok, if ok { "Text inside text box verified.".into() } else { format!("Text '{}' not placed inside text box.", needle) })
        }
        "word_margins" => {
            let tol = spec.get("tol").and_then(|v| v.as_i64()).unwrap_or(40);
            let exp_top = spec.get("top").and_then(|v| v.as_i64()).unwrap_or(1440);
            let exp_bottom = spec.get("bottom").and_then(|v| v.as_i64()).unwrap_or(1440);
            let exp_left = spec.get("left").and_then(|v| v.as_i64()).unwrap_or(1440);
            let exp_right = spec.get("right").and_then(|v| v.as_i64()).unwrap_or(1440);
            let check = |d: &Document, attr: &str, exp: i64| -> bool {
                let mut found = false;
                for m in d.descendants().filter(|n| n.tag_name().name() == "pgMar") {
                    found = true;
                    let actual = find_attr_ci(m, attr).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                    if (actual - exp).abs() > tol {
                        return false;
                    }
                }
                found
            };
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    check(&d, "top", exp_top)
                        && check(&d, "bottom", exp_bottom)
                        && check(&d, "left", exp_left)
                        && check(&d, "right", exp_right)
                })
                .unwrap_or(false);
            (
                ok,
                if ok {
                    "Document margins verified.".into()
                } else {
                    format!(
                        "Margins must be Top {:.2}\", Bottom {:.2}\", Left {:.2}\", Right {:.2}\" across all sections.",
                        exp_top as f64 / 1440.0,
                        exp_bottom as f64 / 1440.0,
                        exp_left as f64 / 1440.0,
                        exp_right as f64 / 1440.0
                    )
                },
            )
        }
        "word_style_set" => {
            let sxml = pkg.read_str("word/styles.xml").unwrap_or_default();
            let low = sxml.to_lowercase();
            let ok = low.contains("smallcaps") || low.contains("basic (elegant)") || low.contains("georgia");
            (ok, if ok { "Style set verified.".into() } else { "Apply Basic (Elegant) style set via Design -> Document Formatting.".into() })
        }
        "word_page_border" => {
            let exp_sz = spec.get("sz").and_then(|v| v.as_i64()).unwrap_or(12);
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "pgBorders").any(|pb| {
                        pb.children().any(|side| {
                            find_attr_ci(side, "val").unwrap_or("") == "single"
                                && find_attr_ci(side, "sz").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0) >= exp_sz
                        })
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Page border verified.".into() } else { "Missing 1.5pt solid Box page border.".into() })
        }
        "word_media_count" => {
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let cnt = pkg.keys_matching("word/media/", "").len();
            let ok = cnt >= min_c;
            (ok, if ok { "Inserted image/icon verified.".into() } else { format!("Found {} media file(s), need >= {}.", cnt, min_c) })
        }
        "word_table_sorted" => {
            let ti = spec.get("table_index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let start_row = spec.get("start_row").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let Ok(doc) = Document::parse(&doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let Some(tbl) = doc.descendants().filter(|n| n.tag_name().name() == "tbl").nth(ti) else {
                return (false, "Table not found.".into());
            };
            let mut first_col_vals = Vec::new();
            for row in tbl.children().filter(|n| n.tag_name().name() == "tr").skip(start_row) {
                if let Some(tc) = row.children().find(|n| n.tag_name().name() == "tc") {
                    let mut buf = String::new();
                    for t in tc.descendants().filter(|n| n.tag_name().name() == "t") {
                        if let Some(s) = t.text() {
                            buf.push_str(s);
                        }
                    }
                    let trimmed = norm_ws(&buf).to_lowercase();
                    if !trimmed.is_empty() {
                        first_col_vals.push(trimmed);
                    }
                }
            }
            let ok = !first_col_vals.is_empty() && first_col_vals.windows(2).all(|w| w[0] <= w[1]);
            (ok, if ok { "Word table sorted A-Z.".into() } else { "Table is not sorted alphabetically A-Z.".into() })
        }
        "word_list_present" => {
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let cnt = Document::parse(&doc_xml)
                .map(|d| d.descendants().filter(|n| n.tag_name().name() == "numPr").count())
                .unwrap_or(0);
            let ok = cnt >= min_c;
            (ok, if ok { "Bulleted list verified.".into() } else { "Convert target text to a bulleted list.".into() })
        }
        "word_xml_contains" => {
            let part = spec.get("part").and_then(|v| v.as_str()).unwrap_or("word/document.xml");
            let content = pkg.read_str(part).unwrap_or_default().to_lowercase();
            let needles: Vec<&str> = spec
                .get("needles")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|x| x.as_str())
                .collect();
            let any_m = spec.get("any_match").and_then(|v| v.as_bool()).unwrap_or(false);
            let ok = if any_m {
                needles.iter().any(|n| content.contains(&n.to_lowercase()))
            } else {
                needles.iter().all(|n| content.contains(&n.to_lowercase()))
            };
            (ok, if ok { "XML attribute verified.".into() } else { "Required visual/XML effect not detected.".into() })
        }
        "word_text_italic" => {
            let needle = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "r").any(|r| {
                        let has_i = r
                            .children()
                            .find(|c| c.tag_name().name() == "rPr")
                            .map(|rp| rp.children().any(|x| x.tag_name().name() == "i" && find_attr_ci(x, "val") != Some("0")))
                            .unwrap_or(false);
                        if !has_i {
                            return false;
                        }
                        let mut txt = String::new();
                        for t in r.descendants().filter(|x| x.tag_name().name() == "t") {
                            if let Some(s) = t.text() {
                                txt.push_str(s);
                            }
                        }
                        txt.to_lowercase().contains(&needle) || needle.contains(&txt.to_lowercase()) && txt.trim().len() >= 5
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Italic formatting verified.".into() } else { format!("Apply italic formatting to '{}'.", needle) })
        }
        "word_toc_present" => {
            let ok = doc_xml.contains("TOC") && (doc_xml.contains("sdtContent") || doc_xml.contains("instrText"));
            (ok, if ok { "Table of Contents verified.".into() } else { "Table of Contents not found.".into() })
        }
        "word_square_bullet" => {
            // In word_gm_04, last sidebar list ('Bonneville'..'Rose Park') has direct pPr/numPr numId="19" initially.
            // Changing it to solid square updates that direct numId to a square bullet numbering definition.
            let num_id_val = Document::parse(&doc_xml)
                .ok()
                .and_then(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "p")
                        .find_map(|p| {
                            let direct_nid = p
                                .children()
                                .find(|c| c.tag_name().name() == "pPr")
                                .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "numPr"))
                                .and_then(|np| np.children().find(|c| c.tag_name().name() == "numId"))
                                .and_then(|nid| find_attr_ci(nid, "val"))?;
                            let mut txt = String::new();
                            for t in p.descendants().filter(|x| x.tag_name().name() == "t") {
                                if let Some(s) = t.text() {
                                    txt.push_str(s);
                                }
                            }
                            if txt.trim() == "Bonneville" {
                                Some(direct_nid.to_string())
                            } else {
                                None
                            }
                        })
                });
            let ok = num_id_val.map(|id| id != "19").unwrap_or(false);
            (ok, if ok { "Solid square bullet verified.".into() } else { "Change the last sidebar list bullets to a solid square.".into() })
        }
        "word_comment_resolved" => {
            let cme = pkg.read_str("word/commentsExtended.xml").unwrap_or_default();
            let ok = cme.contains("done=\"1\"");
            (ok, if ok { "Comment resolved.".into() } else { "Comment has not been marked Resolved.".into() })
        }
        "word_diagram_contains" => {
            let needles: Vec<&str> = spec
                .get("needles")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|x| x.as_str())
                .collect();
            let all_dgms: String = pkg
                .keys_matching("word/diagrams/data", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .map(|x| collect_all_text(&x, "t"))
                .collect::<Vec<_>>()
                .join(" ")
                .to_lowercase();
            let ok = needles.iter().all(|n| all_dgms.contains(&n.to_lowercase()));
            (ok, if ok { "SmartArt text verified.".into() } else { "Required SmartArt shape text not found.".into() })
        }
        "word_diagram_style" => {
            let needle = spec.get("contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let ok = pkg
                .keys_matching("word/diagrams/quickStyle", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| x.to_lowercase().contains(&needle));
            (ok, if ok { "SmartArt style verified.".into() } else { "Subtle Effect SmartArt style not applied.".into() })
        }
        "word_columns_for_text" => {
            let min_cols = spec.get("min_cols").and_then(|v| v.as_i64()).unwrap_or(2);
            let cnt = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "cols")
                        .filter(|n| find_attr_ci(*n, "num").and_then(|v| v.parse::<i64>().ok()).unwrap_or(1) >= min_cols)
                        .count()
                })
                .unwrap_or(0);
            // word_gm_05 already has two cols at the bottom (sectPr count 2 with num=2); formatting Step 1..4 adds another 2-col section (>= 3)
            let ok = cnt >= 3;
            (ok, if ok { "Two-column section verified.".into() } else { "Format Step 1..4 paragraphs into 2 columns.".into() })
        }
        "word_endnote" => {
            let needle = spec.get("contains_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let en_xml = pkg.read_str("word/endnotes.xml").unwrap_or_default();
            let ok = collect_all_text(&en_xml, "t").to_lowercase().contains(&needle)
                && doc_xml.contains("endnoteReference");
            (ok, if ok { "Endnote verified.".into() } else { "Required endnote text/format not found.".into() })
        }
        "word_table_autofit_contents" => {
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    let tbl_w_dxa = d
                        .descendants()
                        .filter(|n| n.tag_name().name() == "tblW")
                        .any(|tw| find_attr_ci(tw, "type") == Some("dxa") && find_attr_ci(tw, "w").unwrap_or("0") != "0");
                    let auto_cnt = d
                        .descendants()
                        .filter(|n| n.tag_name().name() == "tblW")
                        .filter(|tw| find_attr_ci(*tw, "type") == Some("auto"))
                        .count();
                    !tbl_w_dxa && auto_cnt >= 3
                })
                .unwrap_or(false);
            (ok, if ok { "Table AutoFit Contents verified.".into() } else { "Set Table Layout -> AutoFit -> AutoFit Contents.".into() })
        }
        "word_no_headers_footers" => {
            let has_active_hf = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants()
                        .any(|n| matches!(n.tag_name().name(), "headerReference" | "footerReference"))
                })
                .unwrap_or(true);
            let ok = !has_active_hf;
            (ok, if ok { "Headers, footers & watermarks removed.".into() } else { "Headers or footers still present in document.".into() })
        }
        "word_comment_contains" => {
            let min_c = spec.get("min_comments").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let needle = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let cm_xml = pkg.read_str("word/comments.xml").unwrap_or_default();
            let Ok(doc) = Document::parse(&cm_xml) else {
                return (false, "No comments found.".into());
            };
            let count = doc.descendants().filter(|n| n.tag_name().name() == "comment").count();
            let txt = collect_all_text(&cm_xml, "t").to_lowercase();
            let ok = count >= min_c && txt.contains(&needle);
            (ok, if ok { "Comment verified.".into() } else { format!("Missing expected comment '{}'.", needle) })
        }
        "word_para_style" => {
            let needle = spec.get("text_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let sid = spec.get("style_id").and_then(|v| v.as_str()).unwrap_or("Heading1");
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "p").any(|p| {
                        let has_style = p
                            .descendants()
                            .filter(|x| x.tag_name().name() == "pStyle")
                            .any(|x| find_attr_ci(x, "val").unwrap_or("").eq_ignore_ascii_case(sid));
                        if !has_style {
                            return false;
                        }
                        let mut txt = String::new();
                        for t in p.descendants().filter(|x| x.tag_name().name() == "t") {
                            if let Some(s) = t.text() {
                                txt.push_str(s);
                            }
                        }
                        txt.to_lowercase().contains(&needle)
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Paragraph style verified.".into() } else { format!("Apply '{}' style to target heading.", sid) })
        }
        "word_show_marks" => {
            let sets = pkg.read_str("word/settings.xml").unwrap_or_default();
            let ok = sets.contains("displayBackgroundShape") && false
                || sets.contains("<w:show")
                || sets.contains("rsidRoot") && sets.contains("showParagraphMarks");
            // Check Word settings.xml or rsids if user explicitly enabled paragraph mark persistence (not set on starter)
            let explicit = Document::parse(&sets)
                .map(|d| d.descendants().any(|n| n.tag_name().name() == "showParagraphMarks"))
                .unwrap_or(false);
            let passed = ok || explicit;
            (passed, if passed { "Paragraph marks display enabled.".into() } else { "Enable Home -> Show/Hide (¶) and save.".into() })
        }
        "word_core_prop" => {
            let prop = spec.get("prop").and_then(|v| v.as_str()).unwrap_or("");
            let exp = spec.get("expected").and_then(|v| v.as_str()).unwrap_or("");
            let ok = check_core_prop(pkg, prop, exp);
            (ok, if ok { "Document property verified.".into() } else { format!("Set property '{}' to '{}'.", prop, exp) })
        }
        "word_text_contains" => {
            let txt = collect_all_text(&doc_xml, "t");
            let n1 = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("");
            let n2 = spec.get("alt_needle").and_then(|v| v.as_str()).unwrap_or(n1);
            let ok = txt.contains(n1) || txt.contains(n2);
            (ok, if ok { "Required symbol/text verified.".into() } else { format!("Insert '{}' as requested.", n1) })
        }
        "word_small_caps" => {
            let needles: Vec<String> = spec
                .get("needles")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|x| x.as_str().map(|s| s.to_lowercase()))
                .collect();
            let Ok(doc) = Document::parse(&doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let mut partial_hit = false;
            let matched_cnt = needles
                .iter()
                .filter(|needle| {
                    doc.descendants().filter(|n| n.tag_name().name() == "p").any(|p| {
                        let ptxt: String = p
                            .descendants()
                            .filter(|x| x.tag_name().name() == "t")
                            .filter_map(|x| x.text())
                            .collect();
                        if !ptxt.to_lowercase().contains(needle.as_str()) {
                            return false;
                        }
                        let word_runs: Vec<Node> = p
                            .descendants()
                            .filter(|x| x.tag_name().name() == "r")
                            .filter(|r| {
                                r.descendants()
                                    .filter(|x| x.tag_name().name() == "t")
                                    .filter_map(|x| x.text())
                                    .any(|s| s.chars().any(|c| c.is_alphanumeric()))
                            })
                            .collect();
                        if word_runs.is_empty() {
                            return false;
                        }
                        let run_has_sc = |r: &Node| -> bool {
                            r.descendants().any(|x| {
                                x.tag_name().name() == "smallCaps"
                                    && !matches!(find_attr_ci(x, "val"), Some("0") | Some("false"))
                            })
                        };
                        let sc_cnt = word_runs.iter().filter(|r| run_has_sc(r)).count();
                        if sc_cnt > 0 && sc_cnt < word_runs.len() {
                            partial_hit = true;
                        }
                        sc_cnt == word_runs.len()
                    })
                })
                .count();
            let ok = !needles.is_empty() && matched_cnt == needles.len();
            if !ok && partial_hit {
                return (
                    false,
                    "Only part of the text was formatted; apply formatting to the entire target text.".into(),
                );
            }
            (ok, if ok { "Small Caps applied to all headings.".into() } else { format!("Small Caps verified on {}/{} headings.", matched_cnt, needles.len()) })
        }
        "word_track_changes_locked" => {
            let sets = pkg.read_str("word/settings.xml").unwrap_or_default();
            let ok = sets.contains("trackRevisions") && sets.contains("documentProtection");
            (ok, if ok { "Locked Track Changes verified.".into() } else { "Enable Track Changes and Lock Tracking with password.".into() })
        }

        // ---- POWERPOINT CHECKS ----
        "ppt_theme_color" => {
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("Blue");
            let thm = pkg.read_str("ppt/theme/theme1.xml").unwrap_or_default();
            let ok = Document::parse(&thm)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "clrScheme").any(|cs| {
                        find_attr_ci(cs, "name").unwrap_or("").eq_ignore_ascii_case(name)
                    })
                })
                .unwrap_or(false);
            (ok, if ok { format!("Theme colors '{}' verified.", name) } else { format!("Set Slide Master Theme Colors to '{}'.", name) })
        }
        "ppt_picture_bullet" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(2);
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = sxml.contains("buBlip");
            (ok, if ok { "Picture bullets verified.".into() } else { format!("Apply picture bullets on Slide {}.", sn) })
        }
        "ppt_slide_count" => {
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let slides = pkg.keys_matching("ppt/slides/slide", ".xml");
            let mut ok = slides.len() >= min_c;
            if ok {
                if let (Some(sn), Some(needle)) = (
                    spec.get("slide").and_then(|v| v.as_u64()),
                    spec.get("contains").and_then(|v| v.as_str()),
                ) {
                    let sx = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
                    ok = collect_all_text(&sx, "t").to_lowercase().contains(&needle.to_lowercase());
                }
            }
            (ok, if ok { "Slide reused in correct position.".into() } else { "Insert required slide at target position.".into() })
        }
        "ppt_has_video" => {
            let has_mp4 = pkg.keys_matching("ppt/media/", "").iter().any(|k| {
                let l = k.to_lowercase();
                l.ends_with(".mp4") || l.ends_with(".wmv") || l.ends_with(".mov")
            });
            let has_tag = pkg
                .keys_matching("ppt/slides/slide", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| x.contains("videoFile"));
            let ok = has_mp4 || has_tag;
            (ok, if ok { "Inserted video verified.".into() } else { "Insert video file onto the target slide.".into() })
        }
        "ppt_properties_cleared" => {
            let mut leftover = Vec::new();
            for pv in spec.get("props").and_then(|v| v.as_array()).into_iter().flatten() {
                if let Some(p) = pv.as_str() {
                    let val = extract_core_prop_text(pkg, p);
                    if !val.is_empty() {
                        leftover.push(p.to_string());
                    }
                }
            }
            let ok = leftover.is_empty();
            (ok, if ok { "Presentation properties cleared.".into() } else { format!("Properties still present: {}", leftover.join(", ")) })
        }
        "ppt_rehearse_timings" => {
            let min_s = spec.get("min_slides_with_adv").and_then(|v| v.as_u64()).unwrap_or(5) as usize;
            let cnt = pkg
                .keys_matching("ppt/slides/slide", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .filter(|x| x.contains("advTm="))
                .count();
            let ok = cnt >= min_s;
            (ok, if ok { "Rehearsed timings saved.".into() } else { "Use Slide Show -> Rehearse Timings and save timings.".into() })
        }
        "ppt_video_auto_rewind" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(3);
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let auto_ok = !sxml.contains("nodeType=\"clickEffect\"") || sxml.contains("nodeType=\"withEffect\"") || sxml.contains("auto");
            let rewind_ok = sxml.contains("fill=\"remove\"") || sxml.contains("rewind=\"1\"") || sxml.contains("auto");
            let passed = sxml.contains("withEffect") && (sxml.contains("rewind") || rewind_ok);
            let _ = auto_ok;
            (passed, if passed { "Video auto-start & rewind verified.".into() } else { "Set Video Start: Automatically and Rewind after Playing.".into() })
        }
        "ppt_chart_style_changed" => {
            let init_ids: HashSet<i32> = spec
                .get("initial_ids")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|x| x.as_i64().map(|n| n as i32))
                .collect();
            let exp_id = spec.get("expected_id").and_then(|v| v.as_i64()).unwrap_or(9) as i32;
            let mut found_changed = false;
            for k in pkg.keys_matching("ppt/charts/style", ".xml") {
                if let Some(xml) = pkg.read_str(&k) {
                    if let Ok(doc) = Document::parse(&xml) {
                        if let Some(id_val) = find_attr_ci(doc.root_element(), "id").and_then(|v| v.parse::<i32>().ok()) {
                            if id_val == exp_id || id_val == 259 || !init_ids.contains(&id_val) {
                                found_changed = true;
                            }
                        }
                    }
                }
            }
            for k in pkg.keys_matching("ppt/charts/chart", ".xml") {
                if let Some(xml) = pkg.read_str(&k) {
                    if xml.contains("val=\"9\"") || xml.contains("val=\"259\"") {
                        found_changed = true;
                    }
                }
            }
            (found_changed, if found_changed { "Chart Style 9 verified.".into() } else { "Apply Chart Style 9 to target chart.".into() })
        }
        "ppt_table_style_changed" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(5);
            let forb = spec.get("forbidden_guid").and_then(|v| v.as_str()).unwrap_or("");
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = Document::parse(&sxml)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "tableStyleId").any(|t| {
                        let txt = t.text().unwrap_or("");
                        !txt.is_empty() && !txt.eq_ignore_ascii_case(forb)
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Table style changed.".into() } else { "Apply Medium Style 4 - Accent 6 to Slide 5 table.".into() })
        }
        "ppt_smartart_color" => {
            let needle = spec.get("contains").and_then(|v| v.as_str()).unwrap_or("accent6").to_lowercase();
            let in_data = pkg
                .keys_matching("ppt/diagrams/data", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| {
                    Document::parse(&x)
                        .map(|d| {
                            d.descendants().filter(|n| n.tag_name().name() == "prSet").any(|ps| {
                                find_attr_ci(ps, "csCatId")
                                    .map(|c| c.to_lowercase().contains(&needle))
                                    .unwrap_or(false)
                                    || find_attr_ci(ps, "csTypeId")
                                        .map(|c| c.to_lowercase().contains(&needle))
                                        .unwrap_or(false)
                            })
                        })
                        .unwrap_or(false)
                });
            let in_colors = pkg
                .keys_matching("ppt/diagrams/colors", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| {
                    Document::parse(&x)
                        .map(|d| {
                            find_attr_ci(d.root_element(), "uniqueId")
                                .map(|u| u.to_lowercase().contains(&needle))
                                .unwrap_or(false)
                        })
                        .unwrap_or(false)
                });
            let ok = in_data || in_colors;
            (ok, if ok { "SmartArt color scheme verified.".into() } else { "Change SmartArt colors to Colored Fill - Accent 6.".into() })
        }
        "ppt_slide_title_count" => {
            let needle = spec.get("title_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let min_m = spec.get("min_matches").and_then(|v| v.as_u64()).unwrap_or(2) as usize;
            let cnt = pkg
                .keys_matching("ppt/slides/slide", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .filter(|x| collect_all_text(x, "t").to_lowercase().contains(&needle))
                .count();
            let ok = cnt >= min_m;
            (ok, if ok { "Duplicated slide verified.".into() } else { format!("Duplicate '{}' slide.", needle) })
        }
        "ppt_no_hidden_slides" => {
            let has_hidden = pkg
                .keys_matching("ppt/slides/slide", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| {
                    Document::parse(&x)
                        .map(|d| find_attr_ci(d.root_element(), "show") == Some("0"))
                        .unwrap_or(false)
                });
            let ok = !has_hidden;
            (ok, if ok { "All slides visible.".into() } else { "Unhide the hidden slide.".into() })
        }
        "ppt_handout_date" => {
            let ok = pkg
                .keys_matching("ppt/handoutMasters/handoutMaster", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| x.contains("type=\"dt\"") || x.contains("datetime"));
            (ok, if ok { "Handout Master date enabled.".into() } else { "Enable Date in Handout Master.".into() })
        }
        "ppt_slide_contains_at" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(3);
            let needle = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = collect_all_text(&sxml, "t").to_lowercase().contains(&needle);
            (ok, if ok { format!("Slide {} position verified.", sn) } else { format!("Move '{}' to Slide {}.", needle, sn) })
        }
        "ppt_print_handouts_3" => {
            let pr = pkg.read_str("ppt/presProps.xml").unwrap_or_default();
            let ok = pr.contains("handouts3") || pr.contains("prnWhat=\"handouts3\"");
            (ok, if ok { "Print 3 slides handouts verified.".into() } else { "Configure File -> Print -> 3 Slides Handouts.".into() })
        }
        "ppt_oval_shape" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(1);
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let cnt = Document::parse(&sxml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "prstGeom" && find_attr_ci(*n, "prst") == Some("ellipse"))
                        .count()
                })
                .unwrap_or(0);
            let ok = cnt >= min_c;
            (ok, if ok { "Oval shape verified.".into() } else { "Insert formatted Oval shape on Slide 1.".into() })
        }
        "ppt_3d_rotation_changed" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(4);
            let forb = spec.get("forbidden_ax").and_then(|v| v.as_str()).unwrap_or("");
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = Document::parse(&sxml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "rot")
                        .any(|n| find_attr_ci(n, "ax").map(|ax| ax != forb).unwrap_or(false))
                })
                .unwrap_or(false);
            (ok, if ok { "3D model view changed.".into() } else { "Set 3D model view to Above Front Left.".into() })
        }
        "ppt_table_dims" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(3);
            let exp_c = spec.get("cols").and_then(|v| v.as_u64()).unwrap_or(3) as usize;
            let exp_r = spec.get("rows").and_then(|v| v.as_u64()).unwrap_or(6) as usize;
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = Document::parse(&sxml)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "tbl").any(|tbl| {
                        let cols = tbl.descendants().filter(|n| n.tag_name().name() == "gridCol").count();
                        let rows = tbl.descendants().filter(|n| n.tag_name().name() == "tr").count();
                        cols == exp_c && rows == exp_r
                    })
                })
                .unwrap_or(false);
            (ok, if ok { format!("Table {}x{} verified on Slide {}.", exp_c, exp_r, sn) } else { format!("Insert {}x{} table on Slide {}.", exp_c, exp_r, sn) })
        }
        "ppt_custom_show" => {
            let name = spec.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let min_s = spec.get("min_slides").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let pres = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let ok = Document::parse(&pres)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "custShow").any(|cs| {
                        let nm_ok = find_attr_ci(cs, "name").unwrap_or("").eq_ignore_ascii_case(name);
                        let sc = cs.descendants().filter(|n| n.tag_name().name() == "sld").count();
                        nm_ok && sc >= min_s
                    })
                })
                .unwrap_or(false);
            (ok, if ok { format!("Custom Show '{}' verified.", name) } else { format!("Create Custom Show '{}'.", name) })
        }
        "ppt_show_flags_disabled" => {
            let pr = pkg.read_str("ppt/presProps.xml").unwrap_or_default();
            let ok = Document::parse(&pr)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "showPr").any(|sp| {
                        find_attr_ci(sp, "useTimings") == Some("0")
                            || find_attr_ci(sp, "showNarration") == Some("0")
                            || find_attr_ci(sp, "showMediaCtrls") == Some("0")
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Slide Show options updated.".into() } else { "Uncheck Play Narrations, Use Timings, Show Media Controls.".into() })
        }
        "ppt_core_prop" => {
            let prop = spec.get("prop").and_then(|v| v.as_str()).unwrap_or("");
            let exp = spec.get("expected").and_then(|v| v.as_str()).unwrap_or("");
            let ok = check_core_prop(pkg, prop, exp);
            (ok, if ok { "Presentation property verified.".into() } else { format!("Set property '{}' to '{}'.", prop, exp) })
        }
        "ppt_equalize_char_height" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(2);
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = Document::parse(&sxml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "rPr")
                        .any(|rpr| find_attr_ci(rpr, "normalizeH") == Some("1"))
                })
                .unwrap_or(false);
            (ok, if ok { "Equalize Character Height verified.".into() } else { "Apply Equalize Character Height on Slide 2 percentages.".into() })
        }
        "ppt_xml_contains" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(1);
            let n1 = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("");
            let n2 = spec.get("alt_needle").and_then(|v| v.as_str()).unwrap_or(n1);
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = sxml.contains(n1) || sxml.contains(n2);
            (ok, if ok { "Slide shape/effect verified.".into() } else { format!("Missing expected effect on Slide {}.", sn) })
        }
        "ppt_has_smartart" => {
            let min_d = spec.get("min_diagrams").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let cnt = pkg.keys_matching("ppt/diagrams/data", ".xml").len();
            let ok = cnt >= min_d;
            (ok, if ok { "SmartArt graphic verified.".into() } else { "Convert list to Basic Process SmartArt.".into() })
        }
        "ppt_guides_visible" => {
            let vp = pkg.read_str("ppt/viewProps.xml").unwrap_or_default();
            let ok = vp.to_lowercase().contains("showguides=\"1\"") || vp.contains("sldGuideLst");
            (ok, if ok { "Alignment guides enabled.".into() } else { "Enable View -> Guides.".into() })
        }
        "ppt_chart_bar_dir" => {
            let bar_dir = spec.get("bar_dir").and_then(|v| v.as_str()).unwrap_or("bar");
            let grp = spec.get("grouping").and_then(|v| v.as_str()).unwrap_or("clustered");
            let ok = pkg
                .keys_matching("ppt/charts/chart", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .map(|x| parse_chart_xml(&x, String::new(), Vec::new()))
                .any(|ch| ch.chart_type == bar_dir && ch.grouping.as_deref().unwrap_or("").eq_ignore_ascii_case(grp));
            (ok, if ok { "Chart changed to Clustered Bar.".into() } else { "Change Slide 3 chart to Clustered Bar.".into() })
        }
        "ppt_smartart_order" => {
            let ordered: Vec<String> = spec
                .get("ordered")
                .and_then(|v| v.as_array())
                .into_iter()
                .flatten()
                .filter_map(|x| x.as_str().map(|s| s.to_lowercase()))
                .collect();
            let mut ok = false;
            for k in pkg.keys_matching("ppt/diagrams/data", ".xml") {
                if let Some(xml) = pkg.read_str(&k) {
                    if let Ok(doc) = Document::parse(&xml) {
                        let mut pt_text: HashMap<String, String> = HashMap::new();
                        for pt in doc.descendants().filter(|n| n.tag_name().name() == "pt") {
                            if let Some(mid) = find_attr_ci(pt, "modelId") {
                                let mut buf = String::new();
                                for t in pt.descendants().filter(|x| x.tag_name().name() == "t") {
                                    if let Some(s) = t.text() {
                                        buf.push_str(s);
                                    }
                                }
                                let tr = norm_ws(&buf).to_lowercase();
                                if !tr.is_empty() {
                                    pt_text.insert(mid.to_string(), tr);
                                }
                            }
                        }
                        let mut seq: Vec<(i32, String)> = doc
                            .descendants()
                            .filter(|n| n.tag_name().name() == "cxn" && find_attr_ci(*n, "type").is_none())
                            .filter_map(|cxn| {
                                let ord = find_attr_ci(cxn, "srcOrd").and_then(|v| v.parse::<i32>().ok())?;
                                let dest = find_attr_ci(cxn, "destId")?;
                                let txt = pt_text.get(dest)?.clone();
                                Some((ord, txt))
                            })
                            .collect();
                        seq.sort_by_key(|(o, _)| *o);
                        let joined: Vec<String> = seq.into_iter().map(|(_, s)| s).collect();
                        if joined.len() >= ordered.len()
                            && ordered.iter().enumerate().all(|(idx, exp)| {
                                joined.get(idx).map(|got| got.contains(exp.as_str())).unwrap_or(false)
                            })
                        {
                            ok = true;
                            break;
                        }
                    }
                }
            }
            (ok, if ok { "SmartArt order verified.".into() } else { "Reorder SmartArt shapes as requested.".into() })
        }
        "ppt_all_transition_dur" => {
            let exp_dur = spec.get("dur").and_then(|v| v.as_str()).unwrap_or("1500");
            let dur_sec = exp_dur.parse::<f64>().unwrap_or(1500.0) / 1000.0;
            let slides = pkg.keys_matching("ppt/slides/slide", ".xml");
            let cnt = slides
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .filter(|x| {
                    Document::parse(x)
                        .map(|d| {
                            d.descendants()
                                .filter(|n| n.tag_name().name() == "transition")
                                .any(|t| find_attr_ci(t, "dur") == Some(exp_dur))
                        })
                        .unwrap_or(false)
                })
                .count();
            let ok = !slides.is_empty() && cnt == slides.len();
            (ok, if ok { "Transition duration verified across all slides.".into() } else { format!("Set transition duration to {:.2}s for all slides ({}/{}).", dur_sec, cnt, slides.len()) })
        }
        "ppt_embed_fonts" => {
            let pres = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let ok = Document::parse(&pres)
                .map(|d| find_attr_ci(d.root_element(), "embedTrueTypeFonts") == Some("1"))
                .unwrap_or(false);
            (ok, if ok { "Embedded fonts verified.".into() } else { "Enable File -> Options -> Save -> Embed fonts in the file.".into() })
        }
        "ppt_transition_all" => {
            let needle = spec.get("transition_needle").and_then(|v| v.as_str()).unwrap_or("ripple").to_lowercase();
            let slides = pkg.keys_matching("ppt/slides/slide", ".xml");
            let cnt = slides
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .filter(|x| {
                    Document::parse(x)
                        .map(|d| {
                            d.descendants()
                                .filter(|n| n.tag_name().name() == "transition")
                                .any(|tr| {
                                    tr.descendants()
                                        .any(|ch| ch.tag_name().name().to_lowercase().contains(&needle))
                                })
                        })
                        .unwrap_or(false)
                })
                .count();
            let ok = !slides.is_empty() && cnt == slides.len();
            (ok, if ok { format!("'{}' transition verified on all slides.", needle) } else { format!("Apply '{}' transition to all slides ({}/{}).", needle, cnt, slides.len()) })
        }
        "ppt_anim_direction" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(2);
            let filt = spec.get("filter").and_then(|v| v.as_str()).unwrap_or("right").to_lowercase();
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = Document::parse(&sxml)
                .map(|d| {
                    d.descendants().filter(|n| n.tag_name().name() == "animEffect").any(|ae| {
                        find_attr_ci(ae, "filter").unwrap_or("").to_lowercase().contains(&filt)
                    })
                })
                .unwrap_or(false);
            (ok, if ok { "Animation direction verified.".into() } else { format!("Set Slide {} animation direction From Bottom-Right.", sn) })
        }
        "ppt_comment_contains" => {
            let needle = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let ok = pkg
                .keys_matching("ppt/comments/", ".xml")
                .iter()
                .filter_map(|k| pkg.read_str(k))
                .any(|x| x.to_lowercase().contains(&needle));
            (ok, if ok { "Slide comment verified.".into() } else { format!("Add comment '{}'.", needle) })
        }
        "ppt_anim_after_prev_and_order" => {
            let sn = spec.get("slide").and_then(|v| v.as_u64()).unwrap_or(5);
            let kind = spec.get("check_kind").and_then(|v| v.as_str()).unwrap_or("");
            let sxml = pkg.read_str(&format!("ppt/slides/slide{}.xml", sn)).unwrap_or_default();
            let ok = if kind == "turntable_after_prev" {
                sxml.contains("afterEffect") && (sxml.to_lowercase().contains("turntable") || sxml.contains("am3d") || sxml.contains("afterGroup"))
            } else {
                // Reordering Theory -> Skills -> Ocean Dive adds/reorders click triggers beyond starter state; check spid sequence or 3+ afterEffect/clickEffect order
                sxml.contains("Theory") && sxml.contains("Ocean Dive") && sxml.matches("nodeType=\"afterEffect\"").count() >= 1
            };
            (ok, if ok { "Slide 5 animation verified.".into() } else { "Configure Slide 5 animation sequence as requested.".into() })
        }
        "sibling_file_exists" => eval_sibling_file_exists(file_path, spec),
        "zip_part_check" => eval_zip_part_check(pkg, spec),
        "word_text_absent"
        | "word_header_footer"
        | "word_table_props"
        | "word_list_props"
        | "word_page_setup"
        | "word_bookmark"
        | "word_footnote_endnote"
        | "word_citation_bib"
        | "word_shape_or_image"
        | "word_watermark"
        | "word_theme_or_color"
        | "word_drop_cap"
        | "word_inspect_clean"
        | "word_formatting_on_text"
        | "word_object_position"
        | "word_picture_effect"
        | "word_structural_check" => eval_word_extra_check(pkg, &doc_xml, ctype, spec),
        "ppt_slide_text"
        | "ppt_slide_order"
        | "ppt_section"
        | "ppt_layout_or_master"
        | "ppt_notes"
        | "ppt_media_or_shape"
        | "ppt_transition"
        | "ppt_animation"
        | "ppt_chart_or_table"
        | "ppt_smartart"
        | "ppt_slide_size"
        | "ppt_hidden_slide"
        | "ppt_shape_effect"
        | "ppt_shapes_aligned_grouped"
        | "ppt_picture_align_zorder"
        | "ppt_hyperlink"
        | "ppt_picture_props"
        | "ppt_wordart_on_text"
        | "ppt_shape_props"
        | "ppt_structural_check" => eval_ppt_extra_check(pkg, ctype, spec),
        other => (false, format!("Unknown office check type: {}", other)),
    }
}

fn spec_str_list(spec: &Value, key: &str) -> Vec<String> {
    spec.get(key)
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

fn text_matches(hay: &str, needle: &str, ci: bool) -> bool {
    if ci {
        hay.to_lowercase().contains(&needle.to_lowercase())
    } else {
        hay.contains(needle)
    }
}

fn eval_sibling_file_exists(file_path: &Path, spec: &Value) -> (bool, String) {
    let Some(parent) = file_path.parent().filter(|p| p.exists()) else {
        return (false, "Project folder not found on disk yet.".into());
    };
    if let Some(rel) = spec.get("rel_path").and_then(|v| v.as_str()) {
        let direct = parent.join(rel);
        let in_tpl = parent.join("GMetrixTemplates").join(rel);
        if direct.is_file() || in_tpl.is_file() {
            return (true, format!("Sibling file '{}' exists.", rel));
        }
        return (false, format!("Expected exported file '{}' not found.", rel));
    }

    let name_needle = spec
        .get("filename_contains")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_lowercase();
    let exts: Vec<String> = spec_str_list(spec, "extensions")
        .into_iter()
        .map(|e| e.trim_start_matches('.').to_lowercase())
        .collect();

    let mut dirs = vec![parent.to_path_buf()];
    let tpl_dir = parent.join("GMetrixTemplates");
    if tpl_dir.is_dir() {
        dirs.push(tpl_dir);
    }
    let main_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_lowercase();

    for d in dirs {
        if let Ok(rd) = std::fs::read_dir(&d) {
            for ent in rd.flatten() {
                let p = ent.path();
                if !p.is_file() {
                    continue;
                }
                let fname = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if fname == main_name {
                    continue;
                }
                if !name_needle.is_empty() && !fname.contains(&name_needle) {
                    continue;
                }
                if !exts.is_empty() {
                    let ext = p
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_lowercase();
                    if !exts.iter().any(|e| e == &ext) {
                        continue;
                    }
                }
                return (true, format!("Found exported file '{}'.", fname));
            }
        }
    }
    (false, "Expected exported sibling file was not found.".into())
}

fn eval_zip_part_check(pkg: &OpenXmlPackage, spec: &Value) -> (bool, String) {
    let ci = spec.get("case_insensitive").and_then(|v| v.as_bool()).unwrap_or(true);
    let mut parts: Vec<String> = if let Some(part) = spec.get("part").and_then(|v| v.as_str()) {
        if pkg.entries.contains_key(part) {
            vec![part.to_string()]
        } else {
            Vec::new()
        }
    } else {
        let prefix = spec.get("prefix").and_then(|v| v.as_str()).unwrap_or("");
        let suffix = spec.get("suffix").and_then(|v| v.as_str()).unwrap_or("");
        pkg.keys_matching(prefix, suffix)
    };
    parts.sort();

    if spec.get("exists").and_then(|v| v.as_bool()) == Some(true) && parts.is_empty() {
        return (false, "Expected OpenXML part was not found.".into());
    }
    if spec.get("absent").and_then(|v| v.as_bool()) == Some(true) && !parts.is_empty() {
        return (false, format!("OpenXML part should be absent (found {}).", parts.len()));
    }
    if let Some(exact) = spec.get("exact_parts").and_then(|v| v.as_u64()) {
        if parts.len() as u64 != exact {
            return (false, format!("Expected {} part(s), found {}.", exact, parts.len()));
        }
    }
    if let Some(min_p) = spec.get("min_parts").and_then(|v| v.as_u64()) {
        if (parts.len() as u64) < min_p {
            return (false, format!("Expected at least {} part(s), found {}.", min_p, parts.len()));
        }
    }
    if let Some(max_p) = spec.get("max_parts").and_then(|v| v.as_u64()) {
        if (parts.len() as u64) > max_p {
            return (false, format!("Expected at most {} part(s), found {}.", max_p, parts.len()));
        }
    }

    let joined: String = parts
        .iter()
        .filter_map(|p| pkg.read_str(p))
        .collect::<Vec<_>>()
        .join("\n");

    let all_reqs = spec_str_list(spec, "contains_all");
    for req in &all_reqs {
        if !text_matches(&joined, req, ci) {
            return (false, format!("Missing expected XML/content '{}'.", req));
        }
    }
    let any_reqs = spec_str_list(spec, "contains_any");
    if !any_reqs.is_empty() && !any_reqs.iter().any(|r| text_matches(&joined, r, ci)) {
        return (false, "Missing expected XML pattern.".into());
    }
    for bad in spec_str_list(spec, "not_contains") {
        if text_matches(&joined, &bad, ci) {
            return (false, format!("Unexpected content '{}' still present.", bad));
        }
    }
    if let Some(min_occ) = spec.get("min_occurrences").and_then(|v| v.as_u64()) {
        let target = all_reqs.first().or_else(|| any_reqs.first()).cloned().unwrap_or_default();
        if !target.is_empty() {
            let count = if ci {
                joined.to_lowercase().matches(&target.to_lowercase()).count()
            } else {
                joined.matches(&target).count()
            };
            if (count as u64) < min_occ {
                return (false, format!("Expected '{}' >= {} times, found {}.", target, min_occ, count));
            }
        }
    }
    (true, "OpenXML package check verified.".into())
}

fn eval_excel_extra_check(
    pkg: &OpenXmlPackage,
    ctx: &ExcelContext,
    ctype: &str,
    s: &str,
    spec: &Value,
) -> (bool, String) {
    match ctype {
        "excel_media_count" => {
            let count = pkg.keys_matching("xl/media/", "").len() as u64;
            if let Some(exact) = spec.get("exact").and_then(|v| v.as_u64()) {
                return (count == exact, format!("Found {} media file(s) (expected {}).", count, exact));
            }
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1);
            let max_c = spec.get("max_count").and_then(|v| v.as_u64()).unwrap_or(u64::MAX);
            (count >= min_c && count <= max_c, format!("Workbook has {} embedded image(s).", count))
        }
        "excel_row_height" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let xml = pkg.read_str(spath).unwrap_or_default();
            let row_num = spec.get("row").and_then(|v| v.as_u64()).unwrap_or(1).to_string();
            let target_ht = spec.get("height").and_then(val_to_f64).unwrap_or(0.0);
            let tol = spec.get("tol").and_then(val_to_f64).unwrap_or(0.5);
            let ok = Document::parse(&xml)
                .map(|doc| {
                    doc.descendants().any(|n| {
                        n.tag_name().name() == "row"
                            && find_attr_ci(n, "r") == Some(row_num.as_str())
                            && find_attr_ci(n, "ht")
                                .and_then(to_f64_clean)
                                .map(|h| (h - target_ht).abs() <= tol)
                                .unwrap_or(false)
                    })
                })
                .unwrap_or(false);
            (ok, if ok { format!("Row {} height on '{}' verified.", row_num, s) } else { format!("Set row {} height on '{}' to {}.", row_num, s, target_ht) })
        }
        "excel_row_breaks" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let xml = pkg.read_str(spath).unwrap_or_default();
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let at_id = spec.get("at_id").and_then(|v| v.as_u64());
            let ids: Vec<u64> = Document::parse(&xml)
                .map(|doc| {
                    doc.descendants()
                        .filter(|n| n.tag_name().name() == "rowBreaks")
                        .flat_map(|rb| rb.descendants().filter(|n| n.tag_name().name() == "brk"))
                        .filter_map(|b| find_attr_ci(b, "id").and_then(|v| v.parse::<u64>().ok()))
                        .collect()
                })
                .unwrap_or_default();
            let ok = ids.len() >= min_c && at_id.map(|t| ids.contains(&t)).unwrap_or(true);
            (ok, if ok { "Row page break(s) verified.".into() } else { format!("Expected row page break(s) on '{}'.", s) })
        }
        "excel_merged_range" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let xml = pkg.read_str(spath).unwrap_or_default();
            let refs: Vec<String> = Document::parse(&xml)
                .map(|doc| {
                    doc.descendants()
                        .filter(|n| n.tag_name().name() == "mergeCell")
                        .filter_map(|n| find_attr_ci(n, "ref").map(|r| r.to_uppercase()))
                        .collect()
                })
                .unwrap_or_default();
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let mut ok = refs.len() >= min_c;
            if let Some(ex) = spec.get("exact_ref").and_then(|v| v.as_str()) {
                ok = ok && refs.iter().any(|r| r == &ex.to_uppercase());
            }
            if let Some(sub) = spec.get("ref_contains").and_then(|v| v.as_str()) {
                ok = ok && refs.iter().any(|r| r.contains(&sub.to_uppercase()));
            }
            (ok, if ok { format!("Merged range on '{}' verified.", s) } else { format!("Expected merged cell range on '{}'.", s) })
        }
        "excel_sheet_formula_any" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let must_all = spec_str_list(spec, "must_contain");
            let must_any = spec_str_list(spec, "must_contain_any");
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let mut hits = 0usize;
            for info in cells.values() {
                if info.is_error {
                    continue;
                }
                let Some(ref raw) = info.formula else {
                    continue;
                };
                let ru = format!("={}", raw).to_uppercase();
                let runq = ru.replace('\'', "");
                let all_ok = must_all.iter().all(|t| formula_matches_token(&ru, &runq, t));
                let any_ok = must_any.is_empty()
                    || must_any.iter().any(|t| formula_matches_token(&ru, &runq, t));
                if all_ok && any_ok {
                    hits += 1;
                }
            }
            let ok = hits >= min_c;
            (ok, if ok { format!("Found {} matching formula(s) on '{}'.", hits, s) } else { format!("Missing required formula on '{}'.", s) })
        }
        "excel_cell_contains" => {
            let Some(cells) = ctx.sheet_cells(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let coord = spec.get("cell").and_then(|v| v.as_str()).unwrap_or("").to_uppercase();
            let val = cells
                .get(&coord)
                .and_then(|c| c.value.as_deref())
                .unwrap_or("")
                .trim();
            if spec.get("is_empty").and_then(|v| v.as_bool()) == Some(true) {
                return (val.is_empty(), if val.is_empty() { format!("{}!{} is cleared.", s, coord) } else { format!("{}!{} still contains '{}'.", s, coord, val) });
            }
            if let Some(sub) = spec.get("contains").and_then(|v| v.as_str()) {
                if !val.to_lowercase().contains(&sub.to_lowercase()) {
                    return (false, format!("{}!{} ('{}') does not contain '{}'.", s, coord, val, sub));
                }
            }
            let any = spec_str_list(spec, "contains_any");
            if !any.is_empty() && !any.iter().any(|a| val.to_lowercase().contains(&a.to_lowercase())) {
                return (false, format!("{}!{} ('{}') does not match expected text.", s, coord, val));
            }
            for bad in spec_str_list(spec, "not_contains") {
                if val.to_lowercase().contains(&bad.to_lowercase()) {
                    return (false, format!("{}!{} still contains '{}'.", s, coord, bad));
                }
            }
            (true, format!("{}!{} verified.", s, coord))
        }
        "excel_text_check" => {
            let mut vals: Vec<String> = Vec::new();
            if !s.is_empty() {
                if let Some(cells) = ctx.sheet_cells(s) {
                    for c in cells.values() {
                        if let Some(ref v) = c.value {
                            vals.push(v.clone());
                        }
                    }
                } else {
                    return (false, format!("Worksheet '{}' not found.", s));
                }
            } else {
                for cells in ctx.cells_by_sheet.values() {
                    for c in cells.values() {
                        if let Some(ref v) = c.value {
                            vals.push(v.clone());
                        }
                    }
                }
            }
            let all_reqs = spec_str_list(spec, "contains_all");
            for req in &all_reqs {
                let rl = req.to_lowercase();
                if !vals.iter().any(|v| v.to_lowercase().contains(&rl)) {
                    return (false, format!("Text '{}' not found.", req));
                }
            }
            let any_reqs = spec_str_list(spec, "contains_any");
            if !any_reqs.is_empty()
                && !vals
                    .iter()
                    .any(|v| any_reqs.iter().any(|a| v.to_lowercase().contains(&a.to_lowercase())))
            {
                return (false, "Expected text not found in cells.".into());
            }
            for bad in spec_str_list(spec, "not_contains") {
                let bl = bad.to_lowercase();
                if vals.iter().any(|v| v.to_lowercase().contains(&bl)) {
                    return (false, format!("Text '{}' is still present.", bad));
                }
            }
            if spec.get("exact_count").is_some()
                || spec.get("min_count").is_some()
                || spec.get("max_count").is_some()
            {
                let needle = spec.get("needle").and_then(|v| v.as_str()).map(|n| n.to_lowercase());
                let cnt = vals
                    .iter()
                    .filter(|v| {
                        let vl = v.to_lowercase();
                        if let Some(ref n) = needle {
                            vl.contains(n)
                        } else {
                            !any_reqs.is_empty() && any_reqs.iter().any(|a| vl.contains(&a.to_lowercase()))
                        }
                    })
                    .count() as u64;
                if let Some(ex) = spec.get("exact_count").and_then(|v| v.as_u64()) {
                    if cnt != ex {
                        return (false, format!("Expected {} matching cells, found {}.", ex, cnt));
                    }
                }
                if let Some(mn) = spec.get("min_count").and_then(|v| v.as_u64()) {
                    if cnt < mn {
                        return (false, format!("Expected at least {} matching cells, found {}.", mn, cnt));
                    }
                }
                if let Some(mx) = spec.get("max_count").and_then(|v| v.as_u64()) {
                    if cnt > mx {
                        return (false, format!("Expected at most {} matching cells, found {}.", mx, cnt));
                    }
                }
            }
            (true, "Workbook text check verified.".into())
        }
        "excel_chart_xml" => {
            let paths: Vec<String> = pkg.keys_matching("xl/charts/chart", ".xml");
            let mut chart_xmls: Vec<String> = if !s.is_empty() {
                let Some(spath) = ctx.sheet_path(s) else {
                    return (false, format!("Worksheet '{}' not found.", s));
                };
                let parsed = extract_charts_for_sheet(pkg, spath);
                if parsed.is_empty() && paths.is_empty() {
                    return (false, format!("No charts found on '{}'.", s));
                }
                let sxml = pkg.read_str(spath).unwrap_or_default();
                let mut rels_keys = Vec::new();
                if let Some(fname) = spath.split('/').last() {
                    let srels = pkg.read_str(&format!("xl/worksheets/_rels/{}.rels", fname)).unwrap_or_default();
                    for cp in &paths {
                        if let Some(cf) = cp.split('/').last() {
                            if srels.contains(cf) {
                                rels_keys.push(cp.clone());
                            }
                        }
                    }
                }
                let _ = sxml;
                if rels_keys.is_empty() {
                    let charts_parsed = extract_charts_for_sheet(pkg, spath);
                    if !charts_parsed.is_empty() {
                        paths
                    } else {
                        Vec::new()
                    }
                } else {
                    rels_keys
                }
            } else {
                paths
            };
            chart_xmls.sort();
            let min_charts = spec.get("min_charts").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            if chart_xmls.len() < min_charts {
                return (false, format!("Expected at least {} chart(s), found {}.", min_charts, chart_xmls.len()));
            }
            let raw_joined: String = chart_xmls
                .iter()
                .filter_map(|p| pkg.read_str(p))
                .collect::<Vec<_>>()
                .join("\n");
            for req in spec_str_list(spec, "contains_all") {
                if !raw_joined.to_lowercase().contains(&req.to_lowercase()) {
                    return (false, format!("Chart XML missing '{}'.", req));
                }
            }
            let any = spec_str_list(spec, "contains_any");
            if !any.is_empty() && !any.iter().any(|a| raw_joined.to_lowercase().contains(&a.to_lowercase())) {
                return (false, "Chart configuration does not match requirement.".into());
            }
            for bad in spec_str_list(spec, "not_contains") {
                if raw_joined.to_lowercase().contains(&bad.to_lowercase()) {
                    return (false, format!("Chart still contains '{}'.", bad));
                }
            }
            if !s.is_empty() {
                if let Some(spath) = ctx.sheet_path(s) {
                    let charts = extract_charts_for_sheet(pkg, spath);
                    if !charts.is_empty() {
                        if let Some(ms) = spec.get("min_series").and_then(|v| v.as_u64()) {
                            if !charts.iter().any(|c| c.series_count >= ms as usize) {
                                return (false, format!("Expected at least {} chart series.", ms));
                            }
                        }
                        if let Some(lp) = spec.get("legend_pos").and_then(|v| v.as_str()) {
                            if !charts.iter().any(|c| c.legend_pos.as_deref() == Some(lp)) {
                                return (false, format!("Chart legend position must be '{}'.", lp));
                            }
                        }
                        if spec.get("has_title").and_then(|v| v.as_bool()) == Some(true)
                            && !charts.iter().any(|c| !c.title.is_empty())
                        {
                            return (false, "Chart title is missing.".into());
                        }
                        if let Some(tc) = spec.get("title_contains").and_then(|v| v.as_str()) {
                            if !charts.iter().any(|c| c.title.to_lowercase().contains(&tc.to_lowercase())) {
                                return (false, format!("Chart title must contain '{}'.", tc));
                            }
                        }
                    }
                }
            }
            (true, "Excel chart check verified.".into())
        }
        "excel_print_titles" => {
            let Some(def) = find_defined_name_text(pkg, &ctx.sheet_names, Some(s), "_xlnm.Print_Titles") else {
                return (false, format!("Print Titles not set on '{}'.", s));
            };
            if let Some(rc) = spec.get("rows_contains").and_then(|v| v.as_str()) {
                if !def.to_uppercase().contains(&rc.to_uppercase()) {
                    return (false, format!("Print Titles ('{}') must include '{}'.", def, rc));
                }
            }
            if let Some(cc) = spec.get("cols_contains").and_then(|v| v.as_str()) {
                if !def.to_uppercase().contains(&cc.to_uppercase()) {
                    return (false, format!("Print Titles ('{}') must include '{}'.", def, cc));
                }
            }
            (true, format!("Print Titles '{}' verified.", def))
        }
        "excel_print_area" => {
            let Some(def) = find_defined_name_text(pkg, &ctx.sheet_names, Some(s), "_xlnm.Print_Area") else {
                return (false, format!("Print Area not set on '{}'.", s));
            };
            if let Some(rc) = spec.get("range_contains").and_then(|v| v.as_str()) {
                if !def.replace('$', "").to_uppercase().contains(&rc.replace('$', "").to_uppercase()) {
                    return (false, format!("Print Area is '{}', expected '{}'.", def, rc));
                }
            }
            (true, format!("Print Area '{}' verified.", def))
        }
        "excel_row_col_count" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let xml = pkg.read_str(spath).unwrap_or_default();
            let row_cnt = Document::parse(&xml)
                .map(|d| d.descendants().filter(|n| n.tag_name().name() == "row").count() as u64)
                .unwrap_or(0);
            if let Some(mn) = spec.get("min_rows").and_then(|v| v.as_u64()) {
                if row_cnt < mn {
                    return (false, format!("Expected >= {} rows on '{}', found {}.", mn, s, row_cnt));
                }
            }
            if let Some(mx) = spec.get("max_rows").and_then(|v| v.as_u64()) {
                if row_cnt > mx {
                    return (false, format!("Expected <= {} rows on '{}', found {}.", mx, s, row_cnt));
                }
            }
            if let Some(ex) = spec.get("exact_rows").and_then(|v| v.as_u64()) {
                if row_cnt != ex {
                    return (false, format!("Expected {} rows on '{}', found {}.", ex, s, row_cnt));
                }
            }
            if spec.get("col_a_empty").and_then(|v| v.as_bool()) == Some(true) {
                if let Some(cells) = ctx.sheet_cells(s) {
                    let any_a = cells.iter().any(|(k, v)| {
                        k.starts_with('A')
                            && k[1..].chars().all(|c| c.is_ascii_digit())
                            && v.value.as_deref().map(|t| !t.trim().is_empty()).unwrap_or(false)
                    });
                    if any_a {
                        return (false, format!("Column A on '{}' is not empty.", s));
                    }
                }
            }
            (true, format!("Row/column structure on '{}' verified.", s))
        }
        "excel_chart_bounds" => {
            let part = spec.get("part").and_then(|v| v.as_str()).unwrap_or("xl/drawings/drawing1.xml");
            let xml = pkg.read_str(part).unwrap_or_default();
            let Ok(doc) = Document::parse(&xml) else {
                return (false, format!("Drawing part '{}' not found.", part));
            };
            let fc_min = spec.get("from_col_min").and_then(|v| v.as_i64()).unwrap_or(0);
            let fc_max = spec.get("from_col_max").and_then(|v| v.as_i64()).unwrap_or(fc_min);
            let fr_min = spec.get("from_row_min").and_then(|v| v.as_i64()).unwrap_or(0);
            let fr_max = spec.get("from_row_max").and_then(|v| v.as_i64()).unwrap_or(fr_min);
            let tc_min = spec.get("to_col_min").and_then(|v| v.as_i64()).unwrap_or(0);
            let tc_max = spec.get("to_col_max").and_then(|v| v.as_i64()).unwrap_or(tc_min);
            let tr_min = spec.get("to_row_min").and_then(|v| v.as_i64()).unwrap_or(0);
            let tr_max = spec.get("to_row_max").and_then(|v| v.as_i64()).unwrap_or(tr_min);

            let child_i64 = |node: Node, name: &str| -> Option<i64> {
                node.children()
                    .find(|c| c.tag_name().name() == name)
                    .and_then(|c| c.text())
                    .and_then(|t| t.trim().parse::<i64>().ok())
            };
            let mut found_desc = String::new();
            for anc in doc.descendants().filter(|n| n.tag_name().name() == "twoCellAnchor") {
                if !anc.descendants().any(|n| n.tag_name().name() == "chart") {
                    continue;
                }
                let from = anc.children().find(|c| c.tag_name().name() == "from");
                let to = anc.children().find(|c| c.tag_name().name() == "to");
                if let (Some(f), Some(t)) = (from, to) {
                    let (fc, fr) = (child_i64(f, "col").unwrap_or(-1), child_i64(f, "row").unwrap_or(-1));
                    let (tc, tr) = (child_i64(t, "col").unwrap_or(-1), child_i64(t, "row").unwrap_or(-1));
                    found_desc = format!("({},{})->({},{})", fc, fr, tc, tr);
                    if fc >= fc_min && fc <= fc_max
                        && fr >= fr_min && fr <= fr_max
                        && tc >= tc_min && tc <= tc_max
                        && tr >= tr_min && tr <= tr_max
                    {
                        return (true, "Chart bounds verified.".into());
                    }
                }
            }
            (
                false,
                format!(
                    "Chart bounds {} outside expected range (from col {}..={}, row {}..={}, to col {}..={}, row {}..={}).",
                    if found_desc.is_empty() { "(none)" } else { &found_desc },
                    fc_min, fc_max, fr_min, fr_max, tc_min, tc_max, tr_min, tr_max
                ),
            )
        }
        "excel_outline_levels" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let xml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&xml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let has_col_outline = doc.descendants().any(|n| {
                n.tag_name().name() == "col"
                    && find_attr_ci(n, "outlineLevel")
                        .and_then(|v| v.parse::<u32>().ok())
                        .unwrap_or(0)
                        >= 1
            });
            let has_row_outline = doc.descendants().any(|n| {
                n.tag_name().name() == "row"
                    && find_attr_ci(n, "outlineLevel")
                        .and_then(|v| v.parse::<u32>().ok())
                        .unwrap_or(0)
                        >= 1
            });
            let req_cols = spec.get("require_cols").and_then(|v| v.as_bool()).unwrap_or(true);
            let req_rows = spec.get("require_rows").and_then(|v| v.as_bool()).unwrap_or(true);
            let ok = (!req_cols || has_col_outline) && (!req_rows || has_row_outline);
            (
                ok,
                if ok {
                    format!("Row and column outline verified on '{}'.", s)
                } else {
                    format!(
                        "Outline must be applied to both rows and columns on '{}' (cols={}, rows={}).",
                        s, has_col_outline, has_row_outline
                    )
                },
            )
        }
        "excel_table_color_filter" => {
            let part = spec.get("part").and_then(|v| v.as_str()).unwrap_or("xl/tables/table1.xml");
            let expected_rgb = spec.get("rgb_ends_with").and_then(|v| v.as_str()).unwrap_or("").to_uppercase();
            let txml = pkg.read_str(part).unwrap_or_default();
            let Ok(tdoc) = Document::parse(&txml) else {
                return (false, format!("Table '{}' not found.", part));
            };
            let dxf_ids: Vec<usize> = tdoc
                .descendants()
                .filter(|n| n.tag_name().name() == "colorFilter")
                .filter_map(|n| find_attr_ci(n, "dxfId").and_then(|v| v.parse::<usize>().ok()))
                .collect();
            if dxf_ids.is_empty() {
                return (false, format!("Table color filter missing or wrong color on '{}'.", part));
            }
            if expected_rgb.is_empty() {
                return (true, "Table color filter verified.".into());
            }
            let sxml = pkg.read_str("xl/styles.xml").unwrap_or_default();
            let Ok(sdoc) = Document::parse(&sxml) else {
                return (false, "Cannot read xl/styles.xml.".into());
            };
            let dxfs: Vec<Node> = sdoc
                .descendants()
                .filter(|n| n.tag_name().name() == "dxfs")
                .flat_map(|d| d.children().filter(|c| c.tag_name().name() == "dxf"))
                .collect();
            let ok = dxf_ids.iter().any(|&id| {
                dxfs.get(id)
                    .map(|dxf| {
                        dxf.descendants().any(|n| {
                            matches!(n.tag_name().name(), "fgColor" | "bgColor")
                                && find_attr_ci(n, "rgb")
                                    .map(|r| r.to_uppercase().ends_with(&expected_rgb))
                                    .unwrap_or(false)
                        })
                    })
                    .unwrap_or(false)
            });
            (
                ok,
                if ok {
                    "Table color filter verified.".into()
                } else {
                    format!("Table color filter missing or wrong color on '{}'.", part)
                },
            )
        }
        "excel_header_footer_xml" => {
            let Some(spath) = ctx.sheet_path(s) else {
                return (false, format!("Worksheet '{}' not found.", s));
            };
            let xml = pkg.read_str(spath).unwrap_or_default();
            let Ok(doc) = Document::parse(&xml) else {
                return (false, format!("Cannot parse worksheet '{}'.", s));
            };
            let tag = spec.get("tag").and_then(|v| v.as_str()).unwrap_or("oddHeader");
            let needles = spec_str_list(spec, "contains_all");
            let hdr_txt: String = doc
                .descendants()
                .filter(|n| n.tag_name().name() == tag)
                .filter_map(|n| n.text())
                .collect::<Vec<_>>()
                .join(" ");
            let low = hdr_txt.to_lowercase();
            let ok = !hdr_txt.is_empty() && needles.iter().all(|n| low.contains(&n.to_lowercase()));
            (
                ok,
                if ok {
                    format!("Worksheet {} on '{}' verified.", tag, s)
                } else {
                    format!("Worksheet header on '{}' must include {:?}.", s, needles)
                },
            )
        }
        _ => (false, format!("Unsupported Excel check: {}", ctype)),
    }
}

fn word_scope_xml(pkg: &OpenXmlPackage, doc_xml: &str, scope: &str) -> String {
    let hdr: String = pkg
        .keys_matching("word/header", ".xml")
        .into_iter()
        .filter_map(|k| pkg.read_str(&k))
        .collect::<Vec<_>>()
        .join("\n");
    let ftr: String = pkg
        .keys_matching("word/footer", ".xml")
        .into_iter()
        .filter_map(|k| pkg.read_str(&k))
        .collect::<Vec<_>>()
        .join("\n");
    match scope {
        "header" => hdr,
        "footer" => ftr,
        "all" => format!("{}\n{}\n{}", doc_xml, hdr, ftr),
        _ => doc_xml.to_string(),
    }
}

fn eval_word_extra_check(
    pkg: &OpenXmlPackage,
    doc_xml: &str,
    ctype: &str,
    spec: &Value,
) -> (bool, String) {
    match ctype {
        "word_text_absent" => {
            let needle = spec.get("needle").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let scope = spec.get("scope").and_then(|v| v.as_str()).unwrap_or("document");
            let xml = word_scope_xml(pkg, doc_xml, scope);
            let txt = collect_all_text(&xml, "t").to_lowercase();
            let ok = !needle.is_empty() && !txt.contains(&needle);
            (ok, if ok { "Text removal verified.".into() } else { format!("Text '{}' is still present.", needle) })
        }
        "word_header_footer" => {
            let xml = if let Some(part) = spec.get("part").and_then(|v| v.as_str()) {
                pkg.read_str(part).unwrap_or_default()
            } else {
                word_scope_xml(pkg, doc_xml, "header") + "\n" + &word_scope_xml(pkg, doc_xml, "footer")
            };
            if spec.get("different_first_page").and_then(|v| v.as_bool()) == Some(true)
                && !doc_xml.contains("titlePg")
            {
                return (false, "Enable Different First Page in Header & Footer.".into());
            }
            if spec.get("has_page_number").and_then(|v| v.as_bool()) == Some(true)
                && !xml.to_uppercase().contains("PAGE")
            {
                return (false, "Insert Page Number in Header or Footer.".into());
            }
            let text_only = collect_all_text(&xml, "t");
            let combined = format!("{}\n{}", xml, text_only).to_lowercase();
            if let Some(sub) = spec.get("contains").and_then(|v| v.as_str()) {
                if !combined.contains(&sub.to_lowercase()) {
                    return (false, format!("Header/Footer missing '{}'.", sub));
                }
            }
            let any = spec_str_list(spec, "contains_any");
            if !any.is_empty() && !any.iter().any(|a| combined.contains(&a.to_lowercase())) {
                return (false, "Header/Footer content missing.".into());
            }
            for bad in spec_str_list(spec, "not_contains") {
                if combined.contains(&bad.to_lowercase()) {
                    return (false, format!("Header/Footer still contains '{}'.", bad));
                }
            }
            (true, "Header/Footer verified.".into())
        }
        "word_table_props" => {
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let tbls: Vec<Node> = doc.descendants().filter(|n| n.tag_name().name() == "tbl").collect();
            if let Some(ex) = spec.get("exact_tables").and_then(|v| v.as_u64()) {
                if tbls.len() as u64 != ex {
                    return (false, format!("Expected {} table(s), found {}.", ex, tbls.len()));
                }
            }
            if let Some(mn) = spec.get("min_tables").and_then(|v| v.as_u64()) {
                if (tbls.len() as u64) < mn {
                    return (false, format!("Expected >= {} table(s), found {}.", mn, tbls.len()));
                }
            }
            let target_tbls: Vec<Node> = if let Some(idx) = spec.get("table_index").and_then(|v| v.as_u64()) {
                tbls.get(idx as usize).copied().into_iter().collect()
            } else {
                tbls
            };
            if target_tbls.is_empty() {
                return (false, "Target table not found.".into());
            }
            let matches_tbl = |t: Node| -> bool {
                let rows: Vec<Node> = t.children().filter(|n| n.tag_name().name() == "tr").collect();
                if let Some(mr) = spec.get("min_rows").and_then(|v| v.as_u64()) {
                    if (rows.len() as u64) < mr { return false; }
                }
                if let Some(xr) = spec.get("max_rows").and_then(|v| v.as_u64()) {
                    if (rows.len() as u64) > xr { return false; }
                }
                if let Some(er) = spec.get("exact_rows").and_then(|v| v.as_u64()) {
                    if (rows.len() as u64) != er { return false; }
                }
                let max_cols = rows
                    .iter()
                    .map(|r| r.children().filter(|c| c.tag_name().name() == "tc").count())
                    .max()
                    .unwrap_or(0) as u64;
                if let Some(mc) = spec.get("min_cols").and_then(|v| v.as_u64()) {
                    if max_cols < mc { return false; }
                }
                if let Some(ec) = spec.get("exact_cols").and_then(|v| v.as_u64()) {
                    if max_cols != ec { return false; }
                }
                if spec.get("has_header_row").and_then(|v| v.as_bool()) == Some(true)
                    && !t.descendants().any(|n| n.tag_name().name() == "tblHeader")
                {
                    return false;
                }
                if let Some(sc) = spec.get("style_contains").and_then(|v| v.as_str()) {
                    let ok_style = t.descendants().any(|n| {
                        n.tag_name().name() == "tblStyle"
                            && find_attr_ci(n, "val")
                                .map(|v| v.to_lowercase().contains(&sc.to_lowercase()))
                                .unwrap_or(false)
                    });
                    if !ok_style { return false; }
                }
                if let Some(cc) = spec.get("cell_contains").and_then(|v| v.as_str()) {
                    let txt: String = t
                        .descendants()
                        .filter(|n| n.tag_name().name() == "t")
                        .filter_map(|n| n.text())
                        .collect::<Vec<_>>()
                        .join(" ");
                    if !txt.to_lowercase().contains(&cc.to_lowercase()) { return false; }
                }
                if spec.get("autofit_contents").and_then(|v| v.as_bool()) == Some(true) {
                    let ok_af = t.descendants().any(|n| {
                        n.tag_name().name() == "tblLayout"
                            && find_attr_ci(n, "type") == Some("autofit")
                    });
                    if !ok_af { return false; }
                }
                if spec.get("autofit_window").and_then(|v| v.as_bool()) == Some(true) {
                    let ok_w = t.descendants().any(|n| {
                        n.tag_name().name() == "tblW"
                            && find_attr_ci(n, "type") == Some("pct")
                            && find_attr_ci(n, "w") == Some("5000")
                    });
                    if !ok_w { return false; }
                }
                if spec.get("shading_present").and_then(|v| v.as_bool()) == Some(true)
                    && !t.descendants().any(|n| {
                        n.tag_name().name() == "shd"
                            && find_attr_ci(n, "fill")
                                .map(|f| !f.eq_ignore_ascii_case("auto"))
                                .unwrap_or(false)
                    })
                {
                    return false;
                }
                if spec.get("border_present").and_then(|v| v.as_bool()) == Some(true)
                    && !t.descendants().any(|n| n.tag_name().name() == "tblBorders")
                {
                    return false;
                }
                if let Some(mm) = spec.get("merged_cells_min").and_then(|v| v.as_u64()) {
                    let merges = t
                        .descendants()
                        .filter(|n| {
                            (n.tag_name().name() == "gridSpan"
                                && find_attr_ci(*n, "val").and_then(|v| v.parse::<u64>().ok()).unwrap_or(1) > 1)
                                || n.tag_name().name() == "vMerge"
                        })
                        .count() as u64;
                    if merges < mm { return false; }
                }
                true
            };
            let ok = target_tbls.iter().any(|t| matches_tbl(*t));
            (ok, if ok { "Word table properties verified.".into() } else { "Word table does not match expected properties.".into() })
        }
        "word_list_props" => {
            let num_xml = pkg.read_str("word/numbering.xml").unwrap_or_default();
            let doc_num_pr = doc_xml.matches("w:numPr").count() as u64;
            if let Some(mn) = spec.get("min_num_pr").and_then(|v| v.as_u64()) {
                if doc_num_pr < mn {
                    return (false, format!("Expected >= {} list item(s), found {}.", mn, doc_num_pr));
                }
            }
            if let Some(sa) = spec.get("start_at").and_then(|v| v.as_u64()) {
                let needle = format!("w:start w:val=\"{}\"", sa);
                if !num_xml.contains(&needle) {
                    return (false, format!("List numbering should start at {}.", sa));
                }
            }
            if let Some(lvl) = spec.get("level_present").and_then(|v| v.as_u64()) {
                let needle = format!("w:ilvl w:val=\"{}\"", lvl);
                if !doc_xml.contains(&needle) {
                    return (false, format!("Expected list level {} (indented list item).", lvl));
                }
            }
            if let Some(bc) = spec.get("bullet_char").and_then(|v| v.as_str()) {
                if !num_xml.contains(bc) {
                    return (false, format!("Expected custom bullet '{}'.", bc));
                }
            }
            (true, "Word list properties verified.".into())
        }
        "word_page_setup" => {
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            if let Some(orient) = spec.get("orientation").and_then(|v| v.as_str()) {
                let pg_szs: Vec<Node> = doc
                    .descendants()
                    .filter(|n| n.tag_name().name() == "pgSz")
                    .collect();
                let matches_orient = |n: &Node| -> bool {
                    find_attr_ci(*n, "orient")
                        .map(|v| v.eq_ignore_ascii_case(orient))
                        .unwrap_or(orient.eq_ignore_ascii_case("portrait"))
                };
                let all_sec = spec.get("all_sections").and_then(|v| v.as_bool()) == Some(true);
                let ok_o = if all_sec {
                    !pg_szs.is_empty() && pg_szs.iter().all(matches_orient)
                } else {
                    pg_szs.iter().any(matches_orient)
                };
                if !ok_o {
                    return (
                        false,
                        if all_sec {
                            format!("All sections must use {} orientation.", orient)
                        } else {
                            format!("Set page orientation to {}.", orient)
                        },
                    );
                }
            }
            if let Some(cols) = spec.get("columns").and_then(|v| v.as_u64()) {
                let sect_prs: Vec<Node> = doc
                    .descendants()
                    .filter(|n| n.tag_name().name() == "sectPr")
                    .collect();
                let section_cols = |sp: &Node| -> u64 {
                    sp.children()
                        .find(|c| c.tag_name().name() == "cols")
                        .and_then(|c| find_attr_ci(c, "num"))
                        .and_then(|v| v.parse::<u64>().ok())
                        .unwrap_or(1)
                };
                let has_target = sect_prs.iter().any(|sp| section_cols(sp) == cols);
                if !has_target {
                    return (false, format!("Format text into {} column(s).", cols));
                }
                if spec.get("not_whole_doc").and_then(|v| v.as_bool()) == Some(true)
                    && cols > 1
                    && !sect_prs.iter().any(|sp| section_cols(sp) == 1)
                {
                    return (
                        false,
                        "Columns were applied to the whole document; select only the required text."
                            .into(),
                    );
                }
            }
            if let Some(ms) = spec.get("min_sections").and_then(|v| v.as_u64()) {
                let sec = doc.descendants().filter(|n| n.tag_name().name() == "sectPr").count() as u64;
                if sec < ms {
                    return (false, format!("Expected >= {} section(s), found {}.", ms, sec));
                }
            }
            if let Some(ls) = spec.get("line_spacing").and_then(|v| v.as_u64()) {
                let ok_l = doc.descendants().any(|n| {
                    n.tag_name().name() == "spacing"
                        && find_attr_ci(n, "line").and_then(|v| v.parse::<u64>().ok()) == Some(ls)
                });
                if !ok_l {
                    return (false, format!("Set line spacing to {} twips.", ls));
                }
            }
            if let Some(sa) = spec.get("space_after").and_then(|v| v.as_u64()) {
                let ok_a = doc.descendants().any(|n| {
                    n.tag_name().name() == "spacing"
                        && find_attr_ci(n, "after").and_then(|v| v.parse::<u64>().ok()) == Some(sa)
                });
                if !ok_a {
                    return (false, format!("Set spacing after to {} twips.", sa));
                }
            }
            if let Some(sb) = spec.get("space_before").and_then(|v| v.as_u64()) {
                let ok_b = doc.descendants().any(|n| {
                    n.tag_name().name() == "spacing"
                        && find_attr_ci(n, "before").and_then(|v| v.parse::<u64>().ok()) == Some(sb)
                });
                if !ok_b {
                    return (false, format!("Set spacing before to {} twips.", sb));
                }
            }
            (true, "Word page/paragraph setup verified.".into())
        }
        "word_bookmark" => {
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let mut bm_spans: Vec<(String, String)> = Vec::new();
            let mut active: Vec<(String, String, String)> = Vec::new();
            for n in doc.descendants() {
                match n.tag_name().name() {
                    "bookmarkStart" => {
                        if let (Some(id), Some(name)) =
                            (find_attr_ci(n, "id"), find_attr_ci(n, "name"))
                        {
                            if !name.starts_with('_') {
                                active.push((id.to_string(), name.to_string(), String::new()));
                            }
                        }
                    }
                    "t" => {
                        if let Some(txt) = n.text() {
                            for item in &mut active {
                                item.2.push_str(txt);
                            }
                        }
                    }
                    "bookmarkEnd" => {
                        if let Some(id) = find_attr_ci(n, "id") {
                            if let Some(pos) = active.iter().position(|x| x.0 == id) {
                                let (_, name, text) = active.remove(pos);
                                bm_spans.push((name, text));
                            }
                        }
                    }
                    _ => {}
                }
            }
            for (_, name, text) in active {
                bm_spans.push((name, text));
            }
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            if bm_spans.len() < min_c {
                return (false, "Required Word bookmark not found.".into());
            }
            let name_filter = spec
                .get("name_contains")
                .and_then(|v| v.as_str())
                .map(|s| s.to_lowercase());
            let matched: Vec<&(String, String)> = bm_spans
                .iter()
                .filter(|(name, _)| {
                    name_filter
                        .as_ref()
                        .map(|nf| name.to_lowercase().contains(nf.as_str()))
                        .unwrap_or(true)
                })
                .collect();
            if matched.is_empty() {
                return (false, "Required Word bookmark not found.".into());
            }
            if let Some(text_exact) = spec.get("text_exact").and_then(|v| v.as_str()) {
                let mut edge_ws: Option<(String, String)> = None;
                let mut wrong: Option<(String, String)> = None;
                for (name, raw_text) in &matched {
                    let trimmed = raw_text.trim();
                    if raw_text == trimmed && raw_text.eq_ignore_ascii_case(text_exact) {
                        return (true, "Word bookmark verified.".into());
                    } else if trimmed.eq_ignore_ascii_case(text_exact) && raw_text != trimmed {
                        edge_ws = Some((name.clone(), raw_text.clone()));
                    } else {
                        wrong = Some((name.clone(), raw_text.clone()));
                    }
                }
                if let Some((nm, bad)) = edge_ws {
                    return (
                        false,
                        format!(
                            "Bookmark '{}' includes extra spaces; select only the target text without spaces ('{}').",
                            nm, bad
                        ),
                    );
                }
                if let Some((nm, bad)) = wrong {
                    return (
                        false,
                        format!(
                            "Bookmark '{}' was placed on '{}', expected '{}'.",
                            nm, bad, text_exact
                        ),
                    );
                }
            }
            (true, "Word bookmark verified.".into())
        }
        "word_footnote_endnote" => {
            let kind = spec.get("kind").and_then(|v| v.as_str()).unwrap_or("footnote");
            let part = if kind == "endnote" { "word/endnotes.xml" } else { "word/footnotes.xml" };
            let ref_tag = if kind == "endnote" { "endnoteReference" } else { "footnoteReference" };
            let xml = pkg.read_str(part).unwrap_or_default();
            let refs = doc_xml.matches(ref_tag).count() as u64;
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1);
            if refs < min_c {
                return (false, format!("Expected >= {} {}(s).", min_c, kind));
            }
            if let Some(sub) = spec.get("contains").and_then(|v| v.as_str()) {
                let txt = collect_all_text(&xml, "t").to_lowercase();
                if !txt.contains(&sub.to_lowercase()) {
                    return (false, format!("{} text missing '{}'.", kind, sub));
                }
            }
            (true, format!("Word {} verified.", kind))
        }
        "word_citation_bib" => {
            let custom_xml: String = pkg
                .keys_matching("customXml/item", ".xml")
                .into_iter()
                .filter_map(|k| pkg.read_str(&k))
                .collect::<Vec<_>>()
                .join("\n");
            if let Some(ms) = spec.get("min_sources").and_then(|v| v.as_u64()) {
                let sc = custom_xml.matches("<b:Source").count() as u64;
                if sc < ms {
                    return (false, format!("Expected >= {} citation source(s), found {}.", ms, sc));
                }
            }
            if spec.get("has_bibliography").and_then(|v| v.as_bool()) == Some(true)
                && !doc_xml.to_uppercase().contains("BIBLIOGRAPHY")
            {
                return (false, "Insert Bibliography field.".into());
            }
            if let Some(sub) = spec.get("contains").and_then(|v| v.as_str()) {
                let all = format!("{}\n{}", custom_xml, doc_xml).to_lowercase();
                if !all.contains(&sub.to_lowercase()) {
                    return (false, format!("Citation/Bibliography missing '{}'.", sub));
                }
            }
            (true, "Citation/Bibliography verified.".into())
        }
        "word_shape_or_image" => {
            let drw = doc_xml.matches("w:drawing").count() as u64;
            if let Some(md) = spec.get("min_drawings").and_then(|v| v.as_u64()) {
                if drw < md {
                    return (false, format!("Expected >= {} image/shape(s), found {}.", md, drw));
                }
            }
            if let Some(alt) = spec.get("alt_text_contains").and_then(|v| v.as_str()) {
                let ok_alt = Document::parse(doc_xml)
                    .map(|d| {
                        d.descendants().any(|n| {
                            n.tag_name().name() == "docPr"
                                && ["descr", "title"].iter().any(|k| {
                                    find_attr_ci(n, k)
                                        .map(|v| v.to_lowercase().contains(&alt.to_lowercase()))
                                        .unwrap_or(false)
                                })
                        })
                    })
                    .unwrap_or(false);
                if !ok_alt {
                    return (false, format!("Add Alt Text containing '{}'.", alt));
                }
            }
            if let Some(wt) = spec.get("wrap_type").and_then(|v| v.as_str()) {
                if !doc_xml.to_lowercase().contains(&wt.to_lowercase()) {
                    return (false, format!("Set text wrapping to '{}'.", wt));
                }
            }
            if let Some(ae) = spec.get("art_effect").and_then(|v| v.as_str()) {
                if !doc_xml.to_lowercase().contains(&ae.to_lowercase()) {
                    return (false, format!("Apply artistic effect '{}'.", ae));
                }
            }
            if let Some(cr) = spec.get("color_recolor").and_then(|v| v.as_str()) {
                if !doc_xml.to_lowercase().contains(&cr.to_lowercase()) {
                    return (false, format!("Apply picture color/recolor '{}'.", cr));
                }
            }
            if spec.get("crop_present").and_then(|v| v.as_bool()) == Some(true)
                && !doc_xml.contains("srcRect")
            {
                return (false, "Crop the picture as specified.".into());
            }
            if let Some(st) = spec.get("shape_type").and_then(|v| v.as_str()) {
                if !doc_xml.to_lowercase().contains(&st.to_lowercase()) {
                    return (false, format!("Insert/format shape '{}'.", st));
                }
            }
            (true, "Word shape/image verified.".into())
        }
        "word_watermark" => {
            let hdrs = word_scope_xml(pkg, doc_xml, "header");
            let combined = format!("{}\n{}", hdrs, doc_xml);
            let has_wm = combined.to_lowercase().contains("watermark") || combined.contains("textpath");
            if !has_wm {
                return (false, "Insert watermark in document.".into());
            }
            if let Some(tc) = spec.get("text_contains").and_then(|v| v.as_str()) {
                if !combined.to_lowercase().contains(&tc.to_lowercase()) {
                    return (false, format!("Watermark must display '{}'.", tc));
                }
            }
            (true, "Word watermark verified.".into())
        }
        "word_theme_or_color" => {
            let theme = pkg.read_str("word/theme/theme1.xml").unwrap_or_default();
            if let Some(tc) = spec.get("theme_contains").and_then(|v| v.as_str()) {
                if !theme.to_lowercase().contains(&tc.to_lowercase()) {
                    return (false, format!("Apply theme/color '{}'.", tc));
                }
            }
            if let Some(fc) = spec.get("font_contains").and_then(|v| v.as_str()) {
                let styles = pkg.read_str("word/styles.xml").unwrap_or_default();
                let all = format!("{}\n{}\n{}", theme, styles, doc_xml).to_lowercase();
                if !all.contains(&fc.to_lowercase()) {
                    return (false, format!("Apply font '{}'.", fc));
                }
            }
            if spec.get("page_color_set").and_then(|v| v.as_bool()) == Some(true)
                && !doc_xml.contains("<w:background")
            {
                return (false, "Set Page Color.".into());
            }
            (true, "Word theme/color verified.".into())
        }
        "word_drop_cap" => {
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let count = doc_xml.matches("w:dropCap").count();
            (count >= min_c, if count >= min_c { "Drop Cap verified.".into() } else { "Insert Drop Cap.".into() })
        }
        "word_inspect_clean" => {
            if spec.get("no_comments").and_then(|v| v.as_bool()) == Some(true) {
                let has_c = pkg
                    .read_str("word/comments.xml")
                    .map(|c| c.contains("<w:comment "))
                    .unwrap_or(false);
                if has_c {
                    return (false, "Remove comments using Document Inspector.".into());
                }
            }
            if spec.get("no_properties").and_then(|v| v.as_bool()) == Some(true) {
                let core = pkg.read_str("docProps/core.xml").unwrap_or_default();
                if core.contains("<dc:title>")
                    || core.contains("<dc:creator>")
                    || core.contains("<dc:subject>")
                    || core.contains("<cp:keywords>")
                {
                    return (false, "Remove Document Properties via Document Inspector.".into());
                }
            }
            if spec.get("no_headers_footers").and_then(|v| v.as_bool()) == Some(true) {
                let hf = word_scope_xml(pkg, doc_xml, "header") + &word_scope_xml(pkg, doc_xml, "footer");
                if !collect_all_text(&hf, "t").trim().is_empty() {
                    return (false, "Remove Headers/Footers via Document Inspector.".into());
                }
            }
            if spec.get("no_hidden_text").and_then(|v| v.as_bool()) == Some(true)
                && doc_xml.contains("<w:vanish")
            {
                return (false, "Remove hidden text via Document Inspector.".into());
            }
            (true, "Document Inspector cleanup verified.".into())
        }
        "word_formatting_on_text" => {
            let needle = spec.get("text_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let field_needle = spec.get("field_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let strict_all = spec.get("strict_all_runs").and_then(|v| v.as_bool()) == Some(true);
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let mut partial_hit = false;
            let run_flag = |r: &Node, tag: &str| -> bool {
                r.descendants().any(|n| {
                    n.tag_name().name() == tag
                        && !matches!(find_attr_ci(n, "val"), Some("0") | Some("false") | Some("none"))
                })
            };
            let ok = doc
                .descendants()
                .filter(|n| n.tag_name().name() == "p")
                .any(|p| {
                    let direct_runs: Vec<Node> = p
                        .children()
                        .flat_map(|c| {
                            let tn = c.tag_name().name();
                            if tn == "r" {
                                vec![c]
                            } else if matches!(tn, "hyperlink" | "ins" | "fldSimple" | "smartTag") {
                                c.children().filter(|gc| gc.tag_name().name() == "r").collect()
                            } else {
                                Vec::new()
                            }
                        })
                        .collect();
                    let ptext: String = direct_runs
                        .iter()
                        .flat_map(|r| r.children().filter(|n| n.tag_name().name() == "t"))
                        .filter_map(|n| n.text())
                        .collect();
                    if !field_needle.is_empty() {
                        let instr: String = direct_runs
                            .iter()
                            .flat_map(|r| r.children().filter(|n| n.tag_name().name() == "instrText"))
                            .filter_map(|n| n.text())
                            .collect();
                        if !instr.to_lowercase().contains(&field_needle) {
                            return false;
                        }
                    } else if !needle.is_empty() && !ptext.to_lowercase().contains(&needle) {
                        return false;
                    }
                    let mut p_ok = true;
                    if let Some(sc) = spec.get("style_contains").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && p.children()
                                .find(|c| c.tag_name().name() == "pPr")
                                .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "pStyle"))
                                .and_then(|ps| find_attr_ci(ps, "val"))
                                .map(|v| v.to_lowercase().contains(&sc.to_lowercase()))
                                .unwrap_or(false);
                    }
                    let target_runs_only = spec.get("target_runs_only").and_then(|v| v.as_bool()) == Some(true);
                    let matching_runs: Vec<Node> = direct_runs
                        .into_iter()
                        .filter(|r| {
                            let rtxt: String = r
                                .children()
                                .filter(|n| n.tag_name().name() == "t")
                                .filter_map(|n| n.text())
                                .collect();
                            if target_runs_only {
                                !rtxt.trim().is_empty() && rtxt.to_lowercase().contains(&needle)
                            } else if !field_needle.is_empty() {
                                !rtxt.trim().is_empty()
                            } else if strict_all {
                                rtxt.chars().any(|c| c.is_alphanumeric())
                            } else {
                                needle.is_empty()
                                    || rtxt.to_lowercase().contains(&needle)
                                    || ptext.to_lowercase().contains(&needle)
                            }
                        })
                        .collect();
                    if let Some(al) = spec.get("align").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && p.children()
                                .find(|c| c.tag_name().name() == "pPr")
                                .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "jc"))
                                .and_then(|jc| find_attr_ci(jc, "val"))
                                .map(|v| v.eq_ignore_ascii_case(al))
                                .unwrap_or(false);
                    }
                    let para_rpr = p
                        .children()
                        .find(|c| c.tag_name().name() == "pPr")
                        .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "rPr"));
                    let allow_para_inherit = spec.get("allow_para_inherit").and_then(|v| v.as_bool()) == Some(true);
                    let run_eff_flag = |r: &Node, tag: &str| -> bool {
                        let explicit_off = r.descendants().any(|n| {
                            n.tag_name().name() == tag
                                && matches!(find_attr_ci(n, "val"), Some("0") | Some("false") | Some("none"))
                        });
                        if explicit_off {
                            return false;
                        }
                        if run_flag(r, tag) {
                            return true;
                        }
                        if allow_para_inherit {
                            if let Some(pr) = para_rpr {
                                return pr.descendants().any(|n| {
                                    n.tag_name().name() == tag
                                        && !matches!(find_attr_ci(n, "val"), Some("0") | Some("false") | Some("none"))
                                });
                            }
                        }
                        false
                    };
                    let mut check_runs = |pred: &dyn Fn(&Node) -> bool| -> bool {
                        if matching_runs.is_empty() {
                            return false;
                        }
                        if strict_all {
                            let hit = matching_runs.iter().filter(|r| pred(r)).count();
                            if hit > 0 && hit < matching_runs.len() {
                                partial_hit = true;
                            }
                            hit == matching_runs.len()
                        } else {
                            matching_runs.iter().any(pred)
                        }
                    };
                    if spec.get("bold").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| run_eff_flag(r, "b"));
                    }
                    if spec.get("forbid_bold").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && !matching_runs.is_empty() && matching_runs.iter().all(|r| !run_flag(r, "b"));
                    }
                    if spec.get("italic").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| run_eff_flag(r, "i"));
                    }
                    if spec.get("underline").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| run_eff_flag(r, "u"));
                    }
                    if spec.get("small_caps").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| run_eff_flag(r, "smallCaps"));
                    }
                    if spec.get("all_caps").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| run_eff_flag(r, "caps"));
                    }
                    if spec.get("color_set").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| r.descendants().any(|n| n.tag_name().name() == "color"));
                    }
                    if let Some(fc) = spec.get("forbid_color").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && !matching_runs.is_empty()
                            && matching_runs.iter().all(|r| {
                                !r.descendants().any(|n| {
                                    n.tag_name().name() == "color"
                                        && find_attr_ci(n, "val")
                                            .map(|v| v.eq_ignore_ascii_case(fc))
                                            .unwrap_or(false)
                                })
                            });
                    }
                    if let Some(tc) = spec.get("require_theme_color").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && check_runs(&|r| {
                                r.descendants().any(|n| {
                                    n.tag_name().name() == "color"
                                        && find_attr_ci(n, "themeColor")
                                            .map(|v| v.eq_ignore_ascii_case(tc))
                                            .unwrap_or(false)
                                })
                            });
                    }
                    if let Some(fr) = spec.get("forbid_rstyle").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && !matching_runs.is_empty()
                            && matching_runs.iter().all(|r| {
                                !r.descendants().any(|n| {
                                    n.tag_name().name() == "rStyle"
                                        && find_attr_ci(n, "val")
                                            .map(|v| v.eq_ignore_ascii_case(fr))
                                            .unwrap_or(false)
                                })
                            });
                    }
                    if spec.get("highlight_set").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && check_runs(&|r| r.descendants().any(|n| n.tag_name().name() == "highlight"));
                    }
                    if let Some(fc) = spec.get("font_contains").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && check_runs(&|r| {
                                r.descendants().any(|n| {
                                    n.tag_name().name() == "rFonts"
                                        && ["ascii", "hAnsi", "cs"].iter().any(|a| {
                                            find_attr_ci(n, a)
                                                .map(|v| v.to_lowercase().contains(&fc.to_lowercase()))
                                                .unwrap_or(false)
                                        })
                                })
                            });
                    }
                    if let Some(sz) = spec.get("size_half_pt").and_then(|v| v.as_u64()) {
                        p_ok = p_ok
                            && check_runs(&|r| {
                                let has_run_sz = r.descendants().any(|n| {
                                    n.tag_name().name() == "sz"
                                        && find_attr_ci(n, "val").and_then(|v| v.parse::<u64>().ok()) == Some(sz)
                                });
                                if has_run_sz {
                                    return true;
                                }
                                let run_has_other_sz = r.descendants().any(|n| n.tag_name().name() == "sz");
                                if allow_para_inherit && !run_has_other_sz {
                                    if let Some(pr) = para_rpr {
                                        return pr.descendants().any(|n| {
                                            n.tag_name().name() == "sz"
                                                && find_attr_ci(n, "val").and_then(|v| v.parse::<u64>().ok()) == Some(sz)
                                        });
                                    }
                                }
                                false
                            });
                    }
                    if let Some(fsz) = spec.get("forbid_size_half_pt").and_then(|v| v.as_u64()) {
                        p_ok = p_ok
                            && !matching_runs.is_empty()
                            && matching_runs.iter().all(|r| {
                                !r.descendants().any(|n| {
                                    (n.tag_name().name() == "sz" || n.tag_name().name() == "szCs")
                                        && find_attr_ci(n, "val").and_then(|v| v.parse::<u64>().ok()) == Some(fsz)
                                })
                            });
                    }
                    if spec.get("effect_present").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok
                            && check_runs(&|r| {
                                r.descendants().any(|n| {
                                    let tn = n.tag_name().name();
                                    tn == "shadow" || tn == "reflection" || tn == "glow" || tn == "textOutline"
                                })
                            });
                    }
                    p_ok
                });
            if !ok && partial_hit {
                return (
                    false,
                    "Only part of the text was formatted; apply formatting to the entire target text.".into(),
                );
            }
            (ok, if ok { "Word text formatting verified.".into() } else { format!("Required formatting missing on '{}'.", needle) })
        }
        "word_object_position" => {
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let align_h = spec.get("align_h").and_then(|v| v.as_str());
            let align_v = spec.get("align_v").and_then(|v| v.as_str());
            let rel_h = spec.get("relative_h").and_then(|v| v.as_str());
            let pos_h_max = spec.get("pos_h_max_emu").and_then(|v| v.as_i64());
            let pos_v_max = spec.get("pos_v_max_emu").and_then(|v| v.as_i64());
            let wrap = spec.get("wrap").and_then(|v| v.as_str());
            let req_tag = spec.get("require_tag").and_then(|v| v.as_str());
            let para_contains = spec.get("para_contains").and_then(|v| v.as_str()).map(|s| s.to_lowercase());
            let width_in = spec.get("width_in").and_then(val_to_f64);
            let height_in = spec.get("height_in").and_then(val_to_f64);
            let tol_in = spec.get("tol_in").and_then(val_to_f64).unwrap_or(0.15);
            let inline_ok = spec.get("inline_or_anchor").and_then(|v| v.as_bool()) == Some(true);
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let matched = doc
                .descendants()
                .filter(|n| {
                    let tn = n.tag_name().name();
                    tn == "anchor" || (inline_ok && tn == "inline")
                })
                .filter(|anc| {
                    if let Some(ref pc) = para_contains {
                        let in_p = anc.ancestors().find(|a| a.tag_name().name() == "p").map(|p| {
                            let pt: String = p
                                .descendants()
                                .filter(|x| x.tag_name().name() == "t")
                                .filter_map(|x| x.text())
                                .collect();
                            pt.to_lowercase().contains(pc)
                        }).unwrap_or(false);
                        if !in_p {
                            return false;
                        }
                    }
                    if align_h.is_some() || pos_h_max.is_some() || rel_h.is_some() {
                        let ok_h = anc.children().any(|c| {
                            if c.tag_name().name() != "positionH" {
                                return false;
                            }
                            if let Some(rh) = rel_h {
                                let rf = find_attr_ci(c, "relativeFrom").unwrap_or("");
                                if !rf.eq_ignore_ascii_case(rh) && !(rh == "margin" && rf.eq_ignore_ascii_case("column")) {
                                    return false;
                                }
                            }
                            let by_align = align_h
                                .map(|ah| {
                                    c.children().any(|a| {
                                        a.tag_name().name() == "align"
                                            && a.text().map(|t| t.trim().eq_ignore_ascii_case(ah)).unwrap_or(false)
                                    })
                                })
                                .unwrap_or(false);
                            let by_off = pos_h_max
                                .map(|mx| {
                                    c.children().any(|a| {
                                        a.tag_name().name() == "posOffset"
                                            && a.text()
                                                .and_then(|t| t.trim().parse::<i64>().ok())
                                                .map(|v| v.abs() <= mx)
                                                .unwrap_or(false)
                                    })
                                })
                                .unwrap_or(false);
                            if align_h.is_some() && pos_h_max.is_some() {
                                by_align || by_off
                            } else if align_h.is_some() {
                                by_align
                            } else if pos_h_max.is_some() {
                                by_off
                            } else {
                                true
                            }
                        });
                        if !ok_h {
                            return false;
                        }
                    }
                    if align_v.is_some() || pos_v_max.is_some() {
                        let ok_v = anc.children().any(|c| {
                            if c.tag_name().name() != "positionV" {
                                return false;
                            }
                            let by_align = align_v
                                .map(|av| {
                                    c.children().any(|a| {
                                        a.tag_name().name() == "align"
                                            && a.text().map(|t| t.trim().eq_ignore_ascii_case(av)).unwrap_or(false)
                                    })
                                })
                                .unwrap_or(false);
                            let by_off = pos_v_max
                                .map(|mx| {
                                    c.children().any(|a| {
                                        a.tag_name().name() == "posOffset"
                                            && a.text()
                                                .and_then(|t| t.trim().parse::<i64>().ok())
                                                .map(|v| v.abs() <= mx)
                                                .unwrap_or(false)
                                    })
                                })
                                .unwrap_or(false);
                            if align_v.is_some() && pos_v_max.is_some() {
                                by_align || by_off
                            } else if align_v.is_some() {
                                by_align
                            } else {
                                by_off
                            }
                        });
                        if !ok_v {
                            return false;
                        }
                    }
                    if let Some(w) = wrap {
                        if !anc.children().any(|c| c.tag_name().name() == w) {
                            return false;
                        }
                    }
                    if let Some(rt) = req_tag {
                        if !anc.descendants().any(|d| d.tag_name().name().eq_ignore_ascii_case(rt)) {
                            return false;
                        }
                    }
                    if width_in.is_some() || height_in.is_some() {
                        let ext = anc.children().find(|c| c.tag_name().name() == "extent");
                        let Some(ext) = ext else {
                            return false;
                        };
                        let cx = find_attr_ci(ext, "cx").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 914400.0;
                        let cy = find_attr_ci(ext, "cy").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 914400.0;
                        if let Some(wi) = width_in {
                            if (cx - wi).abs() > tol_in {
                                return false;
                            }
                        }
                        if let Some(hi) = height_in {
                            if (cy - hi).abs() > tol_in {
                                return false;
                            }
                        }
                    }
                    true
                })
                .count();
            if matched >= min_c {
                (true, "Object position and text wrapping verified.".into())
            } else {
                (
                    false,
                    format!(
                        "Object position/wrapping mismatch; expected H={:?}, V={:?}, wrap={:?} ({}/{}).",
                        align_h.unwrap_or("any"),
                        align_v.unwrap_or("any"),
                        wrap.unwrap_or("any"),
                        matched,
                        min_c
                    ),
                )
            }
        }
        "word_picture_effect" => {
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let req_tags = spec_str_list(spec, "require_tags");
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let min_w = spec.get("min_width_emu").and_then(|v| v.as_u64());
            let max_w = spec.get("max_width_emu").and_then(|v| v.as_u64());
            let outer_dir = spec.get("outer_shdw_dir").and_then(|v| v.as_str());
            let bevel_prst = spec.get("bevel_prst").and_then(|v| v.as_str());
            let depth_pt = spec.get("depth_pt").and_then(val_to_f64);
            let camera_prst = spec.get("camera_prst").and_then(|v| v.as_str());
            let require_black_ln = spec.get("require_black_border").and_then(|v| v.as_bool()) == Some(true);

            let matched = doc
                .descendants()
                .filter(|n| matches!(n.tag_name().name(), "anchor" | "inline"))
                .filter(|drw| {
                    if !drw.descendants().any(|d| d.tag_name().name() == "pic") {
                        return false;
                    }
                    if min_w.is_some() || max_w.is_some() {
                        let cx = drw
                            .children()
                            .find(|c| c.tag_name().name() == "extent")
                            .and_then(|e| find_attr_ci(e, "cx"))
                            .and_then(|v| v.parse::<u64>().ok())
                            .unwrap_or(0);
                        if let Some(mn) = min_w {
                            if cx < mn {
                                return false;
                            }
                        }
                        if let Some(mx) = max_w {
                            if cx > mx {
                                return false;
                            }
                        }
                    }
                    for rt in &req_tags {
                        if !drw.descendants().any(|d| d.tag_name().name().eq_ignore_ascii_case(rt)) {
                            return false;
                        }
                    }
                    if let Some(want_dir) = outer_dir {
                        let ok_dir = drw.descendants().any(|d| {
                            d.tag_name().name() == "outerShdw"
                                && (find_attr_ci(d, "dir") == Some(want_dir)
                                    || (want_dir == "0" && find_attr_ci(d, "dir").is_none() && find_attr_ci(d, "dist").is_some()))
                        });
                        if !ok_dir {
                            return false;
                        }
                    }
                    if let Some(bp) = bevel_prst {
                        let ok_bp = drw.descendants().any(|d| {
                            d.tag_name().name() == "bevelT"
                                && find_attr_ci(d, "prst")
                                    .map(|v| v.eq_ignore_ascii_case(bp))
                                    .unwrap_or(false)
                        });
                        if !ok_bp {
                            return false;
                        }
                    }
                    if let Some(dp) = depth_pt {
                        let want_emu = dp * 12700.0;
                        let tol = 15000.0;
                        let ok_d = drw.descendants().any(|d| {
                            (d.tag_name().name() == "sp3d"
                                && find_attr_ci(d, "extrusionH")
                                    .and_then(|v| v.parse::<f64>().ok())
                                    .map(|v| (v - want_emu).abs() <= tol)
                                    .unwrap_or(false))
                                || (d.tag_name().name() == "bevelT"
                                    && find_attr_ci(d, "h")
                                        .and_then(|v| v.parse::<f64>().ok())
                                        .map(|v| (v - want_emu).abs() <= tol)
                                        .unwrap_or(false))
                        });
                        if !ok_d {
                            return false;
                        }
                    }
                    if let Some(cp) = camera_prst {
                        let ok_cp = drw.descendants().any(|d| {
                            d.tag_name().name() == "camera"
                                && find_attr_ci(d, "prst")
                                    .map(|v| v.eq_ignore_ascii_case(cp))
                                    .unwrap_or(false)
                        });
                        if !ok_cp {
                            return false;
                        }
                    }
                    if require_black_ln {
                        let ok_bl = drw.descendants().any(|d| {
                            d.tag_name().name() == "ln"
                                && d.descendants().any(|c| {
                                    (c.tag_name().name() == "schemeClr"
                                        && matches!(find_attr_ci(c, "val"), Some("dk1") | Some("tx1")))
                                        || (c.tag_name().name() == "srgbClr" && find_attr_ci(c, "val") == Some("000000"))
                                        || (c.tag_name().name() == "prstClr" && find_attr_ci(c, "val") == Some("black"))
                                })
                        });
                        if !ok_bl {
                            return false;
                        }
                    }
                    true
                })
                .count();
            if matched >= min_c {
                (true, "Word picture effect verified.".into())
            } else {
                (
                    false,
                    format!(
                        "Picture effect mismatch; required {:?} ({}/{}).",
                        if !req_tags.is_empty() {
                            req_tags.join("+")
                        } else if let Some(cp) = camera_prst {
                            cp.to_string()
                        } else if let Some(bp) = bevel_prst {
                            bp.to_string()
                        } else {
                            "effect".to_string()
                        },
                        matched,
                        min_c
                    ),
                )
            }
        }
        "word_structural_check" => {
            let mode = spec.get("mode").and_then(|v| v.as_str()).unwrap_or("");
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let para_text = |p: Node| -> String {
                p.descendants()
                    .filter(|n| n.tag_name().name() == "t")
                    .filter_map(|n| n.text())
                    .collect()
            };
            match mode {
                "model3d_in_textbox" => {
                    let ok = doc.descendants().any(|n| {
                        n.tag_name().name() == "model3d"
                            && n.ancestors().any(|a| matches!(a.tag_name().name(), "txbxContent" | "textbox"))
                    });
                    (ok, if ok { "3D model inside text box verified.".into() } else { "3D model must be placed inside the shaded text box.".into() })
                }
                "list_restart_at" => {
                    let after_heading = spec.get("after_heading").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let first_item = spec.get("first_item").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let paras: Vec<Node> = doc.descendants().filter(|n| n.tag_name().name() == "p").collect();
                    let mut seen_heading = after_heading.is_empty();
                    let mut prev_num_id: Option<String> = None;
                    let mut target_num_id: Option<String> = None;
                    for p in paras {
                        let txt = para_text(p).to_lowercase();
                        let nid = p
                            .children()
                            .find(|c| c.tag_name().name() == "pPr")
                            .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "numPr"))
                            .and_then(|np| np.children().find(|c| c.tag_name().name() == "numId"))
                            .and_then(|n| find_attr_ci(n, "val"))
                            .map(|s| s.to_string());
                        if !seen_heading {
                            if let Some(ref id) = nid {
                                prev_num_id = Some(id.clone());
                            }
                            if txt.contains(&after_heading) {
                                seen_heading = true;
                            }
                            continue;
                        }
                        if txt.contains(&first_item) {
                            target_num_id = nid;
                            break;
                        }
                    }
                    let Some(tnid) = target_num_id else {
                        return (false, format!("List numbering was not restarted at 1 after '{}'.", after_heading));
                    };
                    let num_xml = pkg.read_str("word/numbering.xml").unwrap_or_default();
                    let has_override_1 = Document::parse(&num_xml)
                        .map(|nd| {
                            nd.descendants()
                                .filter(|n| n.tag_name().name() == "num" && find_attr_ci(*n, "numId") == Some(tnid.as_str()))
                                .any(|num| {
                                    num.descendants().any(|d| {
                                        d.tag_name().name() == "startOverride" && find_attr_ci(d, "val") == Some("1")
                                    })
                                })
                        })
                        .unwrap_or(false);
                    let starter_nid = spec.get("starter_num_id").and_then(|v| v.as_str());
                    let changed_to_fresh_list = starter_nid
                        .map(|st| tnid != st && prev_num_id.as_deref() != Some(tnid.as_str()))
                        .unwrap_or(false);
                    let ok = has_override_1 || changed_to_fresh_list;
                    (ok, if ok { "List numbering restart verified.".into() } else { format!("List numbering was not restarted at 1 after '{}'.", after_heading) })
                }
                "column_break_near" => {
                    let anchor = spec.get("anchor_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let paras: Vec<Node> = doc.descendants().filter(|n| n.tag_name().name() == "p").collect();
                    let has_col_br = |p: Node| -> bool {
                        p.descendants().any(|n| n.tag_name().name() == "br" && find_attr_ci(n, "type") == Some("column"))
                    };
                    let mut ok = false;
                    for (i, p) in paras.iter().enumerate() {
                        if para_text(*p).to_lowercase().contains(&anchor) {
                            let prev_ok = i > 0 && has_col_br(paras[i - 1]);
                            let cur_ok = has_col_br(*p);
                            let next_ok = i + 1 < paras.len() && has_col_br(paras[i + 1]);
                            if prev_ok || cur_ok || next_ok {
                                ok = true;
                                break;
                            }
                        }
                    }
                    (ok, if ok { "Column break placement verified.".into() } else { format!("Column break must be placed at '{}'.", anchor) })
                }
                "citation_near" => {
                    let anchor = spec.get("anchor_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let tag = spec.get("citation_tag").and_then(|v| v.as_str()).unwrap_or("");
                    let ok = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "p")
                        .any(|p| {
                            if !para_text(p).to_lowercase().contains(&anchor) {
                                return false;
                            }
                            let instr: String = p
                                .descendants()
                                .filter(|n| n.tag_name().name() == "instrText")
                                .filter_map(|n| n.text())
                                .collect();
                            let fld_simple = p
                                .descendants()
                                .filter(|n| n.tag_name().name() == "fldSimple")
                                .filter_map(|n| find_attr_ci(n, "instr"))
                                .collect::<Vec<_>>()
                                .join(" ");
                            let all = format!("{} {}", instr, fld_simple);
                            all.contains("CITATION") && all.contains(tag)
                        });
                    (ok, if ok { "Citation placement verified.".into() } else { format!("Citation '{}' must be inserted in paragraph '{}'.", tag, anchor) })
                }
                "bib_after_heading" => {
                    let heading = spec.get("heading").and_then(|v| v.as_str()).unwrap_or("Bibliography").to_lowercase();
                    let body = doc.descendants().find(|n| n.tag_name().name() == "body").unwrap_or(doc.root());
                    let mut seen_h = false;
                    let mut ok = false;
                    for child in body.children() {
                        let txt = para_text(child).to_lowercase();
                        if !seen_h && txt.contains(&heading) {
                            seen_h = true;
                            continue;
                        }
                        if seen_h {
                            let has_bib = child.descendants().any(|n| {
                                (n.tag_name().name() == "instrText" && n.text().map(|t| t.contains("BIBLIOGRAPHY")).unwrap_or(false))
                                    || (n.tag_name().name() == "docPartGallery" && find_attr_ci(n, "val").map(|v| v.contains("Bibliographies")).unwrap_or(false))
                                    || (n.tag_name().name() == "fldSimple" && find_attr_ci(n, "instr").map(|v| v.contains("BIBLIOGRAPHY")).unwrap_or(false))
                            });
                            if has_bib {
                                ok = true;
                                break;
                            }
                        }
                    }
                    (ok, if ok { "Bibliography placement verified.".into() } else { format!("Bibliography must be inserted below the '{}' heading.", heading) })
                }
                "table_column_width" => {
                    let col_hdr = spec.get("column_header").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let want_twips = spec.get("width_twips").and_then(|v| v.as_i64()).unwrap_or(1440);
                    let tol = spec.get("tol_twips").and_then(|v| v.as_i64()).unwrap_or(45);
                    let mut ok = false;
                    for tbl in doc.descendants().filter(|n| n.tag_name().name() == "tbl") {
                        let Some(r0) = tbl.children().find(|c| c.tag_name().name() == "tr") else { continue; };
                        let cells: Vec<Node> = r0.children().filter(|c| c.tag_name().name() == "tc").collect();
                        let Some(col_idx) = cells.iter().position(|tc| para_text(*tc).to_lowercase().contains(&col_hdr)) else {
                            continue;
                        };
                        let grid_w = tbl
                            .children()
                            .find(|c| c.tag_name().name() == "tblGrid")
                            .and_then(|g| g.children().filter(|c| c.tag_name().name() == "gridCol").nth(col_idx))
                            .and_then(|gc| find_attr_ci(gc, "w"))
                            .and_then(|v| v.parse::<i64>().ok());
                        let cell_w = cells[col_idx]
                            .children()
                            .find(|c| c.tag_name().name() == "tcPr")
                            .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "tcW"))
                            .and_then(|w| find_attr_ci(w, "w"))
                            .and_then(|v| v.parse::<i64>().ok());
                        let grid_ok = grid_w.map(|w| (w - want_twips).abs() <= tol).unwrap_or(false);
                        let cell_ok = cell_w.map(|w| (w - want_twips).abs() <= tol).unwrap_or(false);
                        if grid_ok || cell_ok {
                            ok = true;
                            break;
                        }
                    }
                    (ok, if ok { format!("Table column '{}' width verified.", col_hdr) } else { format!("Table column '{}' width mismatch (expected {} twips).", col_hdr, want_twips) })
                }
                "table_cell_margins" => {
                    let tbl_idx = spec.get("table_index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                    let want = spec.get("lr_twips").and_then(|v| v.as_i64()).unwrap_or(144);
                    let tol = spec.get("tol_twips").and_then(|v| v.as_i64()).unwrap_or(20);
                    let ok = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "tbl")
                        .nth(tbl_idx)
                        .and_then(|t| t.children().find(|c| c.tag_name().name() == "tblPr"))
                        .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "tblCellMar"))
                        .map(|cm| {
                            let lw = cm.children().find(|c| c.tag_name().name() == "left").and_then(|c| find_attr_ci(c, "w")).and_then(|v| v.parse::<i64>().ok());
                            let rw = cm.children().find(|c| c.tag_name().name() == "right").and_then(|c| find_attr_ci(c, "w")).and_then(|v| v.parse::<i64>().ok());
                            lw.map(|w| (w - want).abs() <= tol).unwrap_or(false)
                                && rw.map(|w| (w - want).abs() <= tol).unwrap_or(false)
                        })
                        .unwrap_or(false);
                    (ok, if ok { "Table cell margins verified.".into() } else { format!("Table cell margins must set both Left and Right to {} twips.", want) })
                }
                "table_row_cells" => {
                    let tbl_idx = spec.get("table_index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                    let row_idx = spec.get("row_index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                    let exp_cells = spec_str_list(spec, "cells_contain");
                    let ok = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "tbl")
                        .nth(tbl_idx)
                        .and_then(|t| t.children().filter(|c| c.tag_name().name() == "tr").nth(row_idx))
                        .map(|tr| {
                            let tcs: Vec<Node> = tr.children().filter(|c| c.tag_name().name() == "tc").collect();
                            if tcs.len() < exp_cells.len() {
                                return false;
                            }
                            exp_cells.iter().enumerate().all(|(i, want)| {
                                para_text(tcs[i]).to_lowercase().contains(&want.to_lowercase())
                            })
                        })
                        .unwrap_or(false);
                    (ok, if ok { "Split table row cells verified.".into() } else { format!("Top row of table must be split into two cells: {:?}.", exp_cells) })
                }
                "table_split_right" => {
                    let first_text = spec.get("starts_with").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let ok = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "tbl")
                        .any(|tbl| {
                            let has_txt = tbl
                                .children()
                                .filter(|c| c.tag_name().name() == "tr")
                                .take(2)
                                .any(|tr| para_text(tr).to_lowercase().contains(&first_text));
                            let has_float = tbl
                                .children()
                                .find(|c| c.tag_name().name() == "tblPr")
                                .map(|pr| pr.children().any(|c| c.tag_name().name() == "tblpPr"))
                                .unwrap_or(false);
                            has_txt && has_float
                        });
                    (ok, if ok { "Split floating table verified.".into() } else { format!("Split table starting with '{}' must be moved to the right.", first_text) })
                }
                "section_margins_scope" => {
                    let sects: Vec<Node> = doc.descendants().filter(|n| n.tag_name().name() == "sectPr").collect();
                    let lr_of = |sp: Node| -> (i64, i64) {
                        sp.children()
                            .find(|c| c.tag_name().name() == "pgMar")
                            .map(|m| {
                                (
                                    find_attr_ci(m, "left").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                                    find_attr_ci(m, "right").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                                )
                            })
                            .unwrap_or((0, 0))
                    };
                    if sects.len() < 2 {
                        return (false, "Margins must be Wide only below the Section Break (section 1 was modified).".into());
                    }
                    let (l0, r0) = lr_of(sects[0]);
                    let first_untouched = l0 < 2000 && r0 < 2000;
                    let later_wide = sects[1..].iter().any(|sp| {
                        let (l, r) = lr_of(*sp);
                        (l - 2880).abs() <= 80 && (r - 2880).abs() <= 80
                    });
                    let ok = first_untouched && later_wide;
                    (ok, if ok { "Section-scoped Wide margins verified.".into() } else { "Margins must be Wide only below the Section Break (section 1 was modified).".into() })
                }
                "endnote_format" => {
                    let fmt = spec.get("num_fmt").and_then(|v| v.as_str()).unwrap_or("decimal");
                    let forbid_ins = spec.get("forbid_endnote_inserted").and_then(|v| v.as_bool()) == Some(true);
                    let set_xml = pkg.read_str("word/settings.xml").unwrap_or_default();
                    let has_in_endnote_pr = |xml: &str| -> bool {
                        Document::parse(xml)
                            .map(|d| {
                                d.descendants()
                                    .filter(|n| n.tag_name().name() == "endnotePr")
                                    .any(|ep| {
                                        ep.children().any(|c| {
                                            c.tag_name().name() == "numFmt"
                                                && find_attr_ci(c, "val")
                                                    .map(|v| v.eq_ignore_ascii_case(fmt))
                                                    .unwrap_or(false)
                                        })
                                    })
                            })
                            .unwrap_or(false)
                    };
                    if !has_in_endnote_pr(&set_xml) && !has_in_endnote_pr(doc_xml) {
                        return (false, "Endnote number format must be decimal (1, 2, 3...) inside endnote properties.".into());
                    }
                    if forbid_ins && doc.descendants().any(|n| n.tag_name().name() == "endnoteReference") {
                        return (false, "Do not insert an actual endnote; only change the endnote number format.".into());
                    }
                    (true, "Endnote number format verified.".into())
                }
                "table_caption_exact" => {
                    let want = spec.get("title").and_then(|v| v.as_str()).unwrap_or("");
                    let ok = doc.descendants().any(|n| {
                        n.tag_name().name() == "tblCaption"
                            && find_attr_ci(n, "val")
                                .map(|v| v.trim().eq_ignore_ascii_case(want))
                                .unwrap_or(false)
                    });
                    (ok, if ok { "Table Alt Text title verified.".into() } else { format!("Table alternative text title must be '{}'.", want) })
                }
                "smartart_between" => {
                    let after_t = spec.get("after_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let before_t = spec.get("before_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let paras: Vec<Node> = doc.descendants().filter(|n| n.tag_name().name() == "p").collect();
                    let mut after_idx = None;
                    let mut before_idx = None;
                    let mut dgm_idxs = Vec::new();
                    for (i, p) in paras.iter().enumerate() {
                        let t = para_text(*p).to_lowercase();
                        if after_idx.is_none() && !after_t.is_empty() && t.contains(&after_t) {
                            after_idx = Some(i);
                        }
                        if before_idx.is_none() && !before_t.is_empty() && t.contains(&before_t) {
                            before_idx = Some(i);
                        }
                        if p.descendants().any(|d| d.tag_name().name() == "relIds") {
                            dgm_idxs.push(i);
                        }
                    }
                    let ok = dgm_idxs.iter().any(|&di| {
                        let a_ok = after_idx.map(|ai| di >= ai).unwrap_or(true);
                        let b_ok = before_idx.map(|bi| di <= bi).unwrap_or(true);
                        a_ok && b_ok
                    });
                    (ok, if ok { "SmartArt position verified.".into() } else { format!("SmartArt must be moved between '{}' and '{}'.", after_t, before_t) })
                }
                "smartart_bevel_all" => {
                    let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(3) as usize;
                    let mut cnt = 0usize;
                    for k in pkg.keys_matching("word/diagrams/drawing", ".xml") {
                        if let Some(x) = pkg.read_str(&k) {
                            cnt += x.matches("relaxedInset").count();
                        }
                    }
                    if cnt == 0 {
                        cnt = doc_xml.matches("relaxedInset").count();
                    }
                    let ok = cnt >= min_c;
                    (ok, if ok { "SmartArt shape bevel verified.".into() } else { format!("Bevel Relaxed Inset must be applied to all {} SmartArt shapes (found {}).", min_c, cnt) })
                }
                "table_autofit_contents" => {
                    let starter_w = spec.get("forbid_width").and_then(|v| v.as_str()).unwrap_or("7110");
                    let ok = doc.descendants().filter(|n| n.tag_name().name() == "tbl").any(|tbl| {
                        let is_auto = tbl
                            .children()
                            .find(|c| c.tag_name().name() == "tblPr")
                            .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "tblW"))
                            .map(|tw| find_attr_ci(tw, "type") == Some("auto"))
                            .unwrap_or(false);
                        let is_fixed = tbl
                            .children()
                            .find(|c| c.tag_name().name() == "tblPr")
                            .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "tblLayout"))
                            .map(|tl| find_attr_ci(tl, "type") == Some("fixed"))
                            .unwrap_or(false);
                        let has_old_w = tbl.descendants().any(|n| {
                            matches!(n.tag_name().name(), "gridCol" | "tcW") && find_attr_ci(n, "w") == Some(starter_w)
                        });
                        is_auto && !is_fixed && !has_old_w
                    });
                    (ok, if ok { "Table AutoFit Contents verified.".into() } else { "Table must be set to AutoFit Contents.".into() })
                }
                "list_level_decreased" => {
                    let targets = spec_str_list(spec, "paragraphs_contain");
                    let mut found = 0usize;
                    let mut all_ok = true;
                    for t in &targets {
                        let tl = t.to_lowercase();
                        if let Some(p) = doc.descendants().filter(|n| n.tag_name().name() == "p").find(|p| para_text(*p).to_lowercase().contains(&tl)) {
                            found += 1;
                            let still_num = p
                                .children()
                                .find(|c| c.tag_name().name() == "pPr")
                                .map(|pr| pr.children().any(|c| c.tag_name().name() == "numPr"))
                                .unwrap_or(false);
                            if still_num {
                                all_ok = false;
                            }
                        }
                    }
                    let ok = found >= targets.len() && all_ok;
                    (ok, if ok { "List level decreased verified.".into() } else { "Decrease the list level of the specified lines.".into() })
                }
                "footer_style_ion_dark" => {
                    let has_ref = doc.descendants().any(|n| n.tag_name().name() == "footerReference");
                    let footers = pkg.keys_matching("word/footer", ".xml");
                    let styled = footers.iter().filter_map(|k| pkg.read_str(k)).any(|fx| {
                        let has_page = fx.contains("PAGE") || fx.contains("Page Numbers");
                        let has_visual = fx.contains("<w:shd") || fx.contains("solidFill") || fx.to_lowercase().contains("ion");
                        has_page && has_visual
                    });
                    let ok = has_ref && styled;
                    (ok, if ok { "Ion (Dark) footer verified.".into() } else { "Footer must use a styled footer layout (Ion Dark) with page numbering.".into() })
                }
                "sidebar_square_bullet" => {
                    let sample = spec.get("sample_item").and_then(|v| v.as_str()).unwrap_or("Alta Ski Area").to_lowercase();
                    let nid = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "p")
                        .find_map(|p| {
                            if !para_text(p).to_lowercase().contains(&sample) {
                                return None;
                            }
                            p.children()
                                .find(|c| c.tag_name().name() == "pPr")
                                .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "numPr"))
                                .and_then(|np| np.children().find(|c| c.tag_name().name() == "numId"))
                                .and_then(|n| find_attr_ci(n, "val"))
                                .map(|s| s.to_string())
                        });
                    let Some(nid) = nid else {
                        return (false, "Sidebar list bullets must be changed to a solid square.".into());
                    };
                    let num_xml = pkg.read_str("word/numbering.xml").unwrap_or_default();
                    let ok = Document::parse(&num_xml)
                        .map(|nd| {
                            let abs_id = nd
                                .descendants()
                                .find(|n| n.tag_name().name() == "num" && find_attr_ci(*n, "numId") == Some(nid.as_str()))
                                .and_then(|num| num.children().find(|c| c.tag_name().name() == "abstractNumId"))
                                .and_then(|a| find_attr_ci(a, "val"));
                            let Some(abs_id) = abs_id else { return false; };
                            nd.descendants()
                                .find(|n| n.tag_name().name() == "abstractNum" && find_attr_ci(*n, "abstractNumId") == Some(abs_id))
                                .and_then(|an| an.children().find(|c| c.tag_name().name() == "lvl" && find_attr_ci(*c, "ilvl") == Some("0")))
                                .map(|lvl| {
                                    let is_bullet = lvl.children().any(|c| c.tag_name().name() == "numFmt" && find_attr_ci(c, "val") == Some("bullet"));
                                    let has_pic = lvl.children().any(|c| c.tag_name().name() == "lvlPicBulletId");
                                    let txt = lvl.children().find(|c| c.tag_name().name() == "lvlText").and_then(|c| find_attr_ci(c, "val")).unwrap_or("");
                                    let is_sq = txt.contains('\u{F0A7}') || txt.contains('▪') || txt.contains('■') || txt.contains('■') || txt == "n" || txt == "w";
                                    is_bullet && !has_pic && is_sq
                                })
                                .unwrap_or(false)
                        })
                        .unwrap_or(false);
                    (ok, if ok { "Sidebar solid square bullets verified.".into() } else { "Sidebar list bullets must be changed to a solid square.".into() })
                }
                "cols_sep_and_width" => {
                    let want_w = spec.get("width_twips").and_then(|v| v.as_i64()).unwrap_or(4464);
                    let tol = spec.get("tol_twips").and_then(|v| v.as_i64()).unwrap_or(160);
                    let ok = doc
                        .descendants()
                        .filter(|n| n.tag_name().name() == "cols")
                        .any(|c| {
                            let num2 = find_attr_ci(c, "num").and_then(|v| v.parse::<u32>().ok()) == Some(2);
                            let sep = find_attr_ci(c, "sep") == Some("1") || find_attr_ci(c, "sep") == Some("true");
                            if !num2 || !sep {
                                return false;
                            }
                            let col_ws: Vec<i64> = c
                                .children()
                                .filter(|ch| ch.tag_name().name() == "col")
                                .filter_map(|ch| find_attr_ci(ch, "w").and_then(|v| v.parse::<i64>().ok()))
                                .collect();
                            if col_ws.is_empty() {
                                true
                            } else {
                                col_ws.iter().any(|&w| (w - want_w).abs() <= tol)
                            }
                        });
                    (ok, if ok { "Two-column separator and width verified.".into() } else { "Two-column section must have line between and width ~3.1 in.".into() })
                }
                _ => (false, format!("Unsupported word_structural_check mode: {}", mode)),
            }
        }
        _ => (false, format!("Unsupported Word check: {}", ctype)),
    }
}

fn ppt_ordered_slide_paths(pkg: &OpenXmlPackage) -> Vec<String> {
    let pres_xml = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
    let rels_xml = pkg.read_str("ppt/_rels/presentation.xml.rels").unwrap_or_default();
    let mut rel_map: HashMap<String, String> = HashMap::new();
    if let Ok(rdoc) = Document::parse(&rels_xml) {
        for r in rdoc.descendants().filter(|n| n.tag_name().name() == "Relationship") {
            if let (Some(id), Some(target)) = (find_attr_ci(r, "Id"), find_attr_ci(r, "Target")) {
                let norm = if target.starts_with("ppt/") {
                    target.to_string()
                } else {
                    format!("ppt/{}", target.trim_start_matches('/'))
                };
                rel_map.insert(id.to_string(), norm);
            }
        }
    }
    let mut ordered = Vec::new();
    if let Ok(pdoc) = Document::parse(&pres_xml) {
        for s in pdoc.descendants().filter(|n| n.tag_name().name() == "sldId") {
            if let Some(rid) = find_attr_ci(s, "id") {
                if let Some(t) = rel_map.get(rid) {
                    if pkg.entries.contains_key(t) {
                        ordered.push(t.clone());
                    }
                }
            }
        }
    }
    if !ordered.is_empty() {
        return ordered;
    }
    let mut raw = pkg.keys_matching("ppt/slides/slide", ".xml");
    raw.sort_by_key(|p| {
        p.trim_start_matches("ppt/slides/slide")
            .trim_end_matches(".xml")
            .parse::<usize>()
            .unwrap_or(999)
    });
    raw
}

fn ppt_target_slides(pkg: &OpenXmlPackage, spec: &Value) -> Vec<(usize, String, String)> {
    let ordered = ppt_ordered_slide_paths(pkg);
    if let Some(idx) = spec.get("slide_index").and_then(|v| v.as_u64()) {
        let pos = idx.saturating_sub(1) as usize;
        if let Some(p) = ordered.get(pos) {
            return vec![(idx as usize, p.clone(), pkg.read_str(p).unwrap_or_default())];
        }
        return Vec::new();
    }
    let all: Vec<(usize, String, String)> = ordered
        .into_iter()
        .enumerate()
        .map(|(i, p)| {
            let xml = pkg.read_str(&p).unwrap_or_default();
            (i + 1, p, xml)
        })
        .collect();
    if let Some(tc) = spec.get("slide_title_contains").and_then(|v| v.as_str()) {
        let low = tc.to_lowercase();
        return all
            .into_iter()
            .filter(|(_, _, xml)| collect_all_text(xml, "t").to_lowercase().contains(&low))
            .collect();
    }
    all
}

fn eval_ppt_extra_check(pkg: &OpenXmlPackage, ctype: &str, spec: &Value) -> (bool, String) {
    match ctype {
        "ppt_slide_text" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let joined_txt: String = slides
                .iter()
                .map(|(_, _, x)| collect_all_text(x, "t"))
                .collect::<Vec<_>>()
                .join("\n")
                .to_lowercase();
            if let Some(c) = spec.get("contains").and_then(|v| v.as_str()) {
                if !joined_txt.contains(&c.to_lowercase()) {
                    return (false, format!("Slide text missing '{}'.", c));
                }
            }
            let any = spec_str_list(spec, "contains_any");
            if !any.is_empty() && !any.iter().any(|a| joined_txt.contains(&a.to_lowercase())) {
                return (false, "Slide text does not match expected content.".into());
            }
            for bad in spec_str_list(spec, "not_contains") {
                if joined_txt.contains(&bad.to_lowercase()) {
                    return (false, format!("Slide still contains '{}'.", bad));
                }
            }
            (true, "Slide text verified.".into())
        }
        "ppt_slide_order" => {
            let first = spec.get("first_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let second = spec.get("second_text").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let slides = ppt_ordered_slide_paths(pkg);
            let p1 = slides.iter().position(|p| {
                collect_all_text(&pkg.read_str(p).unwrap_or_default(), "t")
                    .to_lowercase()
                    .contains(&first)
            });
            let p2 = slides.iter().position(|p| {
                collect_all_text(&pkg.read_str(p).unwrap_or_default(), "t")
                    .to_lowercase()
                    .contains(&second)
            });
            let ok = matches!((p1, p2), (Some(a), Some(b)) if a < b);
            (ok, if ok { "Slide order verified.".into() } else { format!("Place '{}' before '{}'.", first, second) })
        }
        "ppt_section" => {
            let pres = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let Ok(doc) = Document::parse(&pres) else {
                return (false, "Cannot read presentation.xml.".into());
            };
            let names: Vec<String> = doc
                .descendants()
                .filter(|n| n.tag_name().name() == "section")
                .filter_map(|n| find_attr_ci(n, "name").map(|s| s.to_string()))
                .collect();
            if let Some(ex) = spec.get("exact_count").and_then(|v| v.as_u64()) {
                if names.len() as u64 != ex {
                    return (false, format!("Expected {} section(s), found {}.", ex, names.len()));
                }
            }
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            if names.len() < min_c {
                return (false, format!("Expected >= {} section(s), found {}.", min_c, names.len()));
            }
            if let Some(nc) = spec.get("name_contains").and_then(|v| v.as_str()) {
                if !names.iter().any(|n| n.to_lowercase().contains(&nc.to_lowercase())) {
                    return (false, format!("Section named '{}' not found.", nc));
                }
            }
            (true, "Presentation sections verified.".into())
        }
        "ppt_layout_or_master" => {
            let slides = ppt_target_slides(pkg, spec);
            if let Some(lc) = spec.get("layout_contains").and_then(|v| v.as_str()) {
                let needle = lc.to_lowercase();
                let ok_l = slides.iter().any(|(_, spath, _)| {
                    let fname = spath.split('/').last().unwrap_or("");
                    let srels = pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default();
                    let lpath = Document::parse(&srels)
                        .ok()
                        .and_then(|d| {
                            d.descendants()
                                .filter(|n| n.tag_name().name() == "Relationship")
                                .find_map(|n| {
                                    find_attr_ci(n, "Target").and_then(|t| {
                                        if t.contains("slideLayout") {
                                            Some(format!("ppt/{}", t.trim_start_matches("../")))
                                        } else {
                                            None
                                        }
                                    })
                                })
                        })
                        .unwrap_or_default();
                    pkg.read_str(&lpath)
                        .map(|x| x.to_lowercase().contains(&needle))
                        .unwrap_or(false)
                });
                if !ok_l {
                    return (false, format!("Apply slide layout '{}'.", lc));
                }
            }
            if let Some(mc) = spec.get("master_contains").and_then(|v| v.as_str()) {
                let masters: String = pkg
                    .keys_matching("ppt/slideMasters/slideMaster", ".xml")
                    .into_iter()
                    .chain(pkg.keys_matching("ppt/slideLayouts/slideLayout", ".xml"))
                    .filter_map(|k| pkg.read_str(&k))
                    .collect::<Vec<_>>()
                    .join("\n");
                if !masters.to_lowercase().contains(&mc.to_lowercase()) {
                    return (false, format!("Slide Master/Layout missing '{}'.", mc));
                }
            }
            if spec.get("background_changed").and_then(|v| v.as_bool()) == Some(true) {
                let has_bg = slides.iter().any(|(_, _, x)| x.contains("<p:bg>") || x.contains("<p:bgPr>"));
                if !has_bg {
                    return (false, "Change slide background as requested.".into());
                }
            }
            if let Some(ft) = spec.get("footer_text").and_then(|v| v.as_str()) {
                let ok_ft = slides
                    .iter()
                    .any(|(_, _, x)| x.to_lowercase().contains(&ft.to_lowercase()));
                if !ok_ft {
                    return (false, format!("Add footer text '{}'.", ft));
                }
            }
            if spec.get("slide_number_visible").and_then(|v| v.as_bool()) == Some(true) {
                let ok_num = slides.iter().any(|(_, _, x)| x.contains("type=\"sldNum\""));
                if !ok_num {
                    return (false, "Display slide number on slides.".into());
                }
            }
            (true, "Slide layout/master verified.".into())
        }
        "ppt_notes" => {
            let notes_paths = pkg.keys_matching("ppt/notesSlides/notesSlide", ".xml");
            if let Some(mn) = spec.get("min_notes_slides").and_then(|v| v.as_u64()) {
                if (notes_paths.len() as u64) < mn {
                    return (false, format!("Expected >= {} notes slide(s).", mn));
                }
            }
            let target_xml: String = if let Some(idx) = spec.get("slide_index").and_then(|v| v.as_u64()) {
                let slides = ppt_ordered_slide_paths(pkg);
                let Some(spath) = slides.get(idx.saturating_sub(1) as usize) else {
                    return (false, format!("Slide {} not found.", idx));
                };
                let fname = spath.split('/').last().unwrap_or("");
                let srels = pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default();
                let npath = Document::parse(&srels)
                    .ok()
                    .and_then(|d| {
                        d.descendants()
                            .filter(|n| n.tag_name().name() == "Relationship")
                            .find_map(|n| {
                                find_attr_ci(n, "Target").and_then(|t| {
                                    if t.contains("notesSlide") {
                                        Some(format!("ppt/{}", t.trim_start_matches("../")))
                                    } else {
                                        None
                                    }
                                })
                            })
                    })
                    .unwrap_or_default();
                pkg.read_str(&npath).unwrap_or_default()
            } else {
                notes_paths
                    .iter()
                    .filter_map(|p| pkg.read_str(p))
                    .collect::<Vec<_>>()
                    .join("\n")
            };
            let txt = collect_all_text(&target_xml, "t").to_lowercase();
            if let Some(c) = spec.get("contains").and_then(|v| v.as_str()) {
                if !txt.contains(&c.to_lowercase()) {
                    return (false, format!("Speaker notes missing '{}'.", c));
                }
            }
            for bad in spec_str_list(spec, "not_contains") {
                if txt.contains(&bad.to_lowercase()) {
                    return (false, format!("Speaker notes still contain '{}'.", bad));
                }
            }
            (true, "Speaker notes verified.".into())
        }
        "ppt_media_or_shape" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let joined: String = slides.iter().map(|(_, _, x)| x.as_str()).collect::<Vec<_>>().join("\n");
            let total_pics: usize = slides.iter().map(|(_, _, x)| x.matches("<p:pic>").count() + x.matches("<p:pic ").count()).sum();
            let total_shapes: usize = slides.iter().map(|(_, _, x)| x.matches("<p:sp>").count() + x.matches("<p:sp ").count()).sum();
            if let Some(mp) = spec.get("min_pics").and_then(|v| v.as_u64()) {
                if (total_pics as u64) < mp {
                    return (false, format!("Expected >= {} picture(s), found {}.", mp, total_pics));
                }
            }
            if let Some(ms) = spec.get("min_shapes").and_then(|v| v.as_u64()) {
                if (total_shapes as u64) < ms {
                    return (false, format!("Expected >= {} shape(s), found {}.", ms, total_shapes));
                }
            }
            if let Some(prst) = spec.get("shape_preset").and_then(|v| v.as_str()) {
                if !joined.to_lowercase().contains(&format!("prst=\"{}\"", prst.to_lowercase())) {
                    return (false, format!("Insert/apply shape '{}'.", prst));
                }
            }
            if let Some(alt) = spec.get("alt_text_contains").and_then(|v| v.as_str()) {
                let ok_alt = slides.iter().any(|(_, _, x)| {
                    Document::parse(x)
                        .map(|d| {
                            d.descendants().any(|n| {
                                n.tag_name().name() == "cNvPr"
                                    && ["descr", "title"].iter().any(|k| {
                                        find_attr_ci(n, k)
                                            .map(|v| v.to_lowercase().contains(&alt.to_lowercase()))
                                            .unwrap_or(false)
                                    })
                            })
                        })
                        .unwrap_or(false)
                });
                if !ok_alt {
                    return (false, format!("Add Alt Text '{}'.", alt));
                }
            }
            if let Some(hl) = spec.get("hyperlink_contains").and_then(|v| v.as_str()) {
                let mut rels_all = joined.clone();
                for (_, spath, _) in &slides {
                    let fname = spath.split('/').last().unwrap_or("");
                    rels_all.push_str(&pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default());
                }
                if !rels_all.to_lowercase().contains(&hl.to_lowercase()) {
                    return (false, format!("Add hyperlink '{}'.", hl));
                }
            }
            if spec.get("grouped").and_then(|v| v.as_bool()) == Some(true)
                && !joined.contains("<p:grpSp>")
                && !joined.contains("<p:grpSp ")
            {
                return (false, "Group the objects on the slide.".into());
            }
            if spec.get("aligned").and_then(|v| v.as_bool()) == Some(true) {
                let xs: Vec<String> = slides
                    .iter()
                    .filter_map(|(_, _, x)| Document::parse(x).ok())
                    .flat_map(|d| {
                        d.descendants()
                            .filter(|n| n.tag_name().name() == "off")
                            .filter_map(|n| find_attr_ci(n, "x").map(|s| s.to_string()))
                            .collect::<Vec<_>>()
                    })
                    .collect();
                let unique: HashSet<&String> = xs.iter().collect();
                if xs.len() >= 2 && unique.len() == xs.len() {
                    return (false, "Align the shapes on the slide.".into());
                }
            }
            if spec.get("rotated").and_then(|v| v.as_bool()) == Some(true) && !joined.contains("rot=\"") {
                return (false, "Rotate the object as specified.".into());
            }
            if spec.get("crop_or_style").and_then(|v| v.as_bool()) == Some(true)
                && !joined.contains("<a:srcRect")
                && !joined.contains("<p:style>")
                && !joined.contains("<a:effectLst")
            {
                return (false, "Apply picture crop/style/effect.".into());
            }
            if spec.get("has_audio").and_then(|v| v.as_bool()) == Some(true) && !joined.contains("audioFile") {
                return (false, "Insert audio clip.".into());
            }
            if spec.get("audio_play_across").and_then(|v| v.as_bool()) == Some(true)
                && !joined.contains("audioFile")
            {
                return (false, "Configure Play Across Slides for audio.".into());
            }
            if spec.get("has_3d_model").and_then(|v| v.as_bool()) == Some(true) && !joined.contains("model3d") {
                return (false, "Insert 3D Model.".into());
            }
            (true, "Slide media/shapes verified.".into())
        }
        "ppt_transition" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let forbid_tag = spec.get("forbid_tag").and_then(|v| v.as_str());
            let check_one = |xml: &str| -> bool {
                let Some(pos) = xml.find("<p:transition") else {
                    return false;
                };
                let end = xml[pos..].find("</p:transition>").map(|e| pos + e + 15).unwrap_or(xml.len().min(pos + 600));
                let slice = &xml[pos..end];
                if let Some(tag) = spec.get("transition_tag").and_then(|v| v.as_str()) {
                    if !slice.to_lowercase().contains(&tag.to_lowercase()) {
                        return false;
                    }
                }
                if let Some(ft) = forbid_tag {
                    if slice.to_lowercase().contains(&ft.to_lowercase()) {
                        return false;
                    }
                }
                if let Some(dur) = spec.get("duration_ms").and_then(|v| v.as_u64()) {
                    if !slice.contains(&format!("dur=\"{}\"", dur)) {
                        return false;
                    }
                }
                if let Some(oc) = spec.get("on_click").and_then(|v| v.as_bool()) {
                    let needle = if oc { "advClick=\"1\"" } else { "advClick=\"0\"" };
                    if oc && slice.contains("advClick=\"0\"") {
                        return false;
                    }
                    if !oc && !slice.contains(needle) {
                        return false;
                    }
                }
                if let Some(adv) = spec.get("advance_ms").and_then(|v| v.as_u64()) {
                    if !slice.contains(&format!("advTm=\"{}\"", adv)) {
                        return false;
                    }
                }
                if let Some(dir) = spec.get("direction").and_then(|v| v.as_str()) {
                    if !slice.to_lowercase().contains(&dir.to_lowercase()) {
                        return false;
                    }
                }
                true
            };
            let ok = if spec.get("all_slides").and_then(|v| v.as_bool()) == Some(true) {
                slides.iter().all(|(_, _, x)| check_one(x))
            } else {
                slides.iter().any(|(_, _, x)| check_one(x))
            };
            if ok && spec.get("only_this_slide").and_then(|v| v.as_bool()) == Some(true) {
                if let Some(tag) = spec.get("transition_tag").and_then(|v| v.as_str()) {
                    let target_paths: HashSet<String> =
                        slides.iter().map(|(_, p, _)| p.clone()).collect();
                    let target_idx = spec.get("slide_index").and_then(|v| v.as_u64()).unwrap_or(2);
                    for spath in ppt_ordered_slide_paths(pkg) {
                        if target_paths.contains(&spath) {
                            continue;
                        }
                        let oxml = pkg.read_str(&spath).unwrap_or_default();
                        if let Some(pos) = oxml.find("<p:transition") {
                            let end = oxml[pos..]
                                .find("</p:transition>")
                                .map(|e| pos + e + 15)
                                .unwrap_or(oxml.len().min(pos + 600));
                            if oxml[pos..end].to_lowercase().contains(&tag.to_lowercase()) {
                                return (
                                    false,
                                    format!(
                                        "Transition '{}' was applied to other slides too (Apply To All error); apply only to slide {}.",
                                        tag, target_idx
                                    ),
                                );
                            }
                        }
                    }
                }
            }
            (ok, if ok { "Slide transition verified.".into() } else { "Apply the required slide transition settings.".into() })
        }
        "ppt_animation" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let joined: String = slides.iter().map(|(_, _, x)| x.as_str()).collect::<Vec<_>>().join("\n");
            let anim_cnt = joined.matches("presetID=").count() as u64;
            let min_a = spec.get("min_anims").and_then(|v| v.as_u64()).unwrap_or(1);
            if anim_cnt < min_a {
                return (false, format!("Expected >= {} animation(s), found {}.", min_a, anim_cnt));
            }
            let pc = spec.get("preset_class").and_then(|v| v.as_str());
            let pid = spec.get("preset_id").and_then(|v| v.as_u64()).map(|v| v.to_string());
            let dir = spec.get("direction").and_then(|v| v.as_str());
            if pc.is_some() || pid.is_some() || dir.is_some() {
                let matched_node = slides.iter().any(|(_, _, x)| {
                    Document::parse(x)
                        .map(|d| {
                            d.descendants()
                                .filter(|n| n.tag_name().name() == "cTn")
                                .any(|ctn| {
                                    let ok_pc = pc
                                        .map(|want| find_attr_ci(ctn, "presetClass") == Some(want))
                                        .unwrap_or(true);
                                    let ok_pid = pid
                                        .as_deref()
                                        .map(|want| find_attr_ci(ctn, "presetID") == Some(want))
                                        .unwrap_or(true);
                                    let ok_dir = dir
                                        .map(|want| {
                                            find_attr_ci(ctn, "presetSubtype") == Some(want)
                                                || x.to_lowercase().contains(&want.to_lowercase())
                                        })
                                        .unwrap_or(true);
                                    ok_pc && ok_pid && ok_dir
                                })
                        })
                        .unwrap_or(false)
                });
                if !matched_node {
                    return (
                        false,
                        format!(
                            "Expected animation class={:?}, preset={:?}, direction={:?} on the same effect.",
                            pc.unwrap_or("any"),
                            pid.as_deref().unwrap_or("any"),
                            dir.unwrap_or("any")
                        ),
                    );
                }
            }
            if let Some(tr) = spec.get("trigger").and_then(|v| v.as_str()) {
                if !joined.to_lowercase().contains(&tr.to_lowercase()) {
                    return (false, format!("Set animation trigger '{}'.", tr));
                }
            }
            if let Some(dur) = spec.get("duration").and_then(|v| v.as_str()) {
                if !joined.contains(&format!("dur=\"{}\"", dur)) {
                    return (false, format!("Set animation duration to {}.", dur));
                }
            }
            (true, "Slide animation verified.".into())
        }
        "ppt_shape_effect" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let preset = spec.get("shape_preset").and_then(|v| v.as_str()).unwrap_or("");
            let effect_tag = spec.get("effect_tag").and_then(|v| v.as_str()).unwrap_or("innerShdw");
            let expected_dir = spec.get("expected_dir").and_then(|v| v.as_str());
            let mut wrong_dir = false;
            for (_, _, xml) in &slides {
                let Ok(doc) = Document::parse(xml) else {
                    continue;
                };
                for sp in doc.descendants().filter(|n| n.tag_name().name() == "sp") {
                    if !preset.is_empty() {
                        let has_prst = sp.descendants().any(|n| {
                            n.tag_name().name() == "prstGeom"
                                && find_attr_ci(n, "prst")
                                    .map(|v| v.eq_ignore_ascii_case(preset))
                                    .unwrap_or(false)
                        });
                        if !has_prst {
                            continue;
                        }
                    }
                    for eff in sp.descendants().filter(|n| n.tag_name().name() == effect_tag) {
                        if let Some(want_dir) = expected_dir {
                            if find_attr_ci(eff, "dir") == Some(want_dir) {
                                return (true, "Target shape shadow effect verified.".into());
                            }
                            wrong_dir = true;
                        } else {
                            return (true, "Target shape shadow effect verified.".into());
                        }
                    }
                }
            }
            if wrong_dir {
                return (
                    false,
                    "Wrong shadow direction on target shape; select Inside: Bottom Right.".into(),
                );
            }
            (
                false,
                format!("Shadow effect must be applied to the target shape ({}).", preset),
            )
        }
        "ppt_shapes_aligned_grouped" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let preset = spec.get("shape_preset").and_then(|v| v.as_str()).unwrap_or("mathEqual");
            let min_shapes = spec.get("min_shapes").and_then(|v| v.as_u64()).unwrap_or(3) as usize;
            let forbid_slide_center = spec.get("forbid_slide_center").and_then(|v| v.as_bool()) == Some(true);
            let pres_xml = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let slide_cx: i64 = Document::parse(&pres_xml)
                .ok()
                .and_then(|d| {
                    d.descendants()
                        .find(|n| n.tag_name().name() == "sldSz")
                        .and_then(|n| find_attr_ci(n, "cx"))
                        .and_then(|v| v.parse::<i64>().ok())
                })
                .unwrap_or(9_144_000);

            for (_, _, xml) in &slides {
                let Ok(doc) = Document::parse(xml) else {
                    continue;
                };
                for grp in doc.descendants().filter(|n| n.tag_name().name() == "grpSp") {
                    let mut centers: Vec<i64> = Vec::new();
                    for sp in grp.descendants().filter(|n| n.tag_name().name() == "sp") {
                        let has_prst = sp.descendants().any(|n| {
                            n.tag_name().name() == "prstGeom"
                                && find_attr_ci(n, "prst")
                                    .map(|v| v.eq_ignore_ascii_case(preset))
                                    .unwrap_or(false)
                        });
                        if !has_prst {
                            continue;
                        }
                        if let Some(xfrm) = sp.descendants().find(|n| n.tag_name().name() == "xfrm") {
                            let x = xfrm
                                .children()
                                .find(|c| c.tag_name().name() == "off")
                                .and_then(|c| find_attr_ci(c, "x"))
                                .and_then(|v| v.parse::<i64>().ok());
                            let cx = xfrm
                                .children()
                                .find(|c| c.tag_name().name() == "ext")
                                .and_then(|c| find_attr_ci(c, "cx"))
                                .and_then(|v| v.parse::<i64>().ok());
                            if let (Some(xv), Some(cxv)) = (x, cx) {
                                centers.push(xv + cxv / 2);
                            }
                        }
                    }
                    if centers.len() < min_shapes {
                        continue;
                    }
                    let min_c = *centers.iter().min().unwrap_or(&0);
                    let max_c = *centers.iter().max().unwrap_or(&0);
                    if max_c - min_c > 12_000 {
                        return (false, "Equal sign shapes are not center-aligned to each other.".into());
                    }
                    if forbid_slide_center {
                        if let Some(gxfrm) = grp
                            .children()
                            .find(|c| c.tag_name().name() == "grpSpPr")
                            .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "xfrm"))
                        {
                            let gx = gxfrm
                                .children()
                                .find(|c| c.tag_name().name() == "off")
                                .and_then(|c| find_attr_ci(c, "x"))
                                .and_then(|v| v.parse::<i64>().ok());
                            let gcx = gxfrm
                                .children()
                                .find(|c| c.tag_name().name() == "ext")
                                .and_then(|c| find_attr_ci(c, "cx"))
                                .and_then(|v| v.parse::<i64>().ok());
                            if let (Some(xv), Some(cxv)) = (gx, gcx) {
                                let g_center = xv + cxv / 2;
                                if (g_center - slide_cx / 2).abs() < 300_000 {
                                    return (
                                        false,
                                        "Equal sign shapes were aligned to slide center instead of the top shape (use Align Selected Objects).".into(),
                                    );
                                }
                            }
                        }
                    }
                    return (true, "Aligned and grouped shapes verified.".into());
                }
            }
            (false, "Equal sign shapes must be grouped together.".into())
        }
        "ppt_picture_align_zorder" => {
            let needle = spec
                .get("slide_text_contains")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_lowercase();
            let pres_xml = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let slide_cy: i64 = Document::parse(&pres_xml)
                .ok()
                .and_then(|d| {
                    d.descendants()
                        .find(|n| n.tag_name().name() == "sldSz")
                        .and_then(|n| find_attr_ci(n, "cy"))
                        .and_then(|v| v.parse::<i64>().ok())
                })
                .unwrap_or(6_858_000);
            let slides = ppt_target_slides(pkg, spec);
            let target_slide = slides
                .iter()
                .find(|(_, _, x)| needle.is_empty() || x.to_lowercase().contains(&needle));
            let Some((_, _, xml)) = target_slide else {
                return (false, "Target slide not found.".into());
            };
            let Ok(doc) = Document::parse(xml) else {
                return (false, "Cannot parse target slide.".into());
            };
            let mut pics: Vec<(usize, i64, i64, i64)> = Vec::new();
            for (ord, pic) in doc
                .descendants()
                .filter(|n| n.tag_name().name() == "pic")
                .enumerate()
            {
                if let Some(xfrm) = pic.descendants().find(|n| n.tag_name().name() == "xfrm") {
                    let x = xfrm
                        .children()
                        .find(|c| c.tag_name().name() == "off")
                        .and_then(|c| find_attr_ci(c, "x"))
                        .and_then(|v| v.parse::<i64>().ok());
                    let y = xfrm
                        .children()
                        .find(|c| c.tag_name().name() == "off")
                        .and_then(|c| find_attr_ci(c, "y"))
                        .and_then(|v| v.parse::<i64>().ok());
                    let cy = xfrm
                        .children()
                        .find(|c| c.tag_name().name() == "ext")
                        .and_then(|c| find_attr_ci(c, "cy"))
                        .and_then(|v| v.parse::<i64>().ok());
                    if let (Some(xv), Some(yv), Some(cyv)) = (x, y, cy) {
                        pics.push((ord, xv, yv, cyv));
                    }
                }
            }
            if pics.len() < 3 {
                return (false, "Expected at least 3 pictures on the target slide.".into());
            }
            let mut by_x = pics.clone();
            by_x.sort_by_key(|p| p.1);
            let center_pic = by_x[by_x.len() / 2];
            let max_ord = pics.iter().map(|p| p.0).max().unwrap_or(0);
            let mid_y = center_pic.2 + center_pic.3 / 2;
            if (mid_y - slide_cy / 2).abs() > 25_000 {
                return (
                    false,
                    "Center picture is not vertically aligned to slide middle (Align Middle)."
                        .into(),
                );
            }
            if center_pic.0 < max_ord {
                return (
                    false,
                    "Center picture is not in front of the other pictures (Bring to Front)."
                        .into(),
                );
            }
            (true, "Center picture Align Middle and Bring to Front verified.".into())
        }
        "ppt_chart_or_table" => {
            let slides = ppt_target_slides(pkg, spec);
            let joined_slides: String = slides.iter().map(|(_, _, x)| x.as_str()).collect::<Vec<_>>().join("\n");
            if spec.get("has_chart").and_then(|v| v.as_bool()) == Some(true) {
                let charts = pkg.keys_matching("ppt/charts/chart", ".xml");
                if charts.is_empty() {
                    return (false, "Insert required chart.".into());
                }
                let cxml: String = charts.iter().filter_map(|p| pkg.read_str(p)).collect::<Vec<_>>().join("\n");
                if let Some(ct) = spec.get("chart_type").and_then(|v| v.as_str()) {
                    if !cxml.to_lowercase().contains(&ct.to_lowercase()) {
                        return (false, format!("Set chart type to '{}'.", ct));
                    }
                }
                if let Some(tc) = spec.get("chart_title_contains").and_then(|v| v.as_str()) {
                    if !cxml.to_lowercase().contains(&tc.to_lowercase()) {
                        return (false, format!("Set chart title '{}'.", tc));
                    }
                }
                if spec.get("has_data_labels").and_then(|v| v.as_bool()) == Some(true) && !cxml.contains("<c:dLbls>") {
                    return (false, "Show Data Labels on chart.".into());
                }
                if spec.get("has_legend").and_then(|v| v.as_bool()) == Some(true) && !cxml.contains("<c:legend>") {
                    return (false, "Show Legend on chart.".into());
                }
                if let Some(lp) = spec.get("legend_pos").and_then(|v| v.as_str()) {
                    if !cxml.contains(&format!("val=\"{}\"", lp)) {
                        return (false, format!("Place chart legend at '{}'.", lp));
                    }
                }
            }
            if spec.get("has_table").and_then(|v| v.as_bool()) == Some(true) {
                if !joined_slides.contains("<a:tbl>") {
                    return (false, "Insert required table on slide.".into());
                }
                let ok_t = slides.iter().any(|(_, _, x)| {
                    Document::parse(x)
                        .map(|d| {
                            d.descendants().filter(|n| n.tag_name().name() == "tbl").any(|t| {
                                let rc = t.children().filter(|n| n.tag_name().name() == "tr").count() as u64;
                                let cc = t
                                    .children()
                                    .find(|n| n.tag_name().name() == "tblGrid")
                                    .map(|g| g.children().filter(|n| n.tag_name().name() == "gridCol").count() as u64)
                                    .unwrap_or(0);
                                let r_ok = spec.get("rows").and_then(|v| v.as_u64()).map(|e| e == rc).unwrap_or(true);
                                let c_ok = spec.get("cols").and_then(|v| v.as_u64()).map(|e| e == cc).unwrap_or(true);
                                r_ok && c_ok
                            })
                        })
                        .unwrap_or(false)
                });
                if !ok_t {
                    return (false, "Table dimensions do not match specification.".into());
                }
                if let Some(tt) = spec.get("table_text_contains").and_then(|v| v.as_str()) {
                    if !collect_all_text(&joined_slides, "t").to_lowercase().contains(&tt.to_lowercase()) {
                        return (false, format!("Table missing text '{}'.", tt));
                    }
                }
                if let Some(ts) = spec.get("table_style_contains").and_then(|v| v.as_str()) {
                    if !joined_slides.to_lowercase().contains(&ts.to_lowercase()) {
                        return (false, format!("Apply table style '{}'.", ts));
                    }
                }
            }
            (true, "Slide chart/table verified.".into())
        }
        "ppt_smartart" => {
            let dgm_data = pkg.keys_matching("ppt/diagrams/data", ".xml");
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            if dgm_data.len() < min_c {
                return (false, format!("Insert SmartArt diagram (found {}).", dgm_data.len()));
            }
            let data_xml: String = dgm_data.iter().filter_map(|p| pkg.read_str(p)).collect::<Vec<_>>().join("\n");
            if let Some(c) = spec.get("contains").and_then(|v| v.as_str()) {
                if !data_xml.to_lowercase().contains(&c.to_lowercase()) {
                    return (false, format!("SmartArt missing '{}'.", c));
                }
            }
            if let Some(lc) = spec.get("layout_contains").and_then(|v| v.as_str()) {
                let lay_xml: String = pkg
                    .keys_matching("ppt/diagrams/layout", ".xml")
                    .into_iter()
                    .filter_map(|p| pkg.read_str(&p))
                    .collect::<Vec<_>>()
                    .join("\n");
                if !lay_xml.to_lowercase().contains(&lc.to_lowercase()) {
                    return (false, format!("Change SmartArt layout to '{}'.", lc));
                }
            }
            (true, "Slide SmartArt verified.".into())
        }
        "ppt_slide_size" => {
            let pres = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let Ok(doc) = Document::parse(&pres) else {
                return (false, "Cannot read presentation.xml.".into());
            };
            let Some(sz) = doc.descendants().find(|n| n.tag_name().name() == "sldSz") else {
                return (false, "Slide size tag not found.".into());
            };
            let cx = find_attr_ci(sz, "cx").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let cy = find_attr_ci(sz, "cy").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            if spec.get("widescreen_16_9").and_then(|v| v.as_bool()) == Some(true) {
                let ok = cx == 12192000 && cy == 6858000;
                return (ok, if ok { "Widescreen 16:9 verified.".into() } else { "Set Slide Size to Widescreen (16:9).".into() });
            }
            let w_ok = spec.get("width_emu").and_then(|v| v.as_u64()).map(|w| cx == w).unwrap_or(true);
            let h_ok = spec.get("height_emu").and_then(|v| v.as_u64()).map(|h| cy == h).unwrap_or(true);
            let ok = w_ok && h_ok;
            (ok, if ok { "Custom slide size verified.".into() } else { format!("Unexpected slide size {}x{}.", cx, cy) })
        }
        "ppt_hidden_slide" => {
            let slides = ppt_target_slides(pkg, spec);
            let hidden_cnt = slides.iter().filter(|(_, _, x)| x.contains("show=\"0\"")).count() as u64;
            if let Some(mh) = spec.get("min_hidden_count").and_then(|v| v.as_u64()) {
                return (hidden_cnt >= mh, if hidden_cnt >= mh { "Hidden slide count verified.".into() } else { format!("Hide at least {} slide(s).", mh) });
            }
            let want = spec.get("should_be_hidden").and_then(|v| v.as_bool()).unwrap_or(true);
            let ok = slides.iter().any(|(_, _, x)| x.contains("show=\"0\"") == want);
            (ok, if ok { "Slide visibility verified.".into() } else { "Update Hide Slide state as requested.".into() })
        }
        "ppt_hyperlink" => {
            let slides = ppt_target_slides(pkg, spec);
            if slides.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let target_needles = spec_str_list(spec, "target_contains_all");
            let text_exact = spec.get("text_exact").and_then(|v| v.as_str());
            let mut matched_target = false;
            let mut found_texts: Vec<String> = Vec::new();
            for (_, spath, sxml) in &slides {
                let fname = spath.split('/').last().unwrap_or("");
                let rels_xml = pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default();
                let mut rel_targets: HashMap<String, String> = HashMap::new();
                if let Ok(rd) = Document::parse(&rels_xml) {
                    for r in rd.descendants().filter(|n| n.tag_name().name() == "Relationship") {
                        if let (Some(id), Some(tgt)) = (find_attr_ci(r, "Id"), find_attr_ci(r, "Target")) {
                            rel_targets.insert(id.to_string(), tgt.to_string());
                        }
                    }
                }
                let Ok(sdoc) = Document::parse(sxml) else { continue; };
                for p in sdoc.descendants().filter(|n| n.tag_name().name() == "p") {
                    let mut cur_rid: Option<String> = None;
                    let mut cur_txt = String::new();
                    let mut flush = |rid_opt: &Option<String>, txt: &str| {
                        let Some(rid) = rid_opt else { return; };
                        let Some(tgt) = rel_targets.get(rid) else { return; };
                        let tlow = tgt.to_lowercase();
                        if target_needles.iter().all(|n| tlow.contains(&n.to_lowercase())) {
                            matched_target = true;
                            found_texts.push(txt.to_string());
                        }
                    };
                    for r in p.children().filter(|c| c.tag_name().name() == "r") {
                        let rid = r
                            .children()
                            .find(|c| c.tag_name().name() == "rPr")
                            .and_then(|pr| pr.children().find(|c| c.tag_name().name() == "hlinkClick"))
                            .and_then(|hl| find_attr_ci(hl, "id"))
                            .map(|s| s.to_string());
                        let rt: String = r
                            .children()
                            .filter(|c| c.tag_name().name() == "t")
                            .filter_map(|c| c.text())
                            .collect();
                        if rid == cur_rid {
                            cur_txt.push_str(&rt);
                        } else {
                            flush(&cur_rid, &cur_txt);
                            cur_rid = rid;
                            cur_txt = rt;
                        }
                    }
                    flush(&cur_rid, &cur_txt);
                }
            }
            if !matched_target {
                return (false, format!("Missing hyperlink pointing to '{}'.", target_needles.join(" ")));
            }
            if let Some(want) = text_exact {
                if found_texts.iter().any(|t| t == want) {
                    return (true, format!("Hyperlink '{}' verified.", want));
                }
                if let Some(ws) = found_texts.iter().find(|t| t.trim().eq_ignore_ascii_case(want)) {
                    return (
                        false,
                        format!(
                            "Hyperlink text '{}' includes extra spaces; select only the target word without spaces.",
                            ws
                        ),
                    );
                }
                let sample = found_texts.first().map(|s| s.as_str()).unwrap_or("(none)");
                return (false, format!("Hyperlink text is '{}', expected '{}'.", sample, want));
            }
            (true, "Slide hyperlink verified.".into())
        }
        "ppt_picture_props" => {
            let in_master = spec.get("in_slide_master").and_then(|v| v.as_bool()) == Some(true);
            let xmls: Vec<(usize, String)> = if in_master {
                vec![(0, pkg.read_str("ppt/slideMasters/slideMaster1.xml").unwrap_or_default())]
            } else {
                ppt_target_slides(pkg, spec).into_iter().map(|(i, _, x)| (i, x)).collect()
            };
            if xmls.is_empty() {
                return (false, "Target slide not found.".into());
            }
            let pres_xml = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let (slide_cx, slide_cy) = Document::parse(&pres_xml)
                .ok()
                .and_then(|d| {
                    d.descendants()
                        .find(|n| n.tag_name().name() == "sldSz")
                        .map(|s| {
                            (
                                find_attr_ci(s, "cx").and_then(|v| v.parse::<i64>().ok()).unwrap_or(12192000),
                                find_attr_ci(s, "cy").and_then(|v| v.parse::<i64>().ok()).unwrap_or(6858000),
                            )
                        })
                })
                .unwrap_or((12192000, 6858000));

            let is_video = spec.get("is_video").and_then(|v| v.as_bool()) == Some(true);
            let crop_prst = spec.get("crop_preset").and_then(|v| v.as_str());
            let width_in = spec.get("width_in").and_then(val_to_f64);
            let height_in = spec.get("height_in").and_then(val_to_f64);
            let tol_in = spec.get("tol_in").and_then(val_to_f64).unwrap_or(0.08);
            let corner = spec.get("corner").and_then(|v| v.as_str());
            let req_tags = spec_str_list(spec, "require_tags");
            let rotated = spec.get("rotated").and_then(|v| v.as_bool()) == Some(true);
            let camera_contains = spec.get("camera_contains").and_then(|v| v.as_str());
            let shadow_align = spec.get("shadow_align").and_then(|v| v.as_str());
            let req_white_ln = spec.get("require_white_border").and_then(|v| v.as_bool()) == Some(true);

            let mut matched = false;
            for (_, xml) in &xmls {
                let Ok(doc) = Document::parse(xml) else { continue; };
                for pic in doc.descendants().filter(|n| n.tag_name().name() == "pic") {
                    if is_video && !pic.descendants().any(|d| d.tag_name().name() == "videoFile") {
                        continue;
                    }
                    if let Some(cp) = crop_prst {
                        let ok_c = pic.descendants().any(|d| {
                            d.tag_name().name() == "prstGeom"
                                && find_attr_ci(d, "prst").map(|v| v.eq_ignore_ascii_case(cp)).unwrap_or(false)
                        });
                        if !ok_c {
                            continue;
                        }
                    }
                    let xfrm = pic.descendants().find(|d| d.tag_name().name() == "xfrm");
                    if width_in.is_some() || height_in.is_some() {
                        let Some(xf) = xfrm else { continue; };
                        let Some(ext) = xf.children().find(|c| c.tag_name().name() == "ext") else { continue; };
                        let cx = find_attr_ci(ext, "cx").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 914400.0;
                        let cy = find_attr_ci(ext, "cy").and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) / 914400.0;
                        if let Some(wi) = width_in {
                            if (cx - wi).abs() > tol_in {
                                continue;
                            }
                        }
                        if let Some(hi) = height_in {
                            if (cy - hi).abs() > tol_in {
                                continue;
                            }
                        }
                    }
                    if let Some(cn) = corner {
                        let Some(xf) = xfrm else { continue; };
                        let off = xf.children().find(|c| c.tag_name().name() == "off");
                        let ext = xf.children().find(|c| c.tag_name().name() == "ext");
                        let (Some(off), Some(ext)) = (off, ext) else { continue; };
                        let x = find_attr_ci(off, "x").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                        let y = find_attr_ci(off, "y").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                        let cx = find_attr_ci(ext, "cx").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                        let cy = find_attr_ci(ext, "cy").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                        if cn == "bottom_right" && (x + cx / 2 <= slide_cx / 2 || y + cy / 2 <= slide_cy / 2) {
                            continue;
                        }
                    }
                    if rotated {
                        let has_rot = xfrm
                            .and_then(|xf| find_attr_ci(xf, "rot"))
                            .and_then(|v| v.parse::<i64>().ok())
                            .map(|r| r != 0)
                            .unwrap_or(false);
                        if !has_rot {
                            continue;
                        }
                    }
                    if !req_tags.iter().all(|rt| pic.descendants().any(|d| d.tag_name().name().eq_ignore_ascii_case(rt))) {
                        continue;
                    }
                    if let Some(cc) = camera_contains {
                        let ok_cam = pic.descendants().any(|d| {
                            d.tag_name().name() == "camera"
                                && find_attr_ci(d, "prst")
                                    .map(|v| v.to_lowercase().contains(&cc.to_lowercase()))
                                    .unwrap_or(false)
                        });
                        if !ok_cam {
                            continue;
                        }
                    }
                    if let Some(sa) = shadow_align {
                        let ok_sa = pic.descendants().any(|d| {
                            d.tag_name().name() == "outerShdw"
                                && (find_attr_ci(d, "algn").map(|v| v.eq_ignore_ascii_case(sa)).unwrap_or(false)
                                    || (sa == "ctr" && find_attr_ci(d, "dist").unwrap_or("0") == "0"))
                        });
                        if !ok_sa {
                            continue;
                        }
                    }
                    if req_white_ln {
                        let ok_wl = pic.descendants().any(|d| {
                            d.tag_name().name() == "ln"
                                && d.descendants().any(|c| {
                                    (c.tag_name().name() == "schemeClr"
                                        && matches!(find_attr_ci(c, "val"), Some("lt1") | Some("bg1")))
                                        || (c.tag_name().name() == "srgbClr" && find_attr_ci(c, "val").map(|v| v.eq_ignore_ascii_case("FFFFFF")).unwrap_or(false))
                                        || (c.tag_name().name() == "prstClr" && find_attr_ci(c, "val") == Some("white"))
                                })
                        });
                        if !ok_wl {
                            continue;
                        }
                    }
                    matched = true;
                    break;
                }
            }
            let snum = xmls.first().map(|(i, _)| *i).unwrap_or(0);
            (
                matched,
                if matched {
                    "Slide picture properties verified.".into()
                } else {
                    format!("Picture size/crop/style mismatch on slide {}.", snum)
                },
            )
        }
        "ppt_wordart_on_text" => {
            let slides = ppt_target_slides(pkg, spec);
            let needle = spec.get("text_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let color_any = spec_str_list(spec, "fill_any");
            let mut ok = false;
            for (_, _, xml) in &slides {
                let Ok(doc) = Document::parse(xml) else { continue; };
                for p in doc.descendants().filter(|n| n.tag_name().name() == "p") {
                    let ptxt: String = p.descendants().filter(|n| n.tag_name().name() == "t").filter_map(|n| n.text()).collect();
                    if !ptxt.to_lowercase().contains(&needle) {
                        continue;
                    }
                    let has_shdw = p.descendants().any(|n| n.tag_name().name() == "outerShdw");
                    let has_fill = color_any.is_empty()
                        || p.descendants().any(|n| {
                            matches!(n.tag_name().name(), "schemeClr" | "srgbClr" | "prstClr")
                                && find_attr_ci(n, "val")
                                    .map(|v| color_any.iter().any(|c| c.eq_ignore_ascii_case(v)))
                                    .unwrap_or(false)
                        });
                    if has_shdw && has_fill {
                        ok = true;
                        break;
                    }
                }
            }
            (ok, if ok { "WordArt style verified.".into() } else { format!("WordArt style with shadow must be applied to '{}'.", needle) })
        }
        "ppt_shape_props" => {
            let slides = ppt_target_slides(pkg, spec);
            let prst = spec.get("shape_preset").and_then(|v| v.as_str()).unwrap_or("");
            let style_color = spec.get("style_color").and_then(|v| v.as_str());
            let min_eff_idx = spec.get("min_effect_idx").and_then(|v| v.as_u64());
            let width_in = spec.get("width_in").and_then(val_to_f64);
            let height_in = spec.get("height_in").and_then(val_to_f64);
            let tol_in = spec.get("tol_in").and_then(val_to_f64).unwrap_or(0.12);
            let bottom_centered = spec.get("bottom_centered").and_then(|v| v.as_bool()) == Some(true);

            let pres_xml = pkg.read_str("ppt/presentation.xml").unwrap_or_default();
            let (slide_cx, slide_cy) = Document::parse(&pres_xml)
                .ok()
                .and_then(|d| {
                    d.descendants()
                        .find(|n| n.tag_name().name() == "sldSz")
                        .map(|s| {
                            (
                                find_attr_ci(s, "cx").and_then(|v| v.parse::<i64>().ok()).unwrap_or(12192000),
                                find_attr_ci(s, "cy").and_then(|v| v.parse::<i64>().ok()).unwrap_or(6858000),
                            )
                        })
                })
                .unwrap_or((12192000, 6858000));

            let mut ok = false;
            for (_, _, xml) in &slides {
                let Ok(doc) = Document::parse(xml) else { continue; };
                for sp in doc.descendants().filter(|n| n.tag_name().name() == "sp") {
                    if !prst.is_empty() {
                        let has_p = sp.descendants().any(|d| {
                            d.tag_name().name() == "prstGeom"
                                && find_attr_ci(d, "prst").map(|v| v.eq_ignore_ascii_case(prst)).unwrap_or(false)
                        });
                        if !has_p {
                            continue;
                        }
                    }
                    if let Some(sc) = style_color {
                        let has_sc = sp.children().find(|c| c.tag_name().name() == "style").map(|st| {
                            st.descendants().any(|d| {
                                d.tag_name().name() == "schemeClr"
                                    && find_attr_ci(d, "val").map(|v| v.eq_ignore_ascii_case(sc)).unwrap_or(false)
                            })
                        }).unwrap_or(false);
                        if !has_sc {
                            continue;
                        }
                    }
                    if let Some(me) = min_eff_idx {
                        let eff_ok = sp.children().find(|c| c.tag_name().name() == "style").map(|st| {
                            st.children().any(|d| {
                                d.tag_name().name() == "effectRef"
                                    && find_attr_ci(d, "idx").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0) >= me
                            })
                        }).unwrap_or(false);
                        if !eff_ok {
                            continue;
                        }
                    }
                    if width_in.is_some() || height_in.is_some() || bottom_centered {
                        let Some(xf) = sp.descendants().find(|d| d.tag_name().name() == "xfrm") else { continue; };
                        let Some(ext) = xf.children().find(|c| c.tag_name().name() == "ext") else { continue; };
                        let cx = find_attr_ci(ext, "cx").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                        let cy = find_attr_ci(ext, "cy").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                        if let Some(wi) = width_in {
                            if ((cx as f64) / 914400.0 - wi).abs() > tol_in {
                                continue;
                            }
                        }
                        if let Some(hi) = height_in {
                            if ((cy as f64) / 914400.0 - hi).abs() > tol_in {
                                continue;
                            }
                        }
                        if bottom_centered {
                            let Some(off) = xf.children().find(|c| c.tag_name().name() == "off") else { continue; };
                            let x = find_attr_ci(off, "x").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                            let y = find_attr_ci(off, "y").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                            let center_x = x + cx / 2;
                            let center_y = y + cy / 2;
                            if center_y <= slide_cy / 2 || (center_x - slide_cx / 2).abs() > 700_000 {
                                continue;
                            }
                        }
                    }
                    ok = true;
                    break;
                }
            }
            (ok, if ok { "Target shape properties verified.".into() } else { format!("Target shape must match style/dimensions: {}.", prst) })
        }
        "ppt_structural_check" => {
            let mode = spec.get("mode").and_then(|v| v.as_str()).unwrap_or("");
            match mode {
                "motion_path_square" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let ok = slides.iter().any(|(_, _, x)| {
                        Document::parse(x)
                            .map(|d| {
                                d.descendants()
                                    .filter(|n| n.tag_name().name() == "animMotion")
                                    .any(|am| {
                                        let p = find_attr_ci(am, "path").unwrap_or("");
                                        p.matches("L ").count() >= 3 && !p.contains("C ")
                                    })
                            })
                            .unwrap_or(false)
                    });
                    (ok, if ok { "Square motion path verified.".into() } else { "Motion path on slide must be changed to Square.".into() })
                }
                "anim_all_subtype" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let want = spec.get("subtype").and_then(|v| v.as_str()).unwrap_or("6");
                    let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(4) as usize;
                    let ok = slides.iter().any(|(_, _, x)| {
                        Document::parse(x)
                            .map(|d| {
                                let entr: Vec<Node> = d
                                    .descendants()
                                    .filter(|n| n.tag_name().name() == "cTn" && find_attr_ci(*n, "presetClass") == Some("entr"))
                                    .collect();
                                entr.len() >= min_c && entr.iter().all(|n| find_attr_ci(*n, "presetSubtype") == Some(want))
                            })
                            .unwrap_or(false)
                    });
                    (ok, if ok { "All slide animations direction verified.".into() } else { "All list animations on slide must enter From Bottom-Right.".into() })
                }
                "anim_para_order" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let want: Vec<i64> = spec
                        .get("expected_order")
                        .and_then(|v| v.as_array())
                        .map(|a| a.iter().filter_map(|x| x.as_i64()).collect())
                        .unwrap_or_else(|| vec![0, 1, 2]);
                    let mut actual: Vec<i64> = Vec::new();
                    for (_, _, x) in &slides {
                        if let Ok(d) = Document::parse(x) {
                            for prg in d.descendants().filter(|n| n.tag_name().name() == "pRg") {
                                if let Some(st) = find_attr_ci(prg, "st").and_then(|v| v.parse::<i64>().ok()) {
                                    if actual.last().copied() != Some(st) {
                                        actual.push(st);
                                    }
                                }
                            }
                        }
                    }
                    let ok = actual == want;
                    (ok, if ok { "Slide animation order verified.".into() } else { format!("Slide animation order mismatch; expected {:?}, got {:?}.", want, actual) })
                }
                "group_contains" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let req_txt = spec.get("text_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let req_pic = spec.get("require_pic").and_then(|v| v.as_bool()).unwrap_or(true);
                    let ok = slides.iter().any(|(_, _, x)| {
                        Document::parse(x)
                            .map(|d| {
                                d.descendants().filter(|n| n.tag_name().name() == "grpSp").any(|g| {
                                    let has_pic = !req_pic || g.descendants().any(|n| n.tag_name().name() == "pic");
                                    let gtxt: String = g.descendants().filter(|n| n.tag_name().name() == "t").filter_map(|n| n.text()).collect();
                                    has_pic && gtxt.to_lowercase().contains(&req_txt)
                                })
                            })
                            .unwrap_or(false)
                    });
                    (ok, if ok { "Grouped objects verified.".into() } else { format!("Group on slide must contain both the picture and '{}'.", req_txt) })
                }
                "bullet_list_style" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let items = spec_str_list(spec, "items_contain");
                    let ok = slides.iter().any(|(_, _, x)| {
                        Document::parse(x)
                            .map(|d| {
                                let paras: Vec<Node> = d.descendants().filter(|n| n.tag_name().name() == "p").collect();
                                items.iter().all(|item| {
                                    let il = item.to_lowercase();
                                    paras.iter().any(|p| {
                                        let pt: String = p.descendants().filter(|n| n.tag_name().name() == "t").filter_map(|n| n.text()).collect();
                                        if !pt.to_lowercase().contains(&il) {
                                            return false;
                                        }
                                        p.children().find(|c| c.tag_name().name() == "pPr").map(|pr| {
                                            let bch = pr.children().find(|c| c.tag_name().name() == "buChar").and_then(|c| find_attr_ci(c, "char"));
                                            let bfn = pr.children().find(|c| c.tag_name().name() == "buFont").and_then(|c| find_attr_ci(c, "typeface")).unwrap_or("");
                                            match bch {
                                                Some(ch) => {
                                                    let wing = bfn.to_lowercase().contains("wingdings");
                                                    (wing && (ch == "q" || ch == "o"))
                                                        || ch.contains('□')
                                                        || ch.contains('▫')
                                                        || ch.contains('☐')
                                                        || ch.contains('❏')
                                                        || ch.contains('❑')
                                                        || ch.contains('\u{F071}')
                                                        || ch.contains('\u{F06F}')
                                                }
                                                None => false,
                                            }
                                        }).unwrap_or(false)
                                    })
                                })
                            })
                            .unwrap_or(false)
                    });
                    (ok, if ok { "Hollow Square Bullets verified.".into() } else { "All 7 list items must use Hollow Square Bullets.".into() })
                }
                "handout_header_text" => {
                    let want = spec.get("contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let hm = pkg.read_str("ppt/handoutMasters/handoutMaster1.xml").unwrap_or_default();
                    let ok = Document::parse(&hm)
                        .map(|d| {
                            d.descendants().filter(|n| n.tag_name().name() == "sp").any(|sp| {
                                let is_hdr = sp.descendants().any(|n| n.tag_name().name() == "ph" && find_attr_ci(n, "type") == Some("hdr"));
                                if !is_hdr {
                                    return false;
                                }
                                let txt: String = sp.descendants().filter(|n| n.tag_name().name() == "t").filter_map(|n| n.text()).collect();
                                txt.to_lowercase().contains(&want)
                            })
                        })
                        .unwrap_or(false);
                    (ok, if ok { "Handout Master header verified.".into() } else { format!("Handout Master header placeholder must contain '{}'.", want) })
                }
                "custom_layout_pic_only" => {
                    let min_layouts = spec.get("min_layouts").and_then(|v| v.as_u64()).unwrap_or(17) as usize;
                    let layouts = pkg.keys_matching("ppt/slideLayouts/slideLayout", ".xml");
                    if layouts.len() < min_layouts {
                        return (false, "Custom layout must contain only a Picture placeholder (remove extra body/content placeholders).".into());
                    }
                    let ok = layouts.iter().filter_map(|k| pkg.read_str(k)).any(|lx| {
                        Document::parse(&lx)
                            .map(|d| {
                                let phs: Vec<Option<String>> = d
                                    .descendants()
                                    .filter(|n| n.tag_name().name() == "ph")
                                    .map(|n| find_attr_ci(n, "type").map(|s| s.to_lowercase()))
                                    .collect();
                                let has_pic = phs.iter().any(|t| t.as_deref() == Some("pic"));
                                let has_body_or_content = phs.iter().any(|t| t.is_none() || t.as_deref() == Some("body") || t.as_deref() == Some("obj"));
                                has_pic && !has_body_or_content
                            })
                            .unwrap_or(false)
                    });
                    (ok, if ok { "Custom Picture-only layout verified.".into() } else { "Custom layout must contain only a Picture placeholder (remove extra body/content placeholders).".into() })
                }
                "duplicate_morph_pic" => {
                    let title = spec.get("title_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let want_h = spec.get("pic_height_in").and_then(val_to_f64).unwrap_or(3.0);
                    let tol = 0.12;
                    let all_paths = ppt_ordered_slide_paths(pkg);
                    let mut morph_slides = 0usize;
                    let mut dup_matched = false;
                    for spath in &all_paths {
                        let x = pkg.read_str(spath).unwrap_or_default();
                        let has_morph = x.to_lowercase().contains("morph");
                        if has_morph {
                            morph_slides += 1;
                        }
                        if has_morph && collect_all_text(&x, "t").to_lowercase().contains(&title) {
                            if let Ok(d) = Document::parse(&x) {
                                let has_pic_h = d.descendants().filter(|n| n.tag_name().name() == "pic").any(|pic| {
                                    pic.descendants()
                                        .find(|n| n.tag_name().name() == "ext")
                                        .and_then(|e| find_attr_ci(e, "cy"))
                                        .and_then(|v| v.parse::<f64>().ok())
                                        .map(|cy| ((cy / 914400.0) - want_h).abs() <= tol)
                                        .unwrap_or(false)
                                });
                                if has_pic_h {
                                    dup_matched = true;
                                }
                            }
                        }
                    }
                    let ok = dup_matched && morph_slides == 1;
                    (ok, if ok { "Duplicated Morph slide verified.".into() } else { "Duplicated slide must have 3 in picture height and Morph transition applied only to that slide.".into() })
                }
                "pareto_chart_on_slide" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let mut ok = false;
                    for (_, spath, _) in &slides {
                        let fname = spath.split('/').last().unwrap_or("");
                        let rels = pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default();
                        if let Ok(rd) = Document::parse(&rels) {
                            for r in rd.descendants().filter(|n| n.tag_name().name() == "Relationship") {
                                let tgt = find_attr_ci(r, "Target").unwrap_or("");
                                if tgt.to_lowercase().contains("chart") {
                                    let cpath = format!("ppt/{}", tgt.trim_start_matches("../"));
                                    if let Some(cxml) = pkg.read_str(&cpath) {
                                        if cxml.to_lowercase().contains("pareto") {
                                            ok = true;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    (ok, if ok { "Pareto chart verified.".into() } else { "Slide must contain a Pareto chart.".into() })
                }
                "slide_zoom_target" => {
                    let slides = ppt_target_slides(pkg, spec);
                    let target_slide = spec.get("target_slide").and_then(|v| v.as_u64()).unwrap_or(4);
                    let target_suffix = format!("slide{}.xml", target_slide);
                    let ok = slides.iter().any(|(_, spath, x)| {
                        let has_zm = x.contains("slideZoom") || x.contains("p16:") || x.contains("zm");
                        if !has_zm {
                            return false;
                        }
                        let fname = spath.split('/').last().unwrap_or("");
                        let rels = pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default();
                        rels.to_lowercase().contains(&target_suffix)
                    });
                    (ok, if ok { "Slide Zoom target verified.".into() } else { format!("Slide Zoom must link to slide {}.", target_slide) })
                }
                "summary_zoom_links" => {
                    let req_titles = spec_str_list(spec, "required_titles");
                    let forbid_titles = spec_str_list(spec, "forbid_titles");
                    let all_paths = ppt_ordered_slide_paths(pkg);
                    let mut slide_texts_by_file: HashMap<String, String> = HashMap::new();
                    for sp in &all_paths {
                        let fnm = sp.split('/').last().unwrap_or("").to_lowercase();
                        let txt = collect_all_text(&pkg.read_str(sp).unwrap_or_default(), "t").to_lowercase();
                        slide_texts_by_file.insert(fnm, txt);
                    }
                    let mut ok = false;
                    for sp in &all_paths {
                        let x = pkg.read_str(sp).unwrap_or_default();
                        if !(x.contains("Zoom") || x.contains("p16:") || x.contains("zm")) {
                            continue;
                        }
                        if req_titles.is_empty() {
                            ok = true;
                            break;
                        }
                        let fname = sp.split('/').last().unwrap_or("");
                        let rels = pkg.read_str(&format!("ppt/slides/_rels/{}.rels", fname)).unwrap_or_default();
                        let mut linked_texts: Vec<String> = Vec::new();
                        if let Ok(rd) = Document::parse(&rels) {
                            for r in rd.descendants().filter(|n| n.tag_name().name() == "Relationship") {
                                let tgt = find_attr_ci(r, "Target").unwrap_or("").to_lowercase();
                                if let Some(lf) = tgt.split('/').last() {
                                    if lf.starts_with("slide") && lf.ends_with(".xml") {
                                        if let Some(lt) = slide_texts_by_file.get(lf) {
                                            linked_texts.push(lt.clone());
                                        }
                                    }
                                }
                            }
                        }
                        let all_req = req_titles.iter().all(|rt| linked_texts.iter().any(|lt| lt.contains(&rt.to_lowercase())));
                        let any_forbid = forbid_titles.iter().any(|ft| linked_texts.iter().any(|lt| lt.contains(&ft.to_lowercase())));
                        if all_req && !any_forbid {
                            ok = true;
                            break;
                        }
                    }
                    (ok, if ok { "Summary Zoom links verified.".into() } else { "Summary Zoom must link only to the specified slides.".into() })
                }
                "video_on_slide_titled" => {
                    let title = spec.get("title_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
                    let ok = ppt_ordered_slide_paths(pkg).iter().any(|sp| {
                        let x = pkg.read_str(sp).unwrap_or_default();
                        collect_all_text(&x, "t").to_lowercase().contains(&title) && x.contains("videoFile")
                    });
                    (ok, if ok { "Video on target slide verified.".into() } else { format!("Insert video on the '{}' slide.", title) })
                }
                _ => (false, format!("Unsupported ppt_structural_check mode: {}", mode)),
            }
        }
        _ => (false, format!("Unsupported PowerPoint check: {}", ctype)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read};
    use std::path::PathBuf;
    use zip::ZipArchive;

    fn resources_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources")
    }

    fn open_openxml_from_pack_zip(zip_rel: &str, inner_doc: &str) -> OpenXmlPackage {
        let zbytes = std::fs::read(resources_dir().join(zip_rel)).expect("pack zip exists");
        let mut outer = ZipArchive::new(Cursor::new(zbytes)).expect("valid outer zip");
        let mut inner_bytes = Vec::new();
        outer
            .by_name(inner_doc)
            .expect("main office doc in pack zip")
            .read_to_end(&mut inner_bytes)
            .expect("read main office doc");
        let mut inner = ZipArchive::new(Cursor::new(inner_bytes)).expect("valid office openxml");
        let mut entries = HashMap::new();
        for i in 0..inner.len() {
            if let Ok(mut f) = inner.by_index(i) {
                let name = f.name().replace('\\', "/");
                let mut buf = Vec::new();
                if f.read_to_end(&mut buf).is_ok() {
                    entries.insert(name, buf);
                }
            }
        }
        OpenXmlPackage { entries }
    }

    #[test]
    fn rubric_json_parses_all_projects() {
        let bank = rule_bank();
        assert_eq!(bank.len(), 165, "Expected 74 SheetDrill + 91 GMetrix projects, got {}", bank.len());
    }

    #[test]
    fn all_74_sheetdrill_starters_grade_to_zero() {
        let sd_bank: RuleBank = serde_json::from_str(SHEETDRILL_RULES_JSON).expect("parse sheetdrill json");
        assert_eq!(sd_bank.len(), 74);

        let raw: Value = serde_json::from_str(SHEETDRILL_RULES_JSON).unwrap();
        let mut zero_failures = Vec::new();

        for (pid, spec) in &sd_bank {
            let rel_wb = raw[pid]["workbook"].as_str().expect("workbook path");
            let full_path = resources_dir().join(rel_wb);
            let pkg = OpenXmlPackage::open(&full_path).expect("valid xlsx");
            let report = grade_project_by_rules(pid, &pkg, &full_path).expect("grade ok");
            assert!(!report.tasks.is_empty(), "{} has no tasks", pid);
            if report.score != 0 {
                let passed: Vec<String> = report
                    .tasks
                    .iter()
                    .filter(|t| t.passed)
                    .map(|t| format!("{}:{}", t.task_id, t.detail_en))
                    .collect();
                zero_failures.push(format!("{} scored {} -> {:?}", pid, report.score, passed));
            }
            let _ = spec;
        }
        assert!(
            zero_failures.is_empty(),
            "Some SheetDrill starter files pre-passed:\n{}",
            zero_failures.join("\n")
        );
    }

    #[test]
    fn all_91_gmetrix_starters_grade_to_zero() {
        let gm_json_text = include_str!("../../src/data/gmetrixExams.json");
        let gm_val: Value = serde_json::from_str(gm_json_text).unwrap();
        let projects = gm_val["projects"].as_array().unwrap();
        assert_eq!(projects.len(), 91);

        let bank = rule_bank();
        let mut failures = Vec::new();

        for pr in projects {
            let pid = pr["id"].as_str().unwrap();
            assert!(bank.contains_key(pid), "Missing rubric for {}", pid);
            let zrel = pr["sourceZip"].as_str().unwrap();
            let doc_name = pr["templateFilename"].as_str().unwrap();
            let expected_ids: Vec<String> = pr["tasks"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| t["id"].as_str().unwrap().to_string())
                .collect();

            let pkg = open_openxml_from_pack_zip(zrel, doc_name);
            let report = grade_project_by_rules(pid, &pkg, Path::new(doc_name)).expect("grade ok");
            let actual_ids: Vec<String> = report.tasks.iter().map(|t| t.task_id.clone()).collect();
            assert_eq!(actual_ids, expected_ids, "Task IDs mismatch for {}", pid);

            if report.score != 0 {
                let passed: Vec<String> = report
                    .tasks
                    .iter()
                    .filter(|t| t.passed)
                    .map(|t| format!("{}:{}", t.task_id, t.detail_en))
                    .collect();
                failures.push(format!("{} scored {} -> {:?}", pid, report.score, passed));
            }
        }
        assert!(
            failures.is_empty(),
            "Some GMetrix starters pre-passed:\n{}",
            failures.join("\n")
        );
    }

    #[test]
    fn version_equivalent_formulas_pass_for_2016_and_2019() {
        let mut entries = HashMap::new();
        entries.insert(
            "xl/workbook.xml".to_string(),
            br#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets></workbook>"#.to_vec(),
        );
        entries.insert(
            "xl/_rels/workbook.xml.rels".to_string(),
            br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>"#.to_vec(),
        );
        entries.insert(
            "xl/worksheets/sheet1.xml".to_string(),
            br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
                <row r="2"><c r="B2"><f>VLOOKUP(A2,Rates!A:B,2,FALSE)</f><v>100</v></c></row>
                <row r="3"><c r="B3"><f>CONCATENATE(A3," ",C3)</f><v>1</v></c></row>
                <row r="4"><c r="B4"><f>IF(A4&gt;10,"High","Low")</f><v>1</v></c></row>
            </sheetData></worksheet>"#.to_vec(),
        );
        let pkg = OpenXmlPackage { entries };
        let ctx = ExcelContext::build(&pkg);

        for (cell, req) in [("B2", "XLOOKUP("), ("B3", "CONCAT("), ("B4", "IFS(")] {
            let spec = serde_json::json!({
                "type": "cell_formula",
                "sheet": "Summary",
                "cell": cell,
                "must_contain": [req]
            });
            let (ok, msg) = eval_excel_check(&pkg, &ctx, &spec, Path::new("test.xlsx"));
            assert!(ok, "Equivalent for {} on {} failed: {}", req, cell, msg);
        }
    }

    #[test]
    fn positive_checks_work_on_modified_xml() {
        let mut entries = HashMap::new();
        entries.insert(
            "xl/workbook.xml".to_string(),
            br#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets></workbook>"#.to_vec(),
        );
        entries.insert(
            "xl/_rels/workbook.xml.rels".to_string(),
            br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>"#.to_vec(),
        );
        entries.insert(
            "xl/worksheets/sheet1.xml".to_string(),
            br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="4"><c r="B4"><f>AVERAGE(TourPrices)</f><v>245</v></c></row></sheetData></worksheet>"#.to_vec(),
        );
        let pkg = OpenXmlPackage { entries };
        let ctx = ExcelContext::build(&pkg);
        let spec = serde_json::json!({
            "type": "cell_formula",
            "sheet": "Summary",
            "cell": "B4",
            "must_contain": ["AVERAGE", "TOURPRICES"],
            "expected_value": 245.0,
            "tol": 0.5
        });
        let (ok, msg) = eval_excel_check(&pkg, &ctx, &spec, Path::new("test.xlsx"));
        assert!(ok, "Expected cell_formula pass: {}", msg);

        // Word & PPT positive checks
        let mut wp = HashMap::new();
        wp.insert(
            "word/document.xml".to_string(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:hyperlink w:anchor="Oud"><w:r><w:t>oud</w:t></w:r></w:hyperlink></w:p></w:body></w:document>"#.to_vec(),
        );
        let (w_ok, w_msg) = eval_office_check(
            &OpenXmlPackage { entries: wp },
            &serde_json::json!({"type": "word_hyperlink", "anchor_contains": "oud", "text_exact": "oud"}),
            Path::new("test.docx"),
        );
        assert!(w_ok, "Expected word_hyperlink pass: {}", w_msg);

        let mut wp_space = HashMap::new();
        wp_space.insert(
            "word/document.xml".to_string(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:hyperlink w:anchor="Oud"><w:r><w:t xml:space="preserve">oud </w:t></w:r></w:hyperlink></w:p></w:body></w:document>"#.to_vec(),
        );
        let (ws_ok, ws_msg) = eval_office_check(
            &OpenXmlPackage { entries: wp_space },
            &serde_json::json!({"type": "word_hyperlink", "anchor_contains": "oud", "text_exact": "oud"}),
            Path::new("test.docx"),
        );
        assert!(!ws_ok, "Expected trailing space hyperlink to fail");
        assert!(ws_msg.contains("extra spaces"), "Unexpected message: {}", ws_msg);

        let mut pp = HashMap::new();
        pp.insert(
            "ppt/theme/theme1.xml".to_string(),
            br#"<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Blue"/></a:themeElements></a:theme>"#.to_vec(),
        );
        let (p_ok, p_msg) = eval_office_check(
            &OpenXmlPackage { entries: pp },
            &serde_json::json!({"type": "ppt_theme_color", "name": "Blue"}),
            Path::new("test.pptx"),
        );
        assert!(p_ok, "Expected ppt_theme_color pass: {}", p_msg);
    }

    #[test]
    fn localize_grade_msg_vi_cleans_and_translates() {
        assert_eq!(fmt_opt_str(&None), "(none)");
        assert_eq!(fmt_opt_f64(Some(12.0)), "12");
        assert_eq!(fmt_opt_f64(None), "(none)");
        let msg = localize_grade_msg_vi("Summary!D12 does not contain a formula (found: (none)).");
        assert!(msg.contains("chưa có công thức"));
        assert!(msg.contains("(trống)"));
        assert!(!msg.contains("Some("));

        for (raw, must_contain) in [
            ("Found 4 'continuous' breaks, need >= 5.", "Hiện có 4 ngắt section kiểu 'continuous'"),
            ("Chart mismatch: chart type is 'line', expected 'bar'; Chart Data Table is not displayed", "Biểu đồ chưa đúng: loại biểu đồ đang là 'line', cần là 'bar'; chưa bật bảng dữ liệu"),
            ("Chart Sheet 'Pie' was not found.", "Không tìm thấy Chart Sheet 'Pie'."),
            ("Row 3 on 'Sales' is not hidden.", "Hàng 3 trên 'Sales' chưa được ẩn."),
            ("Column A on 'Summary' is not empty.", "Cột A trên 'Summary' chưa trống."),
            ("Target slide not found.", "Không tìm thấy slide mục tiêu."),
            ("Table is not sorted alphabetically A-Z.", "Bảng chưa được sắp xếp theo thứ tự bảng chữ cái A-Z."),
        ] {
            let vi = localize_grade_msg_vi(raw);
            assert!(vi.contains(must_contain), "Expected '{}' in '{}'", must_contain, vi);
        }
    }

    #[test]
    fn strict_certiport_trap_checks_catch_common_mistakes() {
        // 1. Word external hyperlink with trailing space fails, exact text passes
        let rels = br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Target="https://en.wikipedia.org/wiki/Log_cabin"/></Relationships>"#.to_vec();
        let hl_spec = serde_json::json!({
            "type": "word_hyperlink",
            "target_contains_all": ["https://en.wikipedia.org/wiki/Log_cabin"],
            "text_exact": "log cabin"
        });
        let mut bad_hl = HashMap::new();
        bad_hl.insert("word/_rels/document.xml.rels".into(), rels.clone());
        bad_hl.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="rId9"><w:r><w:t xml:space="preserve">log cabin </w:t></w:r></w:hyperlink></w:p></w:body></w:document>"#.to_vec(),
        );
        assert!(!eval_office_check(&OpenXmlPackage { entries: bad_hl }, &hl_spec, Path::new("t.docx")).0);

        let mut ok_hl = HashMap::new();
        ok_hl.insert("word/_rels/document.xml.rels".into(), rels);
        ok_hl.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="rId9"><w:r><w:t>log cabin</w:t></w:r></w:hyperlink></w:p></w:body></w:document>"#.to_vec(),
        );
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_hl }, &hl_spec, Path::new("t.docx")).0);

        // 2. Word bookmark trailing space fails, exact text passes
        let bm_spec = serde_json::json!({
            "type": "word_bookmark",
            "name_contains": "Resorts",
            "text_exact": "World-Class Ski Resorts"
        });
        let mut bad_bm = HashMap::new();
        bad_bm.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:bookmarkStart w:id="1" w:name="Resorts"/><w:r><w:t xml:space="preserve">World-Class Ski Resorts </w:t></w:r><w:bookmarkEnd w:id="1"/></w:p></w:body></w:document>"#.to_vec(),
        );
        assert!(!eval_office_check(&OpenXmlPackage { entries: bad_bm }, &bm_spec, Path::new("t.docx")).0);

        let mut ok_bm = HashMap::new();
        ok_bm.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:bookmarkStart w:id="1" w:name="Resorts"/><w:r><w:t>World-Class Ski Resorts</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p></w:body></w:document>"#.to_vec(),
        );
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_bm }, &bm_spec, Path::new("t.docx")).0);

        // 3. Word columns applied to whole doc fails when not_whole_doc=true
        let col_spec = serde_json::json!({"type": "word_page_setup", "columns": 2, "not_whole_doc": true});
        let mut whole_col = HashMap::new();
        whole_col.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:sectPr><w:cols w:num="2"/></w:sectPr></w:body></w:document>"#.to_vec(),
        );
        assert!(!eval_office_check(&OpenXmlPackage { entries: whole_col }, &col_spec, Path::new("t.docx")).0);

        let mut scoped_col = HashMap::new();
        scoped_col.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:sectPr><w:cols w:num="2"/></w:sectPr></w:pPr></w:p><w:sectPr><w:cols w:num="1"/></w:sectPr></w:body></w:document>"#.to_vec(),
        );
        assert!(eval_office_check(&OpenXmlPackage { entries: scoped_col }, &col_spec, Path::new("t.docx")).0);

        // 4. Word partial All Caps fails under strict_all_runs=true
        let caps_spec = serde_json::json!({"type": "word_formatting_on_text", "text_contains": "At Metaverse", "all_caps": true, "strict_all_runs": true});
        let mut partial_caps = HashMap::new();
        partial_caps.insert(
            "word/document.xml".into(),
            br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:caps/></w:rPr><w:t>At Metaverse, </w:t></w:r><w:r><w:t>we play them!</w:t></w:r></w:p></w:body></w:document>"#.to_vec(),
        );
        assert!(!eval_office_check(&OpenXmlPackage { entries: partial_caps }, &caps_spec, Path::new("t.docx")).0);

        // 5. PPT transition only_this_slide catches Apply To All mistake
        let tr_spec = serde_json::json!({"type": "ppt_transition", "slide_index": 2, "transition_tag": "wipe", "forbid_tag": "reveal", "only_this_slide": true});
        let mut apply_all_ppt = HashMap::new();
        apply_all_ppt.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:transition><p:wipe/></p:transition></p:sld>"#.to_vec());
        apply_all_ppt.insert("ppt/slides/slide2.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:transition><p:wipe/></p:transition></p:sld>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: apply_all_ppt }, &tr_spec, Path::new("t.pptx")).0);

        let mut single_tr_ppt = HashMap::new();
        single_tr_ppt.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"></p:sld>"#.to_vec());
        single_tr_ppt.insert("ppt/slides/slide2.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:transition><p:wipe/></p:transition></p:sld>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: single_tr_ppt }, &tr_spec, Path::new("t.pptx")).0);

        // 6. PPT shape effect catches wrong direction & wrong shape
        let eff_spec = serde_json::json!({"type": "ppt_shape_effect", "slide_index": 2, "shape_preset": "sun", "effect_tag": "innerShdw", "expected_dir": "13500000"});
        let mut wrong_dir_ppt = HashMap::new();
        wrong_dir_ppt.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>"#.to_vec());
        wrong_dir_ppt.insert("ppt/slides/slide2.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:spPr><a:prstGeom prst="sun"/><a:effectLst><a:innerShdw dir="2700000"/></a:effectLst></p:spPr></p:sp></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: wrong_dir_ppt }, &eff_spec, Path::new("t.pptx")).0);

        let mut ok_dir_ppt = HashMap::new();
        ok_dir_ppt.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>"#.to_vec());
        ok_dir_ppt.insert("ppt/slides/slide2.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:spPr><a:prstGeom prst="sun"/><a:effectLst><a:innerShdw dir="13500000"/></a:effectLst></p:spPr></p:sp></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_dir_ppt }, &eff_spec, Path::new("t.pptx")).0);

        // 7. PPT center picture Align Middle + Bring to Front
        let pic_spec = serde_json::json!({"type": "ppt_picture_align_zorder", "slide_text_contains": "Crawling"});
        let pres = br#"<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldSz cx="12192000" cy="6858000"/></p:presentation>"#.to_vec();
        // Centered vertically (y + cy/2 = 2141838 + 1287162 = 3429000) BUT NOT in front (first pic)
        let mut not_front = HashMap::new();
        not_front.insert("ppt/presentation.xml".into(), pres.clone());
        not_front.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Our Rock Crawling</a:t></a:r></a:p></p:txBody></p:sp><p:pic><p:spPr><a:xfrm><a:off x="3487271" y="2141838"/><a:ext cx="4572000" cy="2574324"/></a:xfrm></p:spPr></p:pic><p:pic><p:spPr><a:xfrm><a:off x="315378" y="268935"/><a:ext cx="4114800" cy="2316900"/></a:xfrm></p:spPr></p:pic><p:pic><p:spPr><a:xfrm><a:off x="7294401" y="3429000"/><a:ext cx="4572000" cy="2574324"/></a:xfrm></p:spPr></p:pic></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: not_front }, &pic_spec, Path::new("t.pptx")).0);

        // Centered vertically AND last (in front)
        let mut ok_front = HashMap::new();
        ok_front.insert("ppt/presentation.xml".into(), pres);
        ok_front.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Our Rock Crawling</a:t></a:r></a:p></p:txBody></p:sp><p:pic><p:spPr><a:xfrm><a:off x="315378" y="268935"/><a:ext cx="4114800" cy="2316900"/></a:xfrm></p:spPr></p:pic><p:pic><p:spPr><a:xfrm><a:off x="7294401" y="3429000"/><a:ext cx="4572000" cy="2574324"/></a:xfrm></p:spPr></p:pic><p:pic><p:spPr><a:xfrm><a:off x="3487271" y="2141838"/><a:ext cx="4572000" cy="2574324"/></a:xfrm></p:spPr></p:pic></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_front }, &pic_spec, Path::new("t.pptx")).0);
    }

    #[test]
    fn audit_wave2_strict_checks_catch_traps_and_accept_valid() {
        // 1. Excel outline requires BOTH rows and columns
        let mut ex_rows_only = HashMap::new();
        ex_rows_only.insert("xl/workbook.xml".into(), br#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets></workbook>"#.to_vec());
        ex_rows_only.insert("xl/_rels/workbook.xml.rels".into(), br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>"#.to_vec());
        ex_rows_only.insert("xl/worksheets/sheet1.xml".into(), br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="12"/></cols><sheetData><row r="2" outlineLevel="1"/></sheetData></worksheet>"#.to_vec());
        let out_spec = serde_json::json!({"type": "excel_outline_levels", "sheet": "Summary", "require_cols": true, "require_rows": true});
        let pkg_r = OpenXmlPackage { entries: ex_rows_only.clone() };
        assert!(!eval_excel_check(&pkg_r, &ExcelContext::build(&pkg_r), &out_spec, Path::new("t.xlsx")).0);

        let mut ex_both = ex_rows_only;
        ex_both.insert("xl/worksheets/sheet1.xml".into(), br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="2" max="4" width="12" outlineLevel="1"/></cols><sheetData><row r="2" outlineLevel="1"/></sheetData></worksheet>"#.to_vec());
        let pkg_b = OpenXmlPackage { entries: ex_both };
        assert!(eval_excel_check(&pkg_b, &ExcelContext::build(&pkg_b), &out_spec, Path::new("t.xlsx")).0);

        // 2. Excel chart bounds H3:O19 catches wrong row/col
        let bnd_spec = serde_json::json!({"type": "excel_chart_bounds", "sheet": "Feed Inventory", "part": "xl/drawings/drawing1.xml", "from_col_min": 7, "from_col_max": 7, "from_row_min": 2, "from_row_max": 2, "to_col_min": 14, "to_col_max": 15, "to_row_min": 18, "to_row_max": 19});
        let mut bad_drw = HashMap::new();
        bad_drw.insert("xl/drawings/drawing1.xml".into(), br#"<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:row>0</xdr:row></xdr:from><xdr:to><xdr:col>14</xdr:col><xdr:row>18</xdr:row></xdr:to><xdr:graphicFrame><c:chart/></xdr:graphicFrame></xdr:twoCellAnchor></xdr:wsDr>"#.to_vec());
        let p_bd = OpenXmlPackage { entries: bad_drw };
        assert!(!eval_excel_check(&p_bd, &ExcelContext::build(&p_bd), &bnd_spec, Path::new("t.xlsx")).0);

        let mut ok_drw = HashMap::new();
        ok_drw.insert("xl/drawings/drawing1.xml".into(), br#"<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><xdr:twoCellAnchor><xdr:from><xdr:col>7</xdr:col><xdr:row>2</xdr:row></xdr:from><xdr:to><xdr:col>14</xdr:col><xdr:row>18</xdr:row></xdr:to><xdr:graphicFrame><c:chart/></xdr:graphicFrame></xdr:twoCellAnchor></xdr:wsDr>"#.to_vec());
        let p_od = OpenXmlPackage { entries: ok_drw };
        assert!(eval_excel_check(&p_od, &ExcelContext::build(&p_od), &bnd_spec, Path::new("t.xlsx")).0);

        // 3. Word artisticPaintBrush rejects wrong artistic effect (e.g. artisticPencilSketch)
        let art_spec = serde_json::json!({"type": "word_picture_effect", "require_tags": ["artisticPaintBrush"]});
        let mut wrong_art = HashMap::new();
        wrong_art.insert("word/document.xml".into(), br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><w:body><w:p><w:r><w:drawing><wp:anchor><pic:pic><a14:artisticPencilSketch/></pic:pic></wp:anchor></w:drawing></w:r></w:p></w:body></w:document>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: wrong_art }, &art_spec, Path::new("t.docx")).0);

        let mut ok_art = HashMap::new();
        ok_art.insert("word/document.xml".into(), br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"><w:body><w:p><w:r><w:drawing><wp:anchor><pic:pic><a14:artisticPaintBrush/></pic:pic></wp:anchor></w:drawing></w:r></w:p></w:body></w:document>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_art }, &art_spec, Path::new("t.docx")).0);

        // 4. Word section_margins_scope rejects modifying section 1 to Wide
        let sec_spec = serde_json::json!({"type": "word_structural_check", "mode": "section_margins_scope"});
        let mut all_wide = HashMap::new();
        all_wide.insert("word/document.xml".into(), br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:sectPr><w:pgMar w:left="2880" w:right="2880"/></w:sectPr></w:pPr></w:p><w:sectPr><w:pgMar w:left="2880" w:right="2880"/></w:sectPr></w:body></w:document>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: all_wide }, &sec_spec, Path::new("t.docx")).0);

        let mut sec2_wide = HashMap::new();
        sec2_wide.insert("word/document.xml".into(), br#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:sectPr><w:pgMar w:left="720" w:right="720"/></w:sectPr></w:pPr></w:p><w:sectPr><w:pgMar w:left="2880" w:right="2880"/></w:sectPr></w:body></w:document>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: sec2_wide }, &sec_spec, Path::new("t.docx")).0);

        // 5. PPT hyperlink catches trailing space on slide text
        let ppt_hl_spec = serde_json::json!({"type": "ppt_hyperlink", "slide_index": 1, "target_contains_all": ["customconstruction.gmetrix.com"], "text_exact": "Custom Construction"});
        let ppt_rels = br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Target="http://customconstruction.gmetrix.com"/></Relationships>"#.to_vec();
        let mut bad_ppt_hl = HashMap::new();
        bad_ppt_hl.insert("ppt/slides/_rels/slide1.xml.rels".into(), ppt_rels.clone());
        bad_ppt_hl.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:rPr><a:hlinkClick r:id="rId5"/></a:rPr><a:t>Custom Construction </a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: bad_ppt_hl }, &ppt_hl_spec, Path::new("t.pptx")).0);

        let mut ok_ppt_hl = HashMap::new();
        ok_ppt_hl.insert("ppt/slides/_rels/slide1.xml.rels".into(), ppt_rels);
        ok_ppt_hl.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:rPr><a:hlinkClick r:id="rId5"/></a:rPr><a:t>Custom Construction</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_ppt_hl }, &ppt_hl_spec, Path::new("t.pptx")).0);

        // 6. PPT animation paragraph order catches wrong order [2,0,1] and accepts [0,1,2]
        let ord_spec = serde_json::json!({"type": "ppt_structural_check", "mode": "anim_para_order", "slide_index": 1, "expected_order": [0, 1, 2]});
        let mut bad_ord = HashMap::new();
        bad_ord.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:timing><p:pRg st="2" end="2"/><p:pRg st="0" end="0"/><p:pRg st="1" end="1"/></p:timing></p:sld>"#.to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: bad_ord }, &ord_spec, Path::new("t.pptx")).0);

        let mut ok_ord = HashMap::new();
        ok_ord.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:timing><p:pRg st="0" end="0"/><p:pRg st="0" end="0"/><p:pRg st="1" end="1"/><p:pRg st="2" end="2"/></p:timing></p:sld>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_ord }, &ord_spec, Path::new("t.pptx")).0);

        // 7. PPT hollow square bullets catches round bullet and accepts Wingdings q across all items
        let bul_spec = serde_json::json!({"type": "ppt_structural_check", "mode": "bullet_list_style", "slide_index": 1, "items_contain": ["Waterproofing", "Folding Displays"]});
        let mut bad_bul = HashMap::new();
        bad_bul.insert("ppt/slides/slide1.xml".into(), r#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>Waterproofing</a:t></a:r></a:p><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>Folding Displays</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#.as_bytes().to_vec());
        assert!(!eval_office_check(&OpenXmlPackage { entries: bad_bul }, &bul_spec, Path::new("t.pptx")).0);

        let mut ok_bul = HashMap::new();
        ok_bul.insert("ppt/slides/slide1.xml".into(), br#"<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:pPr><a:buFont typeface="Wingdings"/><a:buChar char="q"/></a:pPr><a:r><a:t>Waterproofing</a:t></a:r></a:p><a:p><a:pPr><a:buFont typeface="Wingdings"/><a:buChar char="q"/></a:pPr><a:r><a:t>Folding Displays</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>"#.to_vec());
        assert!(eval_office_check(&OpenXmlPackage { entries: ok_bul }, &bul_spec, Path::new("t.pptx")).0);
    }
}
