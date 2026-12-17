import type { MosSubject, VaultItem } from './tauri';

const SUBJECT_ORDER: Record<MosSubject, number> = {
  word: 0,
  excel: 1,
  powerpoint: 2,
};

const CATEGORY_ORDER: Record<string, number> = {
  theory_vi: 0,
  theory_en: 1,
  practice_standard: 2,
  practice_clc: 3,
  practice_advanced: 4,
};

const CLEAN_NAME_MAP: Record<string, string> = {
  // Word - Lý thuyết Tiếng Việt
  'tuan 2_chuong1_lam quen voi microsoft word 2016.pdf':
    'Tuần 2 - Chương 1: Làm quen với Microsoft Word 2016',
  'tuan 3_chuong2_dinhdangtrang.pdf': 'Tuần 3 - Chương 2: Định dạng trang',
  'tuan 4_chuong3_xemvadinhdangnoidung.pdf':
    'Tuần 4 - Chương 3: Xem và định dạng nội dung (Phần 1)',
  'tuan 5_chuong3_xemvadinhdangnoidung (tt).pdf':
    'Tuần 5 - Chương 3: Xem và định dạng nội dung (Phần 2)',
  'tuan 6_chuong-4_chenvadinhdangcacdoituongtrongtailieu.pdf':
    'Tuần 6 - Chương 4: Chèn và định dạng đối tượng (Phần 1)',
  'tuan 7_chuong-4_chenvadinhdangcacdoituongtrongtailieu (tt).pdf':
    'Tuần 7 - Chương 4: Chèn và định dạng đối tượng (Phần 2)',
  'tuan 8_chuong-4_chenvadinhdangcacdoituongtrongtailieu (tt).pdf':
    'Tuần 8 - Chương 4: Chèn và định dạng đối tượng (Phần 3)',
  'tuan 9_chuong-4_chenvadinhdangcacdoituongtrongtailieu (tt).pdf':
    'Tuần 9 - Chương 4: Chèn và định dạng đối tượng (Phần 4)',
  'tuan 10_chuong-5_apdungthamchieu.pdf': 'Tuần 10 - Chương 5: Áp dụng tham chiếu (Phần 1)',
  'tuan 11_chuong-5_apdungthamchieu (tt).pdf': 'Tuần 11 - Chương 5: Áp dụng tham chiếu (Phần 2)',
  'tuan 11_chuong-6_thietlapsualoi_va_inan.pdf': 'Tuần 11 - Chương 6: Thiết lập sửa lỗi và in ấn',

  // Word - Lý thuyết Tiếng Anh
  'w2_ch1_getting started with word 2016 - english.pdf':
    'Week 2 - Ch 1: Getting Started with Word 2016',
  'w3_ch2_formatting page - english.pdf': 'Week 3 - Ch 2: Formatting Pages',
  'w4_ch3_viewing and formatting content (1) - english.pdf':
    'Week 4 - Ch 3: Viewing and Formatting Content (Part 1)',
  'w5_ch3_viewing and formatting content (2) - english.pdf':
    'Week 5 - Ch 3: Viewing and Formatting Content (Part 2)',
  'w6_ch4_inserting and formatting objects (1) - english.pdf':
    'Week 6 - Ch 4: Inserting and Formatting Objects (Part 1)',
  'w7_ch4_inserting and formatting objects (2) - english.pdf':
    'Week 7 - Ch 4: Inserting and Formatting Objects (Part 2)',
  'w8_ch4_inserting and formatting objects (3) - english.pdf':
    'Week 8 - Ch 4: Inserting and Formatting Objects (Part 3)',
  'w9_ch4_inserting and formatting objects (4) - english.pdf':
    'Week 9 - Ch 4: Inserting and Formatting Objects (Part 4)',
  'w10_ch5_applying references (1) - english.pdf': 'Week 10 - Ch 5: Applying References (Part 1)',
  'w11_ch5_applying references (2) - english.pdf': 'Week 11 - Ch 5: Applying References (Part 2)',
  'w11_ch6_configuring correction and print settings - english.pdf':
    'Week 11 - Ch 6: Configuring Correction and Print Settings',

  // Word - Nâng cao
  'baitap mos1 tuan 1.rar': 'Bài tập nâng cao Word - Tuần 1',
  'baitapungdung_tuan12.rar': 'Bài tập ứng dụng Word - Tuần 12',

  // Excel - Lý thuyết Tiếng Việt
  'tuan 3- chuong1_quan ly moi truong lam viec excel 2016.pdf':
    'Tuần 3 - Chương 1: Quản lý môi trường làm việc Excel 2016',
  'tuan 5- chuong3_dinh dang o tinh và bang tinh.pdf':
    'Tuần 5 - Chương 3: Định dạng ô tính và bảng tính',
  'tuan 6- chuong4_cac thao tac voi o tinh.pdf': 'Tuần 6 - Chương 4: Các thao tác với ô tính',
  'tuan 7- chuong5_ap dung cong thuc va ham.pdf':
    'Tuần 7 - Chương 5: Áp dụng công thức và hàm (Phần 1)',
  'tuan 8- chuong5_ap dung cong thuc va ham (tt1).pdf':
    'Tuần 8 - Chương 5: Áp dụng công thức và hàm (Phần 2)',
  'tuan 9- chuong5_ap dung cong thuc va ham (tt2).pdf':
    'Tuần 9 - Chương 5: Áp dụng công thức và hàm (Phần 3)',
  'tuan 10- chuong6_trinh bay du lieu truc quan.pdf':
    'Tuần 10 - Chương 6: Trình bày dữ liệu trực quan',
  'tuan 11- chuong7_phan tich va to chuc du lieu.pdf':
    'Tuần 11 - Chương 7: Phân tích và tổ chức dữ liệu',
  'tuan 12- chuong8_dinh dang trang in.pdf': 'Tuần 12 - Chương 8: Định dạng trang in',

  // Excel - Lý thuyết Tiếng Anh
  'lesson.03.managingtheexcelenviroment.pdf':
    'Lesson 3 - Ch 1: Managing the Excel Environment',
  'lesson.05.chapter3_formattingcellstables.pdf':
    'Lesson 5 - Ch 3: Formatting Cells and Tables',
  'lesson.06.chapter4_manipulatingcelldata.pdf': 'Lesson 6 - Ch 4: Manipulating Cell Data',
  'lesson.07.chapter 5_applyingformulasfunctions.pdf':
    'Lesson 7 - Ch 5: Applying Formulas and Functions (Part 1)',
  'lesson.08.chapter 5_applyingformulasfunctions.pdf':
    'Lesson 8 - Ch 5: Applying Formulas and Functions (Part 2)',
  'lesson.09.chapter 5_applyingformulasfunctions.pdf':
    'Lesson 9 - Ch 5: Applying Formulas and Functions (Part 3)',
  'lesson.10.chapter 6_presentingdatavisually.pdf':
    'Lesson 10 - Ch 6: Presenting Data Visually',
  'lesson.11.chapter 7_analyzingorganizing data.pdf':
    'Lesson 11 - Ch 7: Analyzing and Organizing Data',
  'lesson.12.chapter 8_pagelayout.pdf': 'Lesson 12 - Ch 8: Page Layout',

  // Excel - Thực hành đặc biệt
  'bt_lamquenexcel.xlsx': 'Bài tập làm quen Excel',

  // PowerPoint
  'ly thuyet pow.pdf': 'Lý thuyết PowerPoint 2016',
  'bt_powerpoint1.rar': 'Bài tập PowerPoint - Phần 1',
  'bt_powerpoint2.rar': 'Bài tập PowerPoint - Phần 2',
};

const CLEAN_NAME_MAP_EN: Record<string, string> = {
  // Word - Vietnamese Theory Slides (labeled (VI))
  'tuan 2_chuong1_lam quen voi microsoft word 2016.pdf':
    'Week 2 - Ch 1: Getting Started with Microsoft Word 2016 (VI)',
  'tuan 3_chuong2_dinhdangtrang.pdf': 'Week 3 - Ch 2: Page Formatting (VI)',
  'tuan 4_chuong3_xemvadinhdangnoidung.pdf':
    'Week 4 - Ch 3: Viewing and Formatting Content - Part 1 (VI)',
  'tuan 5_chuong3_xemvadinhdangnoidung (tt).pdf':
    'Week 5 - Ch 3: Viewing and Formatting Content - Part 2 (VI)',
  'tuan 6_chuong-4_chenvadinhdangcacdoituongtrongtailieu.pdf':
    'Week 6 - Ch 4: Inserting and Formatting Objects - Part 1 (VI)',
  'tuan 7_chuong-4_chenvadinhdangcacdoituongtrongtailieu (tt).pdf':
    'Week 7 - Ch 4: Inserting and Formatting Objects - Part 2 (VI)',
  'tuan 8_chuong-4_chenvadinhdangcacdoituongtrongtailieu (tt).pdf':
    'Week 8 - Ch 4: Inserting and Formatting Objects - Part 3 (VI)',
  'tuan 9_chuong-4_chenvadinhdangcacdoituongtrongtailieu (tt).pdf':
    'Week 9 - Ch 4: Inserting and Formatting Objects - Part 4 (VI)',
  'tuan 10_chuong-5_apdungthamchieu.pdf': 'Week 10 - Ch 5: Applying References - Part 1 (VI)',
  'tuan 11_chuong-5_apdungthamchieu (tt).pdf': 'Week 11 - Ch 5: Applying References - Part 2 (VI)',
  'tuan 11_chuong-6_thietlapsualoi_va_inan.pdf': 'Week 11 - Ch 6: Proofing and Print Settings (VI)',

  // Word - Advanced Practice
  'baitap mos1 tuan 1.rar': 'Word Advanced Practice - Week 1',
  'baitapungdung_tuan12.rar': 'Word Application Practice - Week 12',

  // Excel - Vietnamese Theory Slides (labeled (VI))
  'tuan 3- chuong1_quan ly moi truong lam viec excel 2016.pdf':
    'Week 3 - Ch 1: Managing the Excel 2016 Environment (VI)',
  'tuan 5- chuong3_dinh dang o tinh và bang tinh.pdf':
    'Week 5 - Ch 3: Formatting Cells and Worksheets (VI)',
  'tuan 6- chuong4_cac thao tac voi o tinh.pdf': 'Week 6 - Ch 4: Manipulating Cells (VI)',
  'tuan 7- chuong5_ap dung cong thuc va ham.pdf':
    'Week 7 - Ch 5: Applying Formulas and Functions - Part 1 (VI)',
  'tuan 8- chuong5_ap dung cong thuc va ham (tt1).pdf':
    'Week 8 - Ch 5: Applying Formulas and Functions - Part 2 (VI)',
  'tuan 9- chuong5_ap dung cong thuc va ham (tt2).pdf':
    'Week 9 - Ch 5: Applying Formulas and Functions - Part 3 (VI)',
  'tuan 10- chuong6_trinh bay du lieu truc quan.pdf':
    'Week 10 - Ch 6: Presenting Data Visually (VI)',
  'tuan 11- chuong7_phan tich va to chuc du lieu.pdf':
    'Week 11 - Ch 7: Analyzing and Organizing Data (VI)',
  'tuan 12- chuong8_dinh dang trang in.pdf': 'Week 12 - Ch 8: Print Page Setup (VI)',

  // Excel - Special Practice
  'bt_lamquenexcel.xlsx': 'Excel Getting Started Practice',

  // PowerPoint
  'ly thuyet pow.pdf': 'PowerPoint 2016 Theory Slides (VI)',
  'bt_powerpoint1.rar': 'PowerPoint Practice - Part 1',
  'bt_powerpoint2.rar': 'PowerPoint Practice - Part 2',
};

export function formatVaultDisplayName(item: VaultItem, lang: 'vi' | 'en' = 'vi'): string {
  const key = item.name.trim().toLowerCase();
  if (lang === 'en' && CLEAN_NAME_MAP_EN[key]) return CLEAN_NAME_MAP_EN[key];
  if (CLEAN_NAME_MAP[key]) return CLEAN_NAME_MAP[key];

  // Dynamic patterns for Word/Excel weekly practice packs
  const clcWord = key.match(/^clc_bt_word_tuan(\d+)\.rar$/);
  if (clcWord) {
    return lang === 'en'
      ? `Word Practice (CLC) - Week ${clcWord[1]}`
      : `Bài tập Word (Chất lượng cao) - Tuần ${clcWord[1]}`;
  }

  const stdWord = key.match(/^bt_word_tuan(\d+)\.rar$/);
  if (stdWord) {
    return lang === 'en' ? `Word Practice - Week ${stdWord[1]}` : `Bài tập Word - Tuần ${stdWord[1]}`;
  }

  const clcExcel = key.match(/^clc_baitap_excel_tuan(\d+)\.rar$/);
  if (clcExcel) {
    return lang === 'en'
      ? `Excel Practice (CLC) - Week ${clcExcel[1]}`
      : `Bài tập Excel (Chất lượng cao) - Tuần ${clcExcel[1]}`;
  }

  const revExcel = key.match(/^baitap_on_tuan(\d+)\.rar$/);
  if (revExcel) {
    return lang === 'en'
      ? `Excel Review Practice - Week ${revExcel[1]}`
      : `Bài tập ôn tập Excel - Tuần ${revExcel[1]}`;
  }

  const stdExcel = key.match(/^baitap_excel_tuan(\d+)\.rar$/);
  if (stdExcel) {
    return lang === 'en'
      ? `Excel Practice - Week ${stdExcel[1]}`
      : `Bài tập Excel - Tuần ${stdExcel[1]}`;
  }

  // Clean fallback: strip extension & replace underscores with spaces
  return item.name
    .replace(/\.[^.]+$/, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPrimaryNumber(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('lamquen')) return 0;
  if (lower.includes('ly thuyet pow')) return 0;

  const week = lower.match(/(?:tuan|week)\s*(\d+)/);
  if (week) return Number(week[1]);

  const wShort = lower.match(/^w(\d+)[_\s-]/);
  if (wShort) return Number(wShort[1]);

  const lesson = lower.match(/lesson\.?(\d+)/);
  if (lesson) return Number(lesson[1]);

  const trailingNum = lower.match(/(\d+)(?:\.[^.]+)?$/);
  if (trailingNum) return Number(trailingNum[1]);

  return 999;
}

function extractChapterNumber(name: string): number {
  const lower = name.toLowerCase();
  const ch = lower.match(/(?:chuong|chapter|ch)[\s-]*(\d+)/);
  return ch ? Number(ch[1]) : 0;
}

export function compareVaultItems(a: VaultItem, b: VaultItem): number {
  const subDiff = (SUBJECT_ORDER[a.subject] ?? 9) - (SUBJECT_ORDER[b.subject] ?? 9);
  if (subDiff !== 0) return subDiff;

  const catDiff = (CATEGORY_ORDER[a.category] ?? 9) - (CATEGORY_ORDER[b.category] ?? 9);
  if (catDiff !== 0) return catDiff;

  const numDiff = extractPrimaryNumber(a.name) - extractPrimaryNumber(b.name);
  if (numDiff !== 0) return numDiff;

  const chDiff = extractChapterNumber(a.name) - extractChapterNumber(b.name);
  if (chDiff !== 0) return chDiff;

  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
}
