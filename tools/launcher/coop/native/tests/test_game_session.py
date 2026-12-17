"""Exercise the built plugin with a mock public SDK, real loopback UDP and the product Steam bridge."""
import contextlib
import ctypes
import json
import os
from pathlib import Path
import queue
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import vehicle_scenarios
import combat_scenarios

MAX_PEERS = 15
ACK = struct.Struct("<QII")
STATE = struct.Struct("<4sBBBBIIQffffQ")
GAME_MODEL = 0x8877665544332200


def snapshot(player, sequence, session=None, *, ready=True):
    point = (player * 1000 + sequence * .02, 12, 18.5, .15) if ready else (0, 0, 0, 0)
    return STATE.pack(b"GBT3", 3, 1, 1 if player == 1 else 2, int(ready), sequence,
                      player if session is None else session, GAME_MODEL if ready else 0, *point, player) + bytes(384) + struct.pack("<Q", 1) + bytes(192)


def departure(player):
    return STATE.pack(b"GBT3", 3, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, player) + bytes(384) + struct.pack("<Q", 1) + bytes(192)


def stream_lines(file, output):
    for line in file:
        output.put(line.strip())


def child(root, config, player, double):
    if config == "missing":
        os.environ.pop("GBT_COOP_SESSION", None)
    else:
        os.environ["GBT_COOP_SESSION"] = config
    with os.add_dll_directory(str(root)):
        sdk = ctypes.WinDLL(str(root / "ViceHook.dll"))
        original = ctypes.WinDLL(str(root / "GBTCoop.asi"))
        if double:
            copy = ctypes.WinDLL(str(root / "shadow" / "GBTCoop.asi"))
        if player == 0:
            assert sdk.testRegistered() == 0
            return
        assert sdk.testRegistered() == 3 * (1 + int(double))
        commands = queue.Queue()
        threading.Thread(target=stream_lines, args=(sys.stdin, commands), daemon=True).start()
        sdk.testStart(player)
        print("STARTED", flush=True)
        while True:
            sdk.testStep()
            while not commands.empty():
                cmd = commands.get().split()
                if cmd[0] == "quit":
                    os._exit(0)
                if cmd[0] == "stats":
                    out = (ctypes.c_int * 7)()
                    sdk.testStats(out)
                    print(json.dumps(list(out)), flush=True)
                elif cmd[0].startswith("vehicle-"):
                    vehicle_scenarios.command(sdk,cmd)
                elif cmd[0].startswith("combat-"):
                    combat_scenarios.command(sdk,cmd)
                else:
                    {"reject": sdk.testReject, "model": sdk.testModel, "ready": sdk.testPlayer}[cmd[0]](int(cmd[1]))
            time.sleep(.009)


class Process:
    def __init__(self, args):
        self.p = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.lines = queue.Queue()
        threading.Thread(target=stream_lines, args=(self.p.stdout, self.lines), daemon=True).start()

    def send(self, command):
        self.p.stdin.write(command + "\n")
        self.p.stdin.flush()

    def read(self, timeout=8):
        try:
            return self.lines.get(timeout=timeout)
        except queue.Empty:
            raise AssertionError(f"No reply from {self.p.args}, exit={self.p.poll()}") from None

    def expect(self, text, timeout=12):
        until = time.monotonic() + timeout
        while True:
            line = self.read(max(.05, until - time.monotonic()))
            if line == text or line.startswith(text + " "):
                return line
            if time.monotonic() >= until:
                raise AssertionError((text, line))

    def stop(self):
        if self.p.poll() is None:
            self.p.terminate()
        self.p.wait(timeout=5)
        self.p.stdin.close()
        self.p.stdout.close()


def game(stack, root, config, player, double=False):
    proc = Process([sys.executable, __file__, str(root), "--client", config, str(player), str(int(double))])
    stack.callback(proc.stop)
    assert proc.read() == "STARTED"
    return proc


def stats(proc):
    proc.send("stats")
    result = json.loads(proc.read())
    assert result[3] == 0 and result[6] == 1, result
    return result


def until(check, seconds=12):
    end = time.monotonic() + seconds
    while True:
        if check():
            return
        if time.monotonic() >= end:
            raise AssertionError(f"Timed out waiting for {check}")
        time.sleep(.07)


def bound_socket():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(("127.0.0.1", 0))
    return sock


def udp_checks(root):
    for invalid in ("missing", "host:0", "guest:65536", "host:12abc", "guest:8.8.8.8:80"):
        subprocess.run([sys.executable, __file__, str(root), "--client", invalid, "0", "0"], check=True, timeout=10)
    shadow = root / "shadow" / "GBTCoop.asi"
    shadow.parent.mkdir(exist_ok=True)
    shutil.copyfile(root / "GBTCoop.asi", shadow)
    with contextlib.ExitStack() as stack:
        with bound_socket() as reserve:
            port = reserve.getsockname()[1]
        server = game(stack, root, f"host:{port}", 1, True)
        sock = stack.enter_context(bound_socket())
        sock.settimeout(.2)
        address = ("127.0.0.1", port)
        def send(packet):
            sock.sendto(packet, address)

        # Same runtime session value on several *different* Steam IDs is valid.
        start = time.monotonic()
        seq = 0
        acked = set()
        first = snapshot(2,1,91)
        for bad in (first[:-1], first+b"x", b"MYCP", first[:6]+bytes([1])+first[7:]):
            send(bad)
        while len(acked) < 15:
            assert time.monotonic()-start < 8
            seq += 1
            for player in range(2,17):
                send(snapshot(player,seq,91))
            send(first)
            try:
                data, source = sock.recvfrom(2048)
            except (TimeoutError, ConnectionResetError):
                continue
            assert len(data)==632 and source[1]==port
            header = STATE.unpack_from(data)
            assert header[:5]==(b"GBT3",3,1,1,1) and header[-1]==0
            for peer_id, token, frame in ACK.iter_unpack(data[48:288]):
                if peer_id:
                    assert 2<=peer_id<=16 and token==91 and 0<frame<=seq
                    acked.add(peer_id)
        # All 15 slots active, cannot allocate a 16th replica or accept from another UDP gateway.
        send(snapshot(17,200))
        with bound_socket() as unrelated:
            unrelated.sendto(departure(2),address)
        time.sleep(.12)
        mask = (1<<16)-2
        assert stats(server)[4]==mask
        send(departure(7))
        bit = 1<<(7-1)
        until(lambda: stats(server)[4]==mask^bit)
        send(snapshot(7,1,1002))
        until(lambda: stats(server)[4]==mask)
        # Departure from an unrecognised sender, unknown format or stale frame cannot redirect anything.
        send(snapshot(7,1,1002))
        until(lambda: stats(server)[4]==0, 9)
        result=stats(server)
        assert result[0]==result[2]==16, result
        print("PASS actual ASI with duplicate loader copies, 15 replicas, source isolation, invalid/old frames,"
              " capacity, departures/rejoin and timeout cleanup",flush=True)


def all_masks(games, players):
    mask=sum(1<<(i-1) for i in players)
    for i in players:
        result=stats(games[i])
        expected=mask^(1<<(i-1))
        if result[4]!=expected or result[5]!=expected:
            return False
    return True


def with_relay(root, exe):
    count=16
    players=list(range(1,count+1))
    with contextlib.ExitStack() as stack:
        with bound_socket() as reserve:
            port=reserve.getsockname()[1]
        relay=Process([exe,"--bridge",str(port),str(count)])
        stack.callback(relay.stop)
        hello=relay.expect("GBT_BRIDGE").split()[1:]
        assert len(hello)==count-1,hello
        games={1: game(stack,root,f"host:{port}",1)}
        for i,endpoint in enumerate(hello,2):
            games[i]=game(stack,root,"guest:"+endpoint.split(":")[-1],i)
        relay.expect("GBT_GAME_CONNECTED true",30)
        until(lambda: all_masks(games,players),18)
        counts={i:stats(games[i])[0] for i in players}
        assert all(n==15 for n in counts.values()),counts

        vehicle_scenarios.check(games, until, relay)

        # All 16 replicas initially share a model. Only the changed player's replica is replaced.
        games[8].send("model 1")
        until(lambda: all(stats(games[i])[0]==counts[i]+int(i!=8) for i in players))
        until(lambda: all_masks(games,players))
        games[16].stop()
        relay.send("REMOVE 16")
        relay.expect("GBT_REMOVED 16")
        until(lambda: all_masks(games,players[:-1]))
        relay.send("REJOIN 16")
        rejoin=relay.expect("GBT_REJOINED 16").split()[-1]
        games[16]=game(stack,root,"guest:"+rejoin.split(":")[-1],16)
        until(lambda: all_masks(games,players),18)
        # Clear/recreate player 16, with player 1's SDK rejecting all its movement.
        games[1].send("reject 16")
        games[16].send("ready 0")
        until(lambda: not (stats(games[1])[4] & (1<<15)))
        games[16].send("ready 1")
        # Readiness must remain false after the fresh remote character appears but cannot be positioned.
        until(lambda: stats(games[1])[4] == (1<<16)-2)
        print("PASS 16 actual plugins + 16 production bridges, all 240 directed player replicas moved,"
              " shared model, independent model change, member removal and identity-preserving rejoin",flush=True)
    # In a fresh room no earlier notifications can mask a false positive when movement is refused.
    with contextlib.ExitStack() as stack:
        with bound_socket() as reserve:
            port=reserve.getsockname()[1]
        relay=Process([exe,"--bridge",str(port),"2"]);stack.callback(relay.stop)
        endpoint=relay.expect("GBT_BRIDGE").split()[-1]
        host=game(stack,root,f"host:{port}",1)
        host.send("reject 2")
        guest=game(stack,root,"guest:"+endpoint.split(":")[-1],2)
        until(lambda: stats(host)[4]==2 and stats(guest)[4]==1)
        time.sleep(1.3)
        assert stats(host)[5]==0
        while not relay.lines.empty():
            assert relay.lines.get()!="GBT_GAME_CONNECTED true"
        host.send("reject 0")
        relay.expect("GBT_GAME_CONNECTED true")
        print("PASS synchronization withheld until both SDKs applied a peer's coordinates",flush=True)
    combat_scenarios.check(root,exe,Process,game,bound_socket,until)


if __name__=="__main__":
    root=Path(sys.argv[1]).resolve(strict=True)
    if len(sys.argv)>2 and sys.argv[2]=="--client":
        child(root,sys.argv[3],int(sys.argv[4]),sys.argv[5]=="1")
    elif len(sys.argv)>2 and sys.argv[2]=="--relay":
        with_relay(root,sys.argv[3])
    else:
        udp_checks(root)
