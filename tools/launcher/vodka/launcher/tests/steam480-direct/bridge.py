"""Single-peer, loopback-only Steam 480 transport experiment. Requires Windows x64."""
import argparse
from contextlib import contextmanager, redirect_stderr, redirect_stdout
import ctypes as C
import hashlib
import math
import os
from pathlib import Path
import secrets
import socket
import struct
import sys
import tempfile
import threading
import time


DLL_SHA256 = 'e6d9bafb9a41e42fba7b21553db49f8719027af3f0deb23ff86cfc44d60e776d'
CHANNEL = 27126
MAGIC = b'G6D\x01'
HELLO, DATA = 1, 2
HOST, GUEST, SELF = 1, 2, 3
HEADER = struct.Struct('!4sBBQIHH')
CHUNK = 1200 - HEADER.size
MAX_UDP = 65507
P, I, U, H, B = C.c_void_p, C.c_int, C.c_uint32, C.c_uint64, C.c_bool


class Callback(C.Structure):
    _fields_ = [('user', I), ('kind', I), ('data', P), ('size', I)]


class Session(C.Structure):
    _fields_ = [('active', C.c_uint8), ('connecting', C.c_uint8), ('error', C.c_uint8),
                ('relay', C.c_uint8), ('bytes_queued', I), ('packets_queued', I),
                ('remote_ip', U), ('remote_port', C.c_uint16)]

class VersionMismatch(Exception):
    pass


class Steam:
    def __init__(self, path):
        if os.name != 'nt' or C.sizeof(P) != 8:
            raise RuntimeError('需要 Windows x64 运行环境')
        if hashlib.sha256(path.read_bytes()).hexdigest() != DLL_SHA256:
            raise RuntimeError('运行库版本不符，请使用随实验工具提供的 Valve x64 DLL')
        self.dll = C.CDLL(str(path))
        if self.fn('InitFlat', I, P)(C.create_string_buffer(1024)) != 0:
            raise RuntimeError('Steam 初始化失败，请确认已登录客户端并以同一用户运行')
        try:
            user = self.fn('SteamUser_v023', P)()
            utils = self.fn('SteamUtils_v011', P)()
            self.net = self.fn('SteamNetworking_v006', P)()
            if not (user and utils and self.net and self.fn('ISteamUtils_GetAppID', U, P)(utils) == 480):
                raise RuntimeError('Steam 480 接口不可用')
            if not self.fn('ISteamUser_BLoggedOn', B, P)(user):
                raise RuntimeError('Steam 当前未联机')
            self.own_id = self.fn('ISteamUser_GetSteamID', H, P)(user)
            # Set before any session creation, packet transmission or acceptance.
            if not self.network('AllowP2PPacketRelay', B, B)(self.net, False):
                raise RuntimeError('Steam 未接受禁用中继设置')
            self.fn('ManualDispatch_Init', None)()
            self.pipe = self.fn('GetHSteamPipe', I)()
            self.frame = self.fn('ManualDispatch_RunFrame', None, I)
            self.next = self.fn('ManualDispatch_GetNextCallback', B, I, C.POINTER(Callback))
            self.release = self.fn('ManualDispatch_FreeLastCallback', None, I)
            self.accept = self.network('AcceptP2PSessionWithUser', B, H)
            self.state = self.network('GetP2PSessionState', B, H, C.POINTER(Session))
            self.send_packet = self.network('SendP2PPacket', B, H, P, U, I, I)
            self.read_packet = self.network('ReadP2PPacket', B, P, U, C.POINTER(U), C.POINTER(H), I)
            self.close_channel = self.network('CloseP2PChannelWithUser', B, H, I)
            self.buffer = C.create_string_buffer(1024 * 1024)
            self.peer = None
        except BaseException:
            self.fn('Shutdown', None)()
            raise

    def fn(self, name, returns, *args):
        f = getattr(self.dll, 'SteamAPI_' + name)
        f.restype, f.argtypes = returns, args
        return f

    def network(self, name, returns, *args):
        return self.fn('ISteamNetworking_' + name, returns, P, *args)

    def pump(self):
        self.frame(self.pipe)
        msg = Callback()
        for _ in range(128):
            if not self.next(self.pipe, C.byref(msg)):
                break
            try:
                # P2PSessionRequest_t / P2PSessionConnectFail_t for this peer only.
                if msg.kind not in (1202, 1203) or msg.size < 8 or not msg.data:
                    continue
                if H.from_address(msg.data).value != self.peer:
                    continue
                if msg.kind == 1202:
                    self.accept(self.net, self.peer)
                elif msg.size >= 9:
                    code = C.c_uint8.from_address(msg.data + 8).value
                    raise RuntimeError('Steam 无法建立指定对端的 P2P 会话，错误码 ' + str(code))
            finally:
                self.release(self.pipe)

    def direct(self):
        state = Session()
        if not self.state(self.net, self.peer, C.byref(state)):
            return False
        if state.relay:
            raise RuntimeError('Steam 报告中继路径，已停止转发')
        return bool(state.active and not state.error)

    def send(self, packet, control=False):
        return self.send_packet(self.net, self.peer, packet, len(packet), 0 if control else 1, CHANNEL)

    def incoming(self):
        size, sender = U(), H()
        for _ in range(96):
            if not self.read_packet(self.net, self.buffer, len(self.buffer), C.byref(size), C.byref(sender), CHANNEL):
                return
            if sender.value == self.peer and HEADER.size <= size.value <= 1200:
                yield self.buffer[:size.value]

    def close(self):
        try:
            if self.peer is not None:
                self.close_channel(self.net, self.peer, CHANNEL)
        finally:
            self.fn('Shutdown', None)()


def pieces(data, role, nonce, seq):
    if len(data) > MAX_UDP:
        raise ValueError('UDP 数据报过长')
    for i in range(max(1, math.ceil(len(data) / CHUNK))):
        yield HEADER.pack(MAGIC, DATA, role, nonce, seq, len(data), i) + data[i*CHUNK:(i+1)*CHUNK]


class Reassembly:
    def __init__(self):
        self.pending = {}
        self.delivered = {}
        self.drops = 0

    def expire(self, now):
        for seq, (start, _, _) in list(self.pending.items()):
            if now - start > 2:
                del self.pending[seq]
                self.drops += 1
        for seq, start in list(self.delivered.items()):
            if now - start > 3:
                del self.delivered[seq]

    def feed(self, seq, total, index, part, now):
        count = max(1, math.ceil(total / CHUNK))
        if total > MAX_UDP or index >= count or len(part) != min(CHUNK, total - index*CHUNK):
            self.drops += 1
            return None
        if seq in self.delivered:
            return None
        if seq not in self.pending:
            if len(self.pending) >= 64:
                del self.pending[next(iter(self.pending))]
                self.drops += 1
            self.pending[seq] = now, total, {}
        _, original, parts = self.pending[seq]
        if original != total:
            self.drops += 1
            return None
        parts[index] = part
        if len(parts) < count:
            return None
        del self.pending[seq]
        if len(self.delivered) >= 512:
            del self.delivered[next(iter(self.delivered))]
        self.delivered[seq] = now
        return b''.join(parts[i] for i in range(count))


class Bridge:
    def __init__(self, link, role, port, version, log):
        self.link, self.role, self.log = link, role, log
        if not version or len(version) > 64 or not version.isascii() or not all(
                c.isalnum() or c in '-+._' for c in version):
            raise ValueError('版本标签无效')
        self.version = version.encode('ascii')
        self.remote_role = {HOST:GUEST, GUEST:HOST, SELF:SELF}[role]
        self.nonce, self.seq = secrets.randbits(64), secrets.randbits(32)
        self.remote_nonce = None
        self.hello_at = 0
        self.last_peer = 0
        self.ready = False
        self.rx = self.tx = self.dropped = 0
        self.reassembly = Reassembly()
        self.udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            self.udp.bind(('127.0.0.1', port if role == GUEST else 0))
            self.udp.setblocking(False)
            self.local_peer = ('127.0.0.1', port) if role == HOST else None
            if self.local_peer:
                self.udp.connect(self.local_peer)
        except BaseException:
            self.udp.close()
            raise

    def tick(self, now):
        self.link.pump()
        direct = self.link.direct()
        if now - self.hello_at >= 1:
            self.hello_at = now
            hello = HEADER.pack(MAGIC, HELLO, self.role, self.nonce, 0, len(self.version), 0)
            self.link.send(hello + self.version, control=True)
            self.reassembly.expire(now)
        if not direct or now - self.last_peer > 6:
            if self.ready:
                self.log('WAITING_DIRECT 直连中断，已暂停游戏数据')
                self.reassembly = Reassembly()
            self.ready = False
        for packet in self.link.incoming():
            if len(packet) < HEADER.size or len(packet) > 1200:
                continue
            magic, kind, role, nonce, seq, total, index = HEADER.unpack_from(packet)
            if magic != MAGIC or role != self.remote_role:
                continue
            if kind == HELLO and 0 < total <= 64 and len(packet) == HEADER.size + total and (seq, index) == (0, 0):
                if not direct:
                    continue
                if packet[HEADER.size:] != self.version:
                    self.ready = False
                    raise VersionMismatch
                if self.remote_nonce != nonce:
                    self.reassembly = Reassembly()
                    self.remote_nonce = nonce
                self.last_peer = now
                if not self.ready:
                    self.log('CONNECTED_DIRECT 对端握手完成，Steam 报告直连')
                    self.ready = True
            elif kind == DATA and self.ready and nonce == self.remote_nonce:
                data = self.reassembly.feed(seq, total, index, packet[HEADER.size:], now)
                if data is not None and self.local_peer and self.link.direct():
                    try:
                        self.udp.sendto(data, self.local_peer)
                        self.rx += 1
                    except OSError:
                        self.dropped += 1
        for _ in range(48):
            try:
                data, addr = self.udp.recvfrom(65535)
            except BlockingIOError:
                break
            except (ConnectionResetError, ConnectionRefusedError):
                self.dropped += 1
                break
            if not self.ready or addr[0] != '127.0.0.1' or not self.link.direct():
                self.dropped += 1
                continue
            if self.local_peer is None:
                self.local_peer = addr
            if self.local_peer != addr:
                self.dropped += 1
                continue
            self.seq = (self.seq + 1) & 0xffffffff
            if all(self.link.send(part) for part in pieces(data, self.role, self.nonce, self.seq)):
                self.tx += 1
            else:
                self.dropped += 1

    def close(self):
        self.udp.close()


def run(args, steam, log):
    if args.mode == 'whoami':
        log(str(steam.own_id))
        return 0
    role = {'host':HOST, 'guest':GUEST, 'self-test':SELF}[args.mode]
    if role == SELF:
        steam.peer = steam.own_id
    else:
        raw = sys.stdin.readline(64).strip() if args.peer_stdin else args.peer
        if not raw or not raw.isascii() or not raw.isdecimal() or len(raw) != 17:
            raise ValueError('请提供指定对端的个人 SteamID64')
        peer = int(raw)
        if peer >> 32 != 0x01100001 or peer & 0xffffffff == 0 or peer == steam.own_id:
            raise ValueError('请输入另一位玩家的个人 SteamID64')
        steam.peer = peer
    port = getattr(args, 'port', 0)
    if role != SELF and not (1 <= port <= 65535):
        raise ValueError('UDP 端口应为 1–65535')
    bridge = Bridge(steam, role, port, getattr(args, 'version', 'nettest-v1'), log)
    stop = threading.Event()
    if getattr(args, 'peer_stdin', False):
        def commands():
            for line in sys.stdin:
                if line.strip().lower() in ('stop', 'quit'):
                    stop.set()
                    break
        threading.Thread(target=commands, daemon=True).start()
    probe = None
    try:
        log('READY 已禁用 Steam P2P 中继，等待指定对端')
        deadline = time.monotonic() + args.timeout
        next_stats = time.monotonic() + 10
        payload = secrets.token_bytes(4200)
        last_probe = 0
        if role == SELF:
            probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            probe.bind(('127.0.0.1', 0))
            probe.setblocking(False)
        while not stop.is_set():
            now = time.monotonic()
            bridge.tick(now)
            if bridge.ready:
                if role != SELF:
                    deadline = now + args.timeout
                elif now - last_probe > 0.35:
                    probe.sendto(payload, bridge.udp.getsockname())
                    last_probe = now
            if probe is not None:
                try:
                    if probe.recv(65535) == payload:
                        log('SELF_TEST_OK 本机 Steam 自连已往返 4200 字节')
                        return 0
                except BlockingIOError:
                    pass
            if now >= deadline:
                log('TIMEOUT 指定对端未在时限内建立或恢复直连')
                return 3
            if now >= next_stats:
                log(f'STATS 转发数据报 发={bridge.tx} 收={bridge.rx} 丢弃={bridge.dropped+bridge.reassembly.drops}')
                next_stats = now + 10
            time.sleep(.005)
        return 0
    finally:
        if probe is not None:
            probe.close()
        bridge.close()


@contextmanager
def quiet_native_output():
    saved = [os.dup(1), os.dup(2)]
    def sync_windows():
        if os.name == 'nt':
            import msvcrt
            for std, fd in ((-11, 1), (-12, 2)):
                C.windll.kernel32.SetStdHandle(std, P(msvcrt.get_osfhandle(fd)))
    try:
        with open(os.devnull, 'w') as quiet:
            os.dup2(quiet.fileno(), 1)
            os.dup2(quiet.fileno(), 2)
            sync_windows()
            yield
    finally:
        for fd, previous in zip((1, 2), saved):
            os.dup2(previous, fd)
            os.close(previous)
        sync_windows()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='mode', required=True)
    for mode in ('host', 'guest', 'self-test', 'whoami'):
        sub = commands.add_parser(mode)
        sub.add_argument('--dll', type=Path, required=True)
        if mode in ('host', 'guest'):
            peer = sub.add_mutually_exclusive_group(required=True)
            peer.add_argument('--peer')
            peer.add_argument('--peer-stdin', action='store_true')
            sub.add_argument('--port', type=int, default=7788 if mode == 'host' else 17788)
            sub.add_argument('--version', required=True)
        if mode != 'whoami':
            sub.add_argument('--timeout', type=int, default=30, choices=range(1, 301), metavar='1..300')
    args = parser.parse_args()
    # Native diagnostic output is not part of our CLI and may include account identifiers.
    with os.fdopen(os.dup(1), 'w', encoding='utf-8', errors='replace') as output, os.fdopen(os.dup(2), 'w', encoding='utf-8', errors='replace') as errors:
        def log(message):
            print(message, file=output, flush=True)
        try:
            path = args.dll.resolve()
            original = Path.cwd()
            previous = {k: os.environ.get(k) for k in ('SteamAppId', 'SteamGameId')}
            sys.stdout.flush()
            sys.stderr.flush()
            with quiet_native_output(), redirect_stdout(output), redirect_stderr(errors):
                with tempfile.TemporaryDirectory(prefix='steam480-direct-') as scratch:
                    os.chdir(scratch)
                    try:
                        Path('steam_appid.txt').write_bytes(b'480')
                        os.environ.update(SteamAppId='480', SteamGameId='480')
                        steam = Steam(path)
                        try:
                            return run(args, steam, log)
                        finally:
                            steam.close()
                            if args.mode != 'whoami': log('STOPPED 实验连接已关闭')
                    finally:
                        os.chdir(original)
                        for name, value in previous.items():
                            if value is None:
                                os.environ.pop(name, None)
                            else:
                                os.environ[name] = value
        except VersionMismatch:
            log('VERSION_MISMATCH 双方的 Menyoo 版本标签不同，已拒绝转发')
            return 4
        except KeyboardInterrupt:
            return 0
        except (AttributeError, OSError, RuntimeError, ValueError) as e:
            print('ERROR ' + str(e), file=errors, flush=True)
            return 2


if __name__ == '__main__':
    raise SystemExit(main())
