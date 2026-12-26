"""Exercise GbtTools through local HTTP/SOCKS proxies. No system settings or real installs are touched."""
import argparse
import base64
from contextlib import contextmanager
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import getproxies
import json
import os
import select
import socket
import socketserver
import subprocess
import tempfile
import threading

BASE = Path(__file__).resolve().parents[3]
EXE = BASE / "obj/GbtTools.exe"
RELEASE_HOSTS = {"github.com", "api.github.com"}
ASSET_HOSTS = {"release-assets.githubusercontent.com", "objects.githubusercontent.com",
               "github-releases.githubusercontent.com"}


def take(sock, count):
    data = bytearray()
    while len(data) < count:
        part = sock.recv(count - len(data))
        if not part:
            raise ConnectionError("truncated packet")
        data.extend(part)
    return bytes(data)


def until(sock, suffix):
    data = bytearray()
    while not data.endswith(suffix):
        assert len(data) < 16384
        data.extend(take(sock, 1))
    return bytes(data[:-len(suffix)])


def socks5(sock, auth):
    assert take(sock, 3) == (b"\5\1\2" if auth else b"\5\1\0")
    sock.sendall(b"\5\2" if auth else b"\5\0")
    if auth:
        assert take(sock, 1) == b"\1"
        assert take(sock, take(sock, 1)[0]) == b"test"
        assert take(sock, take(sock, 1)[0]) == b"pa:ss@word"
        sock.sendall(b"\1\0")
    assert take(sock, 3) == b"\5\1\0"
    kind = take(sock, 1)[0]
    if kind == 3:
        host = take(sock, take(sock, 1)[0]).decode("ascii")
    elif kind == 1:
        host = socket.inet_ntop(socket.AF_INET, take(sock, 4))
    elif kind == 4:
        host = socket.inet_ntop(socket.AF_INET6, take(sock, 16))
    else:
        raise AssertionError("unknown SOCKS address type")
    assert take(sock, 2) == b"\x01\xbb"
    sock.sendall(b"\5\0\0\1\x7f\0\0\1\0\1")
    return host


def socks4(sock, auth):
    assert take(sock, 4) == b"\4\1\x01\xbb"
    addr = take(sock, 4)
    assert until(sock, b"\0") == (b"test" if auth else b"")
    name = until(sock, b"\0").decode("ascii") if addr == b"\0\0\0\1" else socket.inet_ntoa(addr)
    sock.sendall(b"\0Z\0\0\0\0\0\0")
    return name


def http(sock, auth):
    header = until(sock, b"\r\n\r\n").split(b"\r\n")
    first = header[0].split()
    assert first[0] == b"CONNECT" and first[1].endswith(b":443")
    if auth:
        value = next((line for line in header if line.lower().startswith(b"proxy-authorization:")), None)
        if value is None:
            sock.sendall(b'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="QA"\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
            return None
        assert value.split()[-1] == base64.b64encode(b"test:pa:ss@word")
    sock.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
    return first[1].decode("ascii").split(":")[0]


def live_github(sock, target, interrupt):
    # Only the opt-in live tests relay traffic. Preserve end-to-end TLS.
    assert target in RELEASE_HOSTS | ASSET_HOSTS, target
    # Let a machine with a local system HTTP proxy keep its normal GitHub connectivity.
    # The tested helper still has to reach our authenticated test tunnel first.
    proxy = urlsplit(getproxies().get("https", ""))
    local = proxy.scheme == "http" and proxy.hostname in ("127.0.0.1", "localhost", "::1") and not proxy.username
    upstream = HTTPConnection(proxy.hostname, proxy.port, timeout=10) if local else HTTPConnection(target, 443, timeout=10)
    if local:
        upstream.set_tunnel(target, 443)
    upstream.connect()
    received = 0
    with upstream.sock as real:
        while True:
            ready = select.select([sock, real], [], [], 15)[0]
            if not ready:
                break
            for source in ready:
                data = source.recv(65536)
                if not data:
                    return
                (real if source == sock else sock).sendall(data)
                if source == real and target in ASSET_HOSTS and interrupt is not None:
                    received += len(data)
                    if received >= 128 * 1024:
                        interrupt.set()
                        return


@contextmanager
def listener(protocol, auth=False, live=False, interrupt=None):
    observed = []
    errors = []
    fn = http if protocol == "http" else socks4 if protocol.startswith("socks4") else socks5

    class Tunnel(socketserver.BaseRequestHandler):
        def handle(self):
            sock = self.request
            try:
                sock.settimeout(10)
                target = fn(sock, auth)
                if target is None:
                    return
                observed.append(target)
                if live:
                    # With local DNS the probe sends an IP, never let a client pick an arbitrary IP.
                    try:
                        live_github(sock, "github.com" if protocol in ("socks4", "socks5") else target, interrupt)
                    except (ConnectionResetError, ConnectionAbortedError):
                        # The client can exit while closing keep-alive sockets.
                        pass
                else:
                    # Drop TLS before contacting the target. A failed probe must not switch to direct.
                    assert take(sock, 1) == b"\x16"
            except Exception as exc:
                errors.append(exc)

    # A download can follow redirects to another host while keeping the first connection open.
    with socketserver.ThreadingTCPServer(("127.0.0.1", 0), Tunnel) as server:
        thread = threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True)
        thread.start()
        try:
            credentials = "test:pa%3Ass%40word@" if auth else ""
            if protocol.startswith("socks4") and auth:
                credentials = "test@"
            yield f"{protocol}://{credentials}127.0.0.1:{server.server_address[1]}", observed
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=3)
            if errors:
                raise errors[0]


def test(helper: Path, live: bool, live_update=False, interrupt_update=False):
    with tempfile.TemporaryDirectory(prefix="gbt-network-test-") as tmp:
        root = Path(tmp).resolve()
        app = root / "launcher.exe"
        app.touch()
        env = dict(os.environ, LOCALAPPDATA=tmp, APPDATA=tmp, USERPROFILE=tmp)
        config = root / "GBTGame/Launcher/network-proxy.dat"

        def call(op, data=None, ok=True, arg=""):
            cmd = [str(helper), "--gbt", str(app), op, arg]
            raw = json.dumps(data, ensure_ascii=False).encode() if data is not None else b""
            timeout = 3600 if live_update and op == "self-prepare" else 90 if op.startswith("self-") else 25
            proc = subprocess.run(cmd, input=raw, capture_output=True, timeout=timeout, env=env, cwd=root)
            out, err = proc.stdout.decode(), proc.stderr.decode()
            for needle in ("pa%3Ass", "pa:ss@", "plain-key"):
                assert needle not in err and (op == "network-resolve" or needle not in out)
            if ok:
                assert proc.returncode == 0, (op, err)
                return json.loads(out)
            assert proc.returncode != 0 and err, (op, out)
            if op.startswith("self-"):
                assert "已是最新" not in err, (op, err)

        def custom(url, **kwargs):
            return dict(mode="custom", url=url, **kwargs)

        def client(mode, targets=()):
            # Reproduce Rust's line-oriented private pipe. Never print credential-bearing URLs.
            proc = subprocess.run([helper, "--gbt", app, "network-client"],
                                  input="".join(target + "\n" for target in targets).encode(),
                                  capture_output=True, timeout=30, env=env, cwd=root)
            assert proc.returncode == 0 and not proc.stderr, mode
            header, *results = [json.loads(line) for line in proc.stdout.splitlines() if line != b"null"]
            assert header["mode"] == mode and len(results) == len(targets)
            if not targets:
                return header["url"]
            return {target: result["url"] for target, result in zip(targets, results)}

        system = dict(mode="system", url="", hasCredentials=False)
        assert call("network-get") == system and not config.exists()
        for url in ("", "http://host", "socks5://localhost:0", "http://example:65536",
                    "http://example:80/path", "socks4://test:plain-key@host:1",
                    "socks5://user@host:1", "socks5://test:%00@host:2",
                    "ftp://user:plain-key@host:1234", "socks5h://user:plain-key@host:4?query"):
            call("network-save", custom(url), False)
        assert not config.exists()
        call("network-save", custom("http://test:pa%3Ass%40word@127.0.0.1:3128"))
        assert b"pa%3Ass" not in config.read_bytes() and b"pa:ss@" not in config.read_bytes()
        read = call("network-get")
        assert read == dict(mode="custom", url="http://127.0.0.1:3128", hasCredentials=True)
        assert call("network-save", custom(read["url"], keepCredentials=True)) == read
        call("network-save", custom("http://127.0.0.1:3129", keepCredentials=True), False)
        assert call("network-resolve") == dict(mode="custom", url="http://test:pa%3Ass%40word@127.0.0.1:3128")
        assert client("custom") == "http://test:pa%3Ass%40word@127.0.0.1:3128"
        assert call("network-save", custom("socks://[::1]:1234/"))["url"] == "socks5h://[::1]:1234"
        assert call("network-save", dict(mode="direct")) == dict(mode="direct", url="", hasCredentials=False)
        assert call("network-resolve") == dict(mode="direct", url="")
        assert client("direct") == ""
        print("PASS private DPAPI persistence, redaction, input constraints, system and direct", flush=True)

        for scheme, auth in (("http", False), ("http", True), ("socks", False), ("socks5h", True),
                             ("socks5", False), ("socks4", False), ("socks4a", True)):
            with listener(scheme, auth, live=live) as (url, observed):
                result = call("network-test", custom(url), ok=live)
                if live:
                    assert "GitHub" in result
                assert observed, (scheme, "probe never reached proxy")
                if scheme in ("socks5", "socks4"):
                    assert all(host != "github.com" for host in observed), observed
                else:
                    assert all(host == "github.com" for host in observed), observed
                assert call("network-get")["mode"] == "direct", "probe saved draft settings"
            print("PASS", scheme, "authenticated" if auth else "anonymous", flush=True)

        # A new helper instance must also use the saved transport for a non-GitHub route.
        with listener("socks5h") as (url, observed):
            call("network-save", custom(url))
            call("vodka-latest", ok=False)
            assert "git.vodka.build" in observed and "git.gtahub.st" in observed, observed
            assert all(host in ("git.vodka.build", "git.gtahub.st") for host in observed), observed
        # Each invocation reads its own snapshot. Both the latest redirect and the fallback
        # release feed must traverse the selected proxy, even when the primary fails.
        for scheme in ("http", "socks5h"):
            with listener(scheme, auth=True) as (url, observed):
                call("network-save", custom(url))
                for action in ("self-check", "self-info", "self-prepare"):
                    observed.clear()
                    call(action, ok=False)
                    assert len(observed) >= 2 and set(observed) <= RELEASE_HOSTS, (action, observed)
                    assert not list(root.glob(".gbt-launcher-*"))
            print("PASS", scheme, "self-update errors propagate without bypassing proxy", flush=True)

        if live_update or interrupt_update:
            # Only the file version is read. Never execute either the fixture or the staged EXE.
            src = root / "version.cs"
            src.write_text('[assembly:System.Reflection.AssemblyFileVersion("1.0.0.0")]', encoding="ascii")
            csc = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
            subprocess.run([csc, "/nologo", "/target:library", "/out:launcher.exe", src.name],
                           cwd=root, env=env, check=True, timeout=20)
            original = app.read_bytes()
            with listener("http", auth=True, live=True) as (url, observed):
                call("network-save", custom(url))
                offer = call("self-info")
                assert offer["tag"].startswith("v") and "github.com" in observed, observed
            # Switch transports between checking and downloading. The previous proxy is now closed.
            interrupt = threading.Event() if interrupt_update else None
            with listener("socks5h", auth=True, live=True, interrupt=interrupt) as (url, observed):
                call("network-save", custom(url))
                path = call("self-prepare", arg=offer["tag"], ok=live_update)
                assert "github.com" in observed and ASSET_HOSTS.intersection(observed), observed
                assert app.read_bytes() == original
                if interrupt_update:
                    assert interrupt.is_set() and not list(root.glob(".gbt-launcher-*"))
                    print("PASS incomplete update discarded", offer["tag"], sorted(set(observed)), flush=True)
                else:
                    staged = Path(path).resolve(strict=True)
                    assert staged.parent == root and staged.match(".gbt-launcher-*.exe")
                    assert staged.stat().st_size > 0
                    print("PASS staged verified update", offer["tag"], sorted(set(observed)), flush=True)

        config.write_bytes(b"corrupted")
        call("network-get", ok=False)
        assert call("network-save", dict(mode="system")) == system
        print("PASS primary, fallback and update hosts use saved transport, corrupt settings fail closed", flush=True)

        # Compare with actual per-host Windows rules (including bypasses or PAC), without
        # assuming the test machine has a proxy or printing system proxy credentials.
        github = {"https://" + host + "/" for host in RELEASE_HOSTS | ASSET_HOSTS | {"raw.githubusercontent.com"}}
        other = {"https://git.gtahub.st/", "https://github.com.example.org/", "https://fakegithubusercontent.com/",
                 "https://github.com:8443/", "http://github.com/"}
        baseline = client("system", sorted(github | other))
        for mode in ("fastgithub", "auto", "direct", "system"):
            expected = dict(mode=mode, url="", hasCredentials=False)
            assert call("network-save", dict(mode=mode)) == expected
            assert call("network-get") == expected
            addresses = client(mode, baseline) if mode != "direct" else dict.fromkeys(baseline, "")
            for target, normal in baseline.items():
                route = dict(mode="custom" if normal else "direct", url=normal)
                if mode == "direct":
                    route = dict(mode="direct", url="")
                elif target in github and (mode == "fastgithub" or (mode == "auto" and not normal)):
                    route = dict(mode="fastgithub", url="")
                if route["mode"] == "fastgithub":
                    proxy = urlsplit(addresses[target])
                    assert proxy.scheme == "http" and proxy.hostname == "127.0.0.1" and proxy.port
                    assert proxy.username == "gbt" and proxy.password
                else:
                    assert addresses[target] == route["url"], (mode, target)
                assert call("network-resolve", arg=target) == route, (mode, target)
        print("PASS FastGithub host boundaries, system proxies and transport switching", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--helper", type=Path, default=EXE)
    parser.add_argument("--live", action="store_true", help="Actually relay the TLS probe to GitHub")
    update = parser.add_mutually_exclusive_group()
    update.add_argument("--live-update", action="store_true",
                        help="Check and stage a real GitHub update in a disposable folder, without installing it")
    update.add_argument("--interrupt-update", action="store_true",
                        help="Interrupt a real GitHub download after 128 KiB to verify failure and cleanup")
    args = parser.parse_args()
    test(args.helper.resolve(strict=True), args.live, args.live_update, args.interrupt_update)
