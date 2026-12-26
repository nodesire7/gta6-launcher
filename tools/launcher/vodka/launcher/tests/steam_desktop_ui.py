"""Run the packaged WebView on a separate Windows desktop with an in-page Steam fixture.

Requires Windows, pywin32, and Playwright. Pass the built launcher executable.
"""
import argparse
from contextlib import contextmanager
import hashlib
import msvcrt
import os
from pathlib import Path
import shutil
import tempfile
import time
import urllib.request
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
import win32con
import win32event
import win32process
import win32service

from desktop_lobby_e2e import invoke, local_port


def select_track(page, route):
    """Select the actual Dawn option. Its index follows the native track model."""
    trigger = page.locator("#gbt-track-trigger")
    expect(trigger).to_be_enabled(timeout=30_000)
    select = page.locator("#gbt-track")
    if select.input_value() == route:
        return
    index = select.locator(f'option[value="{route}"]').evaluate("option => option.index")
    trigger.click()
    page.locator(f'#dropdown-list [role="option"][data-index="{index}"]').click()



@contextmanager
def isolated_page(pw, install, exe, *, desktop_check=None, track="vodka", ready="#pane .settings-shell, #pane .play-stack"):
    profile = install / "profile"
    for folder in ("AppData/Roaming/larp-launcher", "AppData/Local", "saves", "wv"):
        (profile / folder).mkdir(parents=True)
    (profile / "AppData/Roaming/larp-launcher/config.ini").write_text(
        f"track={track}\nvodka_root={install/'VODKA'}\nmanual_game={install/'Gamefile'}\n"
        f"save_data_dir={profile/'saves'}\n", encoding="utf-8")
    port = local_port()
    env = {**os.environ, "USERPROFILE": str(profile), "APPDATA": str(profile / "AppData/Roaming"),
           "LOCALAPPDATA": str(profile / "AppData/Local"), "WEBVIEW2_USER_DATA_FOLDER": str(profile / "wv"),
           "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS":
               f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"}
    name = "GBT-launcher-ui-" + uuid4().hex
    desktop = win32service.CreateDesktop(name, 0, win32con.GENERIC_ALL, None)
    try:
        startup = win32process.STARTUPINFO()
        startup.lpDesktop = "winsta0\\" + name
        log = install / "test-launch.log"
        with log.open("wb") as output, open(os.devnull, "rb") as no_input:
            startup.dwFlags = win32con.STARTF_USESTDHANDLES
            startup.hStdOutput = startup.hStdError = msvcrt.get_osfhandle(output.fileno())
            startup.hStdInput = msvcrt.get_osfhandle(no_input.fileno())
            for handle in (startup.hStdOutput, startup.hStdInput):
                os.set_handle_inheritable(handle, True)
            proc, thread, pid, thread_id = win32process.CreateProcess(
                str(exe), None, None, None, True, win32con.CREATE_UNICODE_ENVIRONMENT, env, str(install), startup)
        thread.Close()
        try:
            url = f"http://127.0.0.1:{port}"
            for _ in range(200):
                try:
                    with urllib.request.urlopen(url + "/json/version", timeout=.5):
                        break
                except OSError:
                    if win32event.WaitForSingleObject(proc, 0) == win32con.WAIT_OBJECT_0:
                        code = win32process.GetExitCodeProcess(proc)
                        raise RuntimeError(f"Test executable exited with {code:#x}: {log.read_text(errors='replace')}")
                    time.sleep(.2)
            else:
                raise RuntimeError("Test WebView2 did not start")
            browser = pw.chromium.connect_over_cdp(url)
            context = browser.contexts[0]
            page = context.pages[0] if context.pages else context.wait_for_event("page")
            page.wait_for_selector(ready, state="attached", timeout=45_000)
            boot = invoke(page, "bootstrap", {})
            assert Path(boot["configPath"]).resolve().is_relative_to(profile)
            assigned = win32service.GetThreadDesktop(thread_id)
            assert win32service.GetUserObjectInformation(assigned, win32con.UOI_NAME) == name
            print(f"Packaged WebView2 PID {pid}, version {boot['appVersion']}, private desktop/profile", flush=True)
            if desktop_check is not None:
                desktop_check(desktop, pid)
            yield page, context
        finally:
            if win32event.WaitForSingleObject(proc, 0) != win32con.WAIT_OBJECT_0:
                win32process.TerminateProcess(proc, 0)
            win32event.WaitForSingleObject(proc, 6_000)
            proc.Close()
    finally:
        desktop.CloseDesktop()


FIXTURE = """() => {
    const room = { id: '42', name: '界面测试房间', host: '测试房主', hostId: '9',
        count: 1, capacity: 16, isHost: true, version: 'gbt-coop-3', gameConnected: false,
        gameReady: false, transportStatus: '等待好友加入',
        members: [{ name: '测试房主', isHost: true, isSelf: true }] };
    const steam = { available: true, refreshing: false, room: null, rooms: [room], friends: [
        { id: '8', name: '测试好友', online: true, joinable: true, roomId: '42', status: '在线' }] };
    const local = { enabled: false, lanListening: false, rooms: [], room: null };
    const calls = [];
    window.uiTest = { room, steam, calls, local, lanAttempts: 0 };
    const realFetch = window.fetch.bind(window);
    window.fetch = (resource, options) => {
        const url = new URL(resource, location.href);
        if (url.hostname !== 'ipc.localhost' || url.pathname !== '/lobby_action') return realFetch(resource, options);
        const { action, args, track } = JSON.parse(options.body);
        let data, error = false;
        if (action === 'status') data = local;
        else if (action === 'ui-fixture-probe') data = 'isolated';
        else if (action === 'enable' || action === 'disable') {
            calls.push({ action, args });
            local.enabled = action === 'enable';
            local.lanListening = local.enabled && args.directory === 'lan';
            data = local;
        } else if (action === 'lan-open') {
            if (++uiTest.lanAttempts === 1) { data = '局域网端口占用'; error = true; }
            else { local.lanListening = true; data = local; }
        }
        else if (action === 'steam-state' || action === 'steam-refresh') data = steam;
        else if (action === 'steam-host' || action === 'steam-join' || action === 'steam-leave') {
            calls.push({ action, args });
            room.isHost = action === 'steam-host';
            if (action === 'steam-host') { room.capacity = args.capacity; uiTest.lastHostTrack = track; }
            steam.room = action === 'steam-leave' ? null : room;
            data = steam;
        } else data = null;
        return Promise.resolve(new Response(JSON.stringify(data), {headers: {
            'Tauri-Response': data === null || error ? 'error' : 'ok', 'content-type': 'application/json'
        }}));
    };
}"""


def check_native_switch(page):
    def action(name, args=None):
        return invoke(page, "lobby_action", {"action": name, "args": args or {}, "track": "vodka", "game": ""})

    initial = action("status")
    assert not initial["enabled"] and not initial["lanListening"], initial
    try:
        steam = action("enable", {"directory": "steam"})
        assert steam["enabled"] and not steam["lanListening"], steam
        polled = action("status")
        assert polled["enabled"] and not polled["lanListening"], polled
        lan = action("lan-open")
        assert lan["enabled"] and lan["lanListening"] and lan["port"] > 0, lan
    finally:
        closed = action("disable")
        assert not closed["enabled"] and not closed["lanListening"], closed
    print("PASS real backend Steam enable with no LAN listener, explicit LAN open and disable", flush=True)


def check(page, context):
    page.evaluate(FIXTURE)
    assert invoke(page, "lobby_action", {"action": "ui-fixture-probe", "args": {}, "track": "vodka", "game": ""}) == "isolated"
    page.locator('[data-tab="Multiplayer"]').click()
    expect(page.locator('[data-directory="steam-rooms"]')).to_have_attribute("aria-pressed", "true")
    page.locator("#coop-enabled").check()
    expect(page.locator("#coop-lan-component")).to_be_hidden()
    expect(page.locator("#coop-steam-list")).to_contain_text("界面测试房间")
    assert page.evaluate("uiTest.calls[0]") == {"action": "enable", "args": {"directory": "steam"}}
    assert page.evaluate("uiTest.lanAttempts") == 0
    page.locator("#coop-steam-host").click()
    expect(page.locator("#coop-capacity")).to_have_value("16")
    assert page.locator("#coop-capacity").is_editable()
    page.locator("#coop-name").fill("界面测试房间")
    page.locator("#coop-public").uncheck()
    page.locator("#coop-capacity").fill("17")
    page.locator("#coop-submit").click()
    assert page.locator("#coop-capacity").evaluate("e => e.validity.rangeOverflow")
    assert not page.evaluate("uiTest.calls.some(c=>c.action==='steam-host')")
    page.locator("#coop-capacity").fill("16")
    page.locator("#coop-submit").click()
    assert page.evaluate("uiTest.calls.at(-1)") == {
        "action": "steam-host", "args": {"name": "界面测试房间", "capacity": 16, "public": False}}
    expect(page.locator("#coop-steam-current-name")).to_have_text("界面测试房间")
    expect(page.locator("#coop-steam-game-hint")).to_contain_text("自动托管")
    expect(page.locator("#coop-steam-transport")).to_have_text("等待好友加入")
    assert "Menyoo" not in page.locator("#coop-steam").inner_text()
    page.locator("#coop-steam-leave").click()
    for track, capacity in (("nvidia", 2), ("amd", 7), ("lowvram", 12), ("vodka", 16)):
        page.locator('[data-tab="Play"]').click()
        picker = page.locator("#gbt-track")
        select_track(page, track)
        expect(picker).to_be_enabled(timeout=25_000)
        expect(picker).to_have_value(track)
        page.locator('[data-tab="Multiplayer"]').click()
        page.locator("#coop-steam-host").click()
        page.locator("#coop-capacity").fill(str(capacity))
        page.locator("#coop-submit").click()
        expect(page.locator("#coop-steam-current-name")).to_be_visible()
        assert page.evaluate("uiTest.lastHostTrack") == track
        assert page.evaluate("uiTest.calls.at(-1).args.capacity") == capacity
        page.locator("#coop-steam-leave").click()
    page.evaluate("uiTest.room.count = 16")
    page.locator("#coop-steam-refresh").click()
    expect(page.locator("#coop-steam-list").get_by_role("button", name="已满员")).to_be_disabled()
    page.evaluate("uiTest.room.count = 1")
    page.locator('[data-directory="steam-friends"]').click()
    expect(page.locator("#coop-steam-list")).to_contain_text("测试好友")
    page.locator("#coop-steam-list").get_by_role("button", name="加入房间").click()
    expect(page.locator("#coop-steam-game-hint")).to_contain_text("自动加入")
    controls = page.locator("#coop-steam-current details").filter(has_text="同车与战斗测试说明")
    controls.locator("summary").click()
    expect(controls.locator("p").first).to_contain_text("上车键")
    expect(controls.locator("p").last).to_contain_text("检查点")
    controls.locator("summary").click()
    assert page.evaluate("uiTest.calls.at(-1)") == {"action": "steam-join", "args": {"id": "42"}}

    def update(fields):
        page.evaluate("fields => Object.assign(uiTest.room, fields)", fields)
        page.locator("#coop-steam-refresh").click()

    update({"count": 2, "transportStatus": "已与房主直连", "members": [
        {"name": "测试房主", "isHost": True, "isDirect": True, "latencyMs": 22},
        {"name": "测试来宾", "isHost": False, "isSelf": True}]})
    expect(page.locator("#coop-steam-game-status")).to_have_text("等待房主启动游戏")
    expect(page.locator("#coop-steam-transport")).to_have_text("已与房主直连")
    expect(page.locator("#coop-steam-members")).to_contain_text("22 ms")
    update({"gameReady": True})
    expect(page.locator("#coop-steam-game-status")).to_have_text("房主游戏组件已启动，等待双向角色同步")
    party = [{"name": "测试房主", "isHost": True, "isDirect": True, "latencyMs": 22, "gameConnected": True},
             {"name": "测试来宾", "isSelf": True}] + [{"name": f"玩家 {i}", "gameConnected": True} for i in range(3, 17)]
    update({"count": 16, "gameConnected": True, "members": party})
    expect(page.locator("#coop-steam-members li")).to_have_count(16)
    expect(page.locator("#coop-steam-game-status")).to_have_text("已与 15/15 名队友完成双向角色同步")
    party[-1]["gameConnected"] = False
    update({"members": party})
    expect(page.locator("#coop-steam-game-status")).to_have_text("已与 14/15 名队友完成双向角色同步")
    expect(page.locator("#coop-steam-game-hint")).to_be_hidden()
    cdp = context.new_cdp_session(page)
    for w, h in ((1040, 700), (820, 560)):
        cdp.send("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": False})
        assert page.evaluate("""() => [document.documentElement, document.querySelector('#coop-steam-current')].every(
            e => e.clientWidth > 0 && e.scrollWidth <= e.clientWidth + 1)""")
        expect(page.locator("#coop-steam-game-status")).to_be_visible()
    page.locator("#coop-steam-leave").click()
    assert page.evaluate("uiTest.lanAttempts") == 0
    page.locator('[data-directory="lan"]').click()
    expect(page.locator("#coop-lan-component")).to_be_visible()
    expect(page.locator("#coop-feedback")).to_contain_text("局域网端口占用")
    expect(page.locator("#coop-open-host")).to_be_disabled()
    expect(page.locator("#coop-open-join")).to_be_disabled()
    assert page.evaluate("uiTest.lanAttempts") == 1
    page.locator("#coop-refresh").click()
    page.locator("#coop-open-host").click()
    assert page.evaluate("uiTest.lanAttempts") == 2
    assert page.locator("#coop-capacity").is_editable()
    expect(page.locator("#coop-capacity")).to_have_value("8")
    page.locator("#coop-cancel").click()
    page.locator("#coop-enabled").uncheck()
    page.locator("#coop-enabled").check()
    expect(page.locator("#coop-open-host")).to_be_enabled()
    assert page.evaluate("uiTest.calls.at(-1)") == {"action": "enable", "args": {"directory": "lan"}}
    # A legacy status reply has no listener flag and needs no activation request.
    page.evaluate("delete uiTest.local.lanListening")
    page.locator('[data-directory="steam-rooms"]').click()
    page.locator('[data-directory="lan"]').click()
    page.locator("#coop-refresh").click()
    expect(page.locator("#coop-open-join")).to_be_enabled()
    assert page.evaluate("uiTest.lanAttempts") == 2
    print("PASS all four tracks, 2–16 players, full room guard, per-player sync, members/latency,"
          " friends, deferred Menyoo LAN startup/retry, old status replies and layout at 1040×700 and 820×560", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="gbt-steam-ui-", ignore_cleanup_errors=True) as td, sync_playwright() as pw:
        install = Path(td)
        exe = Path(shutil.copyfile(args.exe, install / "launcher-test.exe"))
        print("SHA-256", hashlib.sha256(exe.read_bytes()).hexdigest(), flush=True)
        with isolated_page(pw, install, exe) as (page, context):
            check_native_switch(page)
            check(page, context)
