"""Verify the DLSS 5 Neural Rendering settings and runtime rows in the packaged launcher."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from meritline_desktop_ui import copy_runtimes  # noqa: E402
from steam_desktop_ui import isolated_page  # noqa: E402


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-nr-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        copy_runtimes(source, root)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            page.locator("#tab-Settings").click()
            page.locator('[data-settings-tab="upscaling"]').click()
            nr = page.locator('[data-row-key="neural_rendering"]')
            expect(nr).to_be_visible(timeout=15000)
            expect(nr).to_contain_text("神经渲染（DLSS 5）")
            scale = page.locator('[data-row-key="neural_rendering_scale"]')
            expect(scale).to_be_visible()
            expect(scale).to_contain_text("神经渲染分辨率")
            # Default off: scale is dimmed until enabled.
            assert "is-dimmed" in (scale.get_attribute("class") or "")
            page.screenshot(path=str(Path(r"F:\Code\larp\tools\launcher\obj\gbt-nr-settings.png")))
            print("PASS settings rows:", nr.inner_text().replace("\n", " | ")[:120])
            page.locator("#tab-Runtimes").click()
            page.wait_for_selector(".runtime-row", timeout=30000)
            body = page.locator("#pane").inner_text()
            assert "DLSS 5 神经渲染 310.9.16（RTX 50，NVIDIA 签名）" in body, body[:400]
            assert "DLSS 5 神经渲染 310.9.16（RTX 20/30/40，openNR 未签名）" in body, body[:400]
            print("PASS runtime rows for dlss-nr and dlss-nr-compat")
            page.screenshot(path=str(Path(r"F:\Code\larp\tools\launcher\obj\gbt-nr-runtimes.png")))


if __name__ == "__main__":
    main()
