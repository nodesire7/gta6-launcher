"""FastGithub's clean-IP selection must accelerate direct GitHub updates.

This live-network regression loads the built helper, asks Updater to test every
route (the direct GitHub route uses the in-process FastGithub proxy), and
checks that the direct route is advertised and usable. It does not modify
system DNS, proxy settings or certificates.
"""
import json
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
HELPER = HELPER_DIR / "obj" / "GbtTools.exe"

PS = r'''
$ErrorActionPreference = 'Stop'
$a = [Reflection.Assembly]::LoadFile('__HELPER__')
$flags = [Reflection.BindingFlags]::Public -bor [Reflection.BindingFlags]::Static
$u = $a.GetType('LarpZhLauncher.Updater')
$routes = $u.GetMethod('Routes', $flags).Invoke($null, @())
$routeOut = @()
foreach ($r in $routes) {
  $routeOut += [pscustomobject]@{ name = [string]$r.Name; ok = [bool]$r.Ok; ms = [int]$r.ElapsedMs }
}
$fg = $a.GetType('LarpZhLauncher.FastGithubAcceleration')
$method = $fg.GetMethod('IsGitHubHost', [Reflection.BindingFlags]::NonPublic -bor [Reflection.BindingFlags]::Static)
$hosts = @('github.com', 'api.github.com', 'release-assets.githubusercontent.com', 'gh-proxy.com', 'evilgithub.com')
$mapped = @()
foreach ($h in $hosts) { $mapped += [bool]$method.Invoke($null, @([string]$h)) }
[pscustomobject]@{ routes = $routeOut; hosts = $mapped } | ConvertTo-Json -Depth 4 -Compress
'''


def main():
    assert HELPER.is_file(), "build the launcher first"
    with tempfile.TemporaryDirectory(prefix="gbt-fg-test-") as tmp:
        script = Path(tmp) / "probe.ps1"
        script.write_text(PS.replace("__HELPER__", str(HELPER)), encoding="utf-8-sig")
        out = subprocess.run(["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script)],
                             capture_output=True, timeout=180)
        if out.returncode != 0:
            raise AssertionError(out.stderr.decode("utf-8", "replace")[-2000:])
        text = out.stdout.decode("utf-8", "replace").strip().splitlines()[-1]
        data = json.loads(text)
    assert data["hosts"] == [True, True, True, False, False], data["hosts"]
    direct = [r for r in data["routes"] if "FastGithub" in r["name"]]
    assert direct and direct[0]["ok"], data["routes"]
    print("PASS FastGithub clean-IP direct GitHub route is usable (race winner: %s)" %
          next((r["name"] for r in data["routes"] if r["ok"]), "(none)"))


if __name__ == "__main__":
    main()
