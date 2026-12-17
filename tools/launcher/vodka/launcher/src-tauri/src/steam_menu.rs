use anyhow::{Context, Result, bail, ensure};
use std::{
    fs, io::{BufRead, BufReader, Write}, net::{Ipv4Addr, SocketAddr, UdpSocket}, path::Path,
    process::{Child, ChildStdin, Command, Stdio}, sync::mpsc::{self, Receiver}, thread,
    time::{Duration, Instant},
};
use tempfile::{NamedTempFile, TempDir};

const HELPER: &[u8] = include_bytes!("../../../../obj/steam/GbtSession.exe");
const PLUGIN: &[u8] = include_bytes!("../../../../obj/steam/GBTSessionPresence-v1.dll");
pub const ENV: &str = "GBT_MENU_SESSION";

// The v1 name identifies the wire protocol. Equivalent release builds can have
// different PE timestamps. Reuse an intact v1 copy previously installed here.
fn install_presence(plugins: &Path) -> Result<()> {
    fs::create_dir_all(plugins)?;
    let target = plugins.join("GBTSessionPresence-v1.dll");
    let receipt = plugins.join("GBTSessionPresence-v1.sha256");
    if !target.exists() {
        let mut staged = NamedTempFile::new_in(plugins)?;
        staged.write_all(PLUGIN)?;
        if let Err(err) = staged.persist_noclobber(&target) && !target.exists() { return Err(err.into()); }
    }
    let installed = fs::read(target)?;
    let hash = ring::digest::digest(&ring::digest::SHA256, &installed);
    let digest: String = hash.as_ref().iter().map(|b| format!("{b:02x}")).collect();
    if fs::read_to_string(&receipt).ok().as_deref() == Some(&digest) { return Ok(()); }
    ensure!(installed == PLUGIN, "玩家就绪插件与本启动器不匹配，请手动进入联机菜单");
    let mut staged = NamedTempFile::new_in(plugins)?;
    staged.write_all(digest.as_bytes())?;
    staged.persist(receipt)?;
    Ok(())
}

fn open_key(settings: &str) -> Result<u8> {
    let mut section = "";
    for line in settings.lines() {
        let line = line.trim_start_matches('\u{feff}').split([';', '#']).next().unwrap_or("").trim();
        if let Some(name) = line.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
            section = name.trim();
        } else if section.eq_ignore_ascii_case("settings")
            && let Some((key, value)) = line.split_once('=')
            && key.trim().eq_ignore_ascii_case("open_key")
        {
            let value = value.trim().to_ascii_uppercase();
            let vk = if let Some(num) = value.strip_prefix('F').and_then(|s| s.parse::<u8>().ok()).filter(|n| (1..=24).contains(n)) {
                Some(0x70 + num - 1)
            } else if let Some(hex) = value.strip_prefix("VK_0X").or_else(|| value.strip_prefix("0X")) {
                u8::from_str_radix(hex, 16).ok()
            } else if value.len() == 1 && value.as_bytes()[0].is_ascii_uppercase() {
                Some(value.as_bytes()[0])
            } else {
                match value.as_str() {
                    "INSERT" | "INS" => Some(0x2D), "HOME" => Some(0x24), "END" => Some(0x23),
                    "DELETE" | "DEL" => Some(0x2E), _ => value.parse().ok(),
                }
            };
            return vk.filter(|k| matches!(k, 0x23 | 0x24 | 0x2d | 0x2e | 0x30..=0x39 | 0x41..=0x5a | 0x60..=0x87))
                .context("无法识别 Menyoo 菜单按键，请手动进入联机菜单");
        }
    }
    Ok(0x76)
}

pub struct Presence {
    udp: UdpSocket,
    token: String,
    pub key: u8,
    last: Option<Instant>,
}
impl Presence {
    pub fn install(data_dir: &Path) -> Result<Self> {
        let settings = match fs::read_to_string(data_dir.join("menyooConfig.ini")) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(e.into()),
        };
        let key = open_key(&settings)?;
        let udp = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))?;
        udp.set_nonblocking(true)?;
        let mut nonce = [0u8; 16];
        ring::rand::SecureRandom::fill(&ring::rand::SystemRandom::new(), &mut nonce)
            .map_err(|_| anyhow::anyhow!("无法创建本次启动标识"))?;
        install_presence(&data_dir.join("plugins"))?;
        Ok(Self { udp, token: nonce.iter().map(|b| format!("{b:02x}")).collect(), key, last: None })
    }

    pub fn attach(&self, cmd: &mut Command) -> Result<()> {
        cmd.env(ENV, format!("{}:{}", self.udp.local_addr()?.port(), self.token));
        Ok(())
    }

    pub fn player_ready(&mut self, pid: u32) -> bool {
        let mut bytes = [0u8; 96];
        let prefix = format!("{}:{pid}:", self.token);
        for _ in 0..128 {
            let Ok((n, from)) = self.udp.recv_from(&mut bytes) else { break; };
            if !from.ip().is_loopback() { continue; }
            match bytes[..n].strip_prefix(prefix.as_bytes()) {
                Some(b"1") => self.last = Some(Instant::now()),
                Some(b"0") => self.last = None,
                _ => {}
            }
        }
        self.last.is_some_and(|last| last.elapsed() < Duration::from_secs(3))
    }
}

pub struct Assistant {
    child: Child,
    input: Option<ChildStdin>,
    messages: Receiver<String>,
    pub endpoint: Option<SocketAddr>,
    _dir: TempDir,
}

impl Assistant {
    pub fn spawn(pid: u32, key: u8, endpoint: Option<SocketAddr>) -> Result<Self> {
        let dir = tempfile::Builder::new().prefix("gbt-menu-").tempdir()?;
        let exe = dir.path().join("GbtSession.exe");
        fs::write(&exe, HELPER)?;
        let mut cmd = crate::process::command(&exe);
        let role = if endpoint.is_some() { "guest" } else { "host" };
        cmd.arg(pid.to_string()).arg(role).arg(key.to_string());
        if let Some(addr) = endpoint {
            ensure!(addr.ip() == Ipv4Addr::LOCALHOST && addr.port() != 0, "无效的本机 Steam 桥地址");
            cmd.arg(addr.to_string());
        }
        let mut child = cmd.current_dir(dir.path()).stdin(Stdio::piped()).stdout(Stdio::piped())
            .stderr(Stdio::null()).spawn().context("启动菜单助手失败")?;
        let input = child.stdin.take().context("无法连接菜单助手")?;
        let output = child.stdout.take().context("无法读取菜单助手状态")?;
        let (send, messages) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if let Some(text) = line.strip_prefix("GBT ") && send.send(text.to_owned()).is_err() { break; }
            }
        });
        Ok(Self { child, input: Some(input), messages, endpoint, _dir: dir })
    }

    pub fn message(&self) -> Option<String> { self.messages.try_iter().last() }
    pub fn finished(&mut self) -> bool { !matches!(self.child.try_wait(), Ok(None)) }

    pub fn update(&mut self, player: bool, host: bool, connected: bool) -> Result<()> {
        let Some(input) = self.input.as_mut() else { bail!("菜单助手已关闭"); };
        writeln!(input, "PLAYER_READY {player}\nGAME_CONNECTED {connected}\nHOST_READY {host}")?;
        input.flush()?;
        Ok(())
    }
}
impl Drop for Assistant {
    fn drop(&mut self) {
        if let Some(mut input) = self.input.take() { let _ = writeln!(input, "STOP"); }
        let until = Instant::now() + Duration::from_secs(2);
        while Instant::now() < until {
            if self.finished() { return; }
            thread::sleep(Duration::from_millis(25));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn presence_reuses_v1_and_detects_changed_files() {
        let dir = tempfile::tempdir().unwrap();
        install_presence(dir.path()).unwrap();
        install_presence(dir.path()).unwrap();
        let target = dir.path().join("GBTSessionPresence-v1.dll");
        fs::write(&target, b"changed file").unwrap();
        assert!(install_presence(dir.path()).is_err());
        assert_eq!(fs::read(target).unwrap(), b"changed file");
    }
    #[test]
    fn open_key_reads_only_the_settings_section_and_rejects_unknown() {
        assert_eq!(open_key("[general]\nopen_key=65").unwrap(), 118);
        assert_eq!(open_key("[Settings]\nOPEN_KEY = F10 ; bound").unwrap(), 121);
        assert_eq!(open_key("[settings]\nopen_key=0x2d").unwrap(), 45);
        assert_eq!(open_key("[settings]\nopen_key=VK_0x4B").unwrap(), 75);
        assert_eq!(open_key("[settings]\nopen_key=k").unwrap(), 75);
        assert!(open_key("[settings]\nopen_key=18").is_err());
        assert!(open_key("[settings]\nopen_key=not-a-key").is_err());
    }
    #[test]
    fn presence_accepts_only_this_launch_and_game_pid() {
        let dir = tempfile::tempdir().unwrap();
        let mut p = Presence::install(dir.path()).unwrap();
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let to = p.udp.local_addr().unwrap();
        socket.send_to(format!("{}:12:1",p.token).as_bytes(),to).unwrap();
        socket.send_to(b"other:11:1",to).unwrap();
        assert!(!p.player_ready(11));
        socket.send_to(format!("{}:11:1",p.token).as_bytes(),to).unwrap();
        assert!(p.player_ready(11));
        socket.send_to(format!("{}:11:0",p.token).as_bytes(),to).unwrap();
        assert!(!p.player_ready(11));
    }
}
