"""The production plugin and gateway connect 16 independently observed fake game worlds."""
import contextlib
import ctypes
import json
import os
import time
from unittest.mock import patch


def command(sdk, cmd):
    if cmd[0] == "combat-aim":
        sdk.testCombatAim(int(cmd[1]), int(cmd[2]))
    elif cmd[0] == "combat-respawn":
        sdk.testCombatRespawn()
    elif cmd[0] == "combat-npc-hit":
        sdk.testNpcReturnFire(int(cmd[1]), int(cmd[2]))
    elif cmd[0] == "combat-stats":
        out = (ctypes.c_int * 9)()
        sdk.testCombatStats(int(cmd[1]), out)
        print(json.dumps(list(out)), flush=True)
    else:
        raise ValueError(cmd)


def read(proc, target=4):
    proc.send(f"combat-stats {target}")
    values = json.loads(proc.read())
    assert values[6] == 0, f"SDK ownership or call failed: {values}"
    return values


def check(root, exe, process, game, bound_socket, until):
    with contextlib.ExitStack() as stack:
        with bound_socket() as reserve:
            port = reserve.getsockname()[1]
        relay = process([exe, "--bridge", str(port), "16"])
        stack.callback(relay.stop)
        endpoints = relay.expect("GBT_BRIDGE").split()[1:]
        assert len(endpoints) == 15
        with patch.dict(os.environ, GBT_COMBAT_FIXTURE="1"):
            games = {1: game(stack, root, f"host:{port}", 1)}
            for player, endpoint in enumerate(endpoints, 2):
                games[player] = game(stack, root, "guest:" + endpoint.split(":")[-1], player)
        relay.expect("GBT_GAME_CONNECTED true", 30)

        host = games[1]
        guests = list(games.values())[1:]
        def arrived(index):
            return all(read(guest)[index] == 100 for guest in guests)

        host.send("combat-aim -1 0")
        until(lambda: arrived(0))
        host.send("combat-aim -2 0")
        until(lambda: arrived(1))
        host.send("combat-aim 0 0")
        first, second, victim = games[2], games[3], games[4]
        time.sleep(1.45)
        host.send("combat-npc-hit 1 7")
        host.send("combat-npc-hit 2 16")
        until(lambda: read(games[7],7)[8]==1 and read(games[16],16)[8]==1)
        assert read(games[7],7)[2]==85 and read(games[16],16)[2]==85
        # A fresh plugin using the same member identity must skip resends of
        # the hit from its previous game. The host continues sending throughout.
        games[16].stop()
        relay.send("REMOVE 16")
        relay.expect("GBT_REMOVED 16")
        relay.send("REJOIN 16")
        endpoint=relay.expect("GBT_REJOINED 16").split()[-1]
        with patch.dict(os.environ, GBT_COMBAT_FIXTURE="1"):
            games[16]=game(stack,root,"guest:"+endpoint.split(":")[-1],16)
        guests=list(games.values())[1:]
        until(lambda: arrived(1))
        host.send("combat-npc-hit 0 7")
        time.sleep(1.55)
        assert read(games[7],7)[2:3]==[85] and read(games[7],7)[8]==1
        assert read(games[16],16)[2]==100 and read(games[16],16)[8]==0
        host.send("combat-npc-hit 2 16")
        until(lambda: read(games[16],16)[8]==1)
        assert read(games[16],16)[2]==85
        until(lambda: all(read(g,7)[2]==85 and read(g,16)[2]==85 for g in games.values()))
        assert all(read(g,i)[8]==0 for i,g in games.items() if i not in (7,16))
        print("PASS two host NPCs hit two addressed guests; host proxy damage without an NPC source was "
              "ignored, repeated events caused one hit, same-identity reconnect skipped old hits", flush=True)
        first.send("combat-aim -1 1")
        second.send("combat-aim -2 1")
        until(lambda: max(read(host)[:2]) <= 85)
        first.send("combat-aim 0 0")
        second.send("combat-aim 0 0")
        time.sleep(.35)
        hp1, hp2, _, source1, source2 = read(host)[:5]
        assert 0 < hp1 <= 85 and 0 < hp2 <= 85 and (source1, source2) == (2, 4), (hp1,hp2,source1,source2)
        until(lambda: all(read(guest)[:2] == [hp1, hp2] for guest in guests))
        first.send("combat-aim -1 1")
        until(lambda: read(host)[0] == 0)
        first.send("combat-aim 0 0")
        until(lambda: all(read(guest)[:2] == [0, hp2] for guest in guests))
        assert all(read(guest)[3:5] == [0, 0] for guest in guests), "guest directly damaged an NPC"
        print(f"PASS 16-process co-op with 2 simultaneous shooters and 2 independently owned NPCs; "
              f"15 guests converged on [{hp1}, {hp2}], then [0, {hp2}]", flush=True)

        first.send("combat-aim 4 1")
        second.send("combat-aim 4 1")
        until(lambda: read(victim)[2] == 0)
        first.send("combat-aim 0 0")
        second.send("combat-aim 0 0")
        assert read(victim)[5] == 6, "both shooters must contribute to the victim's death"
        until(lambda: all(read(g)[2] == 0 for g in games.values()))
        # Give the final event time to expire before the locally owned game's respawn.
        time.sleep(.4)
        victim.send("combat-respawn")
        until(lambda: all(read(g)[2] == 100 for g in games.values()))
        assert all(read(g)[5] == 0 for g in games.values() if g != victim)
        assert all(read(g)[7] > 0 for g in games.values()), "each observer must render a remote shot"
        until(lambda: all(read(guest)[:2] == [-1, hp2] for guest in guests), 12)
        assert read(host)[:2] == [0, hp2], "cleanup modified an original NPC"
        print("PASS 16-process PvP: both shooters hit the victim, 15 observers mirrored death "
              "and local respawn, all rendered a remote tracer, expired NPC copies were removed", flush=True)
