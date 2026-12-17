use anyhow::{Context, Result, bail, ensure};
use ring::{
    rand::{SecureRandom, SystemRandom},
    signature::{ED25519, Ed25519KeyPair, KeyPair, UnparsedPublicKey},
};
use serde::{Deserialize, Serialize};
use std::{
    fmt::Write as _,
    fs,
    io::Write,
    net::{IpAddr, SocketAddr},
    path::Path,
};

const HEADER: &[u8] = b"GBT-ROOM\x01";
pub(super) const MAX_PACKET: usize = 8192;
pub(super) const INVITE: &str = "gbtroom://1/";

#[derive(Clone, Copy, PartialEq, Eq)]
enum AddressKind {
    Public,
    Local,
    ExplicitOnly,
    Invalid,
}

// Classify ordinary unicast endpoints for a player-hosted service. An address
// that *looks* public still needs a successful handshake through its firewall.
fn address_kind(ip: IpAddr) -> AddressKind {
    use AddressKind::*;
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            if a == 0 || a >= 224 {
                return Invalid;
            }
            if v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || (a == 100 && (64..128).contains(&b))
            {
                return Local;
            }
            if v4.is_documentation()
                || matches!((a, b), (198, 18 | 19))
                || matches!((a, b, c), (192, 0, 0) | (192, 88, 99))
            {
                return ExplicitOnly;
            }
            Public
        }
        IpAddr::V6(v6) => {
            if v6.is_loopback() || v6.is_unique_local() || v6.is_unicast_link_local() {
                return Local;
            }
            if v6.is_unspecified() || v6.is_multicast() || v6.to_ipv4().is_some() {
                return Invalid;
            }
            let [a, b, ..] = v6.segments();
            // Require global unicast, excluding documentation, 6to4, Teredo,
            // benchmarks and the IETF protocol assignment block.
            if a >> 13 != 1
                || a == 0x2002
                || (a == 0x2001 && (b <= 0x1ff || b == 0xdb8))
                || (a == 0x3fff && b <= 0x0fff)
            {
                return ExplicitOnly;
            }
            Public
        }
    }
}

pub(crate) fn public_candidate(ip: IpAddr) -> bool {
    address_kind(ip) == AddressKind::Public
}

pub(super) fn automatic_ip(ip: IpAddr) -> bool {
    matches!(address_kind(ip), AddressKind::Public | AddressKind::Local)
}

pub(super) fn invite_scope<'a>(
    addresses: impl IntoIterator<Item = &'a SocketAddr>,
) -> &'static str {
    let mut scope = "none";
    for addr in addresses {
        if public_candidate(addr.ip()) {
            return "publicCandidate";
        }
        scope = "local";
    }
    scope
}

pub(super) fn invite_addresses(
    advertised: Option<SocketAddr>,
    interfaces: &[SocketAddr],
) -> Vec<SocketAddr> {
    let mut result: Vec<_> = advertised.into_iter().collect();
    // Honor an explicitly selected virtual LAN, including a nonstandard address
    // range. Emitting just that peer also makes the invitation work in v2.8.
    if advertised.is_some_and(|a| !public_candidate(a.ip())) {
        return result;
    }
    for &addr in interfaces {
        if automatic_ip(addr.ip()) && !result.contains(&addr) {
            result.push(addr);
        }
        if result.len() == 12 {
            break;
        }
    }
    result
}

pub(super) fn hex(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        write!(&mut output, "{byte:02x}").unwrap();
    }
    output
}

fn unhex<const N: usize>(value: &str) -> Option<[u8; N]> {
    if value.len() != N * 2 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut bytes = [0; N];
    for (i, byte) in bytes.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(bytes)
}

pub(super) fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| anyhow::anyhow!("系统随机数不可用"))?;
    Ok(bytes)
}

pub(super) struct Identity {
    key: Ed25519KeyPair,
    pub id: String,
}
impl Identity {
    pub fn load(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir)?;
        let path = dir.join("identity");
        if !path.exists() {
            let mut staging = tempfile::NamedTempFile::new_in(dir)?;
            staging.write_all(&random::<32>()?)?;
            staging.as_file().sync_all()?;
            if let Err(err) = staging.persist_noclobber(&path)
                && err.error.kind() != std::io::ErrorKind::AlreadyExists
            {
                return Err(err.error.into());
            }
        }
        let key = Ed25519KeyPair::from_seed_unchecked(&fs::read(path)?)
            .map_err(|_| anyhow::anyhow!("本机联机身份文件损坏"))?;
        Ok(Self {
            id: hex(key.public_key().as_ref()),
            key,
        })
    }

    pub fn encode(&self, message: &Message) -> Option<Vec<u8>> {
        let body = serde_json::to_vec(message).ok()?;
        let mut packet = HEADER.to_vec();
        packet.extend_from_slice(self.key.public_key().as_ref());
        packet.extend_from_slice(self.key.sign(&body).as_ref());
        packet.extend_from_slice(&body);
        (packet.len() <= MAX_PACKET).then_some(packet)
    }
}

pub(super) fn decode(data: &[u8]) -> Option<(String, Message)> {
    if data.len() > MAX_PACKET {
        return None;
    }
    let payload = data.strip_prefix(HEADER)?;
    let key = payload.get(..32)?;
    let signature = payload.get(32..96)?;
    let body = payload.get(96..)?;
    UnparsedPublicKey::new(&ED25519, key)
        .verify(body, signature)
        .ok()?;
    Some((hex(key), serde_json::from_slice(body).ok()?))
}

pub(super) fn endpoint(value: &str, default: u16) -> Result<SocketAddr> {
    let address = value
        .trim()
        .parse::<SocketAddr>()
        .or_else(|_| {
            value
                .trim()
                .parse::<IpAddr>()
                .map(|ip| SocketAddr::new(ip, default))
        })
        .context("请输入有效的 IPv4 或 IPv6 地址，IPv6 带端口时请使用 [地址]:端口")?;
    ensure!(
        usable(address),
        "不能使用广播、多播、未指定地址、保留地址或零端口"
    );
    Ok(address)
}

pub(super) fn usable(addr: SocketAddr) -> bool {
    addr.port() != 0 && address_kind(addr.ip()) != AddressKind::Invalid
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize, Debug)]
pub(super) struct Hint {
    pub key: String,
    pub addr: SocketAddr,
}
impl Hint {
    pub fn valid(&self) -> bool {
        unhex::<32>(&self.key).is_some() && usable(self.addr)
    }
}

pub(super) fn parse_invite(input: &str) -> Result<(String, String, Vec<SocketAddr>)> {
    ensure!(input.len() <= 2048, "好友邀请太长");
    let (ids, addresses) = input
        .trim()
        .strip_prefix(INVITE)
        .and_then(|s| s.split_once('?'))
        .context("请粘贴房主分享的完整邀请")?;
    let (key, room) = ids.split_once('/').context("邀请缺少房间编号")?;
    ensure!(
        unhex::<32>(key).is_some() && unhex::<16>(room).is_some(),
        "邀请身份或房间编号无效"
    );
    let mut found = Vec::new();
    for item in addresses.split('&') {
        let Some(value) = item.strip_prefix("peer=") else {
            bail!("邀请地址格式错误")
        };
        let addr = endpoint(value, super::PORT)?;
        if !found.contains(&addr) {
            found.push(addr);
        }
        ensure!(found.len() <= 12, "邀请中的地址过多");
    }
    ensure!(!found.is_empty(), "邀请缺少可连接的地址");
    // Older launchers enumerated proxy fake-IP / benchmark adapters as WAN.
    // Ignore those when a normal candidate exists. A standalone special range
    // is accepted for friends who explicitly share the same virtual network.
    if found.iter().any(|a| automatic_ip(a.ip())) {
        found.retain(|a| automatic_ip(a.ip()));
    }
    Ok((key.to_ascii_lowercase(), room.to_ascii_lowercase(), found))
}

pub(super) fn invite(key: &str, room: &str, addresses: &[SocketAddr]) -> String {
    let query = addresses
        .iter()
        .map(|a| format!("peer={a}"))
        .collect::<Vec<_>>()
        .join("&");
    format!("{INVITE}{key}/{room}?{query}")
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct Member {
    pub name: String,
    pub is_host: bool,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) struct Room {
    pub id: String,
    pub name: String,
    pub host: String,
    pub capacity: usize,
    pub public: bool,
    pub members: Vec<Member>,
    pub version: String,
    pub game_ready: bool,
    pub game_port: u16,
    pub external_game_port: Option<u16>,
    pub advertised: Option<SocketAddr>,
}
impl Room {
    pub fn valid(&self) -> bool {
        unhex::<16>(&self.id).is_some()
            && super::label(&self.name, 48).is_ok()
            && super::label(&self.host, 24).is_ok()
            && super::label(&self.version, 80).is_ok()
            && (2..=16).contains(&self.capacity)
            && (1..=self.capacity).contains(&self.members.len())
            && self
                .members
                .first()
                .is_some_and(|m| m.is_host && m.name == self.host)
            && self
                .members
                .iter()
                .skip(1)
                .all(|m| !m.is_host && super::label(&m.name, 24).is_ok())
            && self.game_port != 0
            && self.external_game_port != Some(0)
            && self.advertised.is_none_or(usable)
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Seat {
    pub room: String,
    pub name: String,
    pub version: String,
    pub ticket: String,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(super) enum Message {
    Hello {
        nonce: String,
    },
    Proof {
        nonce: String,
        cookie: String,
    },
    View {
        nonce: String,
        cookie: String,
        seat: Option<Seat>,
    },
    Report {
        nonce: String,
        ticket: Option<String>,
        room: Option<Room>,
        accepted: bool,
        reason: Option<String>,
        hints: Vec<Hint>,
    },
    Leave {
        cookie: String,
        room: String,
        ticket: String,
    },
    Introduce {
        peer: Hint,
    },
}
