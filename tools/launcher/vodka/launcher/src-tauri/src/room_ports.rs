use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::Duration,
};

use anyhow::{Context, Result, ensure};
use igd_next::{Gateway, PortMappingProtocol::UDP, SearchOptions, search_gateway};
use serde_json::Value;

const LEASE_SECONDS: u32 = 600;

#[derive(Debug)]
pub(super) struct MappingUnavailable(pub(super) &'static str);

impl std::fmt::Display for MappingUnavailable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { f.write_str(self.0) }
}
impl std::error::Error for MappingUnavailable {}

pub fn configure_host(
    args: &mut Value, lobby: u16, game: u16,
    open: impl FnOnce(u16, u16) -> Result<RoomPorts>,
) -> Result<Option<RoomPorts>> {
    ensure!(lobby != game, "游戏端口与大厅端口 UDP {lobby} 冲突，请在 Menyoo 中更换游戏端口");
    ensure!(args.is_object(), "缺少建房设置");
    args["gamePort"] = game.into();
    args["externalGamePort"] = Value::Null;
    args["networkNotice"] = Value::Null;
    let manual = &args["manualGamePort"];
    let address = args["advertiseAddress"].as_str().unwrap_or("").trim();
    if args["mapPorts"] != true {
        if address.is_empty() {
            ensure!(manual.is_null(), "请先填写对外地址，再设置游戏的对外 UDP 端口");
        } else {
            // A bare IPv4 or IPv6 uses the active lobby port. The lobby validates
            // the address itself before creating the room.
            let outer_lobby = address.parse::<SocketAddr>().map(|addr| addr.port()).unwrap_or(lobby);
            let outer_game = if manual.is_null() { game } else {
                manual.as_u64().and_then(|value| u16::try_from(value).ok())
                    .filter(|value| *value > 0).context("游戏的对外 UDP 端口必须是 1 至 65535 的整数")?
            };
            ensure!(outer_game != outer_lobby, "大厅和游戏不能共用同一个对外 UDP 端口 {outer_game}，请核对端口转发设置");
            args["externalGamePort"] = outer_game.into();
        }
        return Ok(None);
    }
    ensure!(address.is_empty() && manual.is_null(), "自动映射不能同时使用手动对外地址或游戏对外端口");
    match open(lobby, game) {
        Ok(ports) => {
            args["advertiseAddress"] = ports.lobby.to_string().into();
            args["externalGamePort"] = ports.game.into();
            Ok(Some(ports))
        }
        Err(error) => {
            let Some(reason) = error.downcast_ref::<MappingUnavailable>() else { return Err(error) };
            args["advertiseAddress"] = Value::Null;
            args["networkNotice"] = format!(
                "{reason}。同一局域网或虚拟局域网的好友可使用邀请。跨网直连需要可达的公网 IPv6，或在有公网 IPv4 的路由器上手动转发大厅 UDP {lobby} 和游戏 UDP {game}，再用该公网地址建房。"
            ).into();
            Ok(None)
        }
    }
}

pub struct RoomPorts {
    pub lobby: SocketAddr,
    pub game: u16,
    pub notice: Arc<Mutex<Option<String>>>,
    stop: mpsc::Sender<()>,
    cleaned: mpsc::Receiver<()>,
}

struct Leases {
    gateway: Gateway,
    ports: Vec<(u16, SocketAddr)>,
}

impl Leases {
    fn allocate(&mut self, local: SocketAddr) -> Result<u16> {
        let external = self.gateway.add_any_port(UDP, local, LEASE_SECONDS, "GBTGame lobby")?;
        self.ports.push((external, local));
        Ok(external)
    }
}

impl Drop for Leases {
    fn drop(&mut self) {
        for (external, _) in &self.ports {
            let _ = self.gateway.remove_port(UDP, *external);
        }
    }
}

fn public_ipv4(ip: IpAddr) -> bool {
    ip.is_ipv4() && crate::lobby::public_candidate(ip)
}

impl RoomPorts {
    pub fn open(lobby: u16, game: u16) -> Result<Self> {
        let mut options = SearchOptions::default();
        options.timeout = Some(Duration::from_secs(3));
        let gateway = search_gateway(options).context(MappingUnavailable("未发现支持 UPnP 的路由器"))?;
        Self::open_on_gateway(gateway, lobby, game)
    }

    fn open_on_gateway(gateway: Gateway, lobby: u16, game: u16) -> Result<Self> {
        let external_ip = gateway.get_external_ip().context(MappingUnavailable("路由器没有提供外部地址"))?;
        if !public_ipv4(external_ip) { return Err(MappingUnavailable("路由器没有可用于直连的公网 IPv4 地址").into()); }
        let probe = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
        probe.connect(gateway.addr).context(MappingUnavailable("无法连接提供端口映射的路由器"))?;
        let local = probe.local_addr()?.ip();
        let mut leases = Leases { gateway, ports: Vec::with_capacity(2) };
        let lobby_port = leases.allocate(SocketAddr::new(local, lobby))
            .context(MappingUnavailable("路由器未接受大厅临时端口申请"))?;
        let game_port = leases.allocate(SocketAddr::new(local, game))
            .context(MappingUnavailable("路由器未接受游戏临时端口申请"))?;
        let (stop, receiver) = mpsc::channel();
        let (done, cleaned) = mpsc::channel();
        let notice = Arc::new(Mutex::new(None));
        let feedback = Arc::clone(&notice);
        thread::Builder::new().name("room-port-leases".into()).spawn(move || {
            while let Err(mpsc::RecvTimeoutError::Timeout) =
                receiver.recv_timeout(Duration::from_secs(u64::from(LEASE_SECONDS) / 2))
            {
                let renewed = leases.ports.iter().all(|(external, local)| {
                    leases.gateway.add_port(UDP, *external, *local, LEASE_SECONDS, "GBTGame lobby").is_ok()
                });
                *feedback.lock().unwrap() = (!renewed).then(|| "路由器续租失败，公网邀请可能失效。可重新建房获取新邀请。".into());
            }
            drop(leases);
            let _ = done.send(());
        })?;
        Ok(Self { lobby: SocketAddr::new(external_ip, lobby_port), game: game_port, notice, stop, cleaned })
    }
}

impl Drop for RoomPorts {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        // Give a reachable router time to remove both leases before the launcher exits.
        // An unreachable router expires them at the finite lease deadline.
        let _ = self.cleaned.recv_timeout(Duration::from_secs(2));
    }
}

#[cfg(test)]
mod soap_tests;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manual_external_game_port_requires_a_manual_address_and_uses_the_room_port_only_for_lobby() {
        let configure = |args: &mut Value| configure_host(args, 30500, 7788, |_, _| panic!("unexpected gateway request"));
        for (address, manual, expected) in [
            ("198.51.100.12", Value::Null, 7788),
            ("198.51.100.12:39000", 30500.into(), 30500),
            ("[2001:db8::1]:5000", 40123.into(), 40123),
            ("2001:db8::42", 65535.into(), 65535),
        ] {
            let mut args = serde_json::json!({"advertiseAddress":address,"manualGamePort":manual});
            assert!(configure(&mut args).unwrap().is_none());
            assert_eq!(args["externalGamePort"], expected);
            assert_eq!(args["gamePort"], 7788);
        }
        for mut args in [
            serde_json::json!({"manualGamePort":40123}),
            serde_json::json!({"mapPorts":true,"manualGamePort":40123}),
            serde_json::json!({"advertiseAddress":"198.51.100.12","manualGamePort":30500}),
            serde_json::json!({"advertiseAddress":"198.51.100.12:7788"}),
            serde_json::json!({"advertiseAddress":"[2001:db8::1]:5000","manualGamePort":5000}),
        ] {
            assert!(configure(&mut args).is_err(), "{args}");
        }
        for invalid in [0.into(), (-1).into(), 65536.into(), "1234".into(), false.into(), serde_json::json!(1.5)] {
            let mut args = serde_json::json!({"advertiseAddress":"198.51.100.12","manualGamePort":invalid});
            assert!(configure(&mut args).is_err(), "{args}");
        }
        let mut lan = serde_json::json!({"manualGamePort":null,"externalGamePort":12345});
        configure(&mut lan).unwrap();
        assert!(lan["externalGamePort"].is_null());
    }
    #[test]
    fn nested_nat_cannot_advertise_a_public_mapping() {
        for ip in ["0.1.1.1", "10.1.2.3", "192.168.1.1", "100.64.0.1", "100.127.255.254", "127.0.0.1", "169.254.1.1", "224.1.1.1", "::1"] {
            assert!(!public_ipv4(ip.parse().unwrap()), "{ip}");
        }
        assert!(public_ipv4("1.1.1.1".parse().unwrap()));
    }
}
