use super::*;
use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::TcpListener;
use std::time::Instant;

const SERVICE: &str = "urn:schemas-upnp-org:service:WANIPConnection:2";
const WINDOW: Duration = Duration::from_secs(5);

fn router() -> (TcpListener, Gateway) {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    listener.set_nonblocking(true).unwrap();
    let schema = |names: &[&str]| names.iter().map(|s| (*s).to_string()).collect();
    let gateway = Gateway {
        addr: listener.local_addr().unwrap(),
        control_url: "/control".into(),
        root_url: "/root.xml".into(),
        control_schema_url: "/schema.xml".into(),
        control_schema: [
            (
                "AddAnyPortMapping".into(),
                schema(&[
                    "NewInternalPort",
                    "NewInternalClient",
                    "NewLeaseDuration",
                    "NewProtocol",
                ]),
            ),
            (
                "DeletePortMapping".into(),
                schema(&["NewExternalPort", "NewProtocol"]),
            ),
        ]
        .into(),
        service_type: SERVICE.into(),
    };
    (listener, gateway)
}

// Read the complete SOAP request, including split TCP segments, before replying.
fn respond(router: &TcpListener, action: &str, payload: &str, fault: bool) -> String {
    let until = Instant::now() + WINDOW;
    let (mut stream, peer) = loop {
        match router.accept() {
            Ok(peer) => break peer,
            Err(e) if e.kind() == ErrorKind::WouldBlock && Instant::now() < until => {
                thread::sleep(Duration::from_millis(5))
            }
            Err(e) => panic!("waiting for {action}: {e}"),
        }
    };
    assert!(peer.ip().is_loopback());
    stream.set_nonblocking(false).unwrap();
    stream.set_read_timeout(Some(WINDOW)).unwrap();
    let mut request = BufReader::new(&stream);
    let mut line = String::new();
    request.read_line(&mut line).unwrap();
    assert!(line.starts_with("POST /control "));
    let mut length = None;
    let mut soap_action = String::new();
    loop {
        line.clear();
        assert_ne!(request.read_line(&mut line).unwrap(), 0);
        if line.trim().is_empty() {
            break;
        }
        let (name, value) = line.split_once(':').unwrap();
        if name.eq_ignore_ascii_case("content-length") {
            length = Some(value.trim().parse::<usize>().unwrap());
        } else if name.eq_ignore_ascii_case("soapaction") {
            soap_action = value.trim().trim_matches('"').into();
        }
    }
    assert_eq!(soap_action, format!("{SERVICE}#{action}"));
    let mut body = vec![0; length.unwrap()];
    request.read_exact(&mut body).unwrap();
    let (status, content) = if fault {
        ("500 Internal Server Error", payload.to_string())
    } else {
        (
            "200 OK",
            format!("<u:{action}Response xmlns:u=\"{SERVICE}\">{payload}</u:{action}Response>"),
        )
    };
    let response = format!(
        "<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body>{content}</s:Body></s:Envelope>"
    );
    write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/xml\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}", response.len()).unwrap();
    String::from_utf8(body).unwrap()
}

fn begin(router: &TcpListener, gateway: Gateway) -> thread::JoinHandle<Result<RoomPorts>> {
    let operation = thread::spawn(move || RoomPorts::open_on_gateway(gateway, 27126, 7788));
    respond(
        router,
        "GetExternalIPAddress",
        "<NewExternalIPAddress>8.1.2.3</NewExternalIPAddress>",
        false,
    );
    operation
}

fn grant(router: &TcpListener, local: u16, external: u16) {
    let reply = format!("<NewReservedPort>{external}</NewReservedPort>");
    let request = respond(router, "AddAnyPortMapping", &reply, false);
    assert!(request.contains(&format!("<NewInternalPort>{local}</NewInternalPort>")));
    assert!(request.contains("<NewProtocol>UDP</NewProtocol>"));
    assert!(request.contains("<NewInternalClient>127.0.0.1</NewInternalClient>"));
    assert!(request.contains(&format!(
        "<NewLeaseDuration>{LEASE_SECONDS}</NewLeaseDuration>"
    )));
}

fn deleted_port(router: &TcpListener) -> u16 {
    let request = respond(router, "DeletePortMapping", "", false);
    assert!(request.contains("<NewProtocol>UDP</NewProtocol>"));
    let (_, tail) = request.split_once("<NewExternalPort>").unwrap();
    tail.split_once("</NewExternalPort>")
        .unwrap()
        .0
        .parse()
        .unwrap()
}

#[test]
fn uses_assigned_ports_and_releases_both_when_room_closes() {
    let (router, gateway) = router();
    let opened = begin(&router, gateway);
    grant(&router, 27126, 40510);
    grant(&router, 7788, 45911);
    let room = opened.join().unwrap().unwrap();
    assert_eq!(room.lobby, "8.1.2.3:40510".parse().unwrap());
    assert_eq!(room.game, 45911);
    let mut args = serde_json::json!({"mapPorts":true});
    let leases = configure_host(&mut args, 27126, 7788, |_, _| Ok(room)).unwrap();
    assert_eq!(args["advertiseAddress"], "8.1.2.3:40510");
    assert_eq!(args["externalGamePort"], 45911);
    assert!(args["networkNotice"].is_null());
    drop(leases);
    let mut removed = [deleted_port(&router), deleted_port(&router)];
    removed.sort_unstable();
    assert_eq!(removed, [40510, 45911]);
}

#[test]
fn rolls_back_lobby_mapping_when_game_mapping_is_refused() {
    let (router, gateway) = router();
    let opened = begin(&router, gateway);
    grant(&router, 27126, 40222);
    let fault = "<s:Fault><detail><UPnPError xmlns=\"urn:schemas-upnp-org:control-1-0\"><errorCode>606</errorCode><errorDescription>Action not authorized</errorDescription></UPnPError></detail></s:Fault>";
    let request = respond(&router, "AddAnyPortMapping", fault, true);
    assert!(request.contains("<NewInternalPort>7788</NewInternalPort>"));
    assert_eq!(deleted_port(&router), 40222);
    let err = opened
        .join()
        .unwrap()
        .err()
        .expect("failed game mapping must abort");
    assert!(err.to_string().contains("游戏临时端口"), "{err:#}");
    let mut args = serde_json::json!({"mapPorts":true});
    assert!(configure_host(&mut args, 27126, 7788, |_, _| Err(err)).unwrap().is_none());
    assert!(args["advertiseAddress"].is_null() && args["externalGamePort"].is_null());
    assert!(args["networkNotice"].as_str().unwrap().contains("游戏临时端口"));
}
