# MOS Desk

Native Windows desktop trainer & Certiport-style simulator for **Microsoft Office Specialist (MOS 2016 / 2019 / 365)** across Word, Excel, and PowerPoint.

## System Requirements
- **OS:** Windows 10 / Windows 11 (64-bit).
- **Office:** Microsoft Office Desktop **2016 / 2019 / 2021 / 2024 / Microsoft 365** (32-bit or 64-bit) for live Word, Excel, and PowerPoint practice and COM auto-save.
- **Recommended:** English Office interface (`English (United States)`) to match official MOS / Certiport Ribbon labels.
- **Not supported:** WPS Office, LibreOffice, and Office Web (browser edition).

## Architecture
- **Frontend:** React + TypeScript + Tailwind CSS (`src/`), Bilingual UI (`VI` / `EN`), Dual Theme (`Light` / `Dark`), `ts-fsrs` spaced repetition flashcards, interactive Ribbon simulator, and MOS `2016 / 2019 / 365` compatibility hints.
- **Native Shell & Bridges:** Tauri v2 + Rust (`src-tauri/`):
  - `office_bridge.rs`: Live Microsoft Word/Excel/PowerPoint launcher, Office COM auto-save & sheet jump, and Win32 fullscreen split-screen docking over the Windows Taskbar.
  - `rule_grader.rs`: Pure-Rust OpenXML rubric grading engine (`roxmltree` + `zip`) supporting all 24 exam packs and automatic `2016 / 2019` formula equivalence (`VLOOKUP`/`INDEX+MATCH` for `XLOOKUP`, `CONCATENATE` for `CONCAT`, `IF` for `IFS`, etc.).

## Bundled Offline Bank
- **24 Auto-Graded Exam Packs - 165 Projects - 827 Tasks:**
  - `GMetrix Real Packs`: 13 packs (91 projects / 457 tasks) across Word, Excel, and PowerPoint.
  - `SheetDrill MO-210`: 11 packs (74 projects / 370 tasks) for Excel 365.
- **Theory Slides:** 21 bundled Vietnamese PDF slides linked directly from the study syllabus (`src-tauri/resources/vault/`).

## Commands
```powershell
npm install
npm run dev          # Vite dev server (port 1420)
npm run build        # Typecheck + production bundle
npx tauri dev        # Run desktop app in dev mode
npx tauri build      # Build standalone NSIS setup installer (.exe)

cd src-tauri
cargo test --lib     # Run full 165-project Rust unit test suite
```

## Credits & Licenses
- Built with [Tauri v2](https://tauri.app/), [React](https://react.dev/), [Lucide Icons](https://lucide.dev/), [Phosphor Icons](https://phosphoricons.com/), and [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs).
- Excel 365 (MO-210) practice bank adapted from [Anledinhminh/sheetdrill](https://github.com/Anledinhminh/sheetdrill) (MIT License).
