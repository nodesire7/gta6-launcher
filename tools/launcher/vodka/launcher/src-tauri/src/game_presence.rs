use std::{fs::File, io::Read, net::SocketAddr, path::Path, time::SystemTime};

// Menyoo writes this file when it advertises a hosted session. A leftover file
// or another process binding the same UDP port must never mark the host ready.
pub fn host_ready(pid: u32, game_port: u16, marker: &Path, since: SystemTime) -> bool {
    if pid == 0 || game_port == 0 {
        return false;
    }
    let Ok(file) = File::open(marker) else {
        return false;
    };
    let Ok(written) = file.metadata().and_then(|info| info.modified()) else {
        return false;
    };
    if written <= since || written > SystemTime::now() {
        return false;
    }
    let mut invite = String::new();
    if file.take(8193).read_to_string(&mut invite).is_err() || invite.len() > 8192 {
        return false;
    }
    valid_invite(&invite, game_port) && owns_live_port(pid, game_port, written)
}

fn valid_invite(invite: &str, game_port: u16) -> bool {
    let mut lines = invite.lines();
    if lines.next() != Some("# Menyoo-DX12 Multiplayer v4 Invite Addresses") {
        return false;
    }
    let mut port = None;
    let mut address = false;
    for line in lines {
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let value = value.split('#').next().unwrap_or("").trim();
        match key {
            "HOST_UDP_PORT" => {
                if port.is_some() || value.parse::<u16>().ok() != Some(game_port) {
                    return false;
                }
                port = Some(game_port);
            }
            "LAN_IPV4" | "ALT_IPV4" | "LAN_IPV6" | "GLOBAL_IPV6" | "ALT_IPV6" => {
                address |= value.parse::<SocketAddr>().is_ok_and(|addr| {
                    addr.port() == game_port
                        && !addr.ip().is_unspecified()
                        && !addr.ip().is_loopback()
                });
            }
            _ => {}
        }
    }
    port.is_some() && address
}

#[cfg(not(windows))]
fn owns_live_port(_: u32, _: u16, _: SystemTime) -> bool {
    false
}

#[cfg(windows)]
fn owns_live_port(pid: u32, port: u16, written: SystemTime) -> bool {
    use std::time::{Duration, UNIX_EPOCH};
    use windows::Win32::{
        Foundation::{CloseHandle, FILETIME},
        Networking::WinSock::{AF_INET, AF_INET6},
        System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    };

    // Hold the process handle while reading the UDP table so a recycled process
    // ID cannot satisfy our original launch. Discard invitations predating it.
    let Ok(handle) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else {
        return false;
    };
    let mut created = FILETIME::default();
    let mut exited = FILETIME::default();
    let mut kernel = FILETIME::default();
    let mut user = FILETIME::default();
    let times =
        unsafe { GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) };
    let ticks = (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime);
    let start = ticks
        .checked_sub(116_444_736_000_000_000)
        .and_then(|unix| unix.checked_mul(100))
        .and_then(|nanos| UNIX_EPOCH.checked_add(Duration::from_nanos(nanos)));
    let ready = times.is_ok()
        && start.is_some_and(|start| written > start)
        && (udp_owner(AF_INET.0.into(), pid, port, false) || udp_owner(AF_INET6.0.into(), pid, port, false));
    let _ = unsafe { CloseHandle(handle) };
    ready
}

#[cfg(windows)]
fn udp_owner(family: u32, pid: u32, port: u16, loopback: bool) -> bool {
    use std::mem::{offset_of, size_of};
    use windows::Win32::{
        Foundation::{ERROR_INSUFFICIENT_BUFFER, NO_ERROR},
        NetworkManagement::IpHelper::{
            GetExtendedUdpTable, MIB_UDP6ROW_OWNER_PID, MIB_UDP6TABLE_OWNER_PID,
            MIB_UDPROW_OWNER_PID, MIB_UDPTABLE_OWNER_PID, UDP_TABLE_OWNER_PID,
        },
        Networking::WinSock::AF_INET,
    };

    let (first, stride, port_offset, pid_offset) = if family == u32::from(AF_INET.0) {
        (
            offset_of!(MIB_UDPTABLE_OWNER_PID, table),
            size_of::<MIB_UDPROW_OWNER_PID>(),
            offset_of!(MIB_UDPROW_OWNER_PID, dwLocalPort),
            offset_of!(MIB_UDPROW_OWNER_PID, dwOwningPid),
        )
    } else {
        (
            offset_of!(MIB_UDP6TABLE_OWNER_PID, table),
            size_of::<MIB_UDP6ROW_OWNER_PID>(),
            offset_of!(MIB_UDP6ROW_OWNER_PID, dwLocalPort),
            offset_of!(MIB_UDP6ROW_OWNER_PID, dwOwningPid),
        )
    };
    // The table and every field accessed below are DWORD-aligned. Keeping the
    // bounds checks in Rust also handles table size changing between queries.
    let mut table = vec![0u32; 256];
    for _ in 0..3 {
        let mut bytes = (table.len() * size_of::<u32>()) as u32;
        let code = unsafe {
            GetExtendedUdpTable(
                Some(table.as_mut_ptr().cast()),
                &mut bytes,
                false,
                family,
                UDP_TABLE_OWNER_PID,
                0,
            )
        };
        if code == ERROR_INSUFFICIENT_BUFFER.0 && bytes <= 16 * 1024 * 1024 {
            table.resize((bytes as usize).div_ceil(size_of::<u32>()), 0);
            continue;
        }
        if code != NO_ERROR.0 {
            return false;
        }
        let Some(rows) = table.get(first / 4..) else {
            return false;
        };
        let count = table[0] as usize;
        return count <= rows.len() / (stride / 4)
            && rows.chunks_exact(stride / 4).take(count).any(|row| {
                if row[pid_offset / 4] != pid || u16::from_be(row[port_offset / 4] as u16) != port {
                    return false;
                }
                if family == u32::from(AF_INET.0) {
                    let addr = std::net::Ipv4Addr::from(row[0].to_ne_bytes());
                    if loopback { addr == std::net::Ipv4Addr::LOCALHOST } else { !addr.is_loopback() }
                } else {
                    let mut address = [0u8; 16];
                    for (bytes, word) in address.chunks_exact_mut(4).zip(row) {
                        bytes.copy_from_slice(&word.to_ne_bytes());
                    }
                    std::net::Ipv6Addr::from(address).is_loopback() == loopback
                }
            });
    }
    false
}

pub fn gbt_host_bound(pid: u32, port: u16) -> bool {
    #[cfg(windows)]
    { udp_owner(windows::Win32::Networking::WinSock::AF_INET.0.into(), pid, port, true) }
    #[cfg(not(windows))]
    { let _ = (pid, port); false }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::{fs, net::UdpSocket, process, time::Duration};

    #[test]
    fn recognizes_only_the_current_gbt_hosts_loopback_socket() {
        for (address, expected) in [("127.0.0.1:0", true), ("0.0.0.0:0", false)] {
            let s = UdpSocket::bind(address).unwrap();
            let p = s.local_addr().unwrap().port();
            assert_eq!(gbt_host_bound(process::id(), p), expected);
            assert!(!gbt_host_bound(u32::MAX, p));
            drop(s);
            assert!(!gbt_host_bound(process::id(), p));
        }
    }

    #[test]
    fn checks_fresh_host_invite_and_live_owner_for_both_address_families() {
        let folder = tempfile::tempdir().unwrap();
        let marker = folder.path().join("coop_invite.txt");
        for (address, reachable) in [
            ("0.0.0.0:0", true),
            ("[::]:0", true),
            ("127.0.0.1:0", false),
            ("[::1]:0", false),
        ] {
            let socket = UdpSocket::bind(address).unwrap();
            let port = socket.local_addr().unwrap().port();
            let since = SystemTime::now() - Duration::from_secs(2);
            fs::write(&marker, format!(
                "# Menyoo-DX12 Multiplayer v4 Invite Addresses\r\nHOST_UDP_PORT={port}\r\nLAN_IPV4=192.0.2.10:{port}\r\n"
            )).unwrap();
            let pid = process::id();
            assert_eq!(
                host_ready(pid, port, &marker, since),
                reachable,
                "{address}"
            );
            assert!(!host_ready(pid, port, &marker, SystemTime::now()));
            assert!(!host_ready(u32::MAX, port, &marker, since));
            drop(socket);
            assert!(!host_ready(pid, port, &marker, since));
        }
    }

    #[test]
    fn rejects_mismatched_or_partial_game_invites() {
        let header = "# Menyoo-DX12 Multiplayer v4 Invite Addresses\n";
        assert!(!valid_invite(
            &format!("{header}HOST_UDP_PORT=7788\n"),
            7788
        ));
        assert!(!valid_invite(
            &format!("{header}HOST_UDP_PORT=7788\nLAN_IPV4=192.0.2.1:1234\n"),
            7788
        ));
        assert!(!valid_invite(
            &format!("{header}HOST_UDP_PORT=7788\nLAN_IPV4=192.0.2.1:7788\nHOST_UDP_PORT=1234"),
            7788
        ));
    }
}
