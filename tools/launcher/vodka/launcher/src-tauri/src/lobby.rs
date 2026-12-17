//! Opt-in launcher lobby. The first contact is a LAN peer or a friend's invitation.
mod network;
#[cfg(test)]
mod tests;
mod wire;

use anyhow::{Context, Result, bail, ensure};
use ring::hmac;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs,
    io::Write,
    net::{SocketAddr, UdpSocket},
    path::{Path, PathBuf},
    sync::{Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};
pub(crate) use wire::public_candidate;
use wire::{Hint, Identity, Member, Message, Room, Seat};

pub fn inspect_invite(input: &str) -> Result<Value> {
    let (_, _, addresses) = wire::parse_invite(input)?;
    Ok(json!({"inviteScope":wire::invite_scope(&addresses),"candidateCount":addresses.len()}))
}

pub const PORT: u16 = 27126;
const PEER_TTL: Duration = Duration::from_secs(16);
const HEARTBEAT: Duration = Duration::from_secs(3);
const JOIN_TIMEOUT: Duration = Duration::from_secs(9);
const MAX_PEERS: usize = 48;
type Return = mpsc::Sender<std::result::Result<Value, String>>;

fn label(value: &str, max: usize) -> Result<String> {
    let v = value.trim();
    ensure!(
        !v.is_empty() && v.chars().count() <= max && !v.chars().any(char::is_control),
        "文字不能为空、不能有控制字符，且最多 {max} 个字符"
    );
    Ok(v.to_owned())
}

fn result(reply: &Return, answer: Result<Value>) {
    let _ = reply.send(answer.map_err(|e| format!("{e:#}")));
}
fn offline() -> Value {
    json!({"enabled":false,"room":null,"rooms":[],"notice":"","knownCount":0})
}

#[derive(Default)]
pub struct Lobby {
    active: Mutex<Option<Worker>>,
}
struct Worker {
    channel: mpsc::Sender<Request>,
    task: thread::JoinHandle<()>,
}
struct Request {
    action: String,
    args: Value,
    version: Option<String>,
    reply: Return,
}

impl Lobby {
    pub fn command(
        &self,
        base: &Path,
        action: &str,
        args: &Value,
        verified_version: Option<&str>,
    ) -> Result<Value> {
        self.call(base, PORT, action, args, verified_version)
    }

    fn call(
        &self,
        base: &Path,
        port: u16,
        action: &str,
        args: &Value,
        version: Option<&str>,
    ) -> Result<Value> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| anyhow::anyhow!("大厅进程出错"))?;
        if action == "disable" {
            if let Some(worker) = active.take() {
                // All operations run on this thread. Closing its only sender stops the listener.
                drop(worker.channel);
                let _ = worker.task.join();
            }
            return Ok(offline());
        }
        if active.is_none() {
            if action == "status" {
                return Ok(offline());
            }
            ensure!(action == "enable", "请先开启联机功能");
            let node = Node::new(base.join("peer-lobby"), port)?;
            let (channel, rx) = mpsc::channel();
            let task = thread::Builder::new()
                .name("launcher-lobby".into())
                .spawn(move || node.run(rx))?;
            *active = Some(Worker { channel, task });
        }
        let (reply, rx) = mpsc::channel();
        active
            .as_ref()
            .unwrap()
            .channel
            .send(Request {
                action: action.into(),
                args: args.clone(),
                version: version.map(str::to_owned),
                reply,
            })
            .map_err(|_| anyhow::anyhow!("大厅进程已退出，请重新开启"))?;
        drop(active);
        rx.recv_timeout(JOIN_TIMEOUT + Duration::from_secs(3))
            .context("大厅操作已取消或超时")?
            .map_err(anyhow::Error::msg)
    }
}

struct Guest {
    name: String,
    seen: Instant,
    ticket: String,
}
struct Hosted {
    room: Room,
    network_notice: Option<String>,
    guests: HashMap<String, Guest>,
    retired: VecDeque<(String, String, Instant)>,
}
impl Hosted {
    fn retire(&mut self, key: &str, ticket: &str) {
        if self.retired.len() >= 128 {
            self.retired.pop_front();
        }
        self.retired
            .push_back((key.to_owned(), ticket.to_owned(), Instant::now()));
    }

    fn admit(&mut self, key: &str, seat: &Seat) -> Result<()> {
        ensure!(self.room.id == seat.room, "房主已关闭这个房间");
        ensure!(
            self.room.version == seat.version,
            "Menyoo 版本不一致，房主要求 {}",
            self.room.version
        );
        ensure!(
            seat.ticket.len() == 24 && seat.ticket.bytes().all(|b| b.is_ascii_hexdigit()),
            "入房请求无效"
        );
        ensure!(
            !self
                .retired
                .iter()
                .any(|(k, t, _)| k == key && t == &seat.ticket),
            "已退出这次会话"
        );
        let name = label(&seat.name, 24)?;
        ensure!(
            self.guests.contains_key(key) || self.guests.len() + 1 < self.room.capacity,
            "房间已满"
        );
        let old = self.guests.insert(
            key.to_owned(),
            Guest {
                name,
                ticket: seat.ticket.clone(),
                seen: Instant::now(),
            },
        );
        if let Some(old) = old.filter(|g| g.ticket != seat.ticket) {
            self.retire(key, &old.ticket);
        }
        Ok(())
    }

    fn snapshot(&self) -> Room {
        let mut room = self.room.clone();
        let mut guests: Vec<_> = self.guests.iter().collect();
        guests.sort_by_key(|(key, _)| *key);
        room.members.extend(guests.into_iter().map(|(_, g)| Member {
            name: g.name.clone(),
            is_host: false,
        }));
        room
    }
}
struct Joined {
    key: String,
    seat: Seat,
    addresses: Vec<SocketAddr>,
    remote: Option<(Room, SocketAddr)>,
    pending: Option<(Return, Instant)>,
    last_accept: Instant,
    latency: Option<u64>,
}
struct Peer {
    addr: SocketAddr,
    seen: Instant,
    latency: u64,
    room: Option<Room>,
    last_report: Option<Instant>,
}
struct Contact {
    at: Instant,
    address: SocketAddr,
    expected: Option<String>,
    read: bool,
}
struct Node {
    id: Identity,
    secret: hmac::Key,
    dir: PathBuf,
    v4: UdpSocket,
    v6: Option<UdpSocket>,
    local: Vec<SocketAddr>,
    broadcast: Vec<SocketAddr>,
    known: Vec<Hint>,
    dirty: bool,
    peers: HashMap<String, Peer>,
    outstanding: HashMap<String, Contact>,
    cookies: HashMap<(String, SocketAddr), String>,
    host: Option<Hosted>,
    guest: Option<Joined>,
    notice: String,
    allow_broadcast: bool,
    pulse: Instant,
    last_save: Instant,
}

fn room_ui(
    room: &Room,
    addr: Option<SocketAddr>,
    latency: Option<u64>,
    is_host: bool,
    invitation: Option<String>,
) -> Value {
    let game = addr.map(|mut endpoint| {
        let port = if room.advertised.is_some_and(|a| a.ip() == endpoint.ip()) {
            room.external_game_port.unwrap_or(room.game_port)
        } else {
            room.game_port
        };
        endpoint.set_port(port);
        endpoint.to_string()
    });
    json!({"id":room.id,"name":room.name,"host":room.host,"isHost":is_host,"count":room.members.len(),
        "capacity":room.capacity,"public":room.public,"members":room.members,"version":room.version,
        "latencyMs":latency,"hostAddress":addr.map(|a|a.to_string()),"gameAddress":game,
        "gameReady":room.game_ready,"gamePort":room.game_port,"invite":invitation,
        "inviteScope":wire::invite_scope(addr.as_ref())})
}

impl Node {
    fn run(mut self, rx: mpsc::Receiver<Request>) {
        loop {
            // Bounded batches keep UI actions responsive even on a noisy LAN.
            self.read_network();
            if self.pulse.elapsed() >= HEARTBEAT {
                self.tick();
                self.pulse = Instant::now();
            }
            if let Some((_, start)) = self.guest.as_ref().and_then(|g| g.pending.as_ref())
                && start.elapsed() >= JOIN_TIMEOUT
            {
                self.clear_guest("无法直连房主。请核对邀请、房主网络及大厅端口");
            }
            match rx.recv_timeout(Duration::from_millis(20)) {
                Ok(req) => self.act(req),
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
        }
        self.clear_guest("联机已关闭");
        let _ = self.save();
    }

    fn save(&mut self) -> Result<()> {
        if self.dirty {
            let mut file = tempfile::NamedTempFile::new_in(&self.dir)?;
            file.write_all(&serde_json::to_vec(&self.known)?)?;
            file.persist(self.dir.join("peers.json"))?;
            self.dirty = false;
        }
        Ok(())
    }

    fn remember(&mut self, hint: Hint) {
        if self.known.contains(&hint) {
            return;
        }
        if self.known.len() >= MAX_PEERS {
            self.known.remove(0);
        }
        self.known.push(hint);
        self.dirty = true;
    }

    fn clear_guest(&mut self, msg: &str) {
        if let Some(guest) = self.guest.take() {
            for addr in guest.addresses {
                if let Some(cookie) = self.cookies.get(&(guest.key.clone(), addr)) {
                    self.send(
                        addr,
                        &Message::Leave {
                            cookie: cookie.clone(),
                            room: guest.seat.room.clone(),
                            ticket: guest.seat.ticket.clone(),
                        },
                    );
                }
            }
            if let Some((reply, _)) = guest.pending {
                result(&reply, Err(anyhow::anyhow!("{}", msg)));
            }
        }
        self.notice = msg.into();
    }

    fn state(&self) -> Value {
        let mut sorted: Vec<_> = self
            .peers
            .values()
            .filter_map(|p| {
                p.room
                    .as_ref()
                    .filter(|r| r.public && p.seen.elapsed() < PEER_TTL)
                    .map(|r| (r, p))
            })
            .collect();
        sorted.sort_by(|(a, _), (b, _)| a.name.cmp(&b.name).then(a.id.cmp(&b.id)));
        let rooms: Vec<_> = sorted
            .into_iter()
            .map(|(r, p)| room_ui(r, Some(p.addr), Some(p.latency), false, None))
            .collect();
        let room = if let Some(host) = &self.host {
            let room = host.snapshot();
            let addresses = wire::invite_addresses(room.advertised, &self.local);
            let invite =
                (!addresses.is_empty()).then(|| wire::invite(&self.id.id, &room.id, &addresses));
            let mut view = room_ui(&room, addresses.first().copied(), None, true, invite);
            view["inviteScope"] = wire::invite_scope(&addresses).into();
            if let Some(notice) = &host.network_notice {
                view["networkNotice"] = notice.as_str().into();
            }
            view
        } else if let Some((g, (r, a))) = self
            .guest
            .as_ref()
            .and_then(|g| g.remote.as_ref().map(|r| (g, r)))
        {
            room_ui(r, Some(*a), g.latency, false, None)
        } else {
            Value::Null
        };
        let known_count = self
            .known
            .iter()
            .map(|peer| &peer.key)
            .collect::<HashSet<_>>()
            .len();
        json!({"enabled":true,"room":room,"rooms":rooms,"knownCount":known_count,"notice":self.notice,
            "port":self.v4.local_addr().ok().map(|a|a.port())})
    }

    fn act(&mut self, req: Request) {
        let output = (|| -> Result<Option<Value>> {
            match req.action.as_str() {
                "status" | "enable" => {}
                "host" => {
                    ensure!(
                        self.host.is_none() && self.guest.is_none(),
                        "请先离开当前房间"
                    );
                    let version = label(req.version.as_deref().context("尚未校验联机版本")?, 80)?;
                    let name = label(req.args["name"].as_str().unwrap_or(""), 48)?;
                    let owner = label(req.args["nickname"].as_str().unwrap_or(""), 24)?;
                    let capacity = req.args["capacity"].as_u64().unwrap_or(8);
                    ensure!((2..=16).contains(&capacity), "人数上限应为 2 至 16");
                    let port = self.v4.local_addr()?.port();
                    let advertised = req.args["advertiseAddress"]
                        .as_str()
                        .filter(|s| !s.trim().is_empty())
                        .map(|s| wire::endpoint(s, port))
                        .transpose()?;
                    ensure!(
                        !advertised.is_some_and(|a| a.is_ipv6()) || self.v6.is_some(),
                        "当前大厅无法监听 IPv6，请使用可达的 IPv4 地址或检查本机 IPv6 设置"
                    );
                    let parse_port = |key: &str| -> Result<Option<u16>> {
                        if req.args[key].is_null() {
                            return Ok(None);
                        }
                        let p = req.args[key]
                            .as_u64()
                            .and_then(|v| u16::try_from(v).ok())
                            .filter(|v| *v > 0)
                            .context("端口必须在 1 至 65535 之间")?;
                        Ok(Some(p))
                    };
                    let room = Room {
                        id: wire::hex(&wire::random::<16>()?),
                        name,
                        host: owner.clone(),
                        capacity: capacity as usize,
                        public: req.args["public"].as_bool().unwrap_or(true),
                        members: vec![Member {
                            name: owner,
                            is_host: true,
                        }],
                        version,
                        game_ready: false,
                        game_port: parse_port("gamePort")?.unwrap_or(7788),
                        external_game_port: parse_port("externalGamePort")?,
                        advertised,
                    };
                    self.host = Some(Hosted {
                        room,
                        network_notice: req.args["networkNotice"].as_str().map(str::to_owned),
                        guests: HashMap::new(),
                        retired: VecDeque::new(),
                    });
                    self.notice.clear();
                }
                "join" => {
                    ensure!(
                        self.host.is_none() && self.guest.is_none(),
                        "请先离开当前房间"
                    );
                    let version = label(req.version.as_deref().context("尚未校验联机版本")?, 80)?;
                    let name = label(req.args["nickname"].as_str().unwrap_or(""), 24)?;
                    let (key, room, mut addresses) = if let Some(s) =
                        req.args["invite"].as_str().filter(|s| !s.trim().is_empty())
                    {
                        wire::parse_invite(s)?
                    } else {
                        let id = req.args["roomId"]
                            .as_str()
                            .context("请选择房间或输入邀请")?;
                        let mut found = self.peers.iter().filter(|(_, p)| {
                            p.seen.elapsed() < PEER_TTL
                                && p.room.as_ref().is_some_and(|r| r.public && r.id == id)
                        });
                        let (key, peer) = found.next().context("房间已离线或关闭公开显示")?;
                        ensure!(found.next().is_none(), "房间编号冲突，请使用房主分享的邀请");
                        (key.clone(), id.to_owned(), vec![peer.addr])
                    };
                    ensure!(key != self.id.id, "不能加入自己创建的房间");
                    addresses.retain(|a| a.is_ipv4() || self.v6.is_some());
                    ensure!(
                        !addresses.is_empty(),
                        "邀请中仅有 IPv6 地址，当前大厅无法使用 IPv6，请房主提供可达的 IPv4 地址"
                    );
                    self.guest = Some(Joined {
                        key: key.clone(),
                        seat: Seat {
                            room,
                            name,
                            version,
                            ticket: wire::hex(&wire::random::<12>()?),
                        },
                        addresses: addresses.clone(),
                        remote: None,
                        pending: Some((req.reply.clone(), Instant::now())),
                        last_accept: Instant::now(),
                        latency: None,
                    });
                    self.notice = "正在直连房主…".into();
                    for address in addresses {
                        self.probe(address, Some(key.clone()));
                    }
                    return Ok(None);
                }
                "leave" => {
                    self.clear_guest("");
                    self.host = None;
                }
                "game-state" => {
                    let host = self.host.as_mut().context("仅房主可更新游戏状态")?;
                    ensure!(
                        req.args["roomId"].as_str() == Some(&host.room.id),
                        "房间已切换，请重新验证游戏会话"
                    );
                    host.room.game_ready = req.args["ready"].as_bool().context("未知的游戏状态")?;
                }
                _ => bail!("未知联机操作"),
            }
            Ok(Some(self.state()))
        })();
        match output {
            Ok(None) => {}
            Ok(Some(v)) => result(&req.reply, Ok(v)),
            Err(e) => result(&req.reply, Err(e)),
        }
    }
}
