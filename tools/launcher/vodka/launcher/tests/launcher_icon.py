"""Check the packaged Dawn icons in Explorer, the native window and WebView2."""

from pathlib import Path
import shutil
import struct
import sys
import tempfile

import pefile
from playwright.sync_api import expect, sync_playwright
import win32con
import win32gui
import win32process

from steam_desktop_ui import isolated_page


BASE = Path(__file__).resolve().parents[1]
ICON = BASE / "src-tauri/icons/icon.ico"


def check_resources(exe):
    raw = ICON.read_bytes()
    reserved, kind, count = struct.unpack_from("<HHH", raw)
    assert (reserved, kind) == (0, 1)
    expected = {}
    for index in range(count):
        w, h, _, _, _, _, size, offset = struct.unpack_from("<BBBBHHII", raw, 6 + 16 * index)
        assert w == h
        expected[w or 256] = raw[offset:offset + size]
    assert set(expected) == {16, 24, 32, 48, 64, 128, 256}

    with pefile.PE(str(exe), fast_load=True) as pe:
        pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY["IMAGE_DIRECTORY_ENTRY_RESOURCE"]])
        resources = {}
        for group in pe.DIRECTORY_ENTRY_RESOURCE.entries:
            if group.id not in (win32con.RT_GROUP_ICON, win32con.RT_ICON):
                continue
            for entry in group.directory.entries:
                data = entry.directory.entries[0].data.struct
                resources[group.id, entry.id] = pe.get_data(data.OffsetToData, data.Size)
        # Tauri resolves WINDOWS_APP_ICON_RESOURCE_ID (32512) at startup.
        directory = resources[win32con.RT_GROUP_ICON, 32512]
        assert directory[:6] == raw[:6]
        actual = {}
        for index in range(count):
            w, h, _, _, _, _, size, resource = struct.unpack_from("<BBBBHHIH", directory, 6 + 14 * index)
            image = resources[win32con.RT_ICON, resource]
            assert w == h and len(image) == size
            actual[w or 256] = image
        assert actual == expected, "EXE icon resources differ from the Dawn ICO"


def check_window(desktop, pid):
    windows = []

    def collect(hwnd, _):
        if (win32process.GetWindowThreadProcessId(hwnd)[1] == pid
                and win32gui.GetClassName(hwnd) == "Tauri Window" and win32gui.IsWindowVisible(hwnd)):
            windows.append(hwnd)

    win32gui.EnumDesktopWindows(desktop, collect, None)
    assert len(windows) == 1, windows
    for name, size in (("small", win32con.ICON_SMALL), ("taskbar", win32con.ICON_BIG)):
        handle = win32gui.SendMessage(windows[0], win32con.WM_GETICON, size, 0)
        assert handle, f"No {name} icon on the launcher window"
        _, _, _, mask, color = win32gui.GetIconInfo(handle)
        try:
            image = win32gui.GetObject(color)
            assert image.bmWidth == image.bmHeight and image.bmWidth >= 16
        finally:
            for bitmap in (mask, color):
                if bitmap:
                    win32gui.DeleteObject(bitmap)


def main(exe):
    check_resources(exe)
    with tempfile.TemporaryDirectory(prefix="gbt-icon-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        install = Path(tmp)
        launcher = Path(shutil.copyfile(exe, install / "launcher-test.exe"))
        with isolated_page(pw, install, launcher, desktop_check=check_window) as (page, _):
            expect(page.locator(".brand-mark")).to_be_visible()
            assert page.evaluate("""async () => {
                const icon = new Image()
                icon.src = document.querySelector('head link[rel="icon"]').href
                await icon.decode()
                return icon.naturalWidth === 256 && icon.naturalHeight === 256
            }""")
    print("PASS seven Dawn icon sizes, native small and taskbar icons, header and favicon")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else BASE.parents[1] / "bin/GTA6中文启动器.exe")
