use super::*;

struct Client {
    dir: tempfile::TempDir,
    lobby: Lobby,
}
impl Client {
    fn new() -> Self {
        let client = Self {
            dir: tempfile::tempdir().unwrap(),
            lobby: Lobby::default(),
        };
        client.act("enable", json!({}), None).unwrap();
        client
    }
    fn act(&self, action: &str, args: Value, version: Option<&str>) -> Result<Value> {
        // Ephemeral ports and no broadcast: these instances start with zero peer knowledge.
        self.lobby.call(self.dir.path(), 0, action, &args, version)
    }
    fn state(&self) -> Value {
        self.act("status", json!({}), None).unwrap()
    }
    fn host(&self, name: &str, public: bool) -> String {
        let port = self.state()["port"].as_u64().unwrap();
        let endpoint = format!("127.0.0.1:{port}");
        let mut args = json!({"name":name,"nickname":"房主","capacity":2,"public":public,
            "advertiseAddress":endpoint,"manualGamePort":7878});
        crate::room_ports::configure_host(&mut args, port.try_into().unwrap(), 7788, |_, _| {
            panic!("manual game port must not open a gateway mapping")
        })
        .unwrap();
        let state = self.act("host", args, Some("4.1.2")).unwrap();
        let (key, room, _) = wire::parse_invite(state["room"]["invite"].as_str().unwrap()).unwrap();
        wire::invite(&key, &room, &[endpoint.parse().unwrap()])
    }
    fn join(&self, invite: &str, version: &str) -> Result<Value> {
        self.act(
            "join",
            json!({"invite":invite,"nickname":"访客"}),
            Some(version),
        )
    }
    fn wait(&self, max: Duration, predicate: impl Fn(&Value) -> bool) -> Value {
        let start = Instant::now();
        loop {
            let state = self.state();
            if predicate(&state) {
                return state;
            }
            assert!(
                start.elapsed() < max,
                "condition timed out, final state: {state}"
            );
            thread::sleep(Duration::from_millis(100));
        }
    }
}
impl Drop for Client {
    fn drop(&mut self) {
        let _ = self.act("disable", json!({}), None);
    }
}

#[test]
fn disabled_status_is_read_only_and_invites_reject_invalid_addresses() {
    let dir = tempfile::tempdir().unwrap();
    let lobby = Lobby::default();
    assert_eq!(
        lobby
            .command(dir.path(), "status", &json!({}), None)
            .unwrap()["enabled"],
        false
    );
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    assert!(wire::parse_invite("https://example.invalid").is_err());
    let invite = wire::invite(
        &"01".repeat(32),
        &"ab".repeat(16),
        &["[::1]:31825".parse().unwrap()],
    );
    assert_eq!(wire::parse_invite(&invite).unwrap().2[0].port(), 31825);
    assert!(wire::parse_invite(&invite.replace("[::1]:31825", "255.255.255.255:123")).is_err());
    assert!(wire::parse_invite(&invite.replace("[::1]:31825", "127.0.0.1:0")).is_err());
}

#[test]
fn modified_signed_packets_are_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let id = Identity::load(dir.path()).unwrap();
    let mut packet = id
        .encode(&Message::Hello {
            nonce: "123".into(),
        })
        .unwrap();
    let (key, _) = wire::decode(&packet).unwrap();
    assert_eq!(key, id.id);
    *packet.last_mut().unwrap() ^= 1;
    assert!(wire::decode(&packet).is_none());
}

#[test]
fn invite_scope_is_conservative_for_special_ipv4_and_ipv6_ranges() {
    for addr in [
        "10.2.0.2",
        "100.64.0.1",
        "100.127.255.254",
        "192.168.6.9",
        "172.31.0.9",
        "169.254.1.2",
        "127.0.0.1",
        "198.18.0.1",
        "198.19.255.254",
        "192.0.2.8",
        "198.51.100.3",
        "203.0.113.5",
        "0.3.0.4",
        "240.1.2.3",
        "224.0.0.1",
        "fd37::1",
        "fe80::1",
        "::1",
        "::ffff:8.8.8.8",
        "2001:2::8",
        "2001:db8::9",
        "3fff:fff::5",
        "2002:c000:202::1",
        "64:ff9b::a00:1",
    ] {
        assert!(!public_candidate(addr.parse().unwrap()), "{addr}");
    }
    for addr in [
        "8.8.8.8",
        "100.128.0.1",
        "198.20.0.1",
        "2606:4700::1",
        "2400:3200::1",
    ] {
        assert!(public_candidate(addr.parse().unwrap()), "{addr}");
    }
}

#[test]
fn legacy_mixed_invite_drops_fake_adapter_but_explicit_virtual_path_still_works() {
    let fake: SocketAddr = "198.19.24.7:40800".parse().unwrap();
    let lan: SocketAddr = "192.168.42.7:27126".parse().unwrap();
    let wan: SocketAddr = "[2400:3200::1]:27126".parse().unwrap();
    let share = |a: &[SocketAddr]| wire::invite(&"01".repeat(32), &"ab".repeat(16), a);
    assert_eq!(wire::invite_addresses(None, &[fake, lan]), [lan]);
    assert!(wire::invite_addresses(None, &[fake]).is_empty());
    let old = share(&[fake, lan]);
    assert_eq!(wire::parse_invite(&old).unwrap().2, [lan]);
    assert_eq!(
        inspect_invite(&old).unwrap(),
        json!({"inviteScope":"local","candidateCount":1})
    );
    let explicit = wire::invite_addresses(Some(fake), &[lan, wan]);
    assert_eq!(explicit, [fake]);
    let named = share(&explicit);
    assert_eq!(wire::parse_invite(&named).unwrap().2, [fake]);
    assert_eq!(inspect_invite(&named).unwrap()["inviteScope"], "local");
    let advertised = wire::invite_addresses(Some(wan), &[fake, lan, wan]);
    assert_eq!(advertised, [wan, lan]);
    assert_eq!(
        inspect_invite(&share(&advertised)).unwrap()["inviteScope"],
        "publicCandidate"
    );
    assert_eq!(wire::invite_scope(&[]), "none");
}

#[test]
fn ipv4_only_listener_rejects_ipv6_only_host_and_guest_before_probing() {
    let dir = tempfile::tempdir().unwrap();
    let mut node = Node::new(dir.path().join("no-ipv6"), 0).unwrap();
    drop(node.v6.take());
    let invite = wire::invite(
        &"12".repeat(32),
        &"cd".repeat(16),
        &["[fd12::4]:9050".parse().unwrap()],
    );
    for (action, args) in [
        (
            "host",
            json!({"name":"test","nickname":"host","advertiseAddress":"fd12::4"}),
        ),
        ("join", json!({"invite":invite,"nickname":"guest"})),
    ] {
        let (reply, rx) = mpsc::channel();
        node.act(Request {
            action: action.into(),
            args,
            version: Some("v1".into()),
            reply,
        });
        assert!(rx.recv().unwrap().unwrap_err().contains("IPv6"));
        assert!(node.host.is_none() && node.guest.is_none() && node.outstanding.is_empty());
    }
}

#[test]
fn joined_room_uses_the_signed_reply_path_for_scope_and_game_port() {
    let wan: SocketAddr = "8.8.8.8:29001".parse().unwrap();
    let lan: SocketAddr = "192.168.1.8:27126".parse().unwrap();
    let alternate_wan_port: SocketAddr = "8.8.8.8:29008".parse().unwrap();
    let room = Room {
        id: "00".repeat(16),
        name: "test".into(),
        host: "host".into(),
        capacity: 4,
        public: true,
        members: vec![Member {
            name: "host".into(),
            is_host: true,
        }],
        version: "v1".into(),
        game_ready: false,
        game_port: 7788,
        external_game_port: Some(29002),
        advertised: Some(wan),
    };
    let v = room_ui(&room, Some(lan), Some(5), false, None);
    assert_eq!(v["inviteScope"], "local");
    assert_eq!(v["gameAddress"], "192.168.1.8:7788");
    let v = room_ui(&room, Some(alternate_wan_port), Some(15), false, None);
    assert_eq!(v["inviteScope"], "publicCandidate");
    assert_eq!(v["gameAddress"], "8.8.8.8:29002");
}

#[test]
fn mapping_timeout_keeps_a_joinable_room_and_its_notice_is_host_local() {
    use crate::room_ports::{MappingUnavailable, configure_host};
    let host = Client {
        dir: tempfile::tempdir().unwrap(),
        lobby: Lobby::default(),
    };
    // Supply one reachable interface independent of which adapters the test machine has.
    let mut node = Node::new(host.dir.path().join("peer-lobby"), 0).unwrap();
    let port = node.v4.local_addr().unwrap().port();
    let local = SocketAddr::from(([127, 0, 0, 1], port));
    node.local = vec![local];
    let (channel, rx) = mpsc::channel();
    *host.lobby.active.lock().unwrap() = Some(Worker {
        channel,
        task: thread::spawn(move || node.run(rx)),
    });

    let mut args = json!({"name":"直连房","nickname":"房主","capacity":4,"mapPorts":true,"externalGamePort":40001});
    let leases = configure_host(&mut args, port, 7788, |actual, game| {
        assert_eq!((actual, game), (port, 7788));
        Err(anyhow::anyhow!("gateway discovery timed out")
            .context(MappingUnavailable("未发现支持 UPnP 的路由器")))
    })
    .unwrap();
    assert!(leases.is_none());
    assert!(args["advertiseAddress"].is_null() && args["externalGamePort"].is_null());
    assert!(host.act("host", args.clone(), None).is_err());
    assert!(host.state()["room"].is_null());

    let created = host.act("host", args.clone(), Some("4.1.2")).unwrap();
    let room = &created["room"];
    let notice = room["networkNotice"].as_str().unwrap();
    assert!(
        notice.contains("局域网")
            && notice.contains(&format!("UDP {port}"))
            && !notice.contains("timed out")
    );
    assert_eq!(host.state()["room"]["networkNotice"], notice);
    let invite = room["invite"].as_str().unwrap();
    assert_eq!(wire::parse_invite(invite).unwrap().2, [local]);
    let guest = Client::new();
    assert!(guest.join(invite, "4.0.0").is_err());
    let joined = guest.join(invite, "4.1.2").unwrap();
    assert_eq!(joined["room"]["gameAddress"], "127.0.0.1:7788");
    assert!(joined["room"]["networkNotice"].is_null());
    guest.act("leave", Value::Null, None).unwrap();
    host.act("leave", Value::Null, None).unwrap();
    args["mapPorts"] = false.into();
    configure_host(&mut args, port, 7788, |_, _| panic!("mapping disabled")).unwrap();
    assert!(host.act("host", args, Some("4.1.2")).unwrap()["room"]["networkNotice"].is_null());
    assert!(host.act("disable", Value::Null, None).unwrap()["room"].is_null());
}

#[test]
fn an_old_heartbeat_cannot_restore_a_replaced_membership() {
    let membership = |ticket: &str| Seat {
        room: "public-room".into(),
        name: "访客".into(),
        version: "1".into(),
        ticket: ticket.repeat(24),
    };
    let first = membership("a");
    let second = membership("b");
    let mut host = Hosted {
        room: Room {
            id: first.room.clone(),
            name: "测试".into(),
            host: "房主".into(),
            capacity: 2,
            public: true,
            members: vec![Member {
                name: "房主".into(),
                is_host: true,
            }],
            version: "1".into(),
            game_ready: false,
            game_port: 7788,
            external_game_port: None,
            advertised: None,
        },
        guests: HashMap::new(),
        retired: VecDeque::new(),
        network_notice: None,
    };
    host.admit("client", &first).unwrap();
    host.admit("client", &second).unwrap();
    assert!(host.admit("client", &first).is_err());
    assert_eq!(host.guests["client"].ticket, second.ticket);
}

#[test]
fn direct_invite_checks_version_capacity_and_member_lifecycle() {
    let host = Client::new();
    let guest = Client::new();
    let third = Client::new();
    let invite = host.host("测试大厅", true);
    let error = guest.join(&invite, "4.0.0").unwrap_err();
    assert!(error.to_string().contains("版本不一致"), "{error}");
    assert_eq!(host.state()["room"]["count"], 1);
    let joined = guest.join(&invite, "4.1.2").unwrap();
    assert_eq!(joined["room"]["count"], 2);
    assert_eq!(joined["room"]["members"][1]["name"], "访客");
    assert_eq!(joined["room"]["gameAddress"], "127.0.0.1:7878");
    assert!(joined["room"]["latencyMs"].is_u64());
    assert!(!joined["room"]["gameReady"].as_bool().unwrap());
    assert!(
        third
            .join(&invite, "4.1.2")
            .unwrap_err()
            .to_string()
            .contains("房间已满")
    );
    assert!(
        host.act("game-state", json!({"roomId":"stale","ready":true}), None)
            .is_err()
    );
    host.act(
        "game-state",
        json!({"roomId":joined["room"]["id"],"ready":true}),
        None,
    )
    .unwrap();
    guest.wait(HEARTBEAT * 3, |s| s["room"]["gameReady"] == true);
    guest.act("leave", json!({}), None).unwrap();
    host.wait(HEARTBEAT * 2, |s| s["room"]["count"] == 1);
    third.join(&invite, "4.1.2").unwrap();
}

#[test]
fn invite_uses_bound_port_when_preferred_port_is_busy() {
    let occupied = UdpSocket::bind(("0.0.0.0", 0)).unwrap();
    let preferred = occupied.local_addr().unwrap().port();
    let directory = tempfile::tempdir().unwrap();
    let lobby = Lobby::default();
    let call =
        |action, args, version| lobby.call(directory.path(), preferred, action, &args, version);
    let opened = call("enable", json!({}), None).unwrap();
    let actual = opened["port"].as_u64().unwrap() as u16;
    assert_ne!(actual, preferred);
    let hosted = call(
        "host",
        json!({"name":"端口重试","nickname":"房主","advertiseAddress":"127.0.0.1"}),
        Some("1"),
    )
    .unwrap();
    let invitation = hosted["room"]["invite"].as_str().unwrap();
    assert!(
        wire::parse_invite(invitation)
            .unwrap()
            .2
            .iter()
            .all(|addr| addr.port() == actual)
    );
    let guest = Client::new();
    let joined = guest.join(invitation, "1").unwrap();
    assert_eq!(joined["room"]["count"], 2);
    call("disable", json!({}), None).unwrap();
    assert!(UdpSocket::bind(("0.0.0.0", actual)).is_ok());
    assert_eq!(call("enable", json!({}), None).unwrap()["port"], actual);
    call("disable", json!({}), None).unwrap();
}

#[test]
fn an_unpinned_lan_beacon_discovers_the_public_room() {
    let host = Client::new();
    let port = host.state()["port"].as_u64().unwrap() as u16;
    host.host("局域网房间", true);
    let browser = Client {
        dir: tempfile::tempdir().unwrap(),
        lobby: Lobby::default(),
    };
    let mut node = Node::new(browser.dir.path().join("peer-lobby"), 0).unwrap();
    assert!(node.known.is_empty());
    node.allow_broadcast = true;
    // Keep the directed broadcast entirely on the test machine's loopback network.
    node.broadcast = vec![SocketAddr::from(([127, 255, 255, 255], port))];
    let (channel, rx) = mpsc::channel();
    let task = thread::spawn(move || node.run(rx));
    *browser.lobby.active.lock().unwrap() = Some(Worker { channel, task });
    let state = browser.wait(HEARTBEAT * 3, |s| {
        s["rooms"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["name"] == "局域网房间")
    });
    assert!(state["rooms"][0]["latencyMs"].is_u64());
}

#[test]
fn private_invitation_can_introduce_public_host_and_restart_reconnects_from_cache() {
    let public = Client::new();
    let mutual = Client::new();
    let newcomer = Client::new();
    let invite = public.host("公开房", true);
    mutual.join(&invite, "4.1.2").unwrap();
    mutual.act("leave", json!({}), None).unwrap();
    let private = mutual.host("私密房", false);
    newcomer.join(&private, "4.1.2").unwrap();
    newcomer.act("leave", json!({}), None).unwrap();
    let offers = newcomer.wait(HEARTBEAT * 4, |s| {
        s["rooms"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["name"] == "公开房")
    });
    assert!(
        offers["rooms"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["name"] != "私密房")
    );
    newcomer.act("disable", json!({}), None).unwrap();
    assert!(newcomer.dir.path().join("peer-lobby/peers.json").is_file());
    newcomer.act("enable", json!({}), None).unwrap();
    let restored = newcomer.wait(HEARTBEAT * 4, |s| {
        s["rooms"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["name"] == "公开房")
    });
    let room_id = restored["rooms"][0]["id"].clone();
    let entered = newcomer
        .act(
            "join",
            json!({"roomId":room_id,"nickname":"访客"}),
            Some("4.1.2"),
        )
        .unwrap();
    assert_eq!(entered["room"]["name"], "公开房");
    public.act("disable", json!({}), None).unwrap();
    newcomer.wait(PEER_TTL + HEARTBEAT * 3, |s| {
        s["room"].is_null() && s["rooms"].as_array().unwrap().is_empty()
    });
}
