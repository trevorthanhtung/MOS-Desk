import os
import shutil
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CARGO_RELEASE = Path(r"C:\Users\LECOO\.cargo-target\mos-studio\x86_64-pc-windows-gnullvm\release")

SFX_BOOT = CARGO_RELEASE / "mos-sfx-boot.exe"
INSTALLER_EXE = CARGO_RELEASE / "mos-installer.exe"
APP_EXE = CARGO_RELEASE / "mos-studio.exe"
WEBVIEW_DLL = ROOT / "src-tauri" / "WebView2Loader.dll"
RESOURCES_DIR = ROOT / "src-tauri" / "resources"
RESOURCE_FOLDERS = ("sheetdrill", "gmetrix_packs", "tdtu_packs", "vault")
OUTPUT_EXE = ROOT / "release" / "MOS-Desk-Setup-x64.exe"

ALREADY_COMPRESSED = {".zip", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".7z", ".rar"}


def add_file(zf: zipfile.ZipFile, src: Path, arcname: str, force_store: bool = False) -> None:
    if force_store or src.suffix.lower() in ALREADY_COMPRESSED:
        zf.write(src, arcname, compress_type=zipfile.ZIP_STORED)
    else:
        zf.write(src, arcname, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)


def main() -> None:
    for required in (SFX_BOOT, INSTALLER_EXE, APP_EXE, WEBVIEW_DLL, RESOURCES_DIR):
        if not required.exists():
            raise FileNotFoundError(f"Missing required artifact: {required}")

    OUTPUT_EXE.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_zip_str = tempfile.mkstemp(prefix="mos_sfx_payload_", suffix=".zip")
    os.close(fd)
    tmp_zip = Path(tmp_zip_str)

    try:
        file_count = 0
        with zipfile.ZipFile(tmp_zip, "w") as zf:
            add_file(zf, INSTALLER_EXE, "_bootstrap/mos-installer.exe", force_store=True)
            file_count += 1
            add_file(zf, WEBVIEW_DLL, "WebView2Loader.dll", force_store=True)
            file_count += 1
            add_file(zf, APP_EXE, "MOS Desk.exe", force_store=False)
            file_count += 1

            for folder in RESOURCE_FOLDERS:
                src_dir = RESOURCES_DIR / folder
                if not src_dir.exists():
                    continue
                for path in sorted(src_dir.rglob("*")):
                    if path.is_file():
                        rel = path.relative_to(RESOURCES_DIR).as_posix()
                        add_file(zf, path, f"resources/{rel}")
                        file_count += 1

        # Remove old output if present and assemble PE + ZIP
        if OUTPUT_EXE.exists():
            OUTPUT_EXE.unlink()

        with open(OUTPUT_EXE, "wb") as out_f:
            with open(SFX_BOOT, "rb") as boot_f:
                shutil.copyfileobj(boot_f, out_f, length=1024 * 1024)
            with open(tmp_zip, "rb") as zip_f:
                shutil.copyfileobj(zip_f, out_f, length=1024 * 1024)

        with zipfile.ZipFile(OUTPUT_EXE, "r") as check_zf:
            bad = check_zf.testzip()
            if bad is not None:
                raise RuntimeError(f"Archive corruption detected at entry: {bad}")

        size_mib = OUTPUT_EXE.stat().st_size / (1024 * 1024)
        print(f"Packed {file_count} files into {OUTPUT_EXE} ({size_mib:.2f} MiB)")
    finally:
        if tmp_zip.exists():
            tmp_zip.unlink()


if __name__ == "__main__":
    main()
