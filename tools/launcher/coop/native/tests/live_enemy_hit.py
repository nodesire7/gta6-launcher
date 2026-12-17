"""An isolated QA guest. Wait for a real host to acquire an ordinary NPC, then try one PvE hit."""
import argparse
import math
import secrets
import socket
import struct
import time

from live_combat_vehicle import COMBAT, DUKE
from live_game_smoke import APPLIED, GUEST, HOST, HEADER, RECIPIENT, read_game

ENEMY = struct.Struct("<QQffffIIII")


def check(sock, bridge, timeout):
    session = secrets.randbelow(0xffffffff)+1
    seq, model, ack, placement, key, baseline = 0, 0, 0, 0, 0, 0
    pose = (0,0,0,0)
    direction = (0,0,0)
    fired, observed, samples = None, None, 0
    end, next_send, report = time.monotonic()+timeout, 0, 0
    while time.monotonic()<end:
        now = time.monotonic()
        if now>=next_send:
            seq += 1
            frame = bytearray(632)
            HEADER.pack_into(frame,0,b"GBT3",3,1,GUEST,int(bool(model)),seq,session,model,*pose,0)
            if model:
                shooting = fired is not None
                fresh = shooting and (now-fired<.35 or .8<=now-fired<1.2)
                COMBAT.pack_into(frame,344,DUKE,100,1|(8 if shooting else 0)|(16 if fresh else 0),
                                 int(shooting),key if shooting else 0,*direction if shooting else (0,0,0),
                                 DUKE if shooting else 0)
            sock.sendto(frame,bridge)
            next_send=now+.10
        try:
            data,sender=sock.recvfrom(2048)
        except (TimeoutError,ConnectionResetError):
            continue
        if sender!=bridge or len(data)!=632:
            continue
        frame=bytearray(data)
        author=struct.unpack_from("<Q",frame,40)[0]
        recipient=struct.unpack_from("<Q",frame,RECIPIENT)[0]
        if author!=HOST or recipient==author or not recipient:
            continue
        struct.pack_into("<Q",frame,40,0)
        struct.pack_into("<Q",frame,RECIPIENT,0)
        state=read_game(frame,HOST)
        if not state or not state[2]:
            continue
        token,host_seq,player_model,where=state
        if not model:
            model=player_model
            pose=(where[0]+4,*where[1:])
        ack=max((n for a,s,n in APPLIED.iter_unpack(data[48:288])
                 if a==recipient and s==session and 0<n<=seq), default=0)
        enemy,npc_model,x,y,z,heading,hp,flags,weapon,_=ENEMY.unpack_from(data,384)
        if now>=report:
            print(f"hostSeq={host_seq} guestApplied={ack} npc={enemy:016X} hp={hp}",flush=True)
            report=now+4
        if not (enemy and enemy>>32==token and npc_model and flags&1) or (key and key!=enemy):
            continue
        if not key:
            if hp<50 or flags&2:
                continue
            pose=(x-2,y,z,heading)
            key,placement=enemy,seq+1
            print(f"Host enrolled NPC key={key:016X}, model={npc_model:016X}, hp={hp}",flush=True)
            continue
        if fired is None:
            if ack<placement or hp<50 or flags&2:
                continue
            delta=(x-pose[0],y-pose[1],z-pose[2])
            dist=math.sqrt(sum(d*d for d in delta))
            if dist<.25 or dist>10:
                pose=(x-2,y,z,heading); placement=seq+1
                continue
            direction=tuple(d/dist for d in delta)
            fired,baseline=now,hp
            print(f"Trying one NPC shot, placement={placement} applied={ack} hpBefore={baseline}",flush=True)
        else:
            samples+=1
            if hp!=baseline:
                if observed is not None and hp!=observed:
                    print(f"INCONCLUSIVE health changed again, hp={hp}",flush=True)
                    return False
                observed=hp
            if now-fired>=2.5 and samples>=3:
                ok=observed==baseline-15 and not flags&2
                print(f"{'PASS' if ok else 'INCONCLUSIVE'} real host NPC after one shot with duplicate "
                      f"delivery: hp={baseline}->{hp}, samples={samples}, key={key:016X}",flush=True)
                return ok
    print(f"INCONCLUSIVE no verified shot result; key={key:016X} actionSent={fired is not None} ack={ack}",flush=True)
    return False


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--connect-bridge",type=int,required=True,help="Isolated QA guest port on loopback")
    parser.add_argument("--timeout",type=float,default=180)
    args=parser.parse_args()
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        sock.bind(("127.0.0.1",0))
        sock.settimeout(.03)
        raise SystemExit(0 if check(sock,("127.0.0.1",args.connect_bridge),args.timeout) else 1)
