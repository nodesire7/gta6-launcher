"""Live regression for the built-in GitHub route and the Rust CONNECT bridge.

Run the helper from a private copy with isolated configuration. Only the
GitHub feed probe and the authenticated GitHub CONNECT use the network.
"""
import base64
import json
import os
import shutil
import socket
import subprocess
import tempfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

HELPER = Path(__file__).resolve().parents[3] / "obj" / "GbtTools.exe"

# Routes() returns a synthetic zero-ms entry when mirror racing is disabled.
# Exercise SpeedTest explicitly on the one allowed endpoint to verify real TLS.
PS = r'''
param([string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$a = [Reflection.Assembly]::LoadFile((Join-Path $PSScriptRoot 'GbtTools.exe'))
$network = $a.GetType('LarpZhLauncher.NetworkProxy')
$updater = $a.GetType('LarpZhLauncher.Updater')
$private = [Reflection.BindingFlags]'NonPublic,Static'
$public = [Reflection.BindingFlags]'Public,Static'
$probe = [uri]$updater.GetField('ProbeUrl', $public).GetValue($null)
$system = [Net.WebRequest]::GetSystemWebProxy()
$bypassed = !$system -or $system.IsBypassed($probe)
$allow = $network.GetProperty('AllowMirrors', $private).GetValue($null)
$name = $network.GetProperty('GitHubRouteName', $private).GetValue($null)
if ($Mode -eq 'auto') {
    if ($allow -ne $bypassed -or ($name -match 'FastGithub') -ne $bypassed) {
        throw 'Automatic route disagrees with Windows proxy rules'
    }
    return
}
if ($allow) { throw 'FastGithub must not race mirrors' }
$routes = $updater.GetMethod('Routes', $public).Invoke($null, @())
if ($routes.Count -ne 1 -or $routes[0].Prefix -ne '' -or $routes[0].Name -notmatch 'FastGithub') {
    throw 'FastGithub must use only the official GitHub source'
}
$fg = $a.GetType('LarpZhLauncher.FastGithubAcceleration')
$eligible = $fg.GetMethod('Eligible', $private)
foreach ($url in @('https://github.com/', 'https://api.github.com/', 'https://release-assets.githubusercontent.com/')) {
    if (!$eligible.Invoke($null, @([uri]$url))) { throw "Not accelerated: $url" }
}
foreach ($url in @('http://github.com/', 'https://github.com:8443/', 'https://github.com.invalid/',
                    'https://evilgithub.com/', 'https://gh-proxy.com/', 'https://git.gtahub.st/')) {
    if ($eligible.Invoke($null, @([uri]$url))) { throw "Unexpected acceleration: $url" }
}
$request = $network.GetMethod('Create', $private).Invoke($null, @($probe.AbsoluteUri))
$local = $fg.GetProperty('Address', $private).GetValue($null)
if ($request.Proxy.IsBypassed($probe) -or $request.Proxy.GetProxy($probe) -ne $local) {
    throw 'GitHub did not use the built-in connector'
}
$result = $updater.GetMethod('SpeedTest', $public).Invoke($null, @($routes, 30000))
if (!$result -or !$result.Ok -or $result.Bytes -le 0) { throw "GitHub feed failed: $($routes[0].Error)" }
Write-Output "PASS official GitHub feed over FastGithub, $($result.Bytes) bytes in $($result.ElapsedMs) ms"
'''


def check_bridge(command, env, root):
    with subprocess.Popen(command + ["network-client"], cwd=root, env=env,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        timer = threading.Timer(60, proc.kill)
        timer.start()
        try:
            assert json.loads(proc.stdout.readline()) == {"mode": "fastgithub"}
            proc.stdin.write(b"https://github.com/\n")
            proc.stdin.flush()
            proxy = urlsplit(json.loads(proc.stdout.readline())["url"])
            assert proxy.scheme == "http" and proxy.hostname == "127.0.0.1"
            assert proxy.username == "gbt" and proxy.password
            token = base64.b64encode(f"{proxy.username}:{proxy.password}".encode()).decode()

            def status(target, auth):
                request = f"CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n"
                if auth:
                    request += f"proxy-authorization: Basic {auth}\r\n"
                with socket.create_connection((proxy.hostname, proxy.port), timeout=30) as sock:
                    sock.sendall((request + "\r\n").encode())
                    with sock.makefile("rb") as stream:
                        return int(stream.readline(1024).split()[1])

            assert status("github.com:443", None) == 407
            assert status("github.com:443", token.swapcase()) == 407
            assert status("git.gtahub.st:443", token) == 502
            assert status("github.com:80", token) == 502
            assert status("github.com:443", token) == 200
            proc.stdin.close()
            assert proc.wait(timeout=10) == 0
        finally:
            timer.cancel()
            if proc.poll() is None:
                proc.kill()
    print("PASS CONNECT authentication, GitHub-only scope, port restrictions and client shutdown")


def main():
    assert HELPER.is_file(), "build the launcher first"
    with tempfile.TemporaryDirectory(prefix="gbt-fg-test-") as tmp:
        root = Path(tmp).resolve()
        helper = shutil.copy2(HELPER, root / HELPER.name)
        command = [str(helper), "--gbt", str(helper)]
        env = dict(os.environ, LOCALAPPDATA=tmp, APPDATA=tmp, USERPROFILE=tmp)
        script = root / "probe.ps1"
        script.write_text(PS, encoding="utf-8-sig")
        for mode in ("auto", "fastgithub"):
            saved = subprocess.run(command + ["network-save"], input=json.dumps({"mode": mode}).encode(),
                                   cwd=root, env=env, capture_output=True, check=True, timeout=15)
            assert json.loads(saved.stdout) == dict(mode=mode, url="", hasCredentials=False)
            subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
                            str(script), mode], cwd=root, env=env, check=True, timeout=90)
        check_bridge(command, env, root)


if __name__ == "__main__":
    main()
