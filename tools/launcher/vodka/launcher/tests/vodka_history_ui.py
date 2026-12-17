"""Check previous-version selection on the packaged WebView against the live upstream catalog."""
import argparse
from pathlib import Path
import shutil
import tempfile
import zipfile

from playwright.sync_api import expect, sync_playwright
from steam_desktop_ui import isolated_page


def check(executable: Path, archive: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="gbt-history-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        install = Path(tmp)
        launcher = Path(shutil.copyfile(executable, install / "launcher-test.exe"))
        root = install / "VODKA"
        root.mkdir()
        with zipfile.ZipFile(archive) as upstream:
            for name in ("vodka.exe", "CHANGELOG.md"):
                upstream.extract(name, root)
        marker = root / ".gbt-vodka-version"
        marker.write_text("v0.6.3", encoding="utf-8")
        with isolated_page(pw, install, launcher) as (page, _context):
            expect(page.locator("#gbt-vodka-version")).to_contain_text("本地版本：v0.7.0")
            page.locator("#tab-Settings").click()
            page.locator('[data-settings-tab="game"]').click()
            page.locator('[data-action="gbt-previous-versions"]').click()
            panel = page.locator("dialog[open]").filter(has_text="VODKA 旧版本")
            expect(panel).to_be_visible(timeout=60_000)
            options = panel.get_by_role("combobox")
            values = options.locator("option").evaluate_all("(items) => items.map(item => item.value)")
            assert "v0.6.3" in values and "v0.4.15" in values and "v0.7.0" not in values, values
            options.select_option("v0.4.15")
            expect(panel.get_by_role("button", name="安装所选版本")).to_be_enabled()
            panel.get_by_role("button", name="取消").click()
            expect(panel).to_have_count(0)
            assert marker.read_text(encoding="utf-8") == "v0.6.3"
            print(f"PASS manual ZIP version detection, {len(values)} eligible releases, selection and cancellation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("archive", type=Path, help="Verified upstream VODKA 0.7.0 portable ZIP")
    args = parser.parse_args()
    check(args.exe, args.archive)
