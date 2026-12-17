"""One scripted QA host and one real game guest, listening exclusively on loopback."""
import argparse
import math
import secrets
import socket
import struct
import time
from pathlib import Path

from live_game_smoke import APPLIED, GUEST, HOST, RECIPIENT, read_game, script_frame

# Public ViceHook v0.6.1 menu/spawnlist.h (Banshee) and SDK/inc/main.h (Duke 1922).
BANSHEE = 0x4892BE1F9E76DE37
DUKE = 0x63701876
VEHICLE = struct.Struct("<QQIIffffffBb6x")
COMBAT = struct.Struct("<IIIIQfffI")


def run(sock, behind_bridge, duration, on_foot_only, damage_log=None):
    end = time.monotonic() + duration
    endpoint = None
    seq, start_seq, acknowledged = 0, 0, 0
    phase, started = "initial", time.monotonic()
    point = None
    results = {}
    hp_before, hp_after, samples = 0, None, 0
    next_report = 0
    session = secrets.randbelow(0xffffffff)+1
    trace_offset = damage_log.stat().st_size if damage_log and damage_log.exists() else 0
    eligible = not damage_log
    while time.monotonic() < end:
        try:
            data, sender = sock.recvfrom(2048)
        except (TimeoutError, ConnectionResetError):
            continue
        if sender[0] != "127.0.0.1" or endpoint not in (None, sender) or len(data) != 632:
            continue
        guest_id, host_id = GUEST, HOST
        if behind_bridge:
            guest_id = struct.unpack_from("<Q", data, 40)[0]
            host_id = struct.unpack_from("<Q", data, RECIPIENT)[0]
            if (guest_id,host_id)!=(GUEST,HOST):
                continue  # The isolated two-user QA fixture has explicitly assigned IDs 1 and 2.
            data = bytearray(data)
            struct.pack_into("<Q", data, 40, 0)
            struct.pack_into("<Q", data, RECIPIENT, 0)
        state = read_game(data, GUEST)
        if not state:
            continue
        token, guest_seq, model, local = state
        endpoint = sender
        now = time.monotonic()
        hp, flags = COMBAT.unpack_from(data, 344)[1:3]
        ack = max((n for a,s,n in APPLIED.iter_unpack(data[48:288])
                   if a==host_id and s==session and 0<n<=seq), default=0)
        acknowledged = max(acknowledged, ack)
        if now >= next_report:
            print(f"QA phase={phase} guestSession={token} guestSeq={guest_seq} hp={hp} flags={flags} "
                  f"pos={local[:3]} hostApplied={ack} hostSent={seq}", flush=True)
            next_report = now+5
        if not model:
            continue
        if not point:
            point = (local[0]+3,local[1],local[2],local[3])
        safe_hp = hp>=50 and flags&1 and not flags&2
        age = now-started
        if phase=="initial" and acknowledged>=4 and safe_hp:
            phase, start_seq, started = ("on-foot" if on_foot_only else "driver"), seq+1, now
            point = (local[0]+(-2 if on_foot_only else 4),local[1],local[2],local[3])
        elif phase=="driver" and (ack>=start_seq or age>25):
            results["seat"] = ack>=start_seq
            print(f"{'PASS' if results['seat'] else 'INCONCLUSIVE'} Banshee remote driver seat "
                  f"applied={ack} firstVehicleSeq={start_seq}", flush=True)
            phase, start_seq, started = "on-foot", seq+1, now
            point = (local[0]+2,local[1],local[2],local[3])
        elif phase=="on-foot" and damage_log and damage_log.exists():
            # Observe fresh engine state from this isolated QA run. Keep the peer
            # close if the real game's player walks out of a protected start area.
            with damage_log.open("rb") as f:
                f.seek(trace_offset)
                lines = f.readlines()
                trace_offset = f.tell()
            for line in lines:
                if b"canBeDamaged=" in line:
                    fields=line.split()
                    eligible = b"canBeDamaged=1" in fields and (
                        b"damageGetterAvailable=1" in fields or b"LOS=1" in fields)
                    if any(f.startswith(b"LOS=") for f in fields):
                        eligible = eligible and b"LOS=1" in fields
            if math.dist(local[:3],point[:3])>4:
                point=(local[0]-2,local[1],local[2],local[3])
                start_seq,started=seq+1,now
                eligible=False
        if phase=="on-foot" and ack>=start_seq and safe_hp and eligible and now-started>=1.2:
            # Use a stationary shared pose. No second event, even if armor or a blocked ray hides damage.
            hp_before = hp
            phase, started = "one-shot", now
            print(f"Attempting exactly one nonlethal PvP event; hpBefore={hp_before}", flush=True)
        elif phase=="one-shot":
            samples += 1
            if hp!=hp_before:
                if hp_after is None:
                    hp_after=hp
                    print(f"Guest authoritative health changed {hp_before} -> {hp}", flush=True)
                elif hp!=hp_after:
                    print(f"INCONCLUSIVE additional health change {hp_after} -> {hp}",flush=True)
                    return False
            if age>=2.5 and samples>=5:
                results["damage_and_dedupe"] = hp_after==hp_before-15 and not flags&2
                print(f"{'PASS' if results['damage_and_dedupe'] else 'INCONCLUSIVE'} PvP one event, "
                      f"same ID retransmitted: hpBefore={hp_before} hpAfter={hp} samples={samples}", flush=True)
                return all(results.values())
        seq += 1
        # script_frame normally positions its scripted actor two metres east of its input.
        frame = script_frame(632,seq,model,(point[0]-2,*point[1:]))
        struct.pack_into("<I",frame,12,session)
        status, shot, target, dx, dy, dz, gun = 1, 0, 0, 0., 0., 0., 0
        if phase=="driver":
            VEHICLE.pack_into(frame,288,0,BANSHEE,session,1,*point[:3],0,0,0,1,-1)
        if phase=="one-shot":
            delta = tuple(local[i]-point[i] for i in range(3))
            distance = math.sqrt(sum(x*x for x in delta))
            if distance < .1 or distance > 15:
                print("INCONCLUSIVE guest left the stationary test spot",flush=True)
                return False
            dx,dy,dz=(x/distance for x in delta)
            # Repeat delivery after the 150ms receiver cooldown to independently exercise the event ID.
            since = now-started
            status = 1 | (16 if since<.35 or .8<=since<1.2 else 0)
            shot, target, gun = 1, guest_id, DUKE
        COMBAT.pack_into(frame,344,DUKE,100,status,shot,target,dx,dy,dz,gun)
        if behind_bridge:
            struct.pack_into("<Q",frame,40,0)
            struct.pack_into("<Q",frame,RECIPIENT,0)
        sock.sendto(frame,sender)
    print(f"INCONCLUSIVE timeout phase={phase}, guest={endpoint}, highestApplied={acknowledged}, "
          f"results={results}",flush=True)
    return False


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listen-port",type=int,required=True)
    parser.add_argument("--behind-bridge",action="store_true")
    parser.add_argument("--on-foot-only",action="store_true",help="Use the opposite side and omit the vehicle test")
    parser.add_argument("--require-damageable-log",type=Path,help="Wait for the QA SDK's fresh canBeDamaged and LOS readings")
    parser.add_argument("--timeout",type=float,default=120)
    args=parser.parse_args()
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        sock.bind(("127.0.0.1",args.listen_port))
        sock.settimeout(.5)
        print(f"LISTENING 127.0.0.1:{sock.getsockname()[1]} behind_bridge={args.behind_bridge}",flush=True)
        raise SystemExit(0 if run(sock,args.behind_bridge,args.timeout,args.on_foot_only,args.require_damageable_log) else 1)
