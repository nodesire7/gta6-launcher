"""Test a live GBT game on loopback. Use isolated game/profile copies for QA.

Start this fixture, then launch the game with GBT_COOP_SESSION=guest:<listen-port>.
It reuses the game's player model, sends one scripted peer a few metres away and
waits for the game to confirm its replica's position. To connect two actual
games instead, supply --host-port and launch the other with host:<host-port>.
The bridge in this fixture substitutes for Steam. Its test IDs are local only.
"""
import argparse
import math
import secrets
import select
import socket
import struct
import time


HEADER = struct.Struct('<4sBBBBIIQffffQ')
APPLIED = struct.Struct('<QII')
RECIPIENT = 432
HOST, GUEST = 1, 2
SCRIPT_SESSION = secrets.randbits(32) or 1


def read_game(data, role):
    if len(data) not in (440, 632):
        return None
    magic, version, kind, sender, ready, seq, token, model, x, y, z, yaw, author = HEADER.unpack_from(data)
    if (magic, version, kind, sender, author) != (b'GBT3', 3, 1, role, 0):
        return None
    if ready not in (0, 1) or not seq or not token or struct.unpack_from('<Q', data, RECIPIENT)[0]:
        return None
    if not all(math.isfinite(v) for v in (x, y, z, yaw)) or bool(model) != bool(ready):
        return None
    return token, seq, model, (x, y, z, yaw)


def script_frame(size, seq, model, point):
    frame = bytearray(size)
    x, y, z, yaw = point
    HEADER.pack_into(frame, 0, b'GBT3', 3, 1, HOST, bool(model), seq, SCRIPT_SESSION,
                     model, x + 2 if model else 0, y, z, yaw, HOST)
    struct.pack_into('<Q', frame, RECIPIENT, GUEST)
    return frame


def test(sock, host_port, timeout):
    host = ('127.0.0.1', host_port)
    guest = None
    streams, verified = {}, set()
    wire_size = None
    script_seq = 0
    limit = time.monotonic() + timeout
    while time.monotonic() < limit:
        if not select.select([sock], [], [], min(1.0, max(0, limit-time.monotonic())))[0]:
            continue
        try:
            data, addr = sock.recvfrom(2048)
        except ConnectionResetError:  # On Windows the second game may still be starting.
            continue
        role = HOST if host_port and addr == host else GUEST
        if addr[0] != '127.0.0.1' or (role == GUEST and guest not in (None, addr)):
            continue
        state = read_game(data, role)
        if state is None:
            continue
        if wire_size is not None and wire_size != len(data):
            raise ValueError(f'Test games use different snapshot sizes: {wire_size} and {len(data)} bytes')
        wire_size = len(data)
        if role == GUEST:
            guest = addr
        other = HOST if role == GUEST else GUEST
        token, seq, model, point = state
        if model and (role not in streams or not streams[role][2]):
            print(f'Game {role} produced player model {model:016X} at {point[:3]}', flush=True)
        streams[role] = state
        if host_port:
            dest = host if role == GUEST else guest
            if dest:
                frame = bytearray(data)
                struct.pack_into('<Q', frame, 40, role)
                struct.pack_into('<Q', frame, RECIPIENT, other)
                sock.sendto(frame, dest)
        else:
            script_seq += 1
            sock.sendto(script_frame(len(data), script_seq, model, point), addr)
        other_state = streams.get(other) if host_port else (SCRIPT_SESSION, script_seq - 1, model, point)
        if model and other_state and other_state[2]:
            for author, session, applied in APPLIED.iter_unpack(data[48:288]):
                if author == other and session == other_state[0] and 0 < applied <= other_state[1]:
                    verified.add(role)
                    break
        if verified == ({HOST, GUEST} if host_port else {GUEST}):
            return
    raise TimeoutError(f'Timed out. Local game streams {list(streams)}, games confirming replica position {sorted(verified)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--listen-port', type=int, default=0)
    parser.add_argument('--host-port', type=int, help='Optional second, actual game listening on this port')
    parser.add_argument('--timeout', type=float, default=600)
    args = parser.parse_args()
    if not 0 <= args.listen_port <= 65535 or args.host_port is not None and not 0 < args.host_port <= 65535:
        parser.error('UDP port out of range')
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as local:
        local.bind(('127.0.0.1', args.listen_port))
        port = local.getsockname()[1]
        if port == args.host_port:
            parser.error('The bridge and host game need different ports')
        print(f'Launch guest game with GBT_COOP_SESSION=guest:{port}', flush=True)
        if args.host_port:
            print(f'Launch host game with GBT_COOP_SESSION=host:{args.host_port}', flush=True)
        test(local, args.host_port, args.timeout)
        print('PASS two game streams confirmed each other' if args.host_port else 'PASS game confirmed one scripted peer')
