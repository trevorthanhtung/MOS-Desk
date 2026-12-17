import type { MosSubject, MosVersion } from '../lib/tauri';

export type VersionedTextItem =
  | string
  | {
      versions?: MosVersion[];
      text?: string;
      byVersion?: Partial<Record<MosVersion, string>>;
    };

export interface CurriculumModule {
  id: string;
  subject: MosSubject;
  weekLabel: string;
  weekLabelEn: string;
  chapterCode: string;
  titleVi: string;
  titleEn: string;
  titleViByVersion?: Partial<Record<MosVersion, string>>;
  titleEnByVersion?: Partial<Record<MosVersion, string>>;
  versions: MosVersion[];
  skillsVi: VersionedTextItem[];
  skillsEn: VersionedTextItem[];
  ribbonPaths: VersionedTextItem[];
  examTipVi: string;
  examTipEn: string;
  examTipViByVersion?: Partial<Record<MosVersion, string>>;
  examTipEnByVersion?: Partial<Record<MosVersion, string>>;
  versionUpgradeVi: Record<MosVersion, string>;
  versionUpgradeEn: Record<MosVersion, string>;
  sourcePdfHint?: string;
  /** Additional PDF filenames (e.g. English slides or Part 2 slides) in the local vault */
  extraPdfHints?: string[];
  /** Linked exam practice project IDs in src/data/exams.ts */
  relatedProjectIds: string[];
}

function resolveVersionedItems(items: VersionedTextItem[], version: MosVersion): string[] {
  const out: string[] = [];
  for (const item of items) {
    if (typeof item === 'string') {
      out.push(item);
      continue;
    }
    if (item.versions && !item.versions.includes(version)) continue;
    const text = item.byVersion?.[version] ?? item.text;
    if (text) out.push(text);
  }
  return out;
}

export function resolveModuleContent(
  mod: CurriculumModule,
  version: MosVersion,
  lang: 'vi' | 'en'
) {
  return {
    title:
      lang === 'vi'
        ? (mod.titleViByVersion?.[version] ?? mod.titleVi)
        : (mod.titleEnByVersion?.[version] ?? mod.titleEn),
    skills: resolveVersionedItems(lang === 'vi' ? mod.skillsVi : mod.skillsEn, version),
    ribbonPaths: resolveVersionedItems(mod.ribbonPaths, version),
    examTip:
      lang === 'vi'
        ? (mod.examTipViByVersion?.[version] ?? mod.examTipVi)
        : (mod.examTipEnByVersion?.[version] ?? mod.examTipEn),
    versionNote: lang === 'vi' ? mod.versionUpgradeVi[version] : mod.versionUpgradeEn[version],
  };
}

export interface VersionDiffRow {
  id: string;
  subject: MosSubject;
  topicVi: string;
  topicEn: string;
  v2016Vi: string;
  v2016En: string;
  v2019Vi: string;
  v2019En: string;
  v365Vi: string;
  v365En: string;
}

export const CURRICULUM_MODULES: CurriculumModule[] = [
  // =========================================================================
  // WORD: 5 FULL DOMAINS (2016 / 2019 / 365)
  // =========================================================================
  {
    id: 'word_ch1',
    subject: 'word',
    weekLabel: 'Tuần 2 - Ch 1',
    weekLabelEn: 'Week 2 - Ch 1',
    chapterCode: 'W-01',
    titleVi: 'Quản lý tài liệu, điều hướng (Go To) & Inspect Document',
    titleEn: 'Document Management, Navigation (Go To) & Document Inspector',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Tạo tài liệu mới từ Template và chèn nội dung từ file ngoài (.docx/.txt) qua Insert -> Object -> Text from File',
      'Điều hướng nhanh trong tài liệu dài: Navigation Pane (Headings/Pages/Results), Go To (Ctrl+G tới Page/Section/Heading/Bookmark/Table) và bật/tắt ký tự ẩn Show/Hide (¶)',
      'Chèn ký tự đặc biệt (Symbol: ©, ®, ™, — em dash) và khoảng trắng không ngắt (Ctrl+Shift+Space / Nonbreaking space)',
      'Chỉnh sửa Properties (Title, Subject, Tags/Keywords, Status, Comments) trong File -> Info -> Show All Properties',
      'Lưu định dạng PDF / Plain Text / Word Template (.dotx), bật/tắt Maintain compatibility và chỉnh thời gian AutoRecover trong File -> Options -> Save',
      {
        byVersion: {
          '2016': 'Chạy Document Inspector (File -> Info -> Check for Issues -> Inspect Document) để xóa thông tin ẩn, Compatibility Checker và Check Accessibility',
          '2019': 'Chạy Document Inspector, Compatibility Checker và Check Accessibility (trên tab Review, hỗ trợ sửa lỗi Alt Text / Header Row)',
          '365': 'Chạy Document Inspector, Check Accessibility (Review -> Accessibility pane: sửa Alt Text, độ tương phản, bảng) và Export PDF hiện đại',
        },
      },
    ],
    skillsEn: [
      'Create documents from templates and import external files (.docx/.txt) via Insert -> Object -> Text from File',
      'Navigate long documents via Navigation Pane, Go To (Ctrl+G to Heading/Bookmark/Table), and Show/Hide formatting symbols (¶)',
      'Insert special symbols (©, ®, ™, em dash) and nonbreaking spaces (Ctrl+Shift+Space)',
      'Update built-in Properties (Title, Subject, Tags/Keywords, Status) in File -> Info -> Show All Properties',
      'Save as PDF / Plain Text / Template (.dotx), manage Compatibility Mode, and configure AutoRecover intervals in File -> Options',
      {
        byVersion: {
          '2016': 'Run Document Inspector (Check for Issues), Compatibility Checker, and Check Accessibility',
          '2019': 'Run Document Inspector, Compatibility Checker, and Review -> Check Accessibility with guided issue remediation',
          '365': 'Run Document Inspector, Accessibility remediation (Alt Text, contrast, tables in Review -> Accessibility), and modern PDF export',
        },
      },
    ],
    ribbonPaths: [
      'Insert -> Text -> Object (Text from File)',
      'File -> Info -> Inspect Document',
      'File -> Info -> Properties',
      {
        byVersion: {
          '2016': 'File -> Info -> Check Accessibility',
          '2019': 'Review -> Accessibility -> Check Accessibility',
          '365': 'Review -> Accessibility -> Check Accessibility',
        },
      },
      'Home -> Paragraph -> Show/Hide',
    ],
    examTipVi: 'Khi dùng Document Inspector để xóa Headers/Footers hoặc Hidden Text, chỉ bấm Remove All đúng mục đề yêu cầu, tránh xóa nhầm Document Properties. Trên 2019/365, Check Accessibility nằm ngay tab Review.',
    examTipViByVersion: {
      '2016': 'Khi dùng Document Inspector để xóa Headers/Footers hoặc Hidden Text, chỉ bấm Remove All đúng mục đề yêu cầu, tránh xóa nhầm Document Properties.',
    },
    examTipEn: 'In Document Inspector, ONLY click Remove All for the exact categories requested by the prompt — never remove Document Properties unless explicitly instructed.',
    versionUpgradeVi: {
      '2016': 'Tập trung Inspect Document, Compatibility Checker, Text from File, Save as PDF và Properties.',
      '2019': 'Đưa Check Accessibility lên thẳng tab Review; bổ sung sửa lỗi trợ năng trực tiếp trong khung Accessibility.',
      '365': 'Chú trọng Accessibility remediation (Alt Text, độ tương phản, bảng), AutoSave OneDrive và Export PDF hiện đại.',
    },
    versionUpgradeEn: {
      '2016': 'Focuses on Document Inspector, Compatibility Checker, Text from File, and Export PDF.',
      '2019': 'Elevates Check Accessibility directly onto the Review tab with guided issue remediation.',
      '365': 'Emphasizes Accessibility remediation, AutoSave, and modern PDF export.',
    },
    sourcePdfHint: 'Tuan 2_Chuong1_Lam quen voi Microsoft Word 2016.pdf',
    extraPdfHints: ['W2_Ch1_Getting started with Word 2016'],
    relatedProjectIds: ['word_gm_01'],
  },
  {
    id: 'word_ch2',
    subject: 'word',
    weekLabel: 'Tuần 3 - Ch 2',
    weekLabelEn: 'Week 3 - Ch 2',
    chapterCode: 'W-02',
    titleVi: 'Định dạng trang, ngắt Section, chia cột, Theme & Watermark',
    titleEn: 'Page Setup, Section Breaks, Columns, Themes & Watermarks',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Thiết lập Margins (Narrow/Moderate/Wide/Custom), Paper Size (Letter/A4) và Orientation (Landscape/Portrait) cho toàn bài hoặc CHỈ 1 Section (Apply to: This section / Selected text)',
      'Chèn Ngắt trang (Page Break / Ctrl+Enter), Ngắt cột (Column Break) và Ngắt mục (Section Break: Next Page, Continuous, Even/Odd Page)',
      'Chia cột văn bản (Layout -> Columns -> Two/Three/Left/Right), tùy chỉnh Column Width, Spacing và bật vạch kẻ giữa các cột (Line between)',
      'Áp dụng Document Theme, Style Set, Theme Colors, Theme Fonts và Paragraph Spacing tổng thể trên tab Design',
      'Đổi màu nền trang (Page Color), kẻ viền trang (Page Borders: Box/Shadow/3-D/Art, chọn độ dày pt & màu, Apply to: Whole document / First page only)',
      'Chèn Custom Watermark (Text Watermark chỉnh chữ/font/màu/Semitransparent hoặc Picture Watermark chỉnh Scale/Washout)',
    ],
    skillsEn: [
      'Configure Margins (Narrow/Custom), Size, and Orientation globally or per section (Apply to: This section / Selected text)',
      'Insert Page Breaks (Ctrl+Enter), Column Breaks, and Section Breaks (Next Page, Continuous, Even/Odd Page)',
      'Format multi-column layouts (Two/Three/More Columns) with custom Width, Spacing, and Line Between',
      'Apply Document Themes, Style Sets, Theme Colors, Theme Fonts, and document-wide Paragraph Spacing on Design',
      'Apply Page Color and Page Borders (Box/Shadow/Art, width in pt, color, Apply to: Whole document or First page only)',
      'Insert Custom Text Watermarks (text/font/color/diagonal) or Picture Watermarks (Scale/Washout)',
    ],
    ribbonPaths: [
      'Layout -> Page Setup -> Margins',
      'Layout -> Page Setup -> Orientation',
      'Layout -> Page Setup -> Columns',
      'Layout -> Page Setup -> Breaks',
      'Design -> Document Formatting -> Themes',
      'Design -> Page Background -> Watermark',
      'Design -> Page Background -> Page Borders',
    ],
    examTipVi: 'Bẫy thường gặp: khi đề yêu cầu "chỉ xoay ngang trang 2" hoặc "chỉ chia 2 cột đoạn từ X đến Y", hãy kiểm tra mục Apply to (This section / Selected text) trong hộp thoại Page Setup hoặc Columns để không ảnh hưởng các trang khác.',
    examTipEn: 'Classic trap: changing orientation or columns for only one section — ALWAYS verify "Apply to: This section" or "Selected text" so other pages remain untouched.',
    versionUpgradeVi: {
      '2016': 'Tab Page Layout đổi tên thành Layout từ Word 2016. Nắm chắc Section Break (Continuous / Next Page) và Apply to.',
      '2019': 'Giữ nguyên bố cục Layout & Design; thêm Focus Mode và Learning Tools đọc tập trung.',
      '365': 'Bổ sung font chủ đề mặc định mới (Aptos) trên Microsoft 365 và chế độ trang tối (Dark Mode canvas).',
    },
    versionUpgradeEn: {
      '2016': 'Page Layout became the Layout tab. Master Continuous/Next Page Section Breaks and Page Setup scoping.',
      '2019': 'Identical Layout & Design ribbon; adds Focus Mode and Learning Tools.',
      '365': 'Introduces the new Microsoft 365 default Aptos theme font and Dark Mode canvas.',
    },
    sourcePdfHint: 'Tuan 3_Chuong2_DinhDangTrang.pdf',
    extraPdfHints: ['W3_Ch2_Formatting page'],
    relatedProjectIds: ['word_gm_02'],
  },
  {
    id: 'word_ch3',
    subject: 'word',
    weekLabel: 'Tuần 4-5 - Ch 3',
    weekLabelEn: 'Week 4-5 - Ch 3',
    chapterCode: 'W-03',
    titleVi: 'Định dạng văn bản, Drop Cap, Styles, danh sách & Find/Replace',
    titleEn: 'Text Formatting, Drop Cap, Styles, Lists & Find/Replace',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Định dạng Font nâng cao: Text Effects & Typography, Character Spacing (Expanded/Condensed), Change Case, Clear All Formatting và Format Painter (nháy đúp để quét nhiều đoạn)',
      'Căn lề đoạn (Left/Center/Right/Justify), Indentation (First line / Hanging indent), Line Spacing (Single/1.5/Exactly/Multiple), Space Before/After, Shading & Paragraph Borders',
      'Kiểm soát ngắt đoạn trong thẻ Line and Page Breaks của hộp thoại Paragraph (Widow/Orphan control, Keep with next, Keep lines together, Page break before)',
      'Tạo chữ hoa thả rơi Drop Cap (Insert -> Text -> Drop Cap -> Dropped / In margin, tùy chỉnh Lines to drop & Distance from text)',
      'Áp dụng và chỉnh sửa Style thật (Heading 1/2, Title, Intense Quote, Modify Style) — KHÔNG tự bôi đậm thủ công giả làm Heading',
      'Tùy biến Bullets (Define New Bullet từ Symbol hoặc Picture), Numbering (Set Numbering Value, Restart at 1, Continue Numbering) và Multilevel List (Increase/Decrease List Level)',
      'Dùng Find & Replace (Ctrl+H -> More >>) thay thế hàng loạt cả chữ lẫn định dạng (Format: Font/Style) và ký tự đặc biệt (Special: Paragraph Mark ^p, Tab ^t)',
    ],
    skillsEn: [
      'Apply Font Typography/Text Effects, Character Spacing (Expanded/Condensed), Change Case, Clear All Formatting, and double-click Format Painter',
      'Configure Alignment, First Line / Hanging Indents, Line Spacing (1.5 / Exactly / Multiple), Before/After Spacing, and Paragraph Borders/Shading',
      'Configure Paragraph pagination options (Keep with next, Keep lines together, Widow/Orphan control) under Line and Page Breaks',
      'Insert Drop Cap (Insert -> Text -> Drop Cap -> Dropped / In margin, Lines to drop, Distance from text)',
      'Apply and modify built-in Styles (Heading 1/2, Subtle Emphasis, Quote) instead of manually bolding Normal text',
      'Customize Bullets (Define New Bullet with Symbol/Picture), Numbering (Set Numbering Value / Restart at 1 / Continue), and Multilevel Lists',
      'Run Find & Replace (Ctrl+H -> More >>) with Formatting criteria and Special characters (Paragraph Mark, Tab)',
    ],
    ribbonPaths: [
      'Home -> Font -> Change Case',
      'Home -> Font -> Clear Formatting',
      'Home -> Paragraph -> Line Spacing',
      'Home -> Paragraph -> Bullets',
      'Home -> Styles -> Heading 1',
      'Home -> Editing -> Replace',
      'Insert -> Text -> Drop Cap',
    ],
    examTipVi: 'Hai lỗi hay mất điểm: (1) Keep with next / Keep lines together nằm ở thẻ thứ hai (Line and Page Breaks) trong hộp thoại Paragraph; (2) Muốn gán Heading phải chọn trong Home -> Styles thay vì bôi đậm thủ công.',
    examTipEn: 'Two frequent pitfalls: (1) Keep with next / Keep lines together live on the second tab of the Paragraph dialog; (2) Always use real Heading styles rather than bolding Normal text.',
    versionUpgradeVi: {
      '2016': 'Ra rất nhiều về Hanging Indent, Drop Cap, Format Painter, Replace All, và thay đổi Style Heading.',
      '2019': 'Bổ sung Learning Tools (Read Aloud, Text Spacing) và câu sửa danh sách Numbering lồng nhau.',
      '365': 'Thay Spelling & Grammar cổ điển bằng Microsoft Editor pane; nhấn mạnh dùng Style chuẩn cho Accessibility.',
    },
    versionUpgradeEn: {
      '2016': 'Heavy focus on Hanging Indent, Drop Cap, Format Painter, Replace All, and Heading styles.',
      '2019': 'Adds Learning Tools (Read Aloud, Text Spacing) and multilevel list customization.',
      '365': 'Uses Microsoft Editor pane and emphasizes semantic Styles for accessibility.',
    },
    sourcePdfHint: 'Tuan 4_Chuong3_XemVaDinhDangNoiDung.pdf',
    extraPdfHints: [
      'Tuan 5_Chuong3_XemVaDinhDangNoiDung (tt).pdf',
      'W4_Ch3_Viewing and formatting content',
      'W5_Ch3_Viewing and formatting content',
    ],
    relatedProjectIds: ['word_gm_03', 'word_gm_04'],
  },
  {
    id: 'word_ch4',
    subject: 'word',
    weekLabel: 'Tuần 6-9 - Ch 4',
    weekLabelEn: 'Week 6-9 - Ch 4',
    chapterCode: 'W-04',
    titleVi: 'Bảng biểu, đồ họa, SmartArt, 3D Models, Links & Header/Footer',
    titleEn: 'Tables, Graphics, SmartArt, 3D Models, Links & Headers/Footers',
    titleViByVersion: {
      '2016': 'Bảng biểu, đồ họa, SmartArt, Links & Header/Footer',
    },
    titleEnByVersion: {
      '2016': 'Tables, Graphics, SmartArt, Links & Headers/Footers',
    },
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Tạo & chuyển đổi bảng hai chiều: Convert Text to Table (chọn đúng Separate text at: Tabs/Commas) VÀ Convert Table to Text',
      'Chỉnh sửa bảng chuyên sâu: Insert/Delete Rows & Columns, Merge Cells, Split Cells, Split Table, AutoFit (Contents/Window/Fixed Width), Cell Margins & Cell Spacing, Sort tối đa 3 cột và hàm Formula (=SUM(ABOVE)/LEFT)',
      {
        byVersion: {
          '2016': 'Định dạng Table Style (Banded Rows, First Column, Header Row) và bật Repeat Header Rows (Table Tools -> Layout -> Data) khi bảng qua trang mới',
          '2019': 'Định dạng Table Style (Banded Rows, First Column, Header Row) và bật Repeat Header Rows (Table Tools -> Layout -> Data) khi bảng qua trang mới',
          '365': 'Định dạng Table Style (Table Design: Banded Rows, First Column, Header Row) và bật Repeat Header Rows (Table Layout -> Data) khi bảng qua trang mới',
        },
      },
      'Chèn & định dạng Pictures/Shapes/Text Box: Crop, Remove Background, Artistic Effects, Picture Styles, Wrap Text (Square/Tight/Top and Bottom), Position, Align/Group, liên kết 2 Text Box (Create Link) và Alt Text',
      {
        byVersion: {
          '2016': 'Chèn SmartArt (chọn đúng layout tên tiếng Anh, thêm/xóa khối, Promote/Demote, Right to Left, Change Colors)',
          '2019': 'Chèn SmartArt (chọn đúng layout tên tiếng Anh, thêm/xóa khối, Promote/Demote, Right to Left, Change Colors), SVG Icons & 3D Models',
          '365': 'Chèn SmartArt (Add Shape, Promote/Demote, Right to Left, Change Colors), SVG Icons, 3D Models & Stock Images',
        },
      },
      'Tạo Bookmark (không dấu cách), Hyperlink (Web, Email mailto:, Place in This Document -> Bookmark/Heading), Cover Page, Header/Footer (Different First Page, bỏ Link to Previous giữa các Section) và Page Numbers',
    ],
    skillsEn: [
      'Convert Text to Table (with exact delimiter: Tabs/Commas) AND Convert Table to Text',
      'Modify tables: Insert/Delete rows & cols, Merge/Split Cells, Split Table, AutoFit, Cell Margins & Cell Spacing, multi-column Sort, and Table Formulas',
      'Apply Table Styles (Header Row, Banded Rows) and enable Repeat Header Rows across page breaks',
      'Format Pictures, Shapes, and linked Text Boxes (Create Link): Crop, Remove Background, Artistic Effects, Wrap Text, Position, Align/Group, and Alt Text',
      {
        byVersion: {
          '2016': 'Build & edit SmartArt (Add Shape, Promote/Demote, Change Colors, SmartArt Styles)',
          '2019': 'Build & edit SmartArt (Add Shape, Promote/Demote, Change Colors, SmartArt Styles), SVG Icons, and 3D Models',
          '365': 'Build & edit SmartArt (Add Shape, Promote/Demote, Change Colors, SmartArt Styles), SVG Icons, 3D Models, and Stock Images',
        },
      },
      'Insert Bookmarks (no spaces), Hyperlinks (web/email/in-document), Cover Pages, Section-independent Headers/Footers (Different First Page, Link to Previous), and Page Numbers',
    ],
    ribbonPaths: [
      'Insert -> Tables -> Table',
      'Insert -> Illustrations -> Pictures',
      'Insert -> Illustrations -> SmartArt',
      { versions: ['2019', '365'], text: 'Insert -> Illustrations -> Icons' },
      'Insert -> Links -> Bookmark',
      'Insert -> Links -> Link',
      'Insert -> Header & Footer -> Page Number',
    ],
    examTipVi: 'Ba lỗi hay gặp ở W-04: (1) Tên Bookmark không chứa khoảng trắng và không bắt đầu bằng số; (2) Muốn Header trang 2 khác trang 1 phải bật Different First Page (hoặc tắt Link to Previous giữa hai Section); (3) Alt Text dùng nút riêng trên Ribbon (1 ô Description) và tab ngữ cảnh mang tên Picture Format / Shape Format.',
    examTipViByVersion: {
      '2016': 'Ba lỗi hay gặp ở W-04: (1) Tên Bookmark không chứa khoảng trắng và không bắt đầu bằng số; (2) Muốn Header trang 2 khác trang 1 phải bật Different First Page (hoặc tắt Link to Previous giữa hai Section); (3) Alt Text trên Word 2016 nằm trong Format Picture -> Layout & Properties -> Alt Text (gồm cả Title + Description).',
      '2019': 'Ba lỗi hay gặp ở W-04: (1) Tên Bookmark không chứa khoảng trắng và không bắt đầu bằng số; (2) Muốn Header trang 2 khác trang 1 phải bật Different First Page (hoặc tắt Link to Previous giữa hai Section); (3) Alt Text đã đưa ra nút riêng trên Ribbon (1 ô Description), còn tab ngữ cảnh trên bản 2019 gốc vẫn dùng nhóm Picture Tools.',
    },
    examTipEn: 'Top 3 traps: (1) Bookmark names cannot have spaces; (2) Disable "Link to Previous" before editing a section-specific Header/Footer; (3) Alt Text uses the standalone Ribbon button (single Description box) under Picture Format / Shape Format.',
    examTipEnByVersion: {
      '2016': 'Top 3 traps: (1) Bookmark names cannot have spaces; (2) Disable "Link to Previous" before editing a section-specific Header/Footer; (3) In Word 2016, Alt Text (Title + Description) lives inside Format Picture -> Layout & Properties.',
      '2019': 'Top 3 traps: (1) Bookmark names cannot have spaces; (2) Disable "Link to Previous" before editing a section-specific Header/Footer; (3) Alt Text has a dedicated Ribbon button (1 Description box), while original 2019 retains Picture Tools tabs.',
    },
    versionUpgradeVi: {
      '2016': 'Alt Text nằm trong Format Picture -> Layout & Properties -> Alt Text (Title + Description); tab tên Picture Tools / Table Tools.',
      '2019': 'Thêm SVG Icons, 3D Models và nút Alt Text tách riêng trên Ribbon (vẫn giữ nhóm tab Picture Tools / Table Tools ở bản 2019 gốc).',
      '365': 'Chuẩn hóa tên tab đứng riêng Picture Format / Shape Format / Table Design; thêm Stock Images và 1 ô Alt Text duy nhất.',
    },
    versionUpgradeEn: {
      '2016': 'Alt Text is inside Format Picture -> Layout & Properties; contextual tabs use Picture Tools / Table Tools.',
      '2019': 'Adds SVG Icons, 3D Models, and a standalone Alt Text button (original 2019 keeps Picture Tools / Table Tools tab headers).',
      '365': 'Standardizes standalone Picture Format / Shape Format / Table Design tabs and Stock Images.',
    },
    sourcePdfHint: 'Tuan 6_Chuong-4_ChenvaDinhDangCacDoiTuongTrongTaiLieu.pdf',
    extraPdfHints: [
      'Tuan 7_Chuong-4_ChenvaDinhDangCacDoiTuongTrongTaiLieu (tt).pdf',
      'Tuan 8_Chuong-4_ChenvaDinhDangCacDoiTuongTrongTaiLieu (tt).pdf',
      'Tuan 9_Chuong-4_ChenvaDinhDangCacDoiTuongTrongTaiLieu (tt).pdf',
      'W6_Ch4_Inserting and formatting objects',
    ],
    relatedProjectIds: ['word_gm_05', 'word_gm_06'],
  },
  {
    id: 'word_ch5_6',
    subject: 'word',
    weekLabel: 'Tuần 10-11 - Ch 5-6',
    weekLabelEn: 'Week 10-11 - Ch 5-6',
    chapterCode: 'W-05',
    titleVi: 'Tham chiếu (TOC, Footnote, Citation), cộng tác & in ấn',
    titleEn: 'References (TOC, Footnotes, Citations), Collaboration & Print',
    titleViByVersion: {
      '365': 'Tham chiếu (TOC, Footnote, Caption), cộng tác & in ấn',
    },
    titleEnByVersion: {
      '365': 'References (TOC, Footnotes, Captions), Collaboration & Print',
    },
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Chèn Footnote (cuối trang) & Endnote (cuối tài liệu), chuyển đổi qua lại (Convert all footnotes to endnotes) và đổi kiểu số (1,2,3 -> i,ii,iii hoặc Start at)',
      'Tạo Mục lục tự động (Automatic Table 1/2 hoặc Custom TOC chọn Show levels) và cập nhật sau khi sửa bài (Update Table -> Update entire table)',
      {
        versions: ['2016', '2019'],
        text: 'Quản lý nguồn trích dẫn (Manage Sources), chọn Style (APA/MLA), chèn Citation / Add New Placeholder, Bibliography và Table of Figures',
      },
      {
        versions: ['365'],
        text: 'Tạo Danh mục hình ảnh / bảng biểu (Table of Figures) và cập nhật tham chiếu chéo trong tài liệu dài',
      },
      'Chèn Caption cho bảng/ảnh (Insert Caption -> chọn Label Table/Figure và đúng Position: Above/Below selected item) và chèn Cross-reference (Tham chiếu chéo tới Heading/Bookmark/Figure)',
      {
        byVersion: {
          '2016': 'Cộng tác: bật Track Changes (Ctrl+Shift+E), đổi Display for Review (Simple/All Markup), Accept/Reject từng thay đổi và thêm/xóa Comments',
          '2019': 'Cộng tác: bật Track Changes (Ctrl+Shift+E), đổi Display for Review (Simple/All Markup), Accept/Reject từng thay đổi, thêm/trả lời/xóa Comments và Mark as Final',
          '365': 'Cộng tác: bật Track Changes (Ctrl+Shift+E), đổi Display for Review (Simple/All Markup), Accept/Reject thay đổi, dùng Modern Comments (nhớ bấm Post / Ctrl+Enter, Resolve/Delete)',
        },
      },
      {
        byVersion: {
          '2016': 'Thiết lập in ấn & hiệu đính: File -> Print (Custom Print trang cụ thể, Print One Sided/Both Sides, Collate, Pages Per Sheet), AutoCorrect và Spelling & Grammar',
          '2019': 'Thiết lập in ấn & hiệu đính: File -> Print (Custom Print trang cụ thể, Print One Sided/Both Sides, Collate, Pages Per Sheet), AutoCorrect và Spelling & Grammar',
          '365': 'Thiết lập in ấn & hiệu đính: File -> Print (Custom Print trang cụ thể, Print One Sided/Both Sides, Collate, Pages Per Sheet), AutoCorrect và Microsoft Editor',
        },
      },
    ],
    skillsEn: [
      'Insert and convert Footnotes/Endnotes, and modify Number Format (1,2,3 vs i,ii,iii) and Start At settings',
      'Insert Automatic or Custom Table of Contents (Show levels) and run Update Table -> Update entire table',
      {
        versions: ['2016', '2019'],
        text: 'Manage Citation Sources, select style (APA/MLA), insert Citations/Placeholders, Bibliographies, and Table of Figures',
      },
      {
        versions: ['365'],
        text: 'Insert and update Table of Figures and multi-part document cross-references',
      },
      'Insert Captions with exact Label & Position (Above vs Below selected item) and insert Cross-references to Headings/Figures',
      {
        byVersion: {
          '2016': 'Collaborate via Track Changes (Ctrl+Shift+E), Accept/Reject changes, and legacy Comments (Add/Reply/Delete)',
          '2019': 'Collaborate via Track Changes (Ctrl+Shift+E), Accept/Reject changes, Comments, and Mark as Final',
          '365': 'Collaborate via Track Changes (Ctrl+Shift+E), Accept/Reject changes, and Modern Comments (click Post / Ctrl+Enter to save, Resolve/Delete)',
        },
      },
      {
        byVersion: {
          '2016': 'Configure Print settings (specific page ranges, duplex, Pages Per Sheet), AutoCorrect, and Spelling & Grammar',
          '2019': 'Configure Print settings (specific page ranges, duplex, Pages Per Sheet), AutoCorrect, and Spelling & Grammar',
          '365': 'Configure Print settings (specific page ranges, duplex, Pages Per Sheet), AutoCorrect, and Microsoft Editor',
        },
      },
    ],
    ribbonPaths: [
      'References -> Table of Contents -> Table of Contents',
      'References -> Footnotes -> Insert Footnote',
      { versions: ['2016', '2019'], text: 'References -> Citations -> Insert Citation' },
      'References -> Captions -> Insert Caption',
      'Insert -> Links -> Cross-reference',
      'Review -> Tracking -> Track Changes',
      'Review -> Comments -> New Comment',
    ],
    examTipVi: 'Lưu ý: Caption cho bảng thường đặt "Above selected item", còn cho ảnh thường đặt "Below selected item" — luôn kiểm tra kỹ ô Position trước khi bấm OK.',
    examTipViByVersion: {
      '365': 'Lưu ý 2 lỗi phổ biến trên Word 365: (1) Caption cho bảng thường đặt "Above selected item", còn cho ảnh thường đặt "Below selected item" — luôn kiểm tra ô Position; (2) Viết Modern Comment xong BẮT BUỘC bấm nút Post (Ctrl+Enter) mới lưu.',
    },
    examTipEn: 'Watch this trap: Always verify Caption Position (Above selected item for tables vs Below selected item for figures) before clicking OK.',
    examTipEnByVersion: {
      '365': 'Watch two traps in Word 365: (1) Always verify Caption Position (Above vs Below selected item); (2) In Modern Comments, you MUST click Post (Ctrl+Enter) or the comment will not save.',
    },
    versionUpgradeVi: {
      '2016': 'Thi sâu Footnote/Endnote, Citation Placeholder, Update TOC, Caption và Track Changes.',
      '2019': 'Tăng trọng số Comments, Track Changes (Accept/Reject) và Mark as Final.',
      '365': 'Sử dụng Modern Comments (cần bấm Post/Ctrl+Enter), Resolve Comment và Microsoft Editor.',
    },
    versionUpgradeEn: {
      '2016': 'Tests Footnotes/Endnotes, Citation Placeholders, TOC updates, Captions, and Track Changes.',
      '2019': 'Emphasizes collaborative Comments, Track Changes resolution, and Mark as Final.',
      '365': 'Introduces Modern Comments (Post / Ctrl+Enter), Resolve Comment, and Microsoft Editor.',
    },
    sourcePdfHint: 'Tuan 10_Chuong-5_ApDungThamChieu.pdf',
    extraPdfHints: [
      'Tuan 11_Chuong-5_ApDungThamChieu (tt).pdf',
      'Tuan 11_Chuong-6_ThietLapSuaLoi_va_InAn.pdf',
      'W10_Ch5_Applying references',
      'W11_Ch6_Configuring correction and printing',
    ],
    relatedProjectIds: ['word_gm_07'],
  },

  // =========================================================================
  // EXCEL: 5 FULL DOMAINS (2016 / 2019 / 365)
  // =========================================================================
  {
    id: 'excel_ch1_3',
    subject: 'excel',
    weekLabel: 'Tuần 3 & 5 - Ch 1 & 3',
    weekLabelEn: 'Week 3 & 5 - Ch 1 & 3',
    chapterCode: 'E-01',
    titleVi: 'Quản lý sổ tính, trang tính, nhập CSV/TXT & chế độ xem',
    titleEn: 'Workbooks, Worksheets, CSV/TXT Import & Views',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      {
        byVersion: {
          '2016': 'Nhập dữ liệu từ file ngoài (.csv / .txt phân tách bởi Tab, Comma hoặc Semicolon) vào đúng ô đích qua Data -> Get External Data -> From Text (Text Import Wizard 3 bước)',
          '2019': 'Nhập dữ liệu từ file ngoài (.csv / .txt phân tách bởi Tab, Comma hoặc Semicolon) vào đúng ô bắt đầu (VD: A4) qua Data -> From Text/CSV (chọn Load To -> Existing worksheet)',
          '365': 'Nhập dữ liệu từ file ngoài (.csv / .txt phân tách bởi Tab, Comma hoặc Semicolon) vào đúng ô bắt đầu hoặc ô lệch (offset cell) qua Data -> From Text/CSV -> Load To -> Existing worksheet',
        },
      },
      'Quản lý Worksheet: Insert, Delete, Rename, Move/Copy (tích Create a copy), đổi Tab Color, Hide/Unhide worksheet và chọn Nhóm nhiều sheet (Grouped Worksheets: giữ Shift/Ctrl) để định dạng/Page Setup đồng loạt',
      'Điều hướng & Liên kết: Go To / Name Box, tìm kiếm toàn Workbook, chèn & xóa Hyperlink (tới Web, Email mailto:, hoặc ô/sheet khác trong cùng file)',
      {
        byVersion: {
          '2016': 'Chế độ xem & Cố định khung: Freeze Panes (Freeze Top Row, Freeze First Column, Freeze tại ô bất kỳ VD C3), Split window, Page Layout View, Page Break Preview, Zoom % (VD 85%) và Show Formulas (Ctrl + `)',
          '2019': 'Chế độ xem & Cố định khung: Freeze Panes (Freeze Top Row, Freeze First Column, Freeze tại ô bất kỳ VD C3), Split window, Page Layout View, Page Break Preview, Zoom % (VD 85%) và Show Formulas (Ctrl + `)',
          '365': 'Chế độ xem & Cố định khung: Freeze Panes (Top Row, First Column, ô C3), Split, Sheet Views (lọc riêng không ảnh hưởng người khác), Page Layout View, Page Break Preview, Zoom % và Show Formulas (Ctrl + `)',
        },
      },
      'Tùy biến Quick Access Toolbar (QAT) và cấu hình Workbook Views / Document Properties (Title, Subject, Tags, Author) trong File -> Info',
    ],
    skillsEn: [
      {
        byVersion: {
          '2016': 'Import delimited .csv / .txt files (Tab, Comma, or Semicolon) using the 3-step Text Import Wizard (Data -> Get External Data -> From Text)',
          '2019': 'Import delimited .csv / .txt files (Tab, Comma, or Semicolon) into an exact target cell (e.g. A4) via Data -> From Text/CSV -> Load To -> Existing worksheet',
          '365': 'Import delimited .csv / .txt files into exact or offset target cells via Power Query (Data -> From Text/CSV -> Load To -> Existing worksheet)',
        },
      },
      'Manage worksheets: Insert, Delete, Rename, Move/Copy (Create a copy), Tab Color, Hide/Unhide, and Grouped Worksheets (Shift/Ctrl) for batch formatting',
      'Navigate via Name Box / Go To, search across Workbook, and insert or remove Hyperlinks (web, mailto:, internal cell/sheet)',
      {
        byVersion: {
          '2016': 'Configure Freeze Panes (Top Row, First Column, or custom cell like C3), Split, Page Layout View, Page Break Preview, Zoom %, and Show Formulas (Ctrl + `)',
          '2019': 'Configure Freeze Panes (Top Row, First Column, or custom cell like C3), Split, Page Layout View, Page Break Preview, Zoom %, and Show Formulas (Ctrl + `)',
          '365': 'Configure Freeze Panes, Split, Sheet Views, Page Layout View, Page Break Preview, Zoom %, and Show Formulas (Ctrl + `)',
        },
      },
      'Customize the Quick Access Toolbar (QAT) and edit Document Properties (Title, Subject, Tags) under File -> Info',
    ],
    ribbonPaths: [
      {
        byVersion: {
          '2016': 'Data -> Get External Data -> From Text',
          '2019': 'Data -> Get & Transform -> From Text/CSV',
          '365': 'Data -> Get & Transform -> From Text/CSV',
        },
      },
      'View -> Window -> Freeze Panes',
      'View -> Workbook Views -> Page Break Preview',
      'Formulas -> Formula Auditing -> Show Formulas',
      'Insert -> Links -> Link',
      'File -> Info -> Properties',
    ],
    examTipVi: 'Hai bẫy ở Domain 1: (1) Muốn đóng băng cả hàng 1-2 và cột A-B, đặt con trỏ tại ô C3 rồi mới bấm Freeze Panes; (2) Sau khi định dạng nhóm nhiều sheet (Grouped Worksheets), nhớ chuột phải tab chọn Ungroup Sheets ngay để tránh sửa nhầm.',
    examTipEn: 'Two Domain 1 traps: (1) To freeze rows 1-2 AND columns A-B, select cell C3 before clicking Freeze Panes; (2) Always Ungroup Sheets immediately after batch edits!',
    versionUpgradeVi: {
      '2016': 'Hỗ trợ Legacy Text Import Wizard và Get & Transform; chú trọng Move/Copy sheet, Freeze Panes, QAT.',
      '2019': 'Chuẩn hóa Power Query From Text/CSV (chọn đúng Delimiter & Load To -> Existing worksheet).',
      '365': 'Bổ sung Sheet Views (lọc riêng không ảnh hưởng người khác) và Power Query import vào ô lệch (offset cell).',
    },
    versionUpgradeEn: {
      '2016': 'Supports Legacy Text Import Wizard alongside Get & Transform; emphasizes Freeze Panes and QAT.',
      '2019': 'Standardizes Power Query From Text/CSV with Load To -> Existing worksheet.',
      '365': 'Adds Sheet Views and offset CSV/TXT imports via Power Query.',
    },
    sourcePdfHint: 'Tuan 3- Chuong1_Quan ly moi truong lam viec Excel 2016.pdf',
    extraPdfHints: [
      'Tuan 5- Chuong3_Dinh dang o tinh và bang tinh.pdf',
      'Lesson.03.ManagingtheExcelEnviroment',
      'Lesson.05.Chapter3_FormattingCellsTables',
    ],
    relatedProjectIds: ['sd_e1_p1', 'sd_e1_p2'],
  },
  {
    id: 'excel_ch4',
    subject: 'excel',
    weekLabel: 'Tuần 6 - Ch 4',
    weekLabelEn: 'Week 6 - Ch 4',
    chapterCode: 'E-02',
    titleVi: 'Quản lý ô, vùng dữ liệu, Paste Special, định dạng & Conditional Formatting',
    titleEn: 'Cells, Ranges, Paste Special, Formatting & Conditional Formatting',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Dán đặc biệt (Paste Special / Ctrl+Alt+V): Values, Formulas, Formatting, Keep Source Column Widths và Transpose (đảo dòng thành cột)',
      'Chèn/Xóa ô cục bộ không ảnh hưởng cả dòng/cột (Insert -> Shift cells right/down, Delete -> Shift cells left/up), ẩn/hiện dòng cột (Hide/Unhide) và chỉnh chính xác Column Width / Row Height / AutoFit',
      'AutoFill (Fill Series, Fill Formatting Only, Fill Without Formatting), Flash Fill (Ctrl+E) và Find & Replace toàn Workbook (Options -> Within: Workbook)',
      'Định dạng số (Currency vs Accounting 2 số thập phân, Short/Long Date, Percentage, Custom Format như 00000), Wrap Text, Merge & Center / Unmerge, Shrink to Fit, Orientation (xoay chữ 45°), Indent và Cell Styles (Accent1, Good, Heading)',
      'Conditional Formatting đầy đủ các loại: Highlight Cells Rules (Greater/Less/Between/Contains Text/Duplicate Values), Top/Bottom Rules (Top 10%, Above/Below Average), Data Bars (Solid/Gradient), Color Scales, Icon Sets và Clear Rules',
      'Tạo & quản lý Named Ranges (Formulas -> Define Name, Name Manager, Create from Selection) và chèn Sparklines (Line / Column / Win-Loss, bật High/Low/First/Last Point, Clear Selected Sparklines)',
    ],
    skillsEn: [
      'Use Paste Special (Ctrl+Alt+V): Values, Formulas, Formats, and Transpose (swap rows and columns)',
      'Insert/Delete partial cell ranges (Shift cells right/down/left/up), Hide/Unhide rows & cols, and set exact Column Width / Row Height / AutoFit',
      'Apply AutoFill options (Without Formatting, Series), Flash Fill (Ctrl+E), and Workbook-wide Find & Replace (Within: Workbook)',
      'Format Numbers (Currency vs Accounting, Short Date, Custom 00000), Wrap Text, Merge/Unmerge, Shrink to Fit, Text Orientation, Indent, and Cell Styles',
      'Configure Conditional Formatting: Highlight Rules (Between/Contains/Duplicates), Top/Bottom (Above/Below Average), Solid/Gradient Data Bars, Color Scales, Icon Sets, and Clear Rules',
      'Create/edit Named Ranges (Define Name, Name Manager, Create from Selection) and Sparklines (Line/Column/Win-Loss, Markers, Clear Selected)',
    ],
    ribbonPaths: [
      'Home -> Clipboard -> Paste Special',
      'Home -> Alignment -> Wrap Text',
      'Home -> Number -> Accounting',
      'Home -> Styles -> Conditional Formatting',
      'Home -> Styles -> Cell Styles',
      'Home -> Cells -> Insert',
      'Insert -> Sparklines -> Line Sparkline',
    ],
    examTipVi: 'Ba lưu ý hay gặp: (1) Currency đặt ký hiệu $ sát số, còn Accounting căn $ sát lề trái — đọc kỹ đề yêu cầu loại nào; (2) Muốn xóa Sparkline phải dùng Sparkline -> Clear (phím Delete không xóa được); (3) Xóa một vài ô cần chọn Shift cells up/left thay vì xóa cả hàng.',
    examTipEn: '3 classic traps: (1) Do not confuse Currency with Accounting; (2) Pressing Delete does NOT remove Sparklines — use Sparkline -> Clear; (3) Use Delete -> Shift cells up/left for partial deletions.',
    versionUpgradeVi: {
      '2016': 'Trọng tâm Paste Special Transpose/Values, Accounting/Currency, Cell Styles, Conditional Formatting và Sparklines.',
      '2019': 'Nhấn mạnh Flash Fill (Ctrl+E), Custom Number Formats, Shrink to Fit và Clear Selected Sparklines.',
      '365': 'Bổ sung kiểm tra kỹ Solid vs Gradient Data Bars, Above/Below Average CF và Icon Sets.',
    },
    versionUpgradeEn: {
      '2016': 'Focuses on Paste Special, Currency vs Accounting, Cell Styles, CF, and Sparklines.',
      '2019': 'Emphasizes Flash Fill (Ctrl+E), Custom formats, Shrink to Fit, and Sparkline clearing.',
      '365': 'Tests Solid vs Gradient Data Bars, Above/Below Average rules, and Icon Sets.',
    },
    sourcePdfHint: 'Tuan 6- Chuong4_Cac thao tac voi o tinh.pdf',
    extraPdfHints: ['Lesson.06.Chapter4_ManipulatingCellData'],
    relatedProjectIds: ['sd_e1_p3', 'sd_e1_p4'],
  },
  {
    id: 'excel_ch5',
    subject: 'excel',
    weekLabel: 'Tuần 7-9 - Ch 5',
    weekLabelEn: 'Week 7-9 - Ch 5',
    chapterCode: 'E-03',
    titleVi: 'Công thức, tham chiếu (3-D, Table) & các hàm trọng tâm',
    titleEn: 'Formulas, References (3-D, Table) & Core MOS Functions',
    titleViByVersion: {
      '2016': 'Công thức, tham chiếu (3-D, Table) & các hàm MOS 2016',
      '2019': 'Công thức, tham chiếu (3-D, Table) & các hàm MOS 2019',
      '365': 'Công thức, tham chiếu (3-D, Table) & hàm mảng động MOS 365',
    },
    titleEnByVersion: {
      '2016': 'Formulas, References (3-D, Table) & MOS 2016 Functions',
      '2019': 'Formulas, References (3-D, Table) & MOS 2019 Functions',
      '365': 'Formulas, References (3-D, Table) & MOS 365 Dynamic Array Functions',
    },
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Thành thạo 5 loại tham chiếu: Tương đối (A1), Tuyệt đối ($A$1), Hỗn hợp ($A1 / A$1), Tham chiếu 3-D xuyên nhiều sheet (=SUM(Q1:Q4!B2)) và Tham chiếu cấu trúc trong Excel Table (=[@Qty]*[@UnitPrice] hoặc OrdersTable[Amount])',
      'Nhóm hàm cơ bản & đếm (100% có trong đề): SUM, AVERAGE, MIN, MAX, COUNT (chỉ đếm số), COUNTA (đếm ô không rỗng), COUNTBLANK và SUBTOTAL',
      {
        byVersion: {
          '2016': 'Nhóm hàm văn bản: LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER và CONCATENATE',
          '2019': 'Nhóm hàm văn bản: LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER, CONCAT và TEXTJOIN',
          '365': 'Nhóm hàm văn bản: LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER, CONCAT và TEXTJOIN',
        },
      },
      {
        byVersion: {
          '2016': 'Nhóm hàm Logic & Thống kê có điều kiện (ăn điểm cao nhất): IF, IF lồng nhau, AND, OR, NOT, SUMIF/SUMIFS, COUNTIF/COUNTIFS và AVERAGEIF/AVERAGEIFS',
          '2019': 'Nhóm hàm Logic & Thống kê có điều kiện (ăn điểm cao nhất): IF, AND, OR, NOT, SUMIF/SUMIFS, COUNTIF/COUNTIFS, AVERAGEIF/AVERAGEIFS, cộng thêm IFS, SWITCH, MAXIFS và MINIFS',
          '365': 'Nhóm hàm Logic & Thống kê có điều kiện (ăn điểm cao nhất): IF, AND, OR, NOT, SUMIF/SUMIFS, COUNTIF/COUNTIFS, AVERAGEIF/AVERAGEIFS, IFS, SWITCH, MAXIFS và MINIFS',
        },
      },
      {
        versions: ['365'],
        text: 'Nhóm hàm mảng động MOS 365: UNIQUE, SORT, SORTBY, SEQUENCE và RANDBETWEEN (kết hợp Paste Values)',
      },
      {
        byVersion: {
          '2016': 'Nhóm hàm Tra cứu mở rộng (hữu ích thực tế & thi Expert): VLOOKUP, HLOOKUP và INDEX/MATCH',
          '2019': 'Nhóm hàm Tra cứu mở rộng (hữu ích thực tế & thi Expert): VLOOKUP, HLOOKUP và INDEX/MATCH',
          '365': 'Nhóm hàm Tra cứu mở rộng (hữu ích thực tế & thi Expert): VLOOKUP, HLOOKUP, INDEX/MATCH, XLOOKUP, XMATCH và FILTER',
        },
      },
    ],
    skillsEn: [
      'Master all 5 reference types: Relative (A1), Absolute ($A$1), Mixed ($A1/A$1), 3-D Sheet References (=SUM(Q1:Q4!B2)), and Table Structured References (=[@Qty]*[@Price])',
      'Core aggregation & counting: SUM, AVERAGE, MIN, MAX, COUNT (numbers only), COUNTA (non-blank), COUNTBLANK, and SUBTOTAL',
      {
        byVersion: {
          '2016': 'Text functions: LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER, and CONCATENATE',
          '2019': 'Text functions: LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER, CONCAT, and TEXTJOIN',
          '365': 'Text functions: LEFT, RIGHT, MID, LEN, TRIM, UPPER, LOWER, PROPER, CONCAT, and TEXTJOIN',
        },
      },
      {
        byVersion: {
          '2016': 'Conditional logic & stats: IF, nested IF, AND, OR, NOT, SUMIF/SUMIFS, COUNTIF/COUNTIFS, and AVERAGEIF/AVERAGEIFS',
          '2019': 'Conditional logic & stats: IF, AND, OR, NOT, SUMIF/SUMIFS, COUNTIF/COUNTIFS, AVERAGEIF/AVERAGEIFS, plus IFS, SWITCH, MAXIFS, and MINIFS',
          '365': 'Conditional logic & stats: IF, AND, OR, NOT, SUMIF/SUMIFS, COUNTIF/COUNTIFS, AVERAGEIF/AVERAGEIFS, IFS, SWITCH, MAXIFS, and MINIFS',
        },
      },
      {
        versions: ['365'],
        text: 'MOS 365 dynamic array functions: UNIQUE, SORT, SORTBY, SEQUENCE, and RANDBETWEEN',
      },
      {
        byVersion: {
          '2016': 'Extended Lookup functions (real-world & Expert prep): VLOOKUP, HLOOKUP, and INDEX/MATCH',
          '2019': 'Extended Lookup functions (real-world & Expert prep): VLOOKUP, HLOOKUP, and INDEX/MATCH',
          '365': 'Extended Lookup functions (real-world & Expert prep): VLOOKUP, HLOOKUP, INDEX/MATCH, XLOOKUP, XMATCH, and FILTER',
        },
      },
    ],
    ribbonPaths: [
      'Formulas -> Function Library -> AutoSum',
      'Formulas -> Function Library -> Logical',
      'Formulas -> Function Library -> Text',
      'Formulas -> Function Library -> Lookup & Reference',
      'Formulas -> Defined Names -> Define Name',
      'Formulas -> Formula Auditing -> Show Formulas',
    ],
    examTipVi: 'Ba bẫy công thức hay gặp: (1) SUMIF đặt sum_range cuối cùng, còn SUMIFS/AVERAGEIFS đặt sum_range đầu tiên; (2) COUNT chỉ đếm ô số, muốn đếm ô chữ phải dùng COUNTA; (3) Kiểm tra máy dùng dấu phẩy (,) hay chấm phẩy (;) ngăn đối số.',
    examTipEn: 'Watch 3 huge traps: (1) SUMIF puts sum_range LAST, whereas SUMIFS/AVERAGEIFS put it FIRST; (2) COUNT only counts numbers — use COUNTA for text; (3) Check regional argument separator (, vs ;).',
    versionUpgradeVi: {
      '2016': 'Trọng tâm IF, AND/OR, SUMIFS, COUNTIFS, AVERAGEIFS, CONCATENATE, LEFT/RIGHT/MID/UPPER/PROPER, 3-D SUM.',
      '2019': 'Đưa CONCAT, TEXTJOIN, IFS, SWITCH, MAXIFS, MINIFS vào đề Associate; dùng Structured Table Refs.',
      '365': 'Bổ sung mảng động UNIQUE, SORT, SORTBY, SEQUENCE, TEXTJOIN + XLOOKUP (nâng cao).',
    },
    versionUpgradeEn: {
      '2016': 'Focuses on IF, AND/OR, SUMIFS/COUNTIFS/AVERAGEIFS, CONCATENATE, text functions, and 3-D SUM.',
      '2019': 'Introduces CONCAT, TEXTJOIN, IFS, SWITCH, MAXIFS, and MINIFS.',
      '365': 'Adds dynamic arrays (UNIQUE, SORT, SORTBY, SEQUENCE) plus XLOOKUP.',
    },
    sourcePdfHint: 'Tuan 7- Chuong5_Ap dung Cong thuc Va Ham.pdf',
    extraPdfHints: [
      'Tuan 8- Chuong5_Ap dung Cong thuc Va Ham (tt1).pdf',
      'Tuan 9- Chuong5_Ap dung Cong thuc Va Ham (tt2).pdf',
      'Lesson.07.Chapter 5_ApplyingFormulas',
    ],
    relatedProjectIds: ['sd_e1_p4', 'sd_e1_p5', 'sd_e1_p6'],
  },
  {
    id: 'excel_ch6_7_8',
    subject: 'excel',
    weekLabel: 'Tuần 10 - Ch 6',
    weekLabelEn: 'Week 10 - Ch 6',
    chapterCode: 'E-04',
    titleVi: 'Biểu đồ, Chart Sheet & đối tượng đồ họa',
    titleEn: 'Charts, Chart Sheets & Graphic Objects',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      {
        byVersion: {
          '2016': 'Tạo đúng loại biểu đồ từ vùng chọn (lưu ý KHÔNG quét nhầm dòng Total!): Clustered/Stacked Column, Clustered/Stacked Bar, Line with Markers, 2-D/3-D Pie, Combo, Area, XY Scatter',
          '2019': 'Tạo đúng loại biểu đồ từ vùng chọn (KHÔNG quét dòng Total!): Clustered/Stacked Column & Bar, Line with Markers, 2-D/3-D Pie, Funnel, Map Chart, Combo, Area, XY Scatter',
          '365': 'Tạo đúng loại biểu đồ từ vùng chọn (KHÔNG quét dòng Total!): Clustered/Stacked Column & Bar, Line with Markers, 2-D/3-D Pie, Funnel, Map Chart, Combo, Area, XY Scatter',
        },
      },
      'Tinh chỉnh dữ liệu biểu đồ: Switch Row/Column, Select Data để thêm chuỗi dữ liệu mới (Add Series) hoặc đổi nhãn trục ngang (Horizontal Axis Labels)',
      'Định dạng thành phần biểu đồ (Chart Elements): Chart Title, Axis Titles, Legend (Top/Bottom/Right/None), Data Labels (Category Name / Percentage cho Pie), Data Table và Quick Layout / Chart Style / Change Colors',
      {
        byVersion: {
          '2016': 'Di chuyển biểu đồ sang trang tính khác hoặc tạo Chart Sheet độc lập (Chart Tools -> Design -> Move Chart -> New sheet)',
          '2019': 'Di chuyển biểu đồ sang trang tính khác hoặc tạo Chart Sheet độc lập (Chart Tools -> Design -> Move Chart -> New sheet)',
          '365': 'Di chuyển biểu đồ sang trang tính khác hoặc tạo Chart Sheet độc lập (Chart Design -> Move Chart -> New sheet đặt tên chính xác)',
        },
      },
      {
        byVersion: {
          '2016': 'Chèn & định dạng Shapes/Pictures trên bảng tính và thêm Alt Text cho Biểu đồ, Hình ảnh (Format Chart Area -> Size & Properties -> Alt Text)',
          '2019': 'Chèn & định dạng Shapes/Pictures trên bảng tính và thêm Alt Text cho Biểu đồ, Bảng và Hình ảnh (chuột phải -> Edit Alt Text)',
          '365': 'Chèn & định dạng Shapes/Pictures trên bảng tính và thêm Alt Text cho Biểu đồ, Bảng và Hình ảnh (Format -> Alt Text hoặc chuột phải -> Edit Alt Text)',
        },
      },
    ],
    skillsEn: [
      {
        byVersion: {
          '2016': 'Create exact chart types while EXCLUDING Total rows: Clustered/Stacked Column & Bar, Line with Markers, 2-D/3-D Pie, Combo, Area, and XY Scatter',
          '2019': 'Create exact chart types while EXCLUDING Total rows: Column & Bar, Line with Markers, 2-D/3-D Pie, Funnel, Map Chart, Combo, Area, and XY Scatter',
          '365': 'Create exact chart types while EXCLUDING Total rows: Column & Bar, Line with Markers, 2-D/3-D Pie, Funnel, Map Chart, Combo, Area, and XY Scatter',
        },
      },
      'Modify chart data: Switch Row/Column, Select Data to Add Series or edit Horizontal Category Axis labels',
      'Configure Chart Elements: Chart Title, Axis Titles, Legend position/removal, Data Labels (Category/Percentage), Data Tables, Quick Layouts, and Chart Styles',
      {
        byVersion: {
          '2016': 'Move charts to another worksheet or a dedicated Chart Sheet (Chart Tools -> Design -> Move Chart -> New sheet)',
          '2019': 'Move charts to another worksheet or a dedicated Chart Sheet (Chart Tools -> Design -> Move Chart -> New sheet)',
          '365': 'Move charts to another worksheet or a dedicated Chart Sheet (Chart Design -> Move Chart -> New sheet)',
        },
      },
      'Insert/format Shapes & Pictures and add Alt Text descriptions to Charts, Tables, and Objects',
    ],
    ribbonPaths: [
      'Insert -> Charts -> Column Chart',
      'Insert -> Charts -> Pie Chart',
      'Insert -> Charts -> Recommended Charts',
      'Insert -> Sparklines -> Column Sparkline',
    ],
    examTipVi: 'Bẫy phổ biến khi vẽ biểu đồ MOS: nếu bảng có dòng "Total" ở cuối, không quét dòng Total vào vùng dữ liệu trừ khi đề yêu cầu. Nếu cần chọn cột không liền kề, giữ Ctrl khi quét hoặc dùng Select Data -> Add.',
    examTipEn: '#1 Chart trap: NEVER include the Total row when selecting chart source data unless asked! Hold Ctrl for non-adjacent columns or use Select Data -> Add.',
    versionUpgradeVi: {
      '2016': 'Tab ngữ cảnh tên "Chart Tools -> Design / Format"; chú trọng Clustered Column, Pie, Combo, Switch Row/Column, Move Chart.',
      '2019': 'Thêm Funnel Chart & Filled Map Chart; Alt Text đưa lên menu chuột phải (bản 2019 gốc vẫn dùng nhóm "Chart Tools").',
      '365': 'Chuẩn hóa tab đứng riêng "Chart Design / Format"; nhấn mạnh Alt Text cho Chart/Table, Data Table và 3-D Pie Percentage.',
    },
    versionUpgradeEn: {
      '2016': 'Uses "Chart Tools -> Design/Format"; focuses on Column, Pie, Combo, Switch Row/Column, and Move Chart.',
      '2019': 'Adds Funnel & Filled Map charts (original 2019 keeps the "Chart Tools" contextual header).',
      '365': 'Standardizes standalone "Chart Design / Format" tabs, Chart/Table Alt Text, and Data Tables.',
    },
    sourcePdfHint: 'Tuan 10- Chuong6_Trinh Bay Du Lieu Truc Quan.pdf',
    extraPdfHints: ['Lesson.10.Chapter 6_PresentingDataVisually'],
    relatedProjectIds: ['sd_e1_p6'],
  },
  {
    id: 'excel_ch7_8',
    subject: 'excel',
    weekLabel: 'Tuần 11-12 - Ch 7-8',
    weekLabelEn: 'Week 11-12 - Ch 7-8',
    chapterCode: 'E-05',
    titleVi: 'Excel Table, sắp xếp & lọc, in ấn, Comments/Notes & Inspect Workbook',
    titleEn: 'Excel Tables, Sort/Filter, Print Setup, Comments/Notes & Inspection',
    titleViByVersion: {
      '2016': 'Excel Table, sắp xếp & lọc, in ấn & Inspect Workbook',
      '2019': 'Excel Table, sắp xếp & lọc, in ấn, Comment & Inspect Workbook',
    },
    titleEnByVersion: {
      '2016': 'Excel Tables, Sort/Filter, Print Setup & Inspection',
      '2019': 'Excel Tables, Sort/Filter, Print Setup, Comments & Inspection',
    },
    versions: ['2016', '2019', '365'],
    skillsVi: [
      {
        byVersion: {
          '2016': 'Tạo Excel Table (Ctrl+T, chọn đúng My table has headers), đổi Table Name tại Table Tools -> Design -> Properties (KHÔNG đổi ở Name Box!), thêm/xóa dòng cột và Convert to Range',
          '2019': 'Tạo Excel Table (Ctrl+T, chọn đúng My table has headers), đổi Table Name tại Table Tools -> Design -> Properties (KHÔNG đổi ở Name Box!), thêm/xóa dòng cột và Convert to Range',
          '365': 'Tạo Excel Table (Ctrl+T, chọn đúng My table has headers), đổi Table Name tại Table Design -> Properties (KHÔNG đổi ở Name Box!), thêm/xóa dòng cột và Convert to Range',
        },
      },
      'Tùy chỉnh Table Style Options: Banded Rows, Banded Columns, First/Last Column, bật/tắt Filter Button và bật Total Row (chọn đúng hàm Sum/Average/Count/Max/Min ở mũi tên từng cột)',
      'Sắp xếp nhiều cấp (Data -> Sort: Add Level, sắp xếp theo Custom List như Low/Medium/High hoặc Thứ/Tháng), Lọc (AutoFilter: Text/Number Filters, Top 10 / Top 3) và Xóa trùng lặp (Remove Duplicates theo 1 hoặc nhiều cột)',
      'Thiết lập in ấn chuẩn MOS: Orientation (Landscape/Portrait), Margins, Center on page (Horizontally/Vertically), Print Area, Print Titles (Rows $1:$1 / Columns $A:$A), Scale to Fit (Fit All Columns on One Page / Fit Sheet 1x1), Print Gridlines & Headings, Page Order (Over, then down) và Custom Header/Footer (&P of &N, &A tên sheet, &F tên file)',
      {
        byVersion: {
          '2016': 'Quản lý Comment hộp vàng cổ điển, lưu PDF (Entire workbook vs Active sheets) và chạy Inspect Workbook (File -> Info -> Check for Issues)',
          '2019': 'Quản lý Comment hộp vàng cổ điển, lưu PDF (Entire workbook vs Active sheets) và chạy Inspect Workbook + Check Accessibility',
          '365': 'Phân biệt Threaded Comments vs Notes, lưu PDF (Entire workbook vs Active sheets) và chạy Inspect Workbook (File -> Info -> Check for Issues) + Check Accessibility',
        },
      },
    ],
    skillsEn: [
      {
        byVersion: {
          '2016': 'Create Excel Tables (Ctrl+T), set Table Name in Table Tools -> Design -> Properties (never via Name Box), add/remove rows, and Convert to Range',
          '2019': 'Create Excel Tables (Ctrl+T), set Table Name in Table Tools -> Design -> Properties (never via Name Box), add/remove rows, and Convert to Range',
          '365': 'Create Excel Tables (Ctrl+T), set Table Name in Table Design -> Properties (never via Name Box), add/remove rows, and Convert to Range',
        },
      },
      'Toggle Table Style Options (Banded Rows/Columns, Last Column, Filter Button) and configure Total Row functions (Sum/Average/Count/Max)',
      'Run Multi-level Sort (including Custom Lists), AutoFilter (Number/Text/Top N filters), and multi-column Remove Duplicates',
      'Configure Print Setup: Margins, Center Horizontally/Vertically, Print Area, Print Titles ($1:$1 / $A:$A), Scale to Fit, Print Gridlines & Headings, Page Order (Over then down), and Header/Footer codes (&P, &N, &A, &F)',
      {
        byVersion: {
          '2016': 'Manage classic yellow Comments, export PDF (Active sheet vs Entire workbook), and run Inspect Workbook',
          '2019': 'Manage classic yellow Comments, export PDF (Active sheet vs Entire workbook), and run Inspect Workbook & Check Accessibility',
          '365': 'Distinguish Threaded Comments vs legacy Notes, export PDF (Active sheet vs Entire workbook), and run Inspect Workbook & Check Accessibility',
        },
      },
    ],
    ribbonPaths: [
      'Insert -> Tables -> Table',
      'Data -> Sort & Filter -> Sort',
      'Data -> Data Tools -> Remove Duplicates',
      'Page Layout -> Page Setup -> Print Titles',
      'Page Layout -> Page Setup -> Print Area',
      'Page Layout -> Scale to Fit -> Width: 1 Page',
      'Page Layout -> Sheet Options -> Gridlines',
      'File -> Info -> Inspect Workbook',
    ],
    examTipVi: 'Ba lỗi thường gặp ở E-05: (1) Lặp dòng tiêu đề khi in dùng Page Layout -> Print Titles ($1:$1), không phải Freeze Panes; (2) Đổi tên Excel Table tại Table Design -> Table Name; (3) Trên Excel 365, phân biệt rõ đề yêu cầu "New Comment" (bình luận hội thoại) hay "New Note" (ghi chú hộp vàng).',
    examTipViByVersion: {
      '2016': 'Hai lỗi thường gặp ở E-05: (1) Lặp dòng tiêu đề khi in dùng Page Layout -> Print Titles ($1:$1), không phải Freeze Panes; (2) Đổi tên Excel Table tại Table Tools -> Design -> Table Name (KHÔNG nhập vào Name Box!).',
      '2019': 'Hai lỗi thường gặp ở E-05: (1) Lặp dòng tiêu đề khi in dùng Page Layout -> Print Titles ($1:$1), không phải Freeze Panes; (2) Đổi tên Excel Table tại Table Tools -> Design -> Table Name (bản 2019 gốc vẫn dùng 1 loại Comment hộp vàng).',
    },
    examTipEn: 'Top 3 pitfalls: (1) Repeating rows on PRINT uses Page Layout -> Print Titles ($1:$1), NOT Freeze Panes; (2) Rename Tables under Table Design -> Table Name; (3) In Excel 365, check whether the task asks for a Threaded Comment or a yellow Note.',
    examTipEnByVersion: {
      '2016': 'Top 2 pitfalls: (1) Repeating rows on PRINT uses Page Layout -> Print Titles ($1:$1), NOT Freeze Panes; (2) Rename Tables under Table Tools -> Design -> Table Name (never the Name Box).',
      '2019': 'Top 2 pitfalls: (1) Repeating rows on PRINT uses Page Layout -> Print Titles ($1:$1), NOT Freeze Panes; (2) Rename Tables under Table Tools -> Design -> Table Name.',
    },
    versionUpgradeVi: {
      '2016': 'Tab tên "Table Tools -> Design"; chỉ có 1 loại Comment hộp vàng cổ điển.',
      '2019': 'Vẫn dùng Comment hộp vàng cổ điển & nhóm tab "Table Tools -> Design" ở bản 2019 gốc; tăng câu Print Gridlines/Headings.',
      '365': 'Chuẩn hóa tab "Table Design", tách rõ Threaded Comments vs Notes, bổ sung Table Alt Text và Check Accessibility.',
    },
    versionUpgradeEn: {
      '2016': 'Uses "Table Tools -> Design" and classic yellow Comments only.',
      '2019': 'Still uses classic yellow Comments and "Table Tools -> Design" in original 2019; adds more Print Gridlines/Headings tasks.',
      '365': 'Standardizes "Table Design", splits Threaded Comments vs Notes, and emphasizes Table Alt Text & Accessibility.',
    },
    sourcePdfHint: 'Tuan 11- Chuong7_Phan tich va to chuc du lieu.pdf',
    extraPdfHints: [
      'Tuan 12- Chuong8_Dinh dang trang in.pdf',
      'Lesson.11.Chapter 7_AnalyzingOrganizingData',
      'Lesson.12.Chapter 8_PageLayout',
    ],
    relatedProjectIds: ['sd_e1_p7'],
  },

  // =========================================================================
  // POWERPOINT: 5 FULL DOMAINS (2016 / 2019 / 365)
  // =========================================================================
  {
    id: 'ppt_ch1_2',
    subject: 'powerpoint',
    weekLabel: 'Chuyên đề 1-2',
    weekLabelEn: 'Topic 1-2',
    chapterCode: 'P-01',
    titleVi: 'Cấu trúc bài thuyết trình, Slide Size, Sections, Reuse Slides & Outline',
    titleEn: 'Presentation Structure, Slide Size, Sections, Reuse Slides & Outlines',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Đổi kích thước Slide (Design -> Slide Size -> Standard 4:3, Widescreen 16:9 hoặc Custom Slide Size) và chọn chính xác Ensure Fit hay Maximize theo đề bài',
      'Tạo slide mới từ nhiều nguồn: New Slide (chọn đúng Layout), Duplicate Selected Slides, Slides from Outline (nhập từ file .docx/.rtf) và Reuse Slides (lấy slide từ file .pptx khác, chú ý ô Keep source formatting)',
      'Tổ chức bài dài bằng Sections (Add Section, Rename Section, Remove Section, Move Section Up/Down) và sắp xếp/ẩn slide (Hide Slide)',
      'Chỉnh sửa văn bản trên Slide: chia Text Box thành nhiều cột (Home -> Paragraph -> Columns), chỉnh Line Spacing, Bullets/Numbering, WordArt và Convert to SmartArt',
      'Chèn Header & Footer cho Slide (Date and time, Slide number, Footer text, Don\'t show on title slide, Apply vs Apply to All) và thêm Speaker Notes / Comments',
    ],
    skillsEn: [
      'Configure Slide Size (4:3, 16:9, or Custom) and select the exact scaling choice (Ensure Fit vs Maximize)',
      'Create slides via New Slide layouts, Duplicate Slides, Slides from Outline (.docx/.rtf), and Reuse Slides (mind Keep source formatting)',
      'Organize decks with Sections (Add, Rename, Reorder, Remove) and hide slides (Hide Slide)',
      'Format slide text: multi-column Text Boxes, Line Spacing, custom Bullets, WordArt, and Convert to SmartArt',
      'Configure Slide Headers & Footers (Date, Slide number, Don\'t show on title slide, Apply vs Apply to All), Speaker Notes, and Comments',
    ],
    ribbonPaths: [
      'Design -> Customize -> Slide Size',
      'Home -> Slides -> New Slide',
      'Home -> Slides -> Section',
      'Home -> Paragraph -> Convert to SmartArt',
      'Insert -> Text -> Header & Footer',
      'View -> Show -> Notes',
    ],
    examTipVi: 'Khi đổi Slide Size sẽ hiện hộp thoại hỏi "Maximize" hay "Ensure Fit" — đọc thật kỹ yêu cầu đề! Ngoài ra ở Insert -> Header & Footer, luôn kiểm tra đề bảo "Apply" (chỉ 1 slide) hay "Apply to All" + có tích "Don\'t show on title slide" không.',
    examTipEn: 'Read carefully whether Slide Size requires "Ensure Fit" or "Maximize", and whether Header & Footer asks for "Apply" vs "Apply to All" (plus "Don\'t show on title slide").',
    versionUpgradeVi: {
      '2016': 'Trọng tâm Slides from Outline, Reuse Slides, Sections, Slide Size và Header/Footer.',
      '2019': 'Bổ sung Summary Zoom, Section Zoom và Slide Zoom trong Insert -> Links -> Zoom.',
      '365': 'Thêm PowerPoint Designer, Reuse Slides hiện đại và Modern Comments.',
    },
    versionUpgradeEn: {
      '2016': 'Focuses on Slides from Outline, Reuse Slides, Sections, Slide Size, and Headers/Footers.',
      '2019': 'Adds Summary Zoom, Section Zoom, and Slide Zoom under Insert -> Zoom.',
      '365': 'Integrates PowerPoint Designer and Modern Comments.',
    },
    sourcePdfHint: 'LY THUYET POW.pdf',
    relatedProjectIds: ['ppt_gm_01'],
  },
  {
    id: 'ppt_ch4_master',
    subject: 'powerpoint',
    weekLabel: 'Chuyên đề 3',
    weekLabelEn: 'Topic 3',
    chapterCode: 'P-02',
    titleVi: 'Themes, Format Background (Transparency) & Slide/Handout/Notes Master',
    titleEn: 'Themes, Format Background (Transparency) & Slide/Handout/Notes Masters',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Áp dụng Themes, Theme Variants (Colors, Fonts, Effects, Background Styles) cho toàn bộ bài hoặc CHỈ các slide đang chọn (chuột phải Theme -> Apply to Selected Slides)',
      'Định dạng nền (Design -> Format Background): Solid/Gradient/Picture or texture fill, chỉnh chính xác Transparency % (VD 60%), chọn Apply to All hay chỉ 1 slide và bật/tắt Hide Background Graphics',
      'Chỉnh sửa Slide Master (View -> Slide Master): phân biệt Slide Master gốc (slide to trên cùng áp dụng cho MỌI slide) với Child Layout (slide con bên dưới); chèn logo, đổi font chủ đề, đổi bullet cấp 1',
      'Tạo Custom Slide Layout trong Slide Master: Insert Layout -> Rename Layout -> Insert Placeholder (Picture/Text/Chart/Media) đúng kích thước & vị trí',
      'Chỉnh sửa Handout Master (bản in nhiều slide/trang) và Notes Master (bản in kèm ghi chú): thêm Header, Footer, Date, Page Number',
    ],
    skillsEn: [
      'Apply Themes and Variants globally or to specific slides only (Right-click Theme -> Apply to Selected Slides)',
      'Format Background (Solid/Gradient/Picture or texture fill): set exact Transparency %, choose Apply to All vs current slide, and toggle Hide Background Graphics',
      'Edit Slide Master (View -> Slide Master): distinguish the top parent Master from individual Child Layouts; add global logos, fonts, and bullet styles',
      'Create Custom Layouts in Slide Master: Insert Layout, Rename, and Insert Placeholders (Picture/Text/Media)',
      'Configure Handout Master and Notes Master headers, footers, dates, and page numbers for printed outputs',
    ],
    ribbonPaths: [
      'Design -> Themes -> Themes',
      'Design -> Themes -> Variants',
      'Design -> Customize -> Format Background',
      'View -> Master Views -> Slide Master',
      'View -> Master Views -> Handout Master',
      'View -> Master Views -> Notes Master',
    ],
    examTipVi: 'Hai điểm dễ nhầm: (1) Trong Slide Master, luôn cuộn thanh trượt lên trên cùng để chọn Slide Master gốc nếu đề yêu cầu áp dụng cho toàn bộ bài thuyết trình; (2) Ở Format Background, sau khi chỉnh Transparency cần kiểm tra đề có yêu cầu bấm "Apply to All" hay không.',
    examTipEn: 'Classic traps: (1) Scroll all the way UP to the top parent Slide Master for deck-wide edits; (2) Always verify whether Format Background should click "Apply to All" or stay on one slide.',
    versionUpgradeVi: {
      '2016': 'Ra cực nhiều về Slide Master, Custom Layout + Placeholder, Handout Master và Format Background Transparency.',
      '2019': 'Giữ nguyên trọng tâm Master Views và Format Background; tăng câu kiểm tra Hide Background Graphics.',
      '365': 'Bổ sung kiểm tra Reading Order trong Slide Master và Design Ideas.',
    },
    versionUpgradeEn: {
      '2016': 'Heavily tests Slide Master, Custom Placeholders, Handout Master, and Background Transparency.',
      '2019': 'Keeps full Master View coverage plus Hide Background Graphics tasks.',
      '365': 'Adds Master Reading Order accessibility checks and PowerPoint Designer.',
    },
    sourcePdfHint: 'LY THUYET POW.pdf',
    relatedProjectIds: ['ppt_gm_02', 'ppt_gm_03'],
  },
  {
    id: 'ppt_ch3_4',
    subject: 'powerpoint',
    weekLabel: 'Chuyên đề 4-5',
    weekLabelEn: 'Topic 4-5',
    chapterCode: 'P-03',
    titleVi: 'Hình ảnh, Shapes (Merge/Align), bảng, biểu đồ, SmartArt, 3D Models & Media',
    titleEn: 'Pictures, Shapes (Merge/Align), Tables, Charts, SmartArt, 3D Models & Media',
    titleViByVersion: {
      '2016': 'Hình ảnh, Shapes (Merge/Align), bảng, biểu đồ, SmartArt & Media',
    },
    titleEnByVersion: {
      '2016': 'Pictures, Shapes (Merge/Align), Tables, Charts, SmartArt & Media',
    },
    versions: ['2016', '2019', '365'],
    skillsVi: [
      {
        byVersion: {
          '2016': 'Định dạng Ảnh (Picture Tools -> Format): Crop to Shape, Crop theo tỷ lệ, Picture Styles, Artistic Effects, Remove Background, Reset Picture, Compress Pictures và Alt Text',
          '2019': 'Định dạng Ảnh (Picture Tools -> Format): Crop to Shape, Crop theo tỷ lệ, Picture Styles, Artistic Effects, Remove Background, Reset Picture, Compress Pictures và Alt Text',
          '365': 'Định dạng Ảnh (Picture Format): Crop to Shape, Crop theo tỷ lệ, Picture Styles, Artistic Effects, Remove Background, Reset Picture, Compress Pictures và Alt Text',
        },
      },
      'Thao tác Shapes nâng cao: Merge Shapes (Union, Combine, Fragment, Intersect, Subtract), Align (Align to Slide vs Align Selected Objects), Distribute Horizontally/Vertically, Group/Ungroup, Rotate/Flip và sắp xếp lớp (Bring Forward/Send Backward/Selection Pane)',
      {
        byVersion: {
          '2016': 'Chèn & định dạng Bảng (Table Tools -> Design/Layout): thêm/xóa/gộp ô, Distribute Rows/Columns, Table Styles (Header Row, Banded Rows, First Column)',
          '2019': 'Chèn & định dạng Bảng (Table Tools -> Design/Layout): thêm/xóa/gộp ô, Distribute Rows/Columns, Table Styles (Header Row, Banded Rows, First Column)',
          '365': 'Chèn & định dạng Bảng (Table Design/Layout): thêm/xóa/gộp ô, Distribute Rows/Columns, Table Styles (Header Row, Banded Rows, First Column)',
        },
      },
      'Chèn Biểu đồ trong PPT (Insert -> Chart), chỉnh sửa/nhập dữ liệu từ Excel (Edit Data in Excel), đổi loại Chart, bật Chart Elements và thêm SmartArt (Add Shape, Promote/Demote, Change Colors)',
      {
        versions: ['2019', '365'],
        byVersion: {
          '2019': 'Chèn 3D Models (đổi 3D Model Views, hiệu ứng Turntable/Swing) & SVG Icons',
          '365': 'Chèn 3D Models (đổi 3D Model Views, hiệu ứng Turntable/Swing), SVG Icons, Stock Images & Cameo (camera trực tiếp)',
        },
      },
      'Chèn Audio/Video (Insert -> Media): Trim Video/Audio (Start/End Time), Fade In/Out, Start (Automatically/In Click Sequence), Play Across Slides, Loop until Stopped, Hide During Show và File -> Info -> Compress Media',
    ],
    skillsEn: [
      'Format Pictures: Crop to Shape, Aspect Ratio, Picture Styles, Artistic Effects, Remove Background, Reset Picture, Compress Pictures, and Alt Text',
      'Master Shapes: Merge Shapes (Union/Combine/Subtract/Intersect), Align (to Slide vs Selected Objects), Distribute, Group/Ungroup, Rotate/Flip, and Selection Pane layering',
      'Build & format Tables: Insert/Delete/Merge cells, Distribute Rows/Columns, and Table Style Options (Header Row, First Column)',
      'Insert Charts, Edit Data in Excel, change chart types/elements, and build/modify SmartArt (Add Shape, Promote/Demote)',
      {
        versions: ['2019', '365'],
        byVersion: {
          '2019': 'Insert & orient 3D Models (3D Views, Turntable/Swing) and SVG Icons',
          '365': 'Insert & orient 3D Models (3D Views, Turntable/Swing), SVG Icons, Stock Images, and Cameo live camera',
        },
      },
      'Configure Audio/Video Playback: Trim Video/Audio, Fade In/Out, Start Automatically, Play Across Slides, Loop, Hide During Show, and Compress Media',
    ],
    ribbonPaths: [
      'Insert -> Illustrations -> Pictures',
      'Insert -> Illustrations -> Shapes',
      { versions: ['2019', '365'], text: 'Insert -> Illustrations -> 3D Models' },
      'Insert -> Illustrations -> Chart',
      'Insert -> Tables -> Table',
      'Insert -> Media -> Video',
      'Home -> Editing -> Selection Pane',
    ],
    examTipVi: 'Lưu ý Align trong PowerPoint: khi chọn từ 2 hình trở lên, mặc định là "Align Selected Objects" — nếu đề yêu cầu căn theo slide (Align Middle/Center to Slide) hãy tích "Align to Slide" trước rồi mới bấm căn. Muốn đưa ảnh về gốc dùng Reset Picture.',
    examTipEn: 'Watch PowerPoint Alignment: with 2+ shapes selected, it defaults to "Align Selected Objects" — explicitly check "Align to Slide" when the prompt asks to align relative to the slide!',
    versionUpgradeVi: {
      '2016': 'Kiểm tra kỹ Merge Shapes, Selection Pane, Align to Slide, Trim Video/Audio, Compress Media và Table/Chart.',
      '2019': 'Bổ sung 3D Models (Views + Turntable/Swing), SVG Icons và tab Draw/Ink!',
      '365': 'Thêm Cameo (khung camera trực tiếp trên slide), Stock Media và đổi tên tab thành Shape Format / Picture Format.',
    },
    versionUpgradeEn: {
      '2016': 'Tests Merge Shapes, Selection Pane, Align to Slide, Media Trim, Compress Media, and Charts.',
      '2019': 'Introduces 3D Models, SVG Icons, and Draw/Ink tools.',
      '365': 'Adds Cameo live camera, Stock Media, and standardized Shape/Picture Format tabs.',
    },
    sourcePdfHint: 'LY THUYET POW.pdf',
    relatedProjectIds: ['ppt_gm_04'],
  },
  {
    id: 'ppt_ch5_8',
    subject: 'powerpoint',
    weekLabel: 'Chuyên đề 6-7',
    weekLabelEn: 'Topic 6-7',
    chapterCode: 'P-04',
    titleVi: 'Transitions (Morph), Animations, Hyperlink & Zoom',
    titleEn: 'Transitions (Morph), Animations, Links & Zoom',
    titleViByVersion: {
      '2016': 'Transitions, Animations, Hyperlink & Action Buttons',
    },
    titleEnByVersion: {
      '2016': 'Transitions, Animations, Hyperlinks & Action Buttons',
    },
    versions: ['2016', '2019', '365'],
    skillsVi: [
      {
        byVersion: {
          '2016': 'Áp dụng Transitions (Fade, Push, Wipe...), Effect Options (From Left/Right...), Sound, Duration, Advance Slide After và phân biệt Apply To All vs chỉ 1 slide',
          '2019': 'Áp dụng Transitions (Fade, Push, Wipe, Morph...), Effect Options (From Left/Right, Morph: Objects/Words/Characters), Sound, Duration, Advance Slide After và phân biệt Apply To All vs chỉ 1 slide',
          '365': 'Áp dụng Transitions (Fade, Push, Wipe, Morph...), Effect Options (Morph: Objects/Words/Characters), Sound, Duration, Advance Slide After và Apply To All vs 1 slide',
        },
      },
      'Áp dụng Animations: Entrance, Emphasis, Exit và Motion Paths (Lines/Arcs/Custom Path), Effect Options (By Paragraph / All at Once / Direction)',
      'Quản lý nhiều hoạt ảnh trên CÙNG 1 đối tượng bằng Add Animation (KHÔNG chọn ở gallery chính!), mở Animation Pane để đổi thứ tự (Reorder), chỉnh Start (On Click / With Previous / After Previous), Duration, Delay và sao chép hiệu ứng bằng Animation Painter',
      'Chèn Hyperlink (tới Slide khác trong bài, Web, File hoặc Email) và nút tương tác Action Buttons (Insert -> Shapes -> Action Buttons: Next, Home, Return)',
      {
        versions: ['2019', '365'],
        text: 'Tạo điều hướng Zoom (Insert -> Links -> Zoom): Summary Zoom (tạo slide mục lục tự động), Section Zoom và Slide Zoom (lưu ý tùy chọn Return to Zoom)',
      },
    ],
    skillsEn: [
      {
        byVersion: {
          '2016': 'Apply Transitions (Fade, Push, Wipe...), Effect Options, Sound, Duration, Advance After, and Apply To All',
          '2019': 'Apply Transitions (Fade, Wipe, Morph...), Effect Options (Objects/Words/Characters for Morph), Sound, Duration, Advance After, and Apply To All',
          '365': 'Apply Transitions (Fade, Wipe, Morph...), Effect Options (Objects/Words/Characters for Morph), Sound, Duration, Advance After, and Apply To All',
        },
      },
      'Apply Entrance, Emphasis, Exit, and Motion Path animations with Effect Options (By Paragraph / Direction)',
      'Stack multiple animations on one object using Add Animation (NOT the main gallery), reorder/time in Animation Pane (With/After Previous, Delay), and copy via Animation Painter',
      'Insert Hyperlinks (slide/web/email) and interactive Action Buttons (Insert -> Shapes -> Action Buttons)',
      {
        versions: ['2019', '365'],
        text: 'Create Summary Zoom, Section Zoom, and Slide Zoom (with Return to Zoom) under Insert -> Links -> Zoom',
      },
    ],
    ribbonPaths: [
      {
        byVersion: {
          '2016': 'Transitions -> Transition to This Slide -> Fade',
          '2019': 'Transitions -> Transition to This Slide -> Morph',
          '365': 'Transitions -> Transition to This Slide -> Morph',
        },
      },
      'Transitions -> Timing -> Apply To All',
      'Animations -> Advanced Animation -> Add Animation',
      'Animations -> Advanced Animation -> Animation Pane',
      'Animations -> Advanced Animation -> Animation Painter',
      { versions: ['2019', '365'], text: 'Insert -> Links -> Zoom' },
      'Insert -> Links -> Action',
    ],
    examTipVi: 'Lỗi dễ mất điểm ở PowerPoint: muốn thêm hiệu ứng thứ 2 (ví dụ vừa Fly In vừa Spin) cho cùng một đối tượng, cần bấm "Add Animation". Nếu chọn trực tiếp trong bảng Animation chính, hiệu ứng cũ sẽ bị thay thế.',
    examTipEn: '#1 PowerPoint fatal error: to add a second animation to the SAME object, ALWAYS click "Add Animation" — clicking the main gallery overwrites the first animation!',
    versionUpgradeVi: {
      '2016': 'Trọng tâm Transition Duration/Apply To All, Add Animation, Motion Paths, Animation Painter và Action Buttons.',
      '2019': 'Morph Transition (Objects/Words/Characters) và Summary/Section/Slide Zoom là câu ăn điểm gần như chắc chắn có!',
      '365': 'Mở rộng Morph kết hợp 3D Models, Ink Replay animation và Zoom tương tác.',
    },
    versionUpgradeEn: {
      '2016': 'Tests Transition timing, Add Animation, Motion Paths, Animation Painter, and Action Buttons.',
      '2019': 'Makes Morph Transition and Summary/Section/Slide Zoom essential skills.',
      '365': 'Pairs Morph with 3D Models, Ink Replay, and interactive Zoom.',
    },
    sourcePdfHint: 'LY THUYET POW.pdf',
    relatedProjectIds: ['ppt_gm_05', 'ppt_gm_06'],
  },
  {
    id: 'ppt_ch6_deliver',
    subject: 'powerpoint',
    weekLabel: 'Chuyên đề 8',
    weekLabelEn: 'Topic 8',
    chapterCode: 'P-05',
    titleVi: 'Trình chiếu (Custom Show), in Handouts, Embed Fonts, kiểm tra & xuất bản',
    titleEn: 'Slide Show Setup, Handouts, Embed Fonts, Inspection & Export',
    versions: ['2016', '2019', '365'],
    skillsVi: [
      'Tạo Custom Slide Show (chỉ trình chiếu danh sách slide nhất định theo thứ tự mới) và cấu hình Set Up Slide Show (Browsed by an individual / Browsed at a kiosk, Loop continuously until Esc, Show without narration/animation)',
      'Sử dụng Rehearse Timings (ghi thời gian chuyển slide), Presenter View và ẩn/hiện slide (Hide Slide)',
      'Thiết lập in ấn chuẩn đề thi MOS (File -> Print): in Handouts (3 Slides có dòng ghi chú / 6 Slides Horizontal), in Notes Pages, in Outline, chế độ màu Grayscale / Pure Black and White, tích chọn Frame Slides / Print Comments / High Quality',
      'Nhúng phông chữ vào file để không lỗi font sang máy khác: File -> Options -> Save -> tích "Embed fonts in the file" (chọn đúng Embed only the characters used hay Embed all characters)',
      {
        byVersion: {
          '2016': 'Kiểm tra trước khi nộp: Properties (Title/Subject/Comments), Inspect Presentation (xóa Comments/Presentation Notes/Off-Slide Content) và Check Accessibility',
          '2019': 'Kiểm tra trước khi nộp: Properties (Title/Subject/Comments), Inspect Presentation (xóa Comments/Presentation Notes/Off-Slide Content) và Review -> Check Accessibility',
          '365': 'Kiểm tra trước khi nộp: Properties (Title/Subject/Comments), Inspect Presentation (xóa Comments/Presentation Notes/Off-Slide Content), Check Accessibility & chỉnh thứ tự đọc bằng Reading Order Pane',
        },
      },
      {
        byVersion: {
          '2016': 'Xuất bản bài thuyết trình (File -> Export): Create PDF/XPS, Create a Video (chọn độ phân giải HD/Full HD, Use Recorded Timings) và Create Handouts (sang Word)',
          '2019': 'Xuất bản bài thuyết trình (File -> Export): Create PDF/XPS, Create a Video (HD/Full HD/4K, Use Recorded Timings) và Create Handouts (sang Word)',
          '365': 'Xuất bản bài thuyết trình (File -> Export): Create PDF/XPS, Create a Video (HD/Full HD/4K, Use Recorded Timings), Create Handouts (sang Word) và Create an Animated GIF',
        },
      },
    ],
    skillsEn: [
      'Create Custom Slide Shows and configure Set Up Slide Show (Kiosk mode, Loop continuously until Esc, Show without animation)',
      'Use Rehearse Timings, Presenter View, and Hide Slide',
      'Configure MOS Print settings: Handouts (3 Slides / 6 Slides Horizontal), Notes Pages, Grayscale / Pure Black and White, Frame Slides, and Print Comments',
      'Embed fonts into the presentation: File -> Options -> Save -> Embed fonts in the file (characters used vs all characters)',
      {
        byVersion: {
          '2016': 'Finalize decks: Properties, Inspect Presentation (remove Notes/Comments/Off-Slide Content), and Check Accessibility',
          '2019': 'Finalize decks: Properties, Inspect Presentation (remove Notes/Comments/Off-Slide Content), and Review -> Check Accessibility',
          '365': 'Finalize decks: Properties, Inspect Presentation (remove Notes/Comments/Off-Slide Content), Check Accessibility, and Reading Order Pane',
        },
      },
      {
        byVersion: {
          '2016': 'Export presentations: PDF/XPS, Create a Video (HD resolution & timings), and Create Handouts',
          '2019': 'Export presentations: PDF/XPS, Create a Video (4K resolution & timings), and Create Handouts',
          '365': 'Export presentations: PDF/XPS, Create a Video (4K resolution & timings), Create Handouts, and Create an Animated GIF',
        },
      },
    ],
    ribbonPaths: [
      'Slide Show -> Start Slide Show -> Custom Slide Show',
      'Slide Show -> Set Up -> Set Up Slide Show',
      'Slide Show -> Set Up -> Rehearse Timings',
      'File -> Info -> Inspect Presentation',
      {
        byVersion: {
          '2016': 'File -> Info -> Check Accessibility',
          '2019': 'Review -> Accessibility -> Check Accessibility',
          '365': 'Review -> Accessibility -> Check Accessibility',
        },
      },
      'File -> Export -> Create a Video',
      'File -> Export -> Create Handouts',
    ],
    examTipVi: '2 câu tủ cực dễ kiếm điểm nếu biết chỗ bấm: (1) "Embed fonts in the file" nằm trong File -> Options -> Save (KHÔNG phải File -> Info!); (2) "Print 3 slides per page in Grayscale with Frame Slides" nằm trong File -> Print -> mục Full Page Slides & Color.',
    examTipEn: 'Two easy points if you know where to click: (1) "Embed fonts in the file" is in File -> Options -> Save; (2) Handouts (3 slides/page), Grayscale, and Frame Slides are all in File -> Print.',
    versionUpgradeVi: {
      '2016': 'Trọng tâm Custom Slide Show, Set Up Slide Show, Handouts 3/6 slides, Grayscale, Embed Fonts và Inspect Presentation.',
      '2019': 'Giữ trọn các mục trên + xuất Video 4K và Check Accessibility.',
      '365': 'Thêm tab Record, Export Animated GIF và Reading Order Pane trong Accessibility.',
    },
    versionUpgradeEn: {
      '2016': 'Tests Custom Slide Show, Set Up Slide Show, Handouts, Grayscale, Embed Fonts, and Inspect Presentation.',
      '2019': 'Keeps all print/delivery objectives plus 4K video export and Check Accessibility.',
      '365': 'Adds the Record tab, Animated GIF export, and Accessibility Reading Order Pane.',
    },
    sourcePdfHint: 'LY THUYET POW.pdf',
    relatedProjectIds: ['ppt_gm_07'],
  },
];

export const VERSION_DIFF_MATRIX: VersionDiffRow[] = [
  {
    id: 'diff_excel_import',
    subject: 'excel',
    topicVi: 'Mã bài thi & nhập file CSV/TXT',
    topicEn: 'Exam Code & CSV / TXT Import',
    v2016Vi: 'Dùng Data -> Get External Data -> From Text (Text Import Wizard 3 bước cổ điển)',
    v2016En: 'Uses legacy 3-step Text Import Wizard (Data -> Get External Data -> From Text)',
    v2019Vi: 'Đổi sang Power Query: Data -> Get & Transform -> From Text/CSV -> Load To',
    v2019En: 'Switches to Power Query: Data -> From Text/CSV -> Load To',
    v365Vi: 'Power Query hiện đại hỗ trợ chọn nhanh Delimiter & Load To ô lệch (offset cell)',
    v365En: 'Modern Power Query supporting fast delimiter picking & offset cell Load To',
  },
  {
    id: 'diff_excel_logic',
    subject: 'excel',
    topicVi: 'Hàm điều kiện & thống kê nhiều nhánh',
    topicEn: 'Multi-branch Logic & Conditional Stats',
    v2016Vi: 'IF lồng nhau, SUMIFS, COUNTIFS, AVERAGEIFS',
    v2016En: 'Nested IF, SUMIFS, COUNTIFS, AVERAGEIFS',
    v2019Vi: 'Thêm IFS, SWITCH, MAXIFS, MINIFS',
    v2019En: 'Adds IFS, SWITCH, MAXIFS, MINIFS',
    v365Vi: 'Đầy đủ IFS, SWITCH, MAXIFS, MINIFS + mảng động UNIQUE, SORT, SORTBY, SEQUENCE',
    v365En: 'Full IFS/SWITCH/MAXIFS/MINIFS + Dynamic Arrays (UNIQUE, SORT, SORTBY, SEQUENCE)',
  },
  {
    id: 'diff_excel_text',
    subject: 'excel',
    topicVi: 'Hàm nối & tách chuỗi văn bản',
    topicEn: 'Text Concatenation & Splitting',
    v2016Vi: 'CONCATENATE(text1, text2, ...) — không nối được cả vùng ô',
    v2016En: 'CONCATENATE(text1, text2, ...) — no range support',
    v2019Vi: 'Thêm CONCAT (nối vùng) và TEXTJOIN (nối có dấu ngăn cách, bỏ ô trống)',
    v2019En: 'Adds CONCAT (range support) & TEXTJOIN (delimiter + ignore empty)',
    v365Vi: 'Tập trung CONCAT, TEXTJOIN (Excel 365 thực tế có thêm TEXTSPLIT, TEXTBEFORE, TEXTAFTER)',
    v365En: 'Focuses on CONCAT & TEXTJOIN (Excel 365 also adds TEXTSPLIT, TEXTBEFORE, TEXTAFTER)',
  },
  {
    id: 'diff_excel_lookup',
    subject: 'excel',
    topicVi: 'Hàm dò tìm (Lookup - Mở rộng/Expert)',
    topicEn: 'Lookup Functions (Extended/Expert)',
    v2016Vi: 'VLOOKUP, HLOOKUP, INDEX + MATCH',
    v2016En: 'VLOOKUP, HLOOKUP, INDEX + MATCH',
    v2019Vi: 'VLOOKUP, HLOOKUP, INDEX + MATCH (chưa có XLOOKUP)',
    v2019En: 'VLOOKUP, HLOOKUP, INDEX + MATCH (no XLOOKUP)',
    v365Vi: 'Thêm XLOOKUP & XMATCH (dò trái/phải, có giá trị mặc định nếu không thấy) + FILTER',
    v365En: 'Adds XLOOKUP & XMATCH (bidirectional + if_not_found) + FILTER',
  },
  {
    id: 'diff_excel_comments',
    subject: 'excel',
    topicVi: 'Ghi chú ô (Comments vs Notes)',
    topicEn: 'Cell Annotations (Comments vs Notes)',
    v2016Vi: 'Chỉ có 1 loại Comment hộp màu vàng cổ điển',
    v2016En: 'Legacy yellow Comment boxes only',
    v2019Vi: 'Vẫn chỉ có 1 loại Comment hộp màu vàng cổ điển (chưa tách Threaded Comments)',
    v2019En: 'Still uses classic yellow Comments only (no native Threaded Comments split)',
    v365Vi: 'Tách rõ New Comment (hội thoại có Reply, @mentions, Resolve) và New Note (hộp vàng cũ)',
    v365En: 'Splits into New Comment (threaded replies, @mentions, Resolve) and New Note (legacy yellow box)',
  },
  {
    id: 'diff_excel_charts',
    subject: 'excel',
    topicVi: 'Biểu đồ & tên tab ngữ cảnh Excel',
    topicEn: 'Charts & Contextual Tabs',
    v2016Vi: 'Nhóm tab "Table Tools -> Design", "Chart Tools -> Design/Format"; Treemap, Sunburst, Waterfall',
    v2016En: '"Table Tools -> Design", "Chart Tools -> Design/Format"; Treemap, Sunburst, Waterfall',
    v2019Vi: 'Thêm Funnel Chart & Map Chart; bản 2019 gốc vẫn dùng nhóm "Table Tools / Chart Tools"',
    v2019En: 'Adds Funnel & Filled Map charts; original 2019 retains "Table Tools / Chart Tools" headers',
    v365Vi: 'Chuẩn hóa tab đứng riêng "Table Design / Chart Design"; thêm Sheet Views & Alt Text Accessibility',
    v365En: 'Standardizes standalone "Table Design / Chart Design" tabs; adds Sheet Views & Accessibility Alt Text',
  },
  {
    id: 'diff_word_refs',
    subject: 'word',
    topicVi: 'Mã bài thi, tham chiếu & font mặc định',
    topicEn: 'Exam Code, References & Default Font',
    v2016Vi: 'Font mặc định Calibri; thi kỹ Manage Sources, Citations & Bibliography, TOC, Footnote/Endnote',
    v2016En: 'Calibri default font; heavily tests Citations & Bibliography, TOC, Footnotes/Endnotes',
    v2019Vi: 'Font Calibri; giảm Citations, tăng Check Accessibility trực tiếp trên tab Review',
    v2019En: 'Calibri font; reduces Citations, adds prominent Review -> Check Accessibility',
    v365Vi: 'Đổi font mặc định sang Aptos; bỏ phần Citations/Bibliography, tập trung TOC, Footnote/Endnote & Accessibility',
    v365En: 'Switches default font to Aptos; drops Citations/Bibliography, focuses on TOC, Footnotes & Accessibility',
  },
  {
    id: 'diff_word_graphics',
    subject: 'word',
    topicVi: 'Đồ họa, tab ngữ cảnh & Alt Text',
    topicEn: 'Graphics, Contextual Tabs & Alt Text',
    v2016Vi: 'Pictures, Shapes, SmartArt. Alt Text nằm sâu trong Format Picture (Title + Description); nhóm tab Picture Tools',
    v2016En: 'Alt Text nested in Format Picture pane (Title + Description); Picture Tools contextual header',
    v2019Vi: 'Thêm SVG Icons & 3D Models. Nút Alt Text đưa ra Ribbon (1 ô Description); bản 2019 gốc vẫn dùng Picture Tools',
    v2019En: 'Adds SVG Icons, 3D Models & Ribbon Alt Text button; original 2019 keeps Picture Tools header',
    v365Vi: 'Chuẩn hóa tab đứng riêng Picture Format / Shape Format; thêm Stock Images & Check Accessibility',
    v365En: 'Standardizes standalone Picture Format / Shape Format tabs; adds Stock Images & Check Accessibility',
  },
  {
    id: 'diff_word_review',
    subject: 'word',
    topicVi: 'Soát lỗi & bình luận (Comments)',
    topicEn: 'Proofing & Modern Comments',
    v2016Vi: 'Spelling & Grammar cổ điển; Comments dạng bóng thoại cũ (gõ là lưu)',
    v2016En: 'Classic Spelling & Grammar; legacy margin comments',
    v2019Vi: 'Thêm Read Aloud, Learning Tools, Accessibility Checker',
    v2019En: 'Adds Read Aloud, Learning Tools, Accessibility Checker',
    v365Vi: 'Microsoft Editor (chấm điểm văn phong) & Modern Comments (BẮT BUỘC bấm Post / Ctrl+Enter)',
    v365En: 'Microsoft Editor pane & Modern Comments (must click Post / Ctrl+Enter to save)',
  },
  {
    id: 'diff_ppt_transitions',
    subject: 'powerpoint',
    topicVi: 'Mã bài thi, chuyển cảnh Morph & Zoom',
    topicEn: 'Exam Code, Morph Transition & Zoom',
    v2016Vi: 'Transitions cơ bản (Fade, Push, Wipe...), Hyperlink & Action Buttons (chưa có Morph/Zoom chuẩn)',
    v2016En: 'Standard Transitions, Hyperlinks & Action Buttons (no standard Morph/Zoom)',
    v2019Vi: 'Thêm Morph Transition (Objects/Words/Chars) & Summary / Section / Slide Zoom',
    v2019En: 'Adds Morph Transition (Objects/Words/Chars) & Summary / Section / Slide Zoom',
    v365Vi: 'Đầy đủ Morph, Zoom, Cameo (camera trực tiếp) & tab Record riêng',
    v365En: 'Full Morph, Zoom, Cameo live camera & dedicated Record tab',
  },
  {
    id: 'diff_ppt_3d',
    subject: 'powerpoint',
    topicVi: '3D Models, Reading Order & xuất bản',
    topicEn: '3D Models, Reading Order & Export',
    v2016Vi: 'Chưa có 3D Models và tab Draw chuẩn; xuất PDF / Video HD / Handouts Word; Record nằm trong Slide Show',
    v2016En: 'No 3D Models or standard Draw tab; exports PDF/HD Video/Word Handouts; Record under Slide Show',
    v2019Vi: 'Thêm 3D Models (Turntable/Swing), SVG Icons, Ink Replay, xuất Video 4K',
    v2019En: 'Adds 3D Models (Turntable/Swing), SVG Icons, Ink Replay, and 4K Video export',
    v365Vi: 'Đầy đủ 3D Models, PowerPoint Designer, Export Animated GIF & Reading Order Pane (Accessibility)',
    v365En: 'Full 3D Models, Designer, Export Animated GIF & Accessibility Reading Order Pane',
  },
];
