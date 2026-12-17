"""Exercise the release DLL's real v5 entry points with an inert Menyoo host."""
import ctypes as c
from pathlib import Path
import time

DLL = Path(__file__).resolve().parents[1] / "obj/GBTGarage.dll"
text = c.c_char_p
u32 = c.c_uint32
word = c.c_size_t
pointer = c.c_void_p
callback = c.CFUNCTYPE

class Host(c.Structure):
    _fields_ = [("version", u32), ("size", u32), ("callbacks", pointer * 33)]

class Info(c.Structure):
    _fields_ = [("version", u32), ("name", text), ("release", text), ("author", text), ("description", text)]

def check(lib, mode, version):
    callbacks = []
    labels = []
    messages = []
    actions = []
    host = Host(version, c.sizeof(Host))
    def bind(index, result, args, func):
        fn = callback(result, *args)(func)
        callbacks.append(fn)
        host.callbacks[index] = c.cast(fn, pointer)
    caps = ('{"mode":"' + mode + '"}').encode()
    def capabilities(dest, length):
        if dest and length:
            c.memmove(dest, caps, min(length, len(caps)))
        return len(caps)
    def add_action(menu, label, desc, action, user):
        labels.append(label.decode())
        actions.append((callback(None, word)(action), user))
        return len(actions)
    bind(0, None, (u32, text), lambda level, msg: None)
    bind(1, None, (text, text, text), lambda title, subtitle, msg: messages.append(msg.decode()))
    bind(2, word, (), lambda: 0)
    bind(6, word, (), lambda: 0)
    bind(7, word, (), lambda: 0)
    bind(10, u32, (text, text), lambda label, desc: 1)
    bind(11, u32, (u32, text, text, pointer, word), add_action)
    bind(32, word, (pointer, word), capabilities)
    children = []
    def child(parent, name, desc):
        children.append((parent, name.decode()))
        return 2
    bind(14, u32, (u32, text, text), child)
    info = Info()
    result = lib.menyoo_plugin_init(c.byref(host), c.byref(info))
    if mode == "online" or version == 4:
        assert result != 0 and not actions
        return
    assert result == 0 and info.name.decode() == "我的车库" and info.release == b"1.8.1"
    assert children == [] and labels == ["打开我的车库", "设为手机个人载具"]
    for fn, user in actions:
        messages.clear()
        fn(user)
        for _ in range(100):
            lib.menyoo_plugin_tick()
            if messages:
                break
            time.sleep(.01)
        assert messages == ["请先载入单人游戏"], messages
    lib.menyoo_plugin_shutdown()

if __name__ == "__main__":
    lib = c.CDLL(str(DLL))
    for mode, version in [("trainer", 5), ("both", 5), ("online", 5), ("trainer", 4)]:
        check(lib, mode, version)
        print(mode, version, "OK")
