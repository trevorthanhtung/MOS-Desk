use chrono::Utc;
use roxmltree::Document;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskGradeResult {
    pub task_id: String,
    pub domain_id: String,
    pub passed: bool,
    pub points: u32,
    pub max_points: u32,
    pub detail_vi: String,
    pub detail_en: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainScoreBreakdown {
    pub domain_id: String,
    pub name_vi: String,
    pub name_en: String,
    pub passed_tasks: usize,
    pub total_tasks: usize,
    pub percent: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGradeReport {
    pub project_id: String,
    pub file_path: String,
    pub score: u32,
    pub passing_score: u32,
    pub passed: bool,
    pub passed_tasks: usize,
    pub total_tasks: usize,
    pub graded_at: String,
    pub tasks: Vec<TaskGradeResult>,
    pub domains: Vec<DomainScoreBreakdown>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExamGradeItemInput {
    pub project_id: String,
    pub file_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FullExamGradeReport {
    pub subject: String,
    pub score: u32,
    pub passing_score: u32,
    pub passed: bool,
    pub passed_tasks: usize,
    pub total_tasks: usize,
    pub graded_at: String,
    pub projects: Vec<ProjectGradeReport>,
    pub domains: Vec<DomainScoreBreakdown>,
}

fn domain_meta(domain_id: &str) -> (&'static str, &'static str) {
    match domain_id {
        "W_D1" => ("Quản lý Tài liệu & Thiết lập trang", "Manage Documents & Page Setup"),
        "W_D2" => ("Định dạng Văn bản, Đoạn & Mục", "Insert & Format Text, Paragraphs, Sections"),
        "W_D3" => ("Quản lý Bảng biểu & Danh sách", "Manage Tables & Lists"),
        "W_D4" => ("Tạo & Quản lý Tham chiếu", "Create & Manage References"),
        "W_D5" => ("Đối tượng Đồ họa & Cộng tác", "Graphic Elements & Collaboration"),
        "E_D1" => ("Quản lý Trang tính & Sổ tính", "Manage Worksheets & Workbooks"),
        "E_D2" => ("Quản lý Ô & Vùng dữ liệu", "Manage Data Cells & Ranges"),
        "E_D3" => ("Quản lý Bảng Excel Table", "Manage Tables & Table Data"),
        "E_D4" => ("Công thức & Hàm tính toán", "Perform Operations with Formulas & Functions"),
        "E_D5" => ("Biểu đồ & Trực quan hóa", "Manage Charts & Visuals"),
        "P_D1" => ("Quản lý Bài thuyết trình", "Manage Presentations"),
        "P_D2" => ("Quản lý Trang chiếu & Ghi chú", "Manage Slides & Notes"),
        "P_D3" => ("Văn bản, Hình khối & Liên kết", "Format Text, Shapes & Links"),
        "P_D4" => ("Bảng biểu, Biểu đồ & SmartArt", "Insert Tables, Charts & SmartArt"),
        "P_D5" => ("Chuyển trang (Morph) & Hoạt ảnh", "Apply Transitions & Animations"),
        _ => ("Kỹ năng chung", "General Skills"),
    }
}

/// Computes Certiport-style 0-1000 score proportional to total tasks passed.
/// Each task contributes equally (~28.6 pts on a 35-task exam, never 100-200 pts
/// from sparse-domain inflation).
fn compute_certiport_score(tasks: &[TaskGradeResult]) -> u32 {
    if tasks.is_empty() {
        return 0;
    }
    let total_tasks = tasks.len();
    let passed_tasks = tasks.iter().filter(|t| t.passed).count();
    ((passed_tasks as f64 / total_tasks as f64) * 1000.0)
        .round()
        .clamp(0.0, 1000.0) as u32
}

fn compute_domain_breakdown(tasks: &[TaskGradeResult]) -> Vec<DomainScoreBreakdown> {
    let mut order: Vec<String> = Vec::new();
    let mut counts: HashMap<String, (usize, usize)> = HashMap::new();
    for t in tasks {
        if !counts.contains_key(&t.domain_id) {
            order.push(t.domain_id.clone());
        }
        let entry = counts.entry(t.domain_id.clone()).or_insert((0, 0));
        entry.1 += 1;
        if t.passed {
            entry.0 += 1;
        }
    }
    order.sort();
    order
        .into_iter()
        .map(|did| {
            let (passed_tasks, total_tasks) = counts[&did];
            let percent = if total_tasks == 0 {
                0
            } else {
                ((passed_tasks as f64 / total_tasks as f64) * 100.0).round() as u32
            };
            let (name_vi, name_en) = domain_meta(&did);
            DomainScoreBreakdown {
                domain_id: did,
                name_vi: name_vi.to_string(),
                name_en: name_en.to_string(),
                passed_tasks,
                total_tasks,
                percent,
            }
        })
        .collect()
}

pub(crate) struct OpenXmlPackage {
    pub(crate) entries: HashMap<String, Vec<u8>>,
}

impl OpenXmlPackage {
    pub(crate) fn open(path: &Path) -> Result<Self, String> {
        let bytes = fs::read(path).map_err(|e| {
            format!(
                "Không thể đọc file bài làm ({}). Hãy đảm bảo đã mở và lưu file bài tập trước khi chấm.",
                e
            )
        })?;
        let cursor = Cursor::new(bytes);
        let mut archive = ZipArchive::new(cursor).map_err(|e| {
            format!(
                "File không đúng chuẩn OpenXML (.docx/.xlsx/.pptx): {}",
                e
            )
        })?;

        let mut entries = HashMap::new();
        for i in 0..archive.len() {
            if let Ok(mut file) = archive.by_index(i) {
                let name = file.name().replace('\\', "/");
                let mut buf = Vec::new();
                if file.read_to_end(&mut buf).is_ok() {
                    entries.insert(name, buf);
                }
            }
        }
        Ok(Self { entries })
    }

    pub(crate) fn read_str(&self, name: &str) -> Option<String> {
        self.entries
            .get(name)
            .and_then(|b| String::from_utf8(b.clone()).ok())
    }

    pub(crate) fn keys_matching(&self, prefix: &str, suffix: &str) -> Vec<String> {
        let mut out: Vec<String> = self
            .entries
            .keys()
            .filter(|k| k.starts_with(prefix) && k.ends_with(suffix))
            .cloned()
            .collect();
        out.sort();
        out
    }
}

pub(crate) fn find_attr_ci<'a>(node: roxmltree::Node<'a, 'a>, local_name: &str) -> Option<&'a str> {
    node.attributes()
        .find(|a| a.name().eq_ignore_ascii_case(local_name))
        .map(|a| a.value())
}

pub(crate) fn collect_all_text(xml: &str, text_tag: &str) -> String {
    let Ok(doc) = Document::parse(xml) else {
        return String::new();
    };
    let mut buf = String::new();
    for t in doc.descendants().filter(|n| n.tag_name().name() == text_tag) {
        if let Some(txt) = t.text() {
            buf.push_str(txt);
            buf.push(' ');
        }
    }
    buf
}

pub(crate) fn check_core_prop(pkg: &OpenXmlPackage, tag_local: &str, expected_substr: &str) -> bool {
    let Some(xml) = pkg.read_str("docProps/core.xml") else {
        return false;
    };
    let Ok(doc) = Document::parse(&xml) else {
        return false;
    };
    let needle = expected_substr.to_lowercase();
    doc.descendants()
        .filter(|n| n.tag_name().name().eq_ignore_ascii_case(tag_local))
        .any(|n| {
            n.text()
                .map(|t| t.to_lowercase().contains(&needle))
                .unwrap_or(false)
        })
}

pub(crate) fn make_task(
    task_id: &str,
    domain_id: &str,
    passed: bool,
    detail_vi: impl Into<String>,
    detail_en: impl Into<String>,
) -> TaskGradeResult {
    TaskGradeResult {
        task_id: task_id.to_string(),
        domain_id: domain_id.to_string(),
        passed,
        points: if passed { 1 } else { 0 },
        max_points: 1,
        detail_vi: detail_vi.into(),
        detail_en: detail_en.into(),
    }
}

pub(crate) fn finalize_project(project_id: &str, file_path: &Path, tasks: Vec<TaskGradeResult>) -> ProjectGradeReport {
    let total_tasks = tasks.len();
    let passed_tasks = tasks.iter().filter(|t| t.passed).count();
    let score = if total_tasks == 0 {
        0
    } else {
        ((passed_tasks as f64 / total_tasks as f64) * 1000.0).round() as u32
    };
    let domains = compute_domain_breakdown(&tasks);
    ProjectGradeReport {
        project_id: project_id.to_string(),
        file_path: file_path.to_string_lossy().to_string(),
        score,
        passing_score: 700,
        passed: score >= 700,
        passed_tasks,
        total_tasks,
        graded_at: Utc::now().to_rfc3339(),
        tasks,
        domains,
    }
}

pub fn grade_project(project_id: &str, file_path: &Path) -> Result<ProjectGradeReport, String> {
    let pkg = OpenXmlPackage::open(file_path)?;
    crate::rule_grader::grade_project_by_rules(project_id, &pkg, file_path)
}

pub fn grade_single_task(
    project_id: &str,
    task_id: &str,
    file_path: &Path,
) -> Result<TaskGradeResult, String> {
    let report = grade_project(project_id, file_path)?;
    report
        .tasks
        .into_iter()
        .find(|t| t.task_id == task_id)
        .ok_or_else(|| format!("Không tìm thấy câu {} trong Project {}.", task_id, project_id))
}

pub fn grade_full_exam(subject: &str, items: &[ExamGradeItemInput]) -> Result<FullExamGradeReport, String> {
    let mut projects = Vec::new();
    let mut all_tasks = Vec::new();

    for item in items {
        let p = Path::new(&item.file_path);
        let report = if p.exists() {
            grade_project(&item.project_id, p)?
        } else {
            unopened_zero_report(&item.project_id, p)
        };
        all_tasks.extend(report.tasks.clone());
        projects.push(report);
    }

    let total_tasks = all_tasks.len();
    let passed_tasks = all_tasks.iter().filter(|t| t.passed).count();
    let score = compute_certiport_score(&all_tasks);
    let domains = compute_domain_breakdown(&all_tasks);

    Ok(FullExamGradeReport {
        subject: subject.to_string(),
        score,
        passing_score: 700,
        passed: score >= 700,
        passed_tasks,
        total_tasks,
        graded_at: Utc::now().to_rfc3339(),
        projects,
        domains,
    })
}

fn unopened_zero_report(project_id: &str, file_path: &Path) -> ProjectGradeReport {
    let tasks = crate::rule_grader::unopened_tasks_by_rules(project_id);
    let forced_false: Vec<TaskGradeResult> = tasks
        .into_iter()
        .map(|mut t| {
            t.passed = false;
            t.points = 0;
            t.detail_vi = "Chưa mở file thực hành của Project này.".to_string();
            t.detail_en = "This project file has not been opened yet.".to_string();
            t
        })
        .collect();
    finalize_project(project_id, file_path, forced_false)
}

pub(crate) fn resolve_excel_sheets(pkg: &OpenXmlPackage) -> (Vec<String>, HashMap<String, String>) {
    let mut names = Vec::new();
    let mut map = HashMap::new();
    let Some(wb_xml) = pkg.read_str("xl/workbook.xml") else {
        return (names, map);
    };
    let rels_xml = pkg.read_str("xl/_rels/workbook.xml.rels").unwrap_or_default();
    let mut rel_targets: HashMap<String, String> = HashMap::new();
    if let Ok(rdoc) = Document::parse(&rels_xml) {
        for r in rdoc.descendants().filter(|n| n.tag_name().name() == "Relationship") {
            if let (Some(id), Some(target)) = (find_attr_ci(r, "Id"), find_attr_ci(r, "Target")) {
                let normalized = if target.starts_with('/') {
                    target.trim_start_matches('/').to_string()
                } else if target.starts_with("xl/") {
                    target.to_string()
                } else {
                    format!("xl/{}", target)
                };
                rel_targets.insert(id.to_string(), normalized);
            }
        }
    }
    if let Ok(wdoc) = Document::parse(&wb_xml) {
        for s in wdoc.descendants().filter(|n| n.tag_name().name() == "sheet") {
            if let Some(name) = find_attr_ci(s, "name") {
                names.push(name.to_string());
                if let Some(rid) = find_attr_ci(s, "id") {
                    if let Some(target) = rel_targets.get(rid) {
                        map.insert(name.to_lowercase(), target.clone());
                    }
                }
            }
        }
    }
    (names, map)
}

#[derive(Debug, Clone, Default)]
pub(crate) struct ExcelCellInfo {
    pub(crate) formula: Option<String>,
    pub(crate) value: Option<String>,
    pub(crate) is_error: bool,
}

fn is_excel_error_value(v: &str) -> bool {
    let t = v.trim();
    t.starts_with('#')
        && (t.ends_with('!') || t.ends_with('?') || t.eq_ignore_ascii_case("#N/A"))
}

pub(crate) fn read_excel_shared_strings(pkg: &OpenXmlPackage) -> Vec<String> {
    let Some(xml) = pkg.read_str("xl/sharedStrings.xml") else {
        return Vec::new();
    };
    let Ok(doc) = Document::parse(&xml) else {
        return Vec::new();
    };
    doc.descendants()
        .filter(|n| n.tag_name().name() == "si")
        .map(|si| {
            let mut buf = String::new();
            for t in si.descendants().filter(|n| n.tag_name().name() == "t") {
                if let Some(s) = t.text() {
                    buf.push_str(s);
                }
            }
            buf
        })
        .collect()
}

pub(crate) fn extract_sheet_cells(sheet_xml: &str, shared_strings: &[String]) -> HashMap<String, ExcelCellInfo> {
    let mut cells: HashMap<String, ExcelCellInfo> = HashMap::new();
    let mut shared_master: HashMap<String, String> = HashMap::new();
    let Ok(doc) = Document::parse(sheet_xml) else {
        return cells;
    };

    for c in doc.descendants().filter(|n| n.tag_name().name() == "c") {
        let cell_ref = find_attr_ci(c, "r").unwrap_or("").to_uppercase();
        if cell_ref.is_empty() {
            continue;
        }
        let cell_type = find_attr_ci(c, "t").unwrap_or("");
        let mut info = ExcelCellInfo::default();

        if let Some(f) = c.children().find(|n| n.tag_name().name() == "f") {
            let txt = f.text().unwrap_or("").trim().to_string();
            if let Some(si) = find_attr_ci(f, "si") {
                if !txt.is_empty() {
                    shared_master.insert(si.to_string(), txt.clone());
                }
            }
            if !txt.is_empty() {
                info.formula = Some(txt);
            }
        }

        if cell_type.eq_ignore_ascii_case("inlineStr") {
            let mut buf = String::new();
            for t in c.descendants().filter(|n| n.tag_name().name() == "t") {
                if let Some(s) = t.text() {
                    buf.push_str(s);
                }
            }
            if !buf.is_empty() {
                info.value = Some(buf);
            }
        } else if let Some(v_node) = c.children().find(|n| n.tag_name().name() == "v") {
            let raw = v_node.text().unwrap_or("").trim().to_string();
            if !raw.is_empty() {
                if cell_type.eq_ignore_ascii_case("e") || is_excel_error_value(&raw) {
                    info.is_error = true;
                    info.value = Some(raw);
                } else if cell_type.eq_ignore_ascii_case("s") {
                    if let Ok(idx) = raw.parse::<usize>() {
                        if let Some(s) = shared_strings.get(idx) {
                            info.value = Some(s.clone());
                        }
                    }
                } else {
                    info.value = Some(raw);
                }
            }
        }

        cells.insert(cell_ref, info);
    }

    for c in doc.descendants().filter(|n| n.tag_name().name() == "c") {
        let cell_ref = find_attr_ci(c, "r").unwrap_or("").to_uppercase();
        if cell_ref.is_empty() {
            continue;
        }
        if let Some(entry) = cells.get_mut(&cell_ref) {
            if entry.formula.is_none() {
                if let Some(f) = c.children().find(|n| n.tag_name().name() == "f") {
                    if let Some(si) = find_attr_ci(f, "si") {
                        if let Some(master) = shared_master.get(si) {
                            entry.formula = Some(master.clone());
                        }
                    }
                }
            }
        }
    }

    cells
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn full_exam_aggregation_and_domains_work() {
        let starter = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("sheetdrill")
            .join("exam1")
            .join("P1_Adventure_Tours.xlsx");
        let items = vec![
            ExamGradeItemInput {
                project_id: "sd_e1_p1".to_string(),
                file_path: starter.to_string_lossy().to_string(),
            },
            ExamGradeItemInput {
                project_id: "sd_e1_p2".to_string(),
                file_path: "nonexistent_unopened.xlsx".to_string(),
            },
        ];
        let full = grade_full_exam("excel", &items).expect("full exam report");
        assert_eq!(full.total_tasks, 10);
        assert_eq!(full.score, 0);
        assert!(!full.passed);
        assert!(!full.domains.is_empty());
    }

    #[test]
    fn certiport_domain_weighted_score_scales_realistically() {
        // Imbalanced real-world pack distribution (like gm_word_e1: 2 W_D4, 3 W_D1, 8 W_D3, 9 W_D5, 13 W_D2)
        let domains = [
            "W_D4", "W_D4",
            "W_D1", "W_D1", "W_D1",
            "W_D3", "W_D3", "W_D3", "W_D3", "W_D3", "W_D3", "W_D3", "W_D3",
            "W_D5", "W_D5", "W_D5", "W_D5", "W_D5", "W_D5", "W_D5", "W_D5", "W_D5",
            "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2", "W_D2",
        ];
        let build = |pass_count: usize| -> Vec<TaskGradeResult> {
            (0..35)
                .map(|i| make_task(&format!("t{}", i), domains[i], i < pass_count, "", ""))
                .collect()
        };
        assert_eq!(compute_certiport_score(&build(0)), 0);
        assert_eq!(compute_certiport_score(&build(1)), 29);
        assert_eq!(compute_certiport_score(&build(24)), 686);
        assert_eq!(compute_certiport_score(&build(25)), 714);
        assert_eq!(compute_certiport_score(&build(33)), 943);
        assert_eq!(compute_certiport_score(&build(35)), 1000);
    }
}
