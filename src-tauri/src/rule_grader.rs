use crate::grader::{
    check_core_prop, collect_all_text, extract_sheet_cells, finalize_project, find_attr_ci,
    make_task, read_excel_shared_strings, resolve_excel_sheets, ExcelCellInfo, OpenXmlPackage,
    ProjectGradeReport, TaskGradeResult,
};
use roxmltree::{Document, Node};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::OnceLock;

const SHEETDRILL_RULES_JSON: &str = include_str!("../resources/rubrics/sheetdrill_rules.json");
const GMETRIX_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_rules.json");
const GMETRIX_EXCEL_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_excel_rules.json");
const GMETRIX_WORD_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_word_rules.json");
const GMETRIX_PPT_RULES_JSON: &str = include_str!("../resources/rubrics/gmetrix_ppt_rules.json");
const TDTU_RULES_JSON: &str = include_str!("../resources/rubrics/tdtu_rules.json");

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
            TDTU_RULES_JSON,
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpectedCheckSpec {
    pub check_type: String,
    pub desc: String,
    pub sheet: Option<String>,
    pub cell: Option<String>,
    pub range: Option<String>,
    pub name: Option<String>,
    pub slide: Option<u32>,
    pub rows: Option<u32>,
    pub cols: Option<u32>,
    pub formula_tokens: Vec<String>,
    pub expected_tokens: Vec<String>,
    pub color_family: Option<String>,
    pub legend_pos: Option<String>,
    pub chart_type: Option<String>,
    pub extra_badges: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskExpectedSpec {
    pub project_id: String,
    pub task_id: String,
    pub subject: String,
    pub domain_id: String,
    pub checks: Vec<ExpectedCheckSpec>,
    pub solution_file_path: Option<String>,
}

fn value_string(val: &Value, keys: &[&str]) -> Option<String> {
    for k in keys {
        if let Some(s) = val.get(*k).and_then(|v| v.as_str()) {
            let trimmed = s.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    None
}

fn value_u32(val: &Value, keys: &[&str]) -> Option<u32> {
    for k in keys {
        if let Some(n) = val.get(*k).and_then(|v| v.as_u64()) {
            return u32::try_from(n).ok();
        }
    }
    None
}

fn value_string_list(val: &Value, keys: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    for k in keys {
        if let Some(v) = val.get(*k) {
            if let Some(s) = v.as_str() {
                let t = s.trim();
                if !t.is_empty() && !out.iter().any(|x| x == t) {
                    out.push(t.to_string());
                }
            } else if let Some(arr) = v.as_array() {
                for item in arr {
                    if let Some(s) = item.as_str() {
                        let t = s.trim();
                        if !t.is_empty() && !out.iter().any(|x| x == t) {
                            out.push(t.to_string());
                        }
                    }
                }
            }
        }
    }
    out
}

pub(crate) fn get_task_expected_spec_from_rules(
    project_id: &str,
    task_id: &str,
) -> Option<TaskExpectedSpec> {
    let spec = rule_bank().get(project_id)?;
    let task = spec
        .tasks
        .iter()
        .find(|t| t.task_id == task_id)
        .or_else(|| {
            spec.tasks
                .iter()
                .find(|t| t.task_id.eq_ignore_ascii_case(task_id))
        })?;

    let checks = task
        .checks
        .iter()
        .map(|ch| {
            let mut extra_badges = Vec::new();
            for (key, label) in [
                ("val", "Style"),
                ("orientation", "Orientation"),
                ("watermark", "Watermark"),
                ("columns", "Cols"),
            ] {
                if let Some(v) = ch.get(key) {
                    if let Some(s) = v.as_str() {
                        extra_badges.push(format!("{}: {}", label, s));
                    } else if let Some(n) = v.as_u64() {
                        extra_badges.push(format!("{}: {}", label, n));
                    } else if v.as_bool() == Some(true) {
                        extra_badges.push(label.to_string());
                    }
                }
            }
            if let Some(sz) = ch.get("sz").and_then(|v| v.as_u64()) {
                extra_badges.push(format!("{:.1}pt", sz as f64 / 8.0));
            }
            for (key, label) in [
                ("aligned", "Aligned"),
                ("no_properties", "Clean Properties"),
                ("no_comments", "No Comments"),
            ] {
                if ch.get(key).and_then(|v| v.as_bool()) == Some(true) {
                    extra_badges.push(label.to_string());
                }
            }

            ExpectedCheckSpec {
                check_type: value_string(ch, &["type"]).unwrap_or_else(|| "check".to_string()),
                desc: value_string(ch, &["desc"]).unwrap_or_default(),
                sheet: value_string(ch, &["sheet", "sheet_name"]),
                cell: value_string(ch, &["cell", "cell_ref"]),
                range: value_string(ch, &["range"]),
                name: value_string(ch, &["name"]),
                slide: value_u32(ch, &["slide", "slide_index"]),
                rows: value_u32(ch, &["exact_rows", "min_rows"]),
                cols: value_u32(ch, &["exact_cols", "min_cols"]),
                formula_tokens: value_string_list(
                    ch,
                    &["formula", "formula_contains", "any_formula", "must_contain", "tokens"],
                ),
                expected_tokens: value_string_list(
                    ch,
                    &["expected_tokens", "contains", "contains_all", "needle"],
                ),
                color_family: value_string(ch, &["color_family"]),
                legend_pos: value_string(ch, &["legend_pos"]),
                chart_type: value_string(ch, &["chart_type"]),
                extra_badges,
            }
        })
        .collect();

    Some(TaskExpectedSpec {
        project_id: project_id.to_string(),
        task_id: task.task_id.clone(),
        subject: spec.subject.clone(),
        domain_id: task.domain_id.clone(),
        checks,
        solution_file_path: None,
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

fn localize_grade_msg_vi(msg: &str) -> String {
    let mut out = msg.to_string();
    for (en, vi) in [
        (" does not contain a formula (found: ", " chưa có công thức (giá trị hiện tại: "),
        (" does not contain a formula.", " chưa có công thức."),
        (" evaluated to Excel error ", " bị lỗi công thức Excel "),
        (" evaluated to ", " cho kết quả "),
        (" still has formula '", " vẫn còn công thức '"),
        (" is missing expected function.", " thiếu hàm đúng theo yêu cầu."),
        (" must include '", " cần chứa '"),
        ("Worksheet '", "Trang tính '"),
        ("Cannot parse worksheet '", "Không đọc được trang tính '"),
        ("Table '", "Bảng '"),
        ("Total Row is not enabled on '", "Chưa bật dòng tổng (Total Row) trên '"),
        ("Total Row ", "Dòng tổng (Total Row) "),
        ("Column ", "Cột "),
        (" width on '", " độ rộng trên '"),
        ("Row ", "Hàng "),
        (" height is ", " chiều cao hiện tại là "),
        ("chart type is '", "loại biểu đồ là '"),
        ("chart grouping is '", "kiểu nhóm biểu đồ là '"),
        ("chart 3-D is ", "chế độ 3-D biểu đồ là "),
        ("legend position is '", "vị trí chú giải là '"),
        ("legend is still visible, expected removed", "chú giải vẫn đang hiển thị, cần ẩn bỏ"),
        ("Chart Data Table is not displayed", "Chưa bật bảng dữ liệu (Data Table) trên biểu đồ"),
        ("Percentage Data Labels are not enabled", "Chưa bật nhãn phần trăm (Data Labels) trên biểu đồ"),
        ("Wrap Text not enabled on ", "Chưa bật Wrap Text tại "),
        ("Freeze Panes on '", "Freeze Panes trên '"),
        ("Workbook property '", "Thuộc tính sổ tính '"),
        ("Properties still present: ", "Vẫn còn thuộc tính chưa xóa: "),
        ("Comments still exist on '", "Vẫn còn ghi chú (Comment) trên '"),
        ("Show Formulas on '", "Chế độ Show Formulas trên '"),
        ("Range ", "Vùng "),
        (" is not merged on '", " chưa được gộp ô (Merge) trên '"),
        (" text rotation is ", " góc xoay chữ hiện là "),
        (" missing column '", " thiếu cột '"),
        (" still exists on '", " vẫn còn tồn tại trên '"),
        (" not found on '", " không tìm thấy trên '"),
        (" not found.", " không tìm thấy."),
        (" style mismatch ", " sai kiểu style "),
        (" style is '", " đang dùng kiểu '"),
        (" is empty.", " đang trống."),
        (", expected [", ", cần nằm trong khoảng ["),
        (", expected '", ", cần là '"),
        (", expected ", ", cần là "),
        (" (expected ", " (cần là "),
        (" is '", " đang là '"),
        (" is ", " đang là "),
        ("'(none)'", "(chưa đặt)"),
        ("(none)", "(trống)"),
    ] {
        if out.contains(en) {
            out = out.replace(en, vi);
        }
    }
    out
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
        | "excel_row_col_count" => eval_excel_extra_check(pkg, ctx, ctype, s, spec),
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
            let needle = spec.get("anchor_contains").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            let ok = Document::parse(&doc_xml)
                .map(|d| {
                    d.descendants()
                        .filter(|n| n.tag_name().name() == "hyperlink")
                        .any(|n| {
                            find_attr_ci(n, "anchor")
                                .map(|a| a.to_lowercase().contains(&needle))
                                .unwrap_or(false)
                                || find_attr_ci(n, "id").is_some()
                        })
                })
                .unwrap_or(false);
            (ok, if ok { "Word hyperlink verified.".into() } else { format!("Missing hyperlink pointing to '{}'.", needle) })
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
            let check = |d: &Document, attr: &str, key: &str| -> bool {
                let exp = spec.get(key).and_then(|v| v.as_i64()).unwrap_or(1440);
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
                .map(|d| check(&d, "top", "top") && check(&d, "bottom", "bottom") && check(&d, "left", "left") && check(&d, "right", "right"))
                .unwrap_or(false);
            (ok, if ok { "Document margins verified.".into() } else { "Margins must be Top/Bottom 1.0 in and Left/Right 1.2 in.".into() })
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
            let matched_cnt = needles
                .iter()
                .filter(|needle| {
                    doc.descendants().filter(|n| n.tag_name().name() == "p").any(|p| {
                        let mut ptxt = String::new();
                        let mut has_sc = false;
                        for t in p.descendants().filter(|x| x.tag_name().name() == "t") {
                            if let Some(s) = t.text() {
                                ptxt.push_str(s);
                            }
                        }
                        if !ptxt.to_lowercase().contains(needle.as_str()) {
                            return false;
                        }
                        for sc in p.descendants().filter(|x| x.tag_name().name() == "smallCaps") {
                            if find_attr_ci(sc, "val") != Some("0") {
                                has_sc = true;
                            }
                        }
                        has_sc
                    })
                })
                .count();
            let ok = !needles.is_empty() && matched_cnt == needles.len();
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
            (ok, if ok { "Transition duration verified across all slides.".into() } else { format!("Set transition duration to 1.50s for all slides ({}/{}).", cnt, slides.len()) })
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
                .filter(|x| x.to_lowercase().contains(&needle))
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
        | "word_formatting_on_text" => eval_word_extra_check(pkg, &doc_xml, ctype, spec),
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
        | "ppt_hidden_slide" => eval_ppt_extra_check(pkg, ctype, spec),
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
                let ok_o = doc.descendants().any(|n| {
                    n.tag_name().name() == "pgSz"
                        && find_attr_ci(n, "orient")
                            .map(|v| v.eq_ignore_ascii_case(orient))
                            .unwrap_or(orient.eq_ignore_ascii_case("portrait"))
                });
                if !ok_o {
                    return (false, format!("Set page orientation to {}.", orient));
                }
            }
            if let Some(cols) = spec.get("columns").and_then(|v| v.as_u64()) {
                let ok_c = doc.descendants().any(|n| {
                    n.tag_name().name() == "cols"
                        && find_attr_ci(n, "num").and_then(|v| v.parse::<u64>().ok()) == Some(cols)
                });
                if !ok_c {
                    return (false, format!("Format text into {} column(s).", cols));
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
            let bms: Vec<String> = doc
                .descendants()
                .filter(|n| n.tag_name().name() == "bookmarkStart")
                .filter_map(|n| find_attr_ci(n, "name").map(|s| s.to_string()))
                .filter(|s| !s.starts_with('_'))
                .collect();
            let min_c = spec.get("min_count").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let mut ok = bms.len() >= min_c;
            if let Some(nc) = spec.get("name_contains").and_then(|v| v.as_str()) {
                ok = ok && bms.iter().any(|b| b.to_lowercase().contains(&nc.to_lowercase()));
            }
            (ok, if ok { "Word bookmark verified.".into() } else { "Required Word bookmark not found.".into() })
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
            let Ok(doc) = Document::parse(doc_xml) else {
                return (false, "Cannot read Word document.".into());
            };
            let ok = doc
                .descendants()
                .filter(|n| n.tag_name().name() == "p")
                .any(|p| {
                    let ptext: String = p
                        .descendants()
                        .filter(|n| n.tag_name().name() == "t")
                        .filter_map(|n| n.text())
                        .collect();
                    if !needle.is_empty() && !ptext.to_lowercase().contains(&needle) {
                        return false;
                    }
                    let mut p_ok = true;
                    if let Some(sc) = spec.get("style_contains").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && p.descendants().any(|n| {
                                n.tag_name().name() == "pStyle"
                                    && find_attr_ci(n, "val")
                                        .map(|v| v.to_lowercase().contains(&sc.to_lowercase()))
                                        .unwrap_or(false)
                            });
                    }
                    let matching_runs: Vec<Node> = p
                        .descendants()
                        .filter(|n| n.tag_name().name() == "r")
                        .filter(|r| {
                            needle.is_empty()
                                || r.descendants()
                                    .filter(|n| n.tag_name().name() == "t")
                                    .filter_map(|n| n.text())
                                    .collect::<String>()
                                    .to_lowercase()
                                    .contains(&needle)
                                || ptext.to_lowercase().contains(&needle)
                        })
                        .collect();
                    if spec.get("bold").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "b"));
                    }
                    if spec.get("italic").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "i"));
                    }
                    if spec.get("underline").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "u"));
                    }
                    if spec.get("small_caps").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "smallCaps"));
                    }
                    if spec.get("all_caps").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "caps"));
                    }
                    if spec.get("color_set").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "color"));
                    }
                    if spec.get("highlight_set").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok && matching_runs.iter().any(|r| r.descendants().any(|n| n.tag_name().name() == "highlight"));
                    }
                    if let Some(fc) = spec.get("font_contains").and_then(|v| v.as_str()) {
                        p_ok = p_ok
                            && matching_runs.iter().any(|r| {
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
                            && matching_runs.iter().any(|r| {
                                r.descendants().any(|n| {
                                    n.tag_name().name() == "sz"
                                        && find_attr_ci(n, "val").and_then(|v| v.parse::<u64>().ok()) == Some(sz)
                                })
                            });
                    }
                    if spec.get("effect_present").and_then(|v| v.as_bool()) == Some(true) {
                        p_ok = p_ok
                            && matching_runs.iter().any(|r| {
                                r.descendants().any(|n| {
                                    let tn = n.tag_name().name();
                                    tn == "shadow" || tn == "reflection" || tn == "glow" || tn == "textOutline"
                                })
                            });
                    }
                    p_ok
                });
            (ok, if ok { "Word text formatting verified.".into() } else { format!("Required formatting missing on '{}'.", needle) })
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
    ordered
        .into_iter()
        .enumerate()
        .map(|(i, p)| {
            let xml = pkg.read_str(&p).unwrap_or_default();
            (i + 1, p, xml)
        })
        .collect()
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
            let check_one = |xml: &str| -> bool {
                let Some(pos) = xml.find("<p:transition") else {
                    return false;
                };
                let slice = &xml[pos..xml.len().min(pos + 600)];
                if let Some(tag) = spec.get("transition_tag").and_then(|v| v.as_str()) {
                    if !slice.to_lowercase().contains(&tag.to_lowercase()) {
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
            if let Some(pc) = spec.get("preset_class").and_then(|v| v.as_str()) {
                if !joined.contains(&format!("presetClass=\"{}\"", pc)) {
                    return (false, format!("Expected animation class '{}'.", pc));
                }
            }
            if let Some(pid) = spec.get("preset_id").and_then(|v| v.as_u64()) {
                if !joined.contains(&format!("presetID=\"{}\"", pid)) {
                    return (false, format!("Expected animation preset {}.", pid));
                }
            }
            if let Some(tr) = spec.get("trigger").and_then(|v| v.as_str()) {
                if !joined.to_lowercase().contains(&tr.to_lowercase()) {
                    return (false, format!("Set animation trigger '{}'.", tr));
                }
            }
            if let Some(dir) = spec.get("direction").and_then(|v| v.as_str()) {
                if !joined.contains(&format!("presetSubtype=\"{}\"", dir)) && !joined.to_lowercase().contains(&dir.to_lowercase()) {
                    return (false, format!("Set animation direction '{}'.", dir));
                }
            }
            if let Some(dur) = spec.get("duration").and_then(|v| v.as_str()) {
                if !joined.contains(&format!("dur=\"{}\"", dur)) {
                    return (false, format!("Set animation duration to {}.", dur));
                }
            }
            (true, "Slide animation verified.".into())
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
        assert_eq!(bank.len(), 190, "Expected 74 SheetDrill + 91 GMetrix + 25 TDTU projects, got {}", bank.len());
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
    fn all_25_tdtu_starters_grade_to_zero() {
        let td_json_text = include_str!("../../src/data/tdtuExams.json");
        let td_val: Value = serde_json::from_str(td_json_text).unwrap();
        let projects = td_val["projects"].as_array().unwrap();
        assert_eq!(projects.len(), 25);

        let bank = rule_bank();
        let mut failures = Vec::new();

        for pr in projects {
            let pid = pr["id"].as_str().unwrap();
            assert!(bank.contains_key(pid), "Missing TDTU rubric for {}", pid);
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
            "Some TDTU starters pre-passed:\n{}",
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
            &serde_json::json!({"type": "word_hyperlink", "anchor_contains": "oud"}),
            Path::new("test.docx"),
        );
        assert!(w_ok, "Expected word_hyperlink pass: {}", w_msg);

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
    fn expected_spec_works_across_all_banks() {
        let sd = get_task_expected_spec_from_rules("sd_e1_p1", "sd_e1_p1_T1")
            .expect("SheetDrill spec missing");
        assert!(!sd.checks.is_empty());
        assert_eq!(sd.checks[0].sheet.as_deref(), Some("Imported"));

        let wd = get_task_expected_spec_from_rules("word_gm_08", "word_gm_08_t3")
            .expect("GMetrix Word spec missing");
        assert!(!wd.checks.is_empty());
        assert_eq!(wd.checks[0].rows, Some(6));
        assert_eq!(wd.checks[0].cols, Some(3));

        let ppt = get_task_expected_spec_from_rules("ppt_gm_08", "ppt_gm_08_t3")
            .expect("GMetrix PPT spec missing");
        assert!(!ppt.checks.is_empty());
        assert_eq!(ppt.checks[0].legend_pos.as_deref(), Some("t"));

        let tdtu = get_task_expected_spec_from_rules("tdtu_word_02", "tdtu_word_02_t1")
            .expect("TDTU Word spec missing");
        assert!(!tdtu.checks.is_empty());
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
    }
}
