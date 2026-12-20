import hashlib
import json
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
RESOURCE_FOLDERS = ("sheetdrill", "gmetrix_packs", "vault")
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

    # Guard against accidentally packing binaries built without Tauri custom-protocol
    # (bare `cargo build --release` omits embedded `dist/` assets and loads devUrl localhost).
    # Note: Tauri v2 always serializes tauri.conf.json (including devUrl) into binary metadata,
    # so we verify embedded production Vite dist asset markers instead.
    for label, exe_path, required_markers in (
        ("mos-studio.exe", APP_EXE, (b"logo-mark.png", b"assets/index-")),
        ("mos-installer.exe", INSTALLER_EXE, (b"mos-icon.png", b"assets/index-")),
    ):
        raw = exe_path.read_bytes()
        missing = [m.decode("ascii") for m in required_markers if m not in raw]
        if missing:
            raise RuntimeError(
                f"{label} is missing embedded production dist assets ({', '.join(missing)})! "
                "Rebuild using `npx tauri build --no-bundle` (or `cargo build --release --features tauri/custom-protocol`)."
            )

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

        # Generate release/latest.json manifest alongside the SFX installer
        tauri_conf_path = ROOT / "src-tauri" / "tauri.conf.json"
        app_version = "1.0.0"
        if tauri_conf_path.exists():
            conf = json.loads(tauri_conf_path.read_text(encoding="utf-8"))
            app_version = str(conf.get("version", "1.0.0"))

        sha = hashlib.sha256()
        with open(OUTPUT_EXE, "rb") as f:
            while chunk := f.read(1024 * 1024):
                sha.update(chunk)

        manifest_path = OUTPUT_EXE.parent / "latest.json"
        manifest = {
            "version": app_version,
            "downloadUrl": "https://github.com/trevorthanhtung/MOS-Desk-Releases/releases/latest/download/MOS-Desk-Setup-x64.exe",
            "notesVi": f"MOS Desk v{app_version}: nút kiểm tra cập nhật thủ công và giao diện cài đặt được tinh chỉnh.",
            "notesEn": f"MOS Desk v{app_version}: manual update check and refined installer/settings UI.",
            "sha256": sha.hexdigest(),
        }
        manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote update manifest to {manifest_path}")
    finally:
        if tmp_zip.exists():
            tmp_zip.unlink()


if __name__ == "__main__":
    main()
