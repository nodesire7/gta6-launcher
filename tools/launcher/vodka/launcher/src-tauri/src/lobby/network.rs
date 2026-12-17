use super::*;
use if_addrs::IfAddr;
use socket2::{Domain, Protocol, Socket, Type};
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddrV6};
use std::time::{SystemTime, UNIX_EPOCH};

// Directed LAN discovery always targets PORT. The source port in each signed
// handshake and the addresses in each invitation use the actual bound port.
fn bind_lobby_socket(preferred: u16, remembered: Option<u16>) -> std::io::Result<UdpSocket> {
    match UdpSocket::bind((Ipv4Addr::UNSPECIFIED, preferred)) {
        Err(e)
            if preferred != 0
                && (e.kind() == std::io::ErrorKind::AddrInUse
                    || e.raw_os_error() == Some(10013)) =>
        {
            if let Some(port) = remembered.filter(|p| *p > 1023 && *p != preferred)
                && let Ok(socket) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, port))
            {
                return Ok(socket);
            }
            UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))
        }
        result => result,
    }
}

fn ipv6(port: u16) -> std::io::Result<UdpSocket> {
    let s = Socket::new(Domain::IPV6, Type::DGRAM, Some(Protocol::UDP))?;
    s.set_only_v6(true)?;
    s.set_nonblocking(true)?;
    s.bind(&SocketAddr::new(Ipv6Addr::UNSPECIFIED.into(), port).into())?;
    Ok(s.into())
}

fn valid_nonce(s: &str) -> bool {
    s.len() == 24 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

// Addresses received through an introduction must not make WAN peers probe a local service.
fn reachable_hint(source: SocketAddr, hint: &Hint) -> bool {
    hint.valid()
        && wire::automatic_ip(hint.addr.ip())
        && !matches!(hint.addr,SocketAddr::V6(a) if a.ip().is_unicast_link_local())
        && (!hint.addr.ip().is_loopback() || source.ip().is_loopback())
        && (public_candidate(hint.addr.ip()) || !public_candidate(source.ip()))
}

impl Node {
    pub(super) fn new(dir: PathBuf, wanted: u16) -> Result<Self> {
        let saved_port = dir.join("last-port");
        let remembered = fs::read_to_string(&saved_port)
            .ok()
            .and_then(|s| s.trim().parse().ok());
        let v4 = bind_lobby_socket(wanted, remembered).context("无法绑定联机大厅的 UDP 端口")?;
        v4.set_broadcast(true)?;
        v4.set_nonblocking(true)?;
        let port = v4.local_addr()?.port();
        let v6 = ipv6(port).ok();
        let mut local = Vec::new();
        let mut broadcast = Vec::new();
        for interface in if_addrs::get_if_addrs().unwrap_or_default() {
            if !interface.is_oper_up()
                || interface.is_loopback()
                || !wire::automatic_ip(interface.ip())
            {
                continue;
            }
            match interface.addr {
                IfAddr::V4(a) => {
                    let addr = SocketAddr::new(a.ip.into(), port);
                    if wire::usable(addr) && !local.contains(&addr) {
                        local.push(addr);
                    }
                    if let Some(b) = a.broadcast {
                        let target = SocketAddr::new(b.into(), PORT);
                        if b != a.ip && !broadcast.contains(&target) {
                            broadcast.push(target);
                        }
                    }
                }
                IfAddr::V6(a) if v6.is_some() => {
                    if let (Some(sock), Some(index)) = (&v6, interface.index.filter(|i| *i > 0)) {
                        let group = Ipv6Addr::new(0xff12, 0, 0, 0, 0, 0, 0x4742, 0x5456);
                        let target = SocketAddr::V6(SocketAddrV6::new(group, PORT, 0, index));
                        if wanted == PORT
                            && !broadcast.contains(&target)
                            && sock.join_multicast_v6(&group, index).is_ok()
                        {
                            broadcast.push(target);
                        }
                    }
                    if a.ip.is_unicast_link_local() {
                        continue;
                    }
                    let addr = SocketAddr::new(a.ip.into(), port);
                    if wire::usable(addr) && !local.contains(&addr) {
                        local.push(addr);
                    }
                }
                _ => {}
            }
        }
        // Prefer addresses likely to work for a friend on a different network.
        local.sort_by_key(|a| !public_candidate(a.ip()));
        local.truncate(12);
        let id = Identity::load(&dir)?;
        if wanted != 0 && port != wanted && remembered != Some(port) {
            // Keep previously shared node addresses useful after restarting with a port conflict.
            if let Ok(mut file) = tempfile::NamedTempFile::new_in(&dir)
                && writeln!(file, "{port}").is_ok()
            {
                let _ = file.persist(saved_port);
            }
        }
        let known: Vec<Hint> = fs::read(dir.join("peers.json"))
            .ok()
            .filter(|s| s.len() <= 32 * 1024)
            .and_then(|s| serde_json::from_slice::<Vec<Hint>>(&s).ok())
            .unwrap_or_default()
            .into_iter()
            .filter(|h| h.valid() && h.key != id.id)
            .take(MAX_PEERS)
            .collect();
        Ok(Self {
            v4,
            v6,
            local,
            broadcast,
            id,
            known,
            dir,
            secret: hmac::Key::new(hmac::HMAC_SHA256, &wire::random::<32>()?),
            dirty: false,
            peers: HashMap::new(),
            outstanding: HashMap::new(),
            cookies: HashMap::new(),
            host: None,
            guest: None,
            notice: String::new(),
            allow_broadcast: wanted == PORT,
            pulse: Instant::now() - HEARTBEAT,
            last_save: Instant::now(),
        })
    }

    pub(super) fn send(&self, to: SocketAddr, msg: &Message) {
        let Some(packet) = self.id.encode(msg) else {
            return;
        };
        let socket = if to.is_ipv4() {
            Some(&self.v4)
        } else {
            self.v6.as_ref()
        };
        if let Some(socket) = socket {
            let _ = socket.send_to(&packet, to);
        }
    }

    fn cookie(&self, addr: SocketAddr, key: &str, age: u64) -> String {
        let bucket = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
            / 30;
        let tag = hmac::sign(
            &self.secret,
            format!("{addr}/{key}/{}", bucket.saturating_sub(age)).as_bytes(),
        );
        wire::hex(tag.as_ref())
    }
    fn checked(&self, addr: SocketAddr, key: &str, cookie: &str) -> bool {
        cookie.len() == 64
            && (self.cookie(addr, key, 0) == cookie || self.cookie(addr, key, 1) == cookie)
    }

    fn track(
        &mut self,
        address: SocketAddr,
        expected: Option<String>,
        read: bool,
    ) -> Option<String> {
        if self.outstanding.len() >= MAX_PEERS * 6 {
            return None;
        }
        let nonce = wire::hex(&wire::random::<12>().ok()?);
        self.outstanding.insert(
            nonce.clone(),
            Contact {
                address,
                expected,
                at: Instant::now(),
                read,
            },
        );
        Some(nonce)
    }

    pub(super) fn probe(&mut self, addr: SocketAddr, key: Option<String>) {
        if self.outstanding.values().any(|p| {
            !p.read
                && p.address == addr
                && p.expected == key
                && p.at.elapsed() < Duration::from_millis(900)
        }) {
            return;
        }
        if let Some(nonce) = self.track(addr, key, false) {
            self.send(addr, &Message::Hello { nonce });
        }
    }

    fn expected(&self, nonce: &str, key: &str, addr: SocketAddr, read: bool) -> Option<&Contact> {
        self.outstanding.get(nonce).filter(|p| {
            p.at.elapsed() < HEARTBEAT
                && p.read == read
                && if let Some(id) = &p.expected {
                    p.address == addr && id == key
                } else {
                    self.allow_broadcast && !read
                }
        })
    }

    pub(super) fn tick(&mut self) {
        self.outstanding.retain(|_, p| p.at.elapsed() < HEARTBEAT);
        self.peers.retain(|_, p| p.seen.elapsed() < PEER_TTL);
        for p in self.peers.values_mut() {
            if p.last_report.is_some_and(|t| t.elapsed() >= PEER_TTL) {
                p.room = None;
            }
        }
        self.cookies
            .retain(|(key, addr), _| self.peers.get(key).is_some_and(|p| p.addr == *addr));
        if let Some(host) = &mut self.host {
            host.guests.retain(|_, g| g.seen.elapsed() < PEER_TTL);
            host.retired
                .retain(|(_, _, t)| t.elapsed() < Duration::from_secs(65));
        }
        if self
            .guest
            .as_ref()
            .is_some_and(|g| g.remote.is_some() && g.last_accept.elapsed() >= PEER_TTL)
        {
            self.clear_guest("房主已离线或直连中断");
        }
        if let Some(guest) = &self.guest {
            let key = guest.key.clone();
            let addresses = guest
                .remote
                .as_ref()
                .map(|(_, addr)| vec![*addr])
                .unwrap_or_else(|| guest.addresses.clone());
            for addr in addresses {
                self.probe(addr, Some(key.clone()));
            }
        }
        for hint in self.known.clone() {
            self.probe(hint.addr, Some(hint.key));
        }
        if self.allow_broadcast {
            for addr in self.broadcast.clone() {
                self.probe(addr, None);
            }
        }
        if self.last_save.elapsed() >= HEARTBEAT {
            if self.save().is_err() {
                self.notice = "已知节点暂时无法保存到本机".into();
            }
            self.last_save = Instant::now();
        }
    }

    pub(super) fn read_network(&mut self) {
        let mut buf = [0; wire::MAX_PACKET + 1];
        for family in [false, true] {
            for _ in 0..24 {
                let sock = if family {
                    self.v6.as_ref()
                } else {
                    Some(&self.v4)
                };
                let Some(Ok((len, addr))) = sock.map(|s| s.recv_from(&mut buf)) else {
                    break;
                };
                if !wire::usable(addr) {
                    continue;
                }
                if let Some((key, message)) = wire::decode(&buf[..len])
                    && key != self.id.id
                {
                    self.receive(addr, key, message);
                }
            }
        }
    }

    fn receive(&mut self, addr: SocketAddr, key: String, msg: Message) {
        match msg {
            Message::Hello { nonce } if valid_nonce(&nonce) => {
                // Stateless return-route challenge. Do not send room data to an unverified source.
                self.send(
                    addr,
                    &Message::Proof {
                        nonce,
                        cookie: self.cookie(addr, &key, 0),
                    },
                );
            }
            Message::Proof { nonce, cookie } if cookie.len() == 64 => {
                let Some(probe) = self.expected(&nonce, &key, addr, false) else {
                    return;
                };
                let rtt = probe.at.elapsed().as_millis() as u64;
                if probe.expected.is_some() {
                    self.outstanding.remove(&nonce);
                }
                if self.peers.len() >= MAX_PEERS && !self.peers.contains_key(&key) {
                    return;
                }
                if self.cookies.len() >= MAX_PEERS * 3
                    && !self.cookies.contains_key(&(key.clone(), addr))
                {
                    return;
                }
                self.cookies.insert((key.clone(), addr), cookie.clone());
                self.remember(Hint {
                    key: key.clone(),
                    addr,
                });
                let peer = self.peers.entry(key.clone()).or_insert(Peer {
                    addr,
                    seen: Instant::now(),
                    latency: rtt,
                    room: None,
                    last_report: None,
                });
                // Keep a selected direct path stable when another NIC also replies.
                if peer.addr == addr || peer.seen.elapsed() > HEARTBEAT * 2 {
                    peer.addr = addr;
                    peer.seen = Instant::now();
                    peer.latency = rtt;
                }
                let seat = self
                    .guest
                    .as_ref()
                    .filter(|g| {
                        g.key == key
                            && g.addresses.contains(&addr)
                            && g.remote.as_ref().is_none_or(|(_, a)| *a == addr)
                    })
                    .map(|g| g.seat.clone());
                if let Some(nonce) = self.track(addr, Some(key), true) {
                    self.send(
                        addr,
                        &Message::View {
                            nonce,
                            cookie,
                            seat,
                        },
                    );
                }
            }
            Message::View {
                nonce,
                cookie,
                seat,
            } if valid_nonce(&nonce) && self.checked(addr, &key, &cookie) => {
                let mut reason = None;
                let mut accepted = false;
                let ticket = seat.as_ref().map(|s| s.ticket.clone());
                if let Some(seat) = seat {
                    let admission = self
                        .host
                        .as_mut()
                        .context("房主已关闭这个房间")
                        .and_then(|host| host.admit(&key, &seat));
                    match admission {
                        Ok(()) => accepted = true,
                        Err(e) => reason = Some(e.to_string()),
                    }
                }
                let room = self
                    .host
                    .as_ref()
                    .filter(|h| h.room.public || accepted)
                    .map(Hosted::snapshot);
                let mut hints: Vec<_> = self
                    .peers
                    .iter()
                    .filter(|(k, p)| {
                        **k != key
                            && p.seen.elapsed() < PEER_TTL
                            && p.room.as_ref().is_some_and(|r| r.public)
                    })
                    .map(|(k, p)| Hint {
                        key: k.clone(),
                        addr: p.addr,
                    })
                    .filter(|h| reachable_hint(addr, h))
                    .collect();
                if hints.len() > 6 {
                    let offset =
                        u8::from_str_radix(&nonce[..2], 16).unwrap_or(0) as usize % hints.len();
                    hints.rotate_left(offset);
                    hints.truncate(6);
                }
                // A mutual contact tells each side about the other for simultaneous UDP probing.
                let requester = Hint {
                    key: key.clone(),
                    addr,
                };
                for hint in &hints {
                    if reachable_hint(hint.addr, &requester) {
                        self.send(
                            hint.addr,
                            &Message::Introduce {
                                peer: requester.clone(),
                            },
                        );
                    }
                }
                self.send(
                    addr,
                    &Message::Report {
                        nonce,
                        ticket,
                        room,
                        accepted,
                        reason,
                        hints,
                    },
                );
                // This peer has demonstrated return reachability. Confirm identity on our own
                // fresh challenge before putting it in the durable cache.
                if !self.peers.contains_key(&key) {
                    self.probe(addr, Some(key));
                }
            }
            Message::Report {
                nonce,
                ticket,
                room,
                accepted,
                reason,
                hints,
            } => {
                let Some(view) = self.expected(&nonce, &key, addr, true) else {
                    return;
                };
                let sent = view.at;
                self.outstanding.remove(&nonce);
                if room.as_ref().is_some_and(|r| !r.valid()) || hints.len() > 6 {
                    return;
                }
                let Some(peer) = self.peers.get_mut(&key) else {
                    return;
                };
                if peer.addr == addr && peer.last_report.is_none_or(|t| sent >= t) {
                    peer.room = room.as_ref().filter(|r| r.public).cloned();
                    peer.seen = Instant::now();
                    peer.last_report = Some(sent);
                }
                if let Some(guest) = self.guest.as_mut().filter(|g| {
                    g.key == key
                        && ticket.as_deref() == Some(g.seat.ticket.as_str())
                        && g.addresses.contains(&addr)
                        && g.remote.as_ref().is_none_or(|(_, a)| *a == addr)
                }) {
                    if accepted {
                        if let Some(room) = room
                            .filter(|r| r.id == guest.seat.room && r.version == guest.seat.version)
                        {
                            guest.remote = Some((room, addr));
                            guest.latency = Some(sent.elapsed().as_millis() as u64);
                            guest.last_accept = Instant::now();
                            let pending = guest.pending.take();
                            self.notice.clear();
                            if let Some((reply, _)) = pending {
                                result(&reply, Ok(self.state()));
                            }
                        }
                    } else if let Some(reason) = reason {
                        let reason =
                            label(&reason, 160).unwrap_or_else(|_| "房主拒绝了入房请求".into());
                        self.clear_guest(&reason);
                    }
                }
                for hint in hints.into_iter().filter(|h| reachable_hint(addr, h)) {
                    if hint.key != self.id.id && !self.peers.contains_key(&hint.key) {
                        self.probe(hint.addr, Some(hint.key));
                    }
                }
            }
            Message::Introduce { peer } => {
                // Introductions are accepted only while voluntarily advertising a public room,
                // from a previously contacted node at its verified endpoint.
                if self.host.as_ref().is_some_and(|h| h.room.public)
                    && reachable_hint(addr, &peer)
                    && peer.key != self.id.id
                    && !self.peers.contains_key(&peer.key)
                    && self
                        .peers
                        .get(&key)
                        .is_some_and(|p| p.addr == addr && p.seen.elapsed() < PEER_TTL)
                {
                    self.probe(peer.addr, Some(peer.key));
                }
            }
            Message::Leave {
                cookie,
                room,
                ticket,
            } if valid_nonce(&ticket) && self.checked(addr, &key, &cookie) => {
                if let Some(host) = self.host.as_mut().filter(|h| h.room.id == room) {
                    if host.guests.get(&key).is_some_and(|g| g.ticket == ticket) {
                        host.guests.remove(&key);
                    }
                    host.retire(&key, &ticket);
                }
            }
            _ => {}
        }
    }
}
