"""Two real loopback UDP endpoints with a controllable in-memory Steam transport."""
from collections import deque
import socket
import time
import unittest

from bridge import Bridge, CHUNK, DATA, GUEST, HEADER, HOST, MAX_UDP, Reassembly, VersionMismatch, pieces


class Link:
    def __init__(self):
        self.queue = deque()
        self.active = True

    def pump(self):
        pass

    def direct(self):
        return self.active

    def send(self, packet, control=False):
        self.other.queue.append(packet)
        return True

    def incoming(self):
        while self.queue:
            yield self.queue.popleft()


def udp():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(('127.0.0.1', 0))
    sock.settimeout(1)
    return sock


class GameTraffic(unittest.TestCase):
    def setUp(self):
        self.game = udp()
        self.player = udp()
        self.a, self.b = Link(), Link()
        self.a.other, self.b.other = self.b, self.a
        self.host = Bridge(self.a, HOST, self.game.getsockname()[1], 'nettest-v1', lambda _: None)
        self.guest = Bridge(self.b, GUEST, 0, 'nettest-v1', lambda _: None)
        for item in [self.game,self.player,self.host,self.guest]:
            self.addCleanup(item.close)
        self.tick = time.monotonic()

    def connect(self):
        self.host.tick(self.tick)
        self.guest.tick(self.tick)
        self.host.tick(self.tick)
        self.assertTrue(self.guest.ready and self.host.ready)

    def test_bidirectional_loopback_with_reordering_and_duplicate(self):
        self.connect()
        payload = bytes(i % 251 for i in range(MAX_UDP))
        self.player.sendto(payload, self.guest.udp.getsockname())
        self.guest.tick(self.tick)
        fragments = list(self.a.queue)
        self.a.queue = deque([*reversed(fragments), *fragments])
        self.host.tick(self.tick)
        seen, source = self.game.recvfrom(65535)
        self.assertEqual(payload, seen)
        self.game.sendto(b'reply', source)
        self.host.tick(self.tick)
        self.guest.tick(self.tick)
        self.assertEqual(self.player.recv(65535), b'reply')
        self.assertEqual((self.host.rx,self.guest.rx), (1,1))

    def test_no_route_no_udp_and_mismatched_versions(self):
        self.a.active = self.b.active = False
        self.player.sendto(b'not yet',self.guest.udp.getsockname())
        self.host.tick(self.tick)
        self.guest.tick(self.tick)
        self.assertFalse(self.guest.ready)
        self.assertEqual(self.guest.dropped,1)
        self.a.active = self.b.active = True
        self.host.version = b'v4.1.2'
        with self.assertRaises(VersionMismatch):
            self.host.tick(self.tick+2)
        with self.assertRaises(VersionMismatch):
            self.guest.tick(self.tick+2)
        self.assertEqual((self.host.rx,self.guest.tx),(0,0))

    def test_missing_heartbeat_suspends_data_and_stranger_udp_is_ignored(self):
        self.connect()
        target = self.guest.udp.getsockname()
        self.player.sendto(b'first',target)
        self.guest.tick(self.tick)
        with udp() as stranger:
            stranger.sendto(b'unexpected sender',target)
            self.guest.tick(self.tick)
        self.assertEqual(self.guest.tx,1)
        self.player.sendto(b'stale',target)
        self.guest.tick(self.tick+8)
        self.assertFalse(self.guest.ready)
        self.assertEqual(self.guest.tx,1)

    def test_fragment_loss_and_invalid_lengths(self):
        r = Reassembly()
        payload = b'x' * (CHUNK + 50)
        first = next(pieces(payload, HOST, 1, 7))
        _, kind, _, _, seq, total, index = HEADER.unpack_from(first)
        self.assertEqual(kind,DATA)
        self.assertIsNone(r.feed(seq,total,index,first[HEADER.size:],0))
        r.expire(3)
        self.assertEqual((r.pending,r.drops),({},1))
        self.assertIsNone(r.feed(seq,total,1,b'bad length',3))
        self.assertEqual(r.drops,2)
        with self.assertRaises(ValueError):
            list(pieces(bytes(MAX_UDP+1),HOST,1,8))


if __name__ == '__main__':
    unittest.main(verbosity=2)
