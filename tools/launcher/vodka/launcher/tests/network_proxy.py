"""Exercise GbtTools through local HTTP/SOCKS proxies. No system settings or real installs are touched."""
import argparse
import base64
from contextlib import contextmanager
from pathlib import Path
import json
import os
import select
import socket
import subprocess
import tempfile
import threading

BASE = Path(__file__).resolve().parents[3]
EXE = BASE / "obj/GbtTools.exe"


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


def live_github(sock):
    # Optional live check. Forward the single HEAD probe to the fixed official host only.
    with socket.create_connection(("github.com", 443), timeout=8) as real:
        while True:
            ready = select.select([sock, real], [], [], 15)[0]
            if not ready:
                break
            for source in ready:
                data = source.recv(65536)
                if not data:
                    return
                (real if source == sock else sock).sendall(data)


@contextmanager
def listener(protocol, auth=False, live=False):
    observed = []
    errors = []
    stop = threading.Event()
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        server.listen(10)
        server.settimeout(0.1)

        def accept():
            while not stop.is_set():
                try:
                    sock, _ = server.accept()
                except socket.timeout:
                    continue
                except OSError:
                    return
                with sock:
                    try:
                        sock.settimeout(10)
                        fn = http if protocol == "http" else socks4 if protocol.startswith("socks4") else socks5
                        target = fn(sock, auth)
                        if target is None:
                            continue
                        observed.append(target)
                        if live:
                            try:
                                live_github(sock)
                            except (ConnectionResetError, ConnectionAbortedError):
                                # GbtTools may close its keep-alive socket by exiting.
                                # The caller still requires a successful HTTP response.
                                pass
                        else:
                            # Ensure end-to-end TLS starts through the selected proxy. Disconnect
                            # the test tunnel without ever contacting the target.
                            assert take(sock, 1) == b"\x16"
                    except Exception as exc:
                        errors.append(exc)
                        return

        thread = threading.Thread(target=accept, daemon=True)
        thread.start()
        try:
            credentials = "test:pa%3Ass%40word@" if auth else ""
            if protocol.startswith("socks4") and auth:
                credentials = "test@"
            yield f"{protocol}://{credentials}127.0.0.1:{server.getsockname()[1]}", observed
        finally:
            stop.set()
            thread.join(timeout=3)
            if errors:
                raise errors[0]


def test(helper: Path, live: bool):
    with tempfile.TemporaryDirectory(prefix="gbt-network-test-") as tmp:
        root = Path(tmp).resolve()
        app = root / "launcher.exe"
        app.touch()
        env = dict(os.environ, LOCALAPPDATA=tmp, APPDATA=tmp, USERPROFILE=tmp)
        config = root / "GBTGame/Launcher/network-proxy.dat"

        def call(op, data=None, ok=True, arg=""):
            cmd = [str(helper), "--gbt", str(app), op, arg]
            raw = json.dumps(data, ensure_ascii=False).encode() if data is not None else b""
            proc = subprocess.run(cmd, input=raw, capture_output=True, timeout=25, env=env, cwd=root)
            out, err = proc.stdout.decode(), proc.stderr.decode()
            for needle in ("pa%3Ass", "pa:ss@", "plain-key"):
                assert needle not in err and (op == "network-resolve" or needle not in out)
            if ok:
                assert proc.returncode == 0, (op, err)
                return json.loads(out)
            assert proc.returncode != 0 and err, (op, out)

        def custom(url, **kwargs):
            return dict(mode="custom", url=url, **kwargs)

        auto = dict(mode="system", url="", hasCredentials=False)
        assert call("network-get") == auto and not config.exists()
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
        assert call("network-save", custom("socks://[::1]:1234/"))["url"] == "socks5h://[::1]:1234"
        assert call("network-save", dict(mode="direct")) == dict(mode="direct", url="", hasCredentials=False)
        assert call("network-resolve") == dict(mode="direct", url="")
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
        # The launcher updater also uses the configured proxy without invoking mirror races.
        with listener("http", auth=True) as (url, observed):
            call("network-save", custom(url))
            assert call("self-check") == ""
            assert observed and set(observed) <= {"github.com", "api.github.com"}, observed
        config.write_bytes(b"corrupted")
        call("network-get", ok=False)
        assert call("network-save", dict(mode="system")) == auto
        print("PASS primary, fallback and update hosts use saved transport, corrupt settings fail closed", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--helper", type=Path, default=EXE)
    parser.add_argument("--live", action="store_true", help="Actually relay the TLS probe to GitHub")
    args = parser.parse_args()
    test(args.helper.resolve(strict=True), args.live)
