import type { MosSubject, MosVersion } from '../lib/tauri';

export interface RibbonGroupDef {
  name: string;
  commands: string[];
}

export interface RibbonTabDef {
  name: string;
  groups: RibbonGroupDef[];
}

export interface RibbonChallenge {
  id: string;
  subject: MosSubject;
  versions?: MosVersion[];
  promptVi: string;
  promptEn: string;
  targetTab: string;
  targetGroup: string;
  targetCommand: string;
  tipVi: string;
  tipEn: string;
}

export function getOfficeRibbonTabs(
  subject: MosSubject,
  version: MosVersion = '365'
): RibbonTabDef[] {
  return OFFICE_RIBBONS[subject]
    .map((tab) => {
      let groups = tab.groups.map((grp) => ({ ...grp, commands: [...grp.commands] }));

      if (subject === 'word') {
        if (tab.name === 'File' && version === '2016') {
          groups = groups.map((g) =>
            g.name === 'Info' ? { ...g, commands: [...g.commands, 'Check Accessibility'] } : g
          );
        } else if (tab.name === 'Insert' && version === '2016') {
          groups = groups.map((g) =>
            g.name === 'Illustrations'
              ? { ...g, commands: g.commands.filter((c) => c !== 'Icons') }
              : g
          );
        } else if (tab.name === 'References' && version === '365') {
          groups = groups.filter((g) => g.name !== 'Citations');
        } else if (tab.name === 'Review') {
          groups = groups
            .filter((g) => !(version === '2016' && g.name === 'Accessibility'))
            .map((g) =>
              g.name === 'Proofing'
                ? {
                    ...g,
                    commands: g.commands.map((c) =>
                      c === 'Editor' && version !== '365' ? 'Spelling & Grammar' : c
                    ),
                  }
                : g
            );
        }
      } else if (subject === 'excel') {
        if (tab.name === 'Data' && version === '2016') {
          groups = groups.map((g) =>
            g.name === 'Get & Transform'
              ? { name: 'Get External Data', commands: ['From Text'] }
              : g
          );
        }
      } else if (subject === 'powerpoint') {
        if (tab.name === 'File' && version === '2016') {
          groups = groups.map((g) =>
            g.name === 'Info' ? { ...g, commands: [...g.commands, 'Check Accessibility'] } : g
          );
        } else if (tab.name === 'Insert' && version === '2016') {
          groups = groups.map((g) => {
            if (g.name === 'Illustrations') {
              return {
                ...g,
                commands: g.commands.filter((c) => c !== 'Icons' && c !== '3D Models'),
              };
            }
            if (g.name === 'Links') {
              return { ...g, commands: g.commands.filter((c) => c !== 'Zoom') };
            }
            return g;
          });
        } else if (tab.name === 'Transitions' && version === '2016') {
          groups = groups.map((g) =>
            g.name === 'Transition to This Slide'
              ? { ...g, commands: g.commands.filter((c) => c !== 'Morph') }
              : g
          );
        } else if (tab.name === 'Review' && version === '2016') {
          groups = groups.filter((g) => g.name !== 'Accessibility');
        }
      }

      return { name: tab.name, groups };
    })
    .filter((tab) => tab.groups.length > 0);
}

export const OFFICE_RIBBONS: Record<MosSubject, RibbonTabDef[]> = {
  word: [
    {
      name: 'File',
      groups: [
        { name: 'Info', commands: ['Properties', 'Inspect Document', 'Protect Document'] },
        { name: 'Export', commands: ['Save As PDF', 'Options'] },
      ],
    },
    {
      name: 'Home',
      groups: [
        { name: 'Font', commands: ['Bold', 'Change Case', 'Clear Formatting'] },
        { name: 'Paragraph', commands: ['Bullets', 'Numbering', 'Line Spacing', 'Show/Hide'] },
        { name: 'Styles', commands: ['Normal', 'Heading 1', 'Heading 2'] },
        { name: 'Editing', commands: ['Find', 'Replace', 'Select'] },
      ],
    },
    {
      name: 'Insert',
      groups: [
        { name: 'Pages', commands: ['Cover Page', 'Page Break'] },
        { name: 'Tables', commands: ['Table'] },
        { name: 'Illustrations', commands: ['Pictures', 'Shapes', 'Icons', 'SmartArt'] },
        { name: 'Links', commands: ['Link', 'Bookmark', 'Cross-reference'] },
        { name: 'Header & Footer', commands: ['Header', 'Footer', 'Page Number'] },
        { name: 'Text', commands: ['Text Box', 'Drop Cap', 'Object (Text from File)'] },
      ],
    },
    {
      name: 'Design',
      groups: [
        { name: 'Document Formatting', commands: ['Themes', 'Style Sets', 'Colors'] },
        { name: 'Page Background', commands: ['Watermark', 'Page Color', 'Page Borders'] },
      ],
    },
    {
      name: 'Layout',
      groups: [
        { name: 'Page Setup', commands: ['Margins', 'Orientation', 'Size', 'Columns', 'Breaks'] },
        { name: 'Paragraph', commands: ['Indent', 'Spacing Before/After'] },
      ],
    },
    {
      name: 'References',
      groups: [
        { name: 'Table of Contents', commands: ['Table of Contents', 'Update Table'] },
        { name: 'Footnotes', commands: ['Insert Footnote', 'Insert Endnote'] },
        { name: 'Citations', commands: ['Insert Citation', 'Bibliography'] },
        { name: 'Captions', commands: ['Insert Caption'] },
      ],
    },
    {
      name: 'Review',
      groups: [
        { name: 'Proofing', commands: ['Editor', 'Word Count'] },
        { name: 'Accessibility', commands: ['Check Accessibility'] },
        { name: 'Comments', commands: ['New Comment', 'Delete Comment'] },
        { name: 'Tracking', commands: ['Track Changes', 'Accept / Reject'] },
      ],
    },
  ],
  excel: [
    {
      name: 'File',
      groups: [
        { name: 'Info', commands: ['Properties', 'Inspect Workbook', 'Protect Workbook'] },
        { name: 'Print', commands: ['Print Settings', 'Export PDF'] },
      ],
    },
    {
      name: 'Home',
      groups: [
        { name: 'Clipboard', commands: ['Paste Special', 'Format Painter'] },
        { name: 'Alignment', commands: ['Wrap Text', 'Merge & Center'] },
        { name: 'Number', commands: ['Accounting', 'Percent', 'Custom Format'] },
        { name: 'Styles', commands: ['Conditional Formatting', 'Format as Table', 'Cell Styles'] },
        { name: 'Cells', commands: ['Insert', 'Delete', 'Format'] },
      ],
    },
    {
      name: 'Insert',
      groups: [
        { name: 'Tables', commands: ['PivotTable', 'Table'] },
        { name: 'Charts', commands: ['Recommended Charts', 'Column Chart', 'Pie Chart'] },
        { name: 'Sparklines', commands: ['Line Sparkline', 'Column Sparkline'] },
        { name: 'Links', commands: ['Link'] },
      ],
    },
    {
      name: 'Page Layout',
      groups: [
        { name: 'Page Setup', commands: ['Margins', 'Orientation', 'Print Area', 'Print Titles'] },
        { name: 'Scale to Fit', commands: ['Width: 1 Page', 'Height: Auto'] },
        { name: 'Sheet Options', commands: ['Gridlines', 'Headings'] },
      ],
    },
    {
      name: 'Formulas',
      groups: [
        { name: 'Function Library', commands: ['AutoSum', 'Logical', 'Text', 'Lookup & Reference'] },
        { name: 'Defined Names', commands: ['Name Manager', 'Define Name', 'Create from Selection'] },
        { name: 'Formula Auditing', commands: ['Show Formulas', 'Trace Precedents'] },
      ],
    },
    {
      name: 'Data',
      groups: [
        { name: 'Get & Transform', commands: ['From Text/CSV'] },
        { name: 'Sort & Filter', commands: ['Sort', 'Filter'] },
        { name: 'Data Tools', commands: ['Text to Columns', 'Flash Fill', 'Remove Duplicates'] },
      ],
    },
    {
      name: 'View',
      groups: [
        { name: 'Workbook Views', commands: ['Normal', 'Page Break Preview'] },
        { name: 'Window', commands: ['Freeze Panes', 'Split'] },
      ],
    },
  ],
  powerpoint: [
    {
      name: 'File',
      groups: [
        { name: 'Info', commands: ['Properties', 'Inspect Presentation'] },
        { name: 'Export', commands: ['Create a Video', 'Create Handouts'] },
      ],
    },
    {
      name: 'Home',
      groups: [
        { name: 'Slides', commands: ['New Slide', 'Layout', 'Section'] },
        { name: 'Paragraph', commands: ['Bullets', 'Columns', 'Convert to SmartArt'] },
        { name: 'Editing', commands: ['Replace', 'Selection Pane'] },
      ],
    },
    {
      name: 'Insert',
      groups: [
        { name: 'Tables', commands: ['Table'] },
        { name: 'Illustrations', commands: ['Pictures', 'Shapes', 'Icons', '3D Models', 'SmartArt', 'Chart'] },
        { name: 'Links', commands: ['Zoom', 'Link', 'Action'] },
        { name: 'Text', commands: ['Text Box', 'Header & Footer'] },
        { name: 'Media', commands: ['Video', 'Audio'] },
      ],
    },
    {
      name: 'Design',
      groups: [
        { name: 'Themes', commands: ['Themes', 'Variants'] },
        { name: 'Customize', commands: ['Slide Size', 'Format Background'] },
      ],
    },
    {
      name: 'Transitions',
      groups: [
        { name: 'Transition to This Slide', commands: ['None', 'Morph', 'Fade', 'Push', 'Effect Options'] },
        { name: 'Timing', commands: ['Sound', 'Duration', 'Apply To All'] },
      ],
    },
    {
      name: 'Animations',
      groups: [
        { name: 'Animation', commands: ['Fade', 'Fly In', 'Wipe', 'Effect Options'] },
        { name: 'Advanced Animation', commands: ['Add Animation', 'Animation Pane', 'Animation Painter'] },
        { name: 'Timing', commands: ['Start', 'Duration', 'Delay'] },
      ],
    },
    {
      name: 'Slide Show',
      groups: [
        { name: 'Start Slide Show', commands: ['From Beginning', 'Custom Slide Show'] },
        { name: 'Set Up', commands: ['Set Up Slide Show', 'Hide Slide', 'Rehearse Timings'] },
      ],
    },
    {
      name: 'Review',
      groups: [
        { name: 'Accessibility', commands: ['Check Accessibility'] },
        { name: 'Comments', commands: ['New Comment'] },
      ],
    },
    {
      name: 'View',
      groups: [
        { name: 'Master Views', commands: ['Slide Master', 'Handout Master', 'Notes Master'] },
        { name: 'Show', commands: ['Ruler', 'Gridlines', 'Notes'] },
      ],
    },
  ],
};

export const RIBBON_CHALLENGES: RibbonChallenge[] = [
  {
    id: 'rc_w1',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh trên thanh Ribbon để chèn Watermark ("DRAFT") chìm dưới nền trang.',
    promptEn: 'Click the exact Ribbon command to insert a "DRAFT" page Watermark.',
    targetTab: 'Design',
    targetGroup: 'Page Background',
    targetCommand: 'Watermark',
    tipVi: 'Watermark luôn đi cùng Page Color và Page Borders trong Design -> Page Background.',
    tipEn: 'Watermark sits with Page Color and Page Borders under Design -> Page Background.',
  },
  {
    id: 'rc_w2',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để chèn nội dung từ một file Word khác (Text from File) vào vị trí con trỏ.',
    promptEn: 'Click the command to insert text from another file directly at the cursor.',
    targetTab: 'Insert',
    targetGroup: 'Text',
    targetCommand: 'Object (Text from File)',
    tipVi: 'Insert -> nhóm Text -> Object -> Text from File.',
    tipEn: 'Insert -> Text group -> Object -> Text from File.',
  },
  {
    id: 'rc_w3',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để chèn chữ hoa thả rơi Drop Cap cho đầu đoạn văn.',
    promptEn: 'Click the Ribbon button to add a Drop Cap at the start of a paragraph.',
    targetTab: 'Insert',
    targetGroup: 'Text',
    targetCommand: 'Drop Cap',
    tipVi: 'Insert -> nhóm Text -> Drop Cap.',
    tipEn: 'Insert -> Text group -> Drop Cap.',
  },
  {
    id: 'rc_w4',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để chèn Mục lục tự động (Table of Contents).',
    promptEn: 'Click the Ribbon command to insert an Automatic Table of Contents.',
    targetTab: 'References',
    targetGroup: 'Table of Contents',
    targetCommand: 'Table of Contents',
    tipVi: 'References -> nhóm Table of Contents (góc trái đầu tiên).',
    tipEn: 'References -> Table of Contents group.',
  },
  {
    id: 'rc_w5',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để bật theo dõi chỉnh sửa (Track Changes).',
    promptEn: 'Click the Ribbon button to enable Track Changes.',
    targetTab: 'Review',
    targetGroup: 'Tracking',
    targetCommand: 'Track Changes',
    tipVi: 'Review -> Tracking -> Track Changes (Ctrl + Shift + E).',
    tipEn: 'Review -> Tracking -> Track Changes.',
  },
  {
    id: 'rc_e1',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để lặp lại dòng tiêu đề 1 trên MỌI trang giấy khi IN.',
    promptEn: 'Click the command to repeat Row 1 at the top of every printed page.',
    targetTab: 'Page Layout',
    targetGroup: 'Page Setup',
    targetCommand: 'Print Titles',
    tipVi: 'Đừng nhầm với Freeze Panes! Lặp khi in bắt buộc dùng Page Layout -> Print Titles.',
    tipEn: 'Not Freeze Panes! Printed repeating rows require Page Layout -> Print Titles.',
  },
  {
    id: 'rc_e2',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để hiển thị toàn bộ công thức trên trang tính thay vì kết quả.',
    promptEn: 'Click the command to show all formulas instead of calculated values.',
    targetTab: 'Formulas',
    targetGroup: 'Formula Auditing',
    targetCommand: 'Show Formulas',
    tipVi: 'Formulas -> Formula Auditing -> Show Formulas (phím tắt Ctrl + `).',
    tipEn: 'Formulas -> Formula Auditing -> Show Formulas (Ctrl + `).',
  },
  {
    id: 'rc_e3',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để đặt tên vùng dữ liệu (Defined Name) cho vùng đang chọn.',
    promptEn: 'Click the command to create a Defined Name for the selected range.',
    targetTab: 'Formulas',
    targetGroup: 'Defined Names',
    targetCommand: 'Define Name',
    tipVi: 'Formulas -> Defined Names -> Define Name.',
    tipEn: 'Formulas -> Defined Names -> Define Name.',
  },
  {
    id: 'rc_e4',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để chèn biểu đồ thu nhỏ dạng đường (Line Sparkline) trong ô tính.',
    promptEn: 'Click the command to insert inline Line Sparklines.',
    targetTab: 'Insert',
    targetGroup: 'Sparklines',
    targetCommand: 'Line Sparkline',
    tipVi: 'Insert -> nhóm Sparklines -> Line.',
    tipEn: 'Insert -> Sparklines -> Line.',
  },
  {
    id: 'rc_e5',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để cố định dòng tiêu đề trên cùng khi cuộn màn hình.',
    promptEn: 'Click the command to keep the top row visible while scrolling.',
    targetTab: 'View',
    targetGroup: 'Window',
    targetCommand: 'Freeze Panes',
    tipVi: 'View -> Window -> Freeze Panes -> Freeze Top Row.',
    tipEn: 'View -> Window -> Freeze Panes -> Freeze Top Row.',
  },
  {
    id: 'rc_p1',
    subject: 'powerpoint',
    versions: ['2019', '365'],
    promptVi: 'Bấm đúng nút lệnh để áp dụng hiệu ứng chuyển trang Morph (chuẩn MOS 2019 / 365).',
    promptEn: 'Click the command to apply the Morph slide transition (MOS 2019 / 365).',
    targetTab: 'Transitions',
    targetGroup: 'Transition to This Slide',
    targetCommand: 'Morph',
    tipVi: 'Transitions -> nhóm Transition to This Slide -> Morph.',
    tipEn: 'Transitions -> Transition to This Slide -> Morph.',
  },
  {
    id: 'rc_p2',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để thêm hiệu ứng hoạt ảnh THỨ 2 cho đối tượng mà không ghi đè hiệu ứng cũ.',
    promptEn: 'Click the command to add a SECOND animation without replacing the existing one.',
    targetTab: 'Animations',
    targetGroup: 'Advanced Animation',
    targetCommand: 'Add Animation',
    tipVi: 'Luôn bấm Animations -> Advanced Animation -> Add Animation!',
    tipEn: 'Always click Animations -> Advanced Animation -> Add Animation!',
  },
  {
    id: 'rc_p3',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để chuyển kích thước bài thuyết trình sang Widescreen (16:9).',
    promptEn: 'Click the command to switch presentation dimensions to Widescreen (16:9).',
    targetTab: 'Design',
    targetGroup: 'Customize',
    targetCommand: 'Slide Size',
    tipVi: 'Design -> nhóm Customize -> Slide Size.',
    tipEn: 'Design -> Customize -> Slide Size.',
  },
  {
    id: 'rc_p4',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để tạo kịch bản trình chiếu riêng (Custom Slide Show).',
    promptEn: 'Click the command to build a Custom Slide Show.',
    targetTab: 'Slide Show',
    targetGroup: 'Start Slide Show',
    targetCommand: 'Custom Slide Show',
    tipVi: 'Slide Show -> Start Slide Show -> Custom Slide Show.',
    tipEn: 'Slide Show -> Start Slide Show -> Custom Slide Show.',
  },
  {
    id: 'rc_p5',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để chỉnh sửa Header/Footer cho bản in phát tay (Handouts).',
    promptEn: 'Click the command to edit Headers and Footers on printed Handouts.',
    targetTab: 'View',
    targetGroup: 'Master Views',
    targetCommand: 'Handout Master',
    tipVi: 'View -> Master Views -> Handout Master.',
    tipEn: 'View -> Master Views -> Handout Master.',
  },
  // Word (bổ sung W6-W12)
  {
    id: 'rc_w6',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để kiểm tra và xóa thông tin ẩn, thuộc tính cá nhân trong tài liệu (Document Inspector).',
    promptEn: 'Click the command to inspect the document for hidden properties or personal information.',
    targetTab: 'File',
    targetGroup: 'Info',
    targetCommand: 'Inspect Document',
    tipVi: 'File -> Info -> Check for Issues -> Inspect Document.',
    tipEn: 'File -> Info -> Inspect Document.',
  },
  {
    id: 'rc_w7',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để tạo dấu trang (Bookmark) đánh dấu vị trí cho Hyperlink/Cross-reference.',
    promptEn: 'Click the command to insert a Bookmark at the current cursor position.',
    targetTab: 'Insert',
    targetGroup: 'Links',
    targetCommand: 'Bookmark',
    tipVi: 'Insert -> nhóm Links -> Bookmark.',
    tipEn: 'Insert -> Links -> Bookmark.',
  },
  {
    id: 'rc_w8',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để ngắt trang hoặc ngắt Section (Page Breaks / Section Breaks).',
    promptEn: 'Click the command to insert a Page Break or Section Break.',
    targetTab: 'Layout',
    targetGroup: 'Page Setup',
    targetCommand: 'Breaks',
    tipVi: 'Layout -> nhóm Page Setup -> Breaks.',
    tipEn: 'Layout -> Page Setup -> Breaks.',
  },
  {
    id: 'rc_w9',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để đóng khung viền bao quanh toàn bộ trang (Page Borders).',
    promptEn: 'Click the command to add or customize Page Borders.',
    targetTab: 'Design',
    targetGroup: 'Page Background',
    targetCommand: 'Page Borders',
    tipVi: 'Design -> nhóm Page Background -> Page Borders.',
    tipEn: 'Design -> Page Background -> Page Borders.',
  },
  {
    id: 'rc_w10',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để chèn chú thích cuối trang (Footnote).',
    promptEn: 'Click the command to insert a Footnote at the bottom of the page.',
    targetTab: 'References',
    targetGroup: 'Footnotes',
    targetCommand: 'Insert Footnote',
    tipVi: 'References -> nhóm Footnotes -> Insert Footnote.',
    tipEn: 'References -> Footnotes -> Insert Footnote.',
  },
  {
    id: 'rc_w11',
    subject: 'word',
    promptVi: 'Bấm đúng nút lệnh để gắn nhãn chú thích (Caption) cho hình ảnh hoặc bảng biểu.',
    promptEn: 'Click the command to insert a Caption for an image or table.',
    targetTab: 'References',
    targetGroup: 'Captions',
    targetCommand: 'Insert Caption',
    tipVi: 'References -> nhóm Captions -> Insert Caption.',
    tipEn: 'References -> Captions -> Insert Caption.',
  },
  {
    id: 'rc_w12',
    subject: 'word',
    versions: ['2019', '365'],
    promptVi: 'Bấm đúng nút lệnh để kiểm tra khả năng truy cập (Accessibility) trên tab Review (MOS 2019 / 365).',
    promptEn: 'Click the command to run Check Accessibility from the Review tab (MOS 2019 / 365).',
    targetTab: 'Review',
    targetGroup: 'Accessibility',
    targetCommand: 'Check Accessibility',
    tipVi: 'Review -> nhóm Accessibility -> Check Accessibility.',
    tipEn: 'Review -> Accessibility -> Check Accessibility.',
  },
  // Excel (bổ sung E6-E12)
  {
    id: 'rc_e6',
    subject: 'excel',
    versions: ['2019', '365'],
    promptVi: 'Bấm đúng nút lệnh để nhập dữ liệu ngoài từ file văn bản .txt hoặc .csv vào trang tính.',
    promptEn: 'Click the command to import external data from a .txt or .csv file.',
    targetTab: 'Data',
    targetGroup: 'Get & Transform',
    targetCommand: 'From Text/CSV',
    tipVi: 'Data -> nhóm Get & Transform -> From Text/CSV.',
    tipEn: 'Data -> Get & Transform -> From Text/CSV.',
  },
  {
    id: 'rc_e6_2016',
    subject: 'excel',
    versions: ['2016'],
    promptVi: 'Bấm đúng nút lệnh để nhập dữ liệu ngoài từ file văn bản .txt hoặc .csv bằng Text Import Wizard.',
    promptEn: 'Click the command to import external data from a .txt or .csv file using the Text Import Wizard.',
    targetTab: 'Data',
    targetGroup: 'Get External Data',
    targetCommand: 'From Text',
    tipVi: 'Trên Excel 2016: Data -> nhóm Get External Data -> From Text.',
    tipEn: 'In Excel 2016: Data -> Get External Data -> From Text.',
  },
  {
    id: 'rc_e7',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để áp dụng định dạng có điều kiện (Conditional Formatting) cho vùng ô.',
    promptEn: 'Click the command to apply Conditional Formatting to a cell range.',
    targetTab: 'Home',
    targetGroup: 'Styles',
    targetCommand: 'Conditional Formatting',
    tipVi: 'Home -> nhóm Styles -> Conditional Formatting.',
    tipEn: 'Home -> Styles -> Conditional Formatting.',
  },
  {
    id: 'rc_e8',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để lọc và xóa các dòng dữ liệu trùng lặp trong bảng.',
    promptEn: 'Click the command to remove duplicate rows from a table or range.',
    targetTab: 'Data',
    targetGroup: 'Data Tools',
    targetCommand: 'Remove Duplicates',
    tipVi: 'Data -> nhóm Data Tools -> Remove Duplicates.',
    tipEn: 'Data -> Data Tools -> Remove Duplicates.',
  },
  {
    id: 'rc_e9',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để dán đặc biệt (chỉ dán giá trị Values, công thức hoặc chuyển vị Transpose).',
    promptEn: 'Click the command to open Paste Special (Values, Formulas, Transpose).',
    targetTab: 'Home',
    targetGroup: 'Clipboard',
    targetCommand: 'Paste Special',
    tipVi: 'Home -> nhóm Clipboard -> mũi tên dưới Paste -> Paste Special.',
    tipEn: 'Home -> Clipboard -> Paste Special.',
  },
  {
    id: 'rc_e10',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để chuyển vùng dữ liệu thường thành Excel Table chính thức (Ctrl+T).',
    promptEn: 'Click the command to convert a data range into a structured Excel Table.',
    targetTab: 'Insert',
    targetGroup: 'Tables',
    targetCommand: 'Table',
    tipVi: 'Insert -> nhóm Tables -> Table.',
    tipEn: 'Insert -> Tables -> Table.',
  },
  {
    id: 'rc_e11',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để bật/tắt hiển thị hoặc in đường lưới ô (Gridlines).',
    promptEn: 'Click the command to toggle Gridlines view or print settings.',
    targetTab: 'Page Layout',
    targetGroup: 'Sheet Options',
    targetCommand: 'Gridlines',
    tipVi: 'Page Layout -> nhóm Sheet Options -> Gridlines.',
    tipEn: 'Page Layout -> Sheet Options -> Gridlines.',
  },
  {
    id: 'rc_e12',
    subject: 'excel',
    promptVi: 'Bấm đúng nút lệnh để xem trước và kéo ranh giới ngắt trang in (Page Break Preview).',
    promptEn: 'Click the command to switch to Page Break Preview before printing.',
    targetTab: 'View',
    targetGroup: 'Workbook Views',
    targetCommand: 'Page Break Preview',
    tipVi: 'View -> nhóm Workbook Views -> Page Break Preview.',
    tipEn: 'View -> Workbook Views -> Page Break Preview.',
  },
  // PowerPoint (bổ sung P6-P12)
  {
    id: 'rc_p6',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để đổi màu nền, Gradient hoặc chèn ảnh nền cho slide.',
    promptEn: 'Click the command to format the slide background (Solid, Gradient, Picture).',
    targetTab: 'Design',
    targetGroup: 'Customize',
    targetCommand: 'Format Background',
    tipVi: 'Design -> nhóm Customize -> Format Background.',
    tipEn: 'Design -> Customize -> Format Background.',
  },
  {
    id: 'rc_p7',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để mở Slide Master chỉnh sửa bố cục, font hoặc chèn logo chung cho cả bài.',
    promptEn: 'Click the command to open Slide Master view for global slide layout edits.',
    targetTab: 'View',
    targetGroup: 'Master Views',
    targetCommand: 'Slide Master',
    tipVi: 'View -> nhóm Master Views -> Slide Master.',
    tipEn: 'View -> Master Views -> Slide Master.',
  },
  {
    id: 'rc_p8',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để mở bảng quản lý lớp đối tượng (chọn, ẩn/hiện hoặc sắp thứ tự đè lên nhau).',
    promptEn: 'Click the command to open Selection Pane to reorder or select overlapping objects.',
    targetTab: 'Home',
    targetGroup: 'Editing',
    targetCommand: 'Selection Pane',
    tipVi: 'Home -> nhóm Editing -> Select -> Selection Pane.',
    tipEn: 'Home -> Editing -> Selection Pane.',
  },
  {
    id: 'rc_p9',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để sao chép toàn bộ hiệu ứng hoạt hình từ đối tượng này sang đối tượng khác.',
    promptEn: 'Click the command to copy animations from one object to another.',
    targetTab: 'Animations',
    targetGroup: 'Advanced Animation',
    targetCommand: 'Animation Painter',
    tipVi: 'Animations -> nhóm Advanced Animation -> Animation Painter.',
    tipEn: 'Animations -> Advanced Animation -> Animation Painter.',
  },
  {
    id: 'rc_p10',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để ẩn một slide khỏi buổi trình chiếu mà không xóa slide đó.',
    promptEn: 'Click the command to hide a slide during the presentation without deleting it.',
    targetTab: 'Slide Show',
    targetGroup: 'Set Up',
    targetCommand: 'Hide Slide',
    tipVi: 'Slide Show -> nhóm Set Up -> Hide Slide.',
    tipEn: 'Slide Show -> Set Up -> Hide Slide.',
  },
  {
    id: 'rc_p11',
    subject: 'powerpoint',
    versions: ['2019', '365'],
    promptVi: 'Bấm đúng nút lệnh để tạo trang mục lục tương tác Summary Zoom / Section Zoom (MOS 2019 / 365).',
    promptEn: 'Click the command to insert Summary Zoom or Slide Zoom navigation (MOS 2019 / 365).',
    targetTab: 'Insert',
    targetGroup: 'Links',
    targetCommand: 'Zoom',
    tipVi: 'Insert -> nhóm Links -> Zoom.',
    tipEn: 'Insert -> Links -> Zoom.',
  },
  {
    id: 'rc_p12',
    subject: 'powerpoint',
    promptVi: 'Bấm đúng nút lệnh để kiểm tra bài trình chiếu (xóa thông tin ẩn, ghi chú diễn giả, thuộc tính file).',
    promptEn: 'Click the command to inspect the presentation for hidden properties or speaker notes.',
    targetTab: 'File',
    targetGroup: 'Info',
    targetCommand: 'Inspect Presentation',
    tipVi: 'File -> Info -> Check for Issues -> Inspect Presentation.',
    tipEn: 'File -> Info -> Inspect Presentation.',
  },
];
