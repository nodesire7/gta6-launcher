"""Check the packaged Dawn navigation, VIrage and route-specific menus in an isolated profile."""
import shutil
import tempfile
import sys
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from steam_desktop_ui import isolated_page
from track_settings_ui import dismiss_dialogs, switch_track

BASE = Path(__file__).resolve().parents[1]
EXE = BASE.parents[1] / "bin" / "GTA6中文启动器.exe"
SOURCE = Path(r"F:\Game\GTA 6")

def main():
    output = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if output:
        output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="gbt-dawn-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir()
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for path in ("VODKA/vodka.exe", "VODKA/CHANGELOG.md", "Larp-MoreBetter/BUILD.txt",
                     "VODKA-RDNA/vodka.exe", "VODKA-RDNA/CHANGELOG.md", "VODKA-RDNA/play.ps1", "VODKA-RDNA/scripts/get-runtimes.ps1",
                     "Larp-Victory/.gbt-victory-version", "Larp-Victory/scripts/PLAY_AMD.ps1"):
            (root / path).parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(SOURCE / path, root / path)
        (root / 'Larp-MoreBetter/bin').mkdir()
        (root / 'Larp-MoreBetter/bin/larp.exe').touch()
        (root / 'Larp-Victory/victory-amd.exe').touch()
        exe = Path(shutil.copyfile(EXE, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            errors = []
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.set_default_timeout(5500)
            def check(key):
                page.wait_for_timeout(350)
                print(key, page.locator('body').inner_text()[:95].replace('\n',' / '),errors,flush=True)
                if output:
                    page.screenshot(path=output / f"{key}.png")
                assert not errors, errors
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            dismiss_dialogs(page)
            check('start')
            def pick_profile(index):
                page.locator('[popovertarget="settings-profile-bar"]').click()
                page.locator('#settings-profile-trigger').click()
                page.locator('#dropdown-list [role=option]').nth(index).click()
            pick_profile(-1)
            page.locator('#profile-name').fill('宽屏测试')
            page.locator('#profile-name').press('Enter')
            expect(page.locator('#profile-caption')).to_have_text('宽屏测试')
            page.locator('#category-display').click()
            page.locator('#option-noLetterbox').click()
            expect(page.locator('#option-noLetterbox')).to_be_checked()
            pick_profile(0)
            expect(page.locator('#option-noLetterbox')).not_to_be_checked()
            pick_profile(1)
            expect(page.locator('#option-noLetterbox')).to_be_checked()
            page.locator('[popovertarget="settings-profile-bar"]').click()
            check('profiles')
            page.keyboard.press('Escape')
            page.set_viewport_size({"width":820, "height":560})
            check('minimum')
            assert page.locator('.top .nv').count() == 7
            assert page.locator('.top .nav').evaluate("""nav => nav.scrollWidth <= nav.clientWidth + 1 &&
                [...nav.querySelectorAll('.nv')].every(tab => tab.firstElementChild.offsetWidth >= 20)""")
            page.set_viewport_size({"width":1040, "height":700})
            for key in ('display','controls','game','launcher','advanced','graphics'):
                page.locator(f'[data-settings-tab="{key}"]').click()
                check(key)
            for key in ('Saves','Mods','Trainers','Multiplayer','Setup'):
                page.locator('#tab-'+key).click()
                check(key)
            for key in ('Runtimes','Console','Benchmark'):
                page.locator('#system-'+key).click()
                check(key)
            page.locator('#bench-add').click()
            assert page.locator('[data-bench-field="resolution"] option').count() == 25  # current + 24 presets
            check("variants")
            page.locator('#launch-more').click()
            page.wait_for_selector('#launch-menu:popover-open')
            check("more")
            page.keyboard.press('Escape')
            page.locator('#tab-Play').click()
            check("tracks")
            expect(page.locator('[data-action="gbt-source"]')).to_contain_text("git.vodka.build")
            for track, dirname, source in (("nvidia", "Larp", "git.larpcity.xyz"),
                                           ("amd", "Larp-AMD", "AMD 4.7.4"),
                                           ("lowvram", "Delusion", "DelusionalWizard/Delusion")):
                switch_track(page, track, dirname)
                expect(page.locator('[data-action="gbt-source"]')).to_contain_text(source)
                expect(page.locator('#topbar-launch')).to_have_text('安装线路')
                expect(page.locator('#topbar-launch')).to_be_enabled()
                check(track)
            page.locator('#topbar-launch').click()
            expect(page.locator('dialog[open]')).to_contain_text('Setup.cmd')
            page.locator('dialog[open]').get_by_role('button', name='取消').click()
            assert not (root / "Delusion").exists()
            for track, dirname in (("vodka-rdna","VODKA-RDNA"),("victory","Larp-Victory"),("morebetter","Larp-MoreBetter"),("vodka","VODKA")):
                switch_track(page, track, dirname)
                page.locator('#tab-Settings').click()
                check(track)
                assert page.locator('#profile-caption').count() == int(track=="vodka")
                if track == 'vodka':
                    expect(page.locator('#profile-caption')).to_have_text('宽屏测试')
                    page.locator('#category-display').click()
                    expect(page.locator('#option-noLetterbox')).to_be_checked()
                    page.locator('#category-graphics').click()
                assert page.locator('[data-row-key="texture_sharpness"]').count() == int(track=="vodka")
                page.locator('#tab-Setup').click()
                assert page.locator('#system-Benchmark').count() == int(track=="vodka")
            print('PASS Dawn tabs, VIrage and route isolation')

if __name__ == "__main__":
    main()
