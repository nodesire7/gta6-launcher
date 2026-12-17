"""Check production GBT plugins with independent, observable ViceHook seat maps."""
import ctypes
import json
import time


def command(sdk, args):
    if args[0] == "vehicle-hold":
        sdk.testHoldNextCar(int(args[1]))
    elif args[0] == "vehicle-waiting":
        print(sdk.testWaitingCars(), flush=True)
    elif args[0] == "vehicle-drive":
        sdk.testVehicleDrive(int(args[1]))
    elif args[0] == "vehicle-board":
        sdk.testVehicleBoard(int(args[1]), int(args[2]))
    elif args[0] == "vehicle-move":
        sdk.testVehicleMove(int(args[1]))
    elif args[0] == "vehicle-stats":
        out = (ctypes.c_int * 23)()
        sdk.testVehicleStats(int(args[1]), out)
        print(json.dumps(list(out)), flush=True)
    else:
        raise ValueError(args[0])


def sample(proc, owner):
    proc.send(f"vehicle-stats {owner}")
    state = json.loads(proc.read())
    assert state[5] == 0, state
    return state


def check(games, until, relay):
    ids = sorted(games)
    driver = ids[0]
    active = (1 << len(ids)) - 1
    host = games[driver]
    slow = games[3]
    slow.send("vehicle-hold 1")
    host.send("vehicle-drive 1")
    def waiting():
        slow.send("vehicle-waiting")
        return int(slow.read())
    until(lambda: waiting()==1)
    games[4].send("vehicle-drive 1")
    until(lambda: sample(slow,4)[7]==4)
    time.sleep(5.5)
    relay.send("PAIR 3 4")
    relay.expect("GBT_PAIR 3 4 true")
    host.send("vehicle-drive 0")
    until(lambda: sample(games[2],driver)[0]==0)
    time.sleep(.3)
    slow.send("vehicle-hold 0")
    until(lambda: waiting()==0)
    assert sample(slow,driver)[0]==0, "a cancelled load created a stale car"
    games[4].send("vehicle-drive 0")
    until(lambda: sample(slow,4)[0]==0)
    print("PASS a vehicle load longer than the 5-second timeout kept other drivers and reciprocal game ACKs live; obsolete result retired", flush=True)
    host.send("vehicle-drive 1")
    until(lambda: all(sample(games[i], driver)[7] == driver for i in ids), 15)
    # Two people race for seat zero; the other seats stay available. Clients
    # whose driver-assigned seats conflict resolve the race using Steam ID order.
    games[ids[1]].send(f"vehicle-board {driver} 0")
    games[ids[2]].send(f"vehicle-board {driver} 0")
    until(lambda: all(sample(games[i], driver)[1] == 7 for i in ids), 15)
    for peer in ids[3:]:
        games[peer].send(f"vehicle-board {driver} {peer-2}")

    def all_aboard():
        states = [sample(games[i], driver) for i in ids]
        return all(s[0] and s[1] == active and s[7] == driver and s[7:] == states[0][7:] for s in states)
    until(all_aboard, 24)
    host.send("vehicle-move 32")
    until(lambda: all(sample(games[i], driver)[2:5] == [32, 32, 32] for i in ids), 15)
    for peer in reversed(ids[1:]):
        games[peer].send("vehicle-drive 0")
    until(lambda: all(sample(games[i], driver)[1] == 1 for i in ids), 15)
    host.send("vehicle-drive 0")
    until(lambda: all(sample(games[i], driver)[0] == 0 for i in ids[1:]), 15)
    assert sample(host, driver)[0], "the local player's ordinary vehicle must survive cleanup"
    print(f"PASS {len(ids)} SDK worlds agree on all seats in one car, contested-seat recovery, "
          "driver position/rotation, everyone disembarks and only spawned replicas are cleaned up", flush=True)
