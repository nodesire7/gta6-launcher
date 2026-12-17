"""Interactive entry point for the Windows Steam 480 two-peer experiment."""
import contextlib
import ctypes
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import threading
import time

import bridge


ASSETS = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
DLL = ASSETS / "steam_api64.dll"
HELPER = ASSETS / "GbtTools.exe"
LOOP = "127.0.0.1"


def steam(*args):
    original = sys.argv
    try:
        sys.argv = ["steam480", *map(str, args), "--dll", str(DLL)]
        return bridge.main() or 0
    finally:
        sys.argv = original


def launcher_folder():
    app = Path(sys.executable if getattr(sys, "frozen", False) else __file__).resolve().parent
    for directory in (app, app.parent, Path.cwd()):
        if (directory / "VODKA").is_dir() or (directory / "Larp").is_dir():
            return directory
    return Path(input("启动器所在文件夹（含 VODKA 或 Larp 目录）> ").strip().strip('"')).resolve()


def launcher_call(folder, action, track="", game=""):
    # The existing helper locates the project relative to argv[1].
    result = subprocess.run([str(HELPER), "--gbt", str(folder / "launcher.exe"), action, track, game, ""],
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=150,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise RuntimeError(result.stderr.decode("utf-8", "replace").strip() or "启动器校验失败。")
    return json.loads(result.stdout)


def game_settings():
    folder = launcher_folder()
    state = launcher_call(folder, "state")
    tracks = [track for track in state["tracks"] if track["installed"]]
    if not tracks:
        raise ValueError("这个启动器目录里没有已安装的线路。")
    default = next((i for i, track in enumerate(tracks) if track["id"] == state.get("track")), 0)
    print("选择稍后要启动的线路")
    for i, track in enumerate(tracks):
        print(f"  {i+1}  {track['name']}" + ("（当前）" if i == default else ""))
    answer = input(f"线路 [{default+1}] > ").strip()
    selected = int(answer) - 1 if answer else default
    if not 0 <= selected < len(tracks):
        raise ValueError("线路编号无效。")
    print("正在用启动器校验 Menyoo 最新版并读取游戏端口…", flush=True)
    info = launcher_call(folder, "coop-require", tracks[selected]["id"], state.get("game") or "")
    return str(info["version"]).strip().lower().removeprefix("v"), int(info["gamePort"])


def echo_responder(sock, stop):
    sock.settimeout(.3)
    while not stop.is_set():
        try:
            data, addr = sock.recvfrom(2048)
            if addr[0] == LOOP and len(data) == 48 and data.startswith(b"GBT480Q:"):
                sock.sendto(b"GBT480A:" + data[8:], addr)
        except socket.timeout:
            continue
        except OSError:
            return


def echo_client(port, stop, output):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.settimeout(.7)
        attempt = 0
        while not stop.is_set():
            attempt += 1
            token = secrets.token_bytes(40)
            start = time.monotonic()
            sock.sendto(b"GBT480Q:" + token, (LOOP, port))
            try:
                data, addr = sock.recvfrom(2048)
                if addr == (LOOP, port) and data == b"GBT480A:" + token:
                    print(f"双机 UDP 往返成功（第 {attempt} 次，{(time.monotonic()-start)*1000:.0f} ms）。", file=output, flush=True)
                    return
            except (socket.timeout, ConnectionResetError):
                pass
            if stop.wait(.45):
                return


def connect(role, diagnostic):
    print("两台电脑各登录自己的 Steam，将下方 ID 私下发给对方。")
    print("我的 SteamID64", flush=True)
    if steam("whoami"):
        return 1
    peer = input("对方的 SteamID64 > ").strip()
    if not (peer.isascii() and peer.isdecimal() and len(peer) == 17):
        raise ValueError("请输入对方的 17 位 SteamID64。")
    stop = threading.Event()
    with contextlib.ExitStack() as resources:
        reservation = resources.enter_context(socket.socket(socket.AF_INET, socket.SOCK_DGRAM))
        worker = None
        if diagnostic:
            version = "nettest-v1"
            reservation.bind((LOOP, 0))
            port = reservation.getsockname()[1]
            if role == "host":
                worker = threading.Thread(target=echo_responder, args=(reservation, stop), daemon=True)
            else:
                reservation.close()
                output = resources.enter_context(os.fdopen(os.dup(1), "w", encoding="utf-8"))
                worker = threading.Thread(target=echo_client, args=(port, stop, output), daemon=True)
        else:
            version, game_port = game_settings()
            if role == "host":
                port = game_port
                print(f"房主游戏端口为 UDP {port}。进入 Menyoo 后选「直连局域网 / VPN 房主（无房间码）」。")
            else:
                # The game may bind its configured UDP port on the guest too.
                port = 17788 if game_port != 17788 else 17789
                print(f"进入 Menyoo 后选「输入代码加入」，填写 {LOOP}:{port}。")
        print("双方都开始后等待直连。按 Ctrl+C 结束。", flush=True)
        if worker:
            worker.start()
        try:
            return steam(role, "--peer", peer, "--port", port, "--version", version, "--timeout", 90)
        finally:
            stop.set()
            if worker:
                worker.join()


def menu():
    print("Steam 480 直连实验\n")
    print("  1  本机自检\n  2  双机网络测试\n  3  Menyoo 双机联测\n  4  显示我的 SteamID64")
    mode = input("选择 [1] > ").strip() or "1"
    if mode == "1":
        return steam("self-test")
    if mode == "4":
        return steam("whoami")
    if mode not in ("2", "3"):
        raise ValueError("选项无效。")
    choice = input("本机角色，1 房主 / 2 来宾 > ").strip()
    if choice not in ("1", "2"):
        raise ValueError("请选择房主或来宾。")
    return connect("host" if choice == "1" else "guest", mode == "2")


if __name__ == "__main__":
    initial_cp = ctypes.windll.kernel32.GetConsoleOutputCP()
    if initial_cp:
        ctypes.windll.kernel32.SetConsoleOutputCP(65001)
    try:
        code = menu()
    except KeyboardInterrupt:
        print("\n实验已结束。")
        code = 130
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as exc:
        print(str(exc))
        code = 1
    if sys.stdin.isatty():
        try:
            input("\n按回车关闭窗口。")
        except (EOFError, KeyboardInterrupt):
            pass
    if initial_cp:
        ctypes.windll.kernel32.SetConsoleOutputCP(initial_cp)
    raise SystemExit(code)
