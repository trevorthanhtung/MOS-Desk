export type Lang = 'vi' | 'en';

export interface LocaleStrings {
  brandName: string;
  tagline: string;
  versionBadge: string;
  previewBadge: string;
  modeInstallTab: string;
  modeUninstallTab: string;
  highlights: {
    examsTitle: string;
    examsDesc: string;
    graderTitle: string;
    graderDesc: string;
    slidesTitle: string;
    slidesDesc: string;
    offlineTitle: string;
    offlineDesc: string;
  };
  officeDetector: {
    title: string;
    ready: string;
    missing: string;
    noteSupported: string;
    hintMissing: string;
  };
  steps: [string, string, string];
  setup: {
    heading: string;
    subheading: string;
    folderLabel: string;
    browseBtn: string;
    spaceRequired: string;
    spaceFree: string;
    spaceInsufficient: string;
    optionsLabel: string;
    desktopShortcut: string;
    startMenuShortcut: string;
    launchAfter: string;
    legalPrefix: string;
    legalLink: string;
    legalSuffix: string;
    installBtn: string;
  };
  installing: {
    heading: string;
    previewHint: string;
    realHint: string;
    stages: [string, string, string, string];
    filesCount: string;
  };
  complete: {
    heading: string;
    subheadingReal: string;
    subheadingPreview: string;
    installedAtLabel: string;
    launchBtn: string;
    closeBtn: string;
    replayBtn: string;
    previewLaunchNotice: string;
  };
  uninstall: {
    heading: string;
    subheading: string;
    locationLabel: string;
    keepDataTitle: string;
    keepDataDesc: string;
    startBtn: string;
    progressHeading: string;
    doneHeading: string;
    doneDescReal: string;
    doneDescPreview: string;
    closeBtn: string;
    replayBtn: string;
  };
  modal: {
    title: string;
    subtitle: string;
    bullets: [string, string, string, string];
    closeBtn: string;
  };
  errors: {
    generic: string;
  };
}

export const LOCALES: Record<Lang, LocaleStrings> = {
  vi: {
    brandName: 'MOS Desk',
    tagline: 'Phòng luyện thi MOS thực chiến ngoại tuyến',
    versionBadge: 'v1.0.0 - Windows x64',
    previewBadge: 'Chế độ xem trước',
    modeInstallTab: 'Cài đặt',
    modeUninstallTab: 'Gỡ cài đặt',
    highlights: {
      examsTitle: '24 bộ đề - 165 Projects',
      examsDesc: '827 tác vụ GMetrix & SheetDrill',
      graderTitle: 'Chấm điểm OpenXML tức thì',
      graderDesc: 'Hỗ trợ Word, Excel & PowerPoint 2016 - 365',
      slidesTitle: '21 Slide PDF lý thuyết',
      slidesDesc: 'Tích hợp sẵn trong tab Lộ trình học',
      offlineTitle: '100% Ngoại tuyến & Riêng tư',
      offlineDesc: 'Không cần Internet, lưu tiến độ cục bộ',
    },
    officeDetector: {
      title: 'Kiểm tra Microsoft Office',
      ready: 'Sẵn sàng',
      missing: 'Chưa thấy',
      noteSupported: 'Hỗ trợ Microsoft Office Desktop 2016 - 365 (không dùng WPS / Office Web).',
      hintMissing: 'Cần Microsoft Office Desktop 2016 - 365 để thực hành (không hỗ trợ WPS / Office Web).',
    },
    steps: ['Thiết lập', 'Cài đặt', 'Hoàn tất'],
    setup: {
      heading: 'Sẵn sàng cài đặt MOS Desk',
      subheading: 'Chọn thư mục lưu trữ và các tùy chọn khởi động nhanh.',
      folderLabel: 'Thư mục cài đặt',
      browseBtn: 'Chọn thư mục',
      spaceRequired: 'Cần',
      spaceFree: 'Còn trống',
      spaceInsufficient: 'Ổ đĩa đích không đủ dung lượng trống.',
      optionsLabel: 'Tùy chọn cài đặt',
      desktopShortcut: 'Tạo biểu tượng trên màn hình Desktop',
      startMenuShortcut: 'Thêm lối tắt vào Start Menu',
      launchAfter: 'Tự động mở MOS Desk sau khi cài xong',
      legalPrefix: 'Bằng việc tiếp tục, bạn đồng ý với ',
      legalLink: 'Thông tin & Quyền riêng tư cục bộ',
      legalSuffix: '.',
      installBtn: 'Cài đặt ngay',
    },
    installing: {
      heading: 'Đang cài đặt MOS Desk',
      previewHint: 'Đang chạy mô phỏng trực quan - chưa ghi file lên ổ đĩa',
      realHint: 'Đang giải nén bộ đề, tài liệu PDF và đăng ký lối tắt Windows...',
      stages: [
        'Lõi ứng dụng MOS Desk',
        '24 bộ đề thực hành (165 Projects)',
        '21 Slide PDF lý thuyết',
        'Lối tắt & Windows Registry',
      ],
      filesCount: 'tệp',
    },
    complete: {
      heading: 'Cài đặt hoàn tất',
      subheadingReal: 'MOS Desk đã sẵn sàng trên máy tính của bạn.',
      subheadingPreview: 'Đã mô phỏng xong luồng cài đặt - chưa có file thật nào được ghi lên máy.',
      installedAtLabel: 'Đường dẫn cài đặt',
      launchBtn: 'Mở MOS Desk ngay',
      closeBtn: 'Đóng trình cài đặt',
      replayBtn: 'Chạy thử lại',
      previewLaunchNotice: 'Đang ở chế độ xem trước: bộ cài chính thức sẽ mở trực tiếp MOS Desk tại đây.',
    },
    uninstall: {
      heading: 'Gỡ cài đặt MOS Desk',
      subheading: 'Xóa ứng dụng và các tệp bộ đề khỏi Windows.',
      locationLabel: 'Thư mục hiện tại',
      keepDataTitle: 'Giữ lại tiến độ học và lịch sử điểm thi',
      keepDataDesc: 'Dữ liệu cá nhân ở %APPDATA% được giữ nguyên nếu sau này bạn cài lại.',
      startBtn: 'Gỡ cài đặt ngay',
      progressHeading: 'Đang gỡ cài đặt MOS Desk',
      doneHeading: 'Đã gỡ cài đặt xong',
      doneDescReal: 'MOS Desk đã được xóa sạch khỏi hệ thống.',
      doneDescPreview: 'Đã mô phỏng xong luồng gỡ cài đặt - không có dữ liệu thật nào bị xóa.',
      closeBtn: 'Đóng',
      replayBtn: 'Xem lại',
    },
    modal: {
      title: 'Thông tin & Quyền riêng tư cục bộ',
      subtitle: 'Cam kết minh bạch của bộ cài MOS Desk v1.0.0',
      bullets: [
        'Ứng dụng hoạt động 100% ngoại tuyến trên Windows, không thu thập hay gửi dữ liệu cá nhân ra ngoài.',
        'Lịch sử làm bài và điểm số chỉ được lưu cục bộ trong thư mục %APPDATA%\\MOS Desk trên máy của bạn.',
        'Trình cài đặt chỉ tạo lối tắt (Desktop / Start Menu) và khóa gỡ cài đặt chuẩn Windows HKCU.',
        'Dành cho mục đích học tập và ôn luyện chứng chỉ MOS Word - Excel - PowerPoint.',
      ],
      closeBtn: 'Đã hiểu',
    },
    errors: {
      generic: 'Đã xảy ra lỗi trong quá trình xử lý.',
    },
  },
  en: {
    brandName: 'MOS Desk',
    tagline: 'Offline MOS exam & study desktop studio',
    versionBadge: 'v1.0.0 - Windows x64',
    previewBadge: 'Preview Mode',
    modeInstallTab: 'Install',
    modeUninstallTab: 'Uninstall',
    highlights: {
      examsTitle: '24 Exam Packs - 165 Projects',
      examsDesc: '827 GMetrix & SheetDrill tasks',
      graderTitle: 'Instant OpenXML Auto-Grader',
      graderDesc: 'Supports Word, Excel & PowerPoint 2016 - 365',
      slidesTitle: '21 Study Guide PDFs',
      slidesDesc: 'Built directly into the Study Roadmap tab',
      offlineTitle: '100% Offline & Private',
      offlineDesc: 'No internet required, local progress storage',
    },
    officeDetector: {
      title: 'Microsoft Office Check',
      ready: 'Detected',
      missing: 'Not found',
      noteSupported: 'Supports Microsoft Office Desktop 2016 - 365 (WPS / Office Web unsupported).',
      hintMissing: 'Needs Microsoft Office Desktop 2016 - 365 for practice (WPS / Office Web unsupported).',
    },
    steps: ['Setup', 'Install', 'Finish'],
    setup: {
      heading: 'Ready to install MOS Desk',
      subheading: 'Choose the destination folder and quick launch options.',
      folderLabel: 'Destination folder',
      browseBtn: 'Browse',
      spaceRequired: 'Required',
      spaceFree: 'Available',
      spaceInsufficient: 'Not enough free space on the target drive.',
      optionsLabel: 'Install options',
      desktopShortcut: 'Create Desktop shortcut',
      startMenuShortcut: 'Add Start Menu shortcut',
      launchAfter: 'Launch MOS Desk after installation',
      legalPrefix: 'By continuing, you agree to the ',
      legalLink: 'Terms & Local Privacy Notice',
      legalSuffix: '.',
      installBtn: 'Install Now',
    },
    installing: {
      heading: 'Installing MOS Desk',
      previewHint: 'Running interactive UI preview - no files are written to disk',
      realHint: 'Extracting exam packs, PDF slides and registering Windows shortcuts...',
      stages: [
        'MOS Desk core runtime',
        '24 exam packs (165 Projects)',
        '21 theory PDF slides',
        'Shortcuts & Windows Registry',
      ],
      filesCount: 'files',
    },
    complete: {
      heading: 'Installation complete',
      subheadingReal: 'MOS Desk is ready to use on your computer.',
      subheadingPreview: 'Preview simulation finished - no real files were written to your PC.',
      installedAtLabel: 'Install path',
      launchBtn: 'Launch MOS Desk',
      closeBtn: 'Close Setup',
      replayBtn: 'Replay preview',
      previewLaunchNotice: 'Preview mode active: the packaged installer launches MOS Desk directly here.',
    },
    uninstall: {
      heading: 'Uninstall MOS Desk',
      subheading: 'Remove application binaries and bundled exam files from Windows.',
      locationLabel: 'Current location',
      keepDataTitle: 'Keep study progress and exam score history',
      keepDataDesc: 'Local progress in %APPDATA% remains intact if you reinstall later.',
      startBtn: 'Uninstall Now',
      progressHeading: 'Uninstalling MOS Desk',
      doneHeading: 'Uninstall complete',
      doneDescReal: 'MOS Desk has been cleanly removed from your computer.',
      doneDescPreview: 'Uninstall preview finished - no real files were deleted.',
      closeBtn: 'Close',
      replayBtn: 'Replay',
    },
    modal: {
      title: 'Terms & Local Privacy Notice',
      subtitle: 'Transparency summary for MOS Desk v1.0.0',
      bullets: [
        'Runs 100% offline on Windows with zero telemetry or external data collection.',
        'Study progress and exam scores stay locally inside %APPDATA%\\MOS Desk.',
        'Installer only adds optional shortcuts and a standard per-user HKCU Uninstall entry.',
        'Designed strictly for personal MOS Word, Excel and PowerPoint certification practice.',
      ],
      closeBtn: 'Got it',
    },
    errors: {
      generic: 'An unexpected error occurred.',
    },
  },
};
