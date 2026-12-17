# MOS Desk

Native Windows desktop trainer & Certiport-style simulator for **Microsoft Office Specialist (MOS 2016 / 2019 / 365)** across Word, Excel, and PowerPoint.

## Architecture
- **Frontend:** React + TypeScript + Tailwind CSS (`src/`), Bilingual UI (`VI` / `EN`), Dual Theme (`Light` / `Dark`), `ts-fsrs` spaced repetition flashcards, interactive Ribbon simulator, and MOS `2016 / 2019 / 365` compatibility hints.
- **Native Shell & Bridges:** Tauri v2 + Rust (`src-tauri/`):
  - `office_bridge.rs`: Live Microsoft Word/Excel/PowerPoint launcher, Office COM auto-save & sheet jump, and Win32 fullscreen split-screen docking over the Windows Taskbar.
  - `rule_grader.rs`: Pure-Rust OpenXML rubric grading engine (`roxmltree` + `zip`) supporting all 29 exam packs and automatic `2016 / 2019` formula equivalence (`VLOOKUP`/`INDEX+MATCH` for `XLOOKUP`, `CONCATENATE` for `CONCAT`, `IF` for `IFS`, etc.).

## Bundled Offline Bank
- **29 Auto-Graded Exam Packs - 190 Projects - 959 Tasks:**
  - `GMetrix Real Packs`: 13 packs (91 projects / 457 tasks) across Word, Excel, and PowerPoint.
  - `SheetDrill MO-210`: 11 packs (74 projects / 370 tasks) for Excel 365.
  - `TDTU Curated Practice`: 5 packs (25 projects / 132 tasks) standardized across Word, Excel, and PowerPoint.
- **Theory Slides:** 21 bundled Vietnamese PDF slides linked directly from the study syllabus (`src-tauri/resources/vault/`).

## Commands
```powershell
npm install
npm run dev          # Vite dev server (port 1420)
npm run build        # Typecheck + production bundle
npx tauri dev        # Run desktop app in dev mode
npx tauri build      # Build standalone NSIS setup installer (.exe)

cd src-tauri
cargo test --lib     # Run full 190-project Rust unit test suite
```

## Credits & Licenses
- Built with [Tauri v2](https://tauri.app/), [React](https://react.dev/), [Lucide Icons](https://lucide.dev/), [Phosphor Icons](https://phosphoricons.com/), and [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs).
- Excel 365 (MO-210) practice bank adapted from [Anledinhminh/sheetdrill](https://github.com/Anledinhminh/sheetdrill) (MIT License).
