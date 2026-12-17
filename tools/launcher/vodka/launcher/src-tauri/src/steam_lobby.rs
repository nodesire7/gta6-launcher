use std::{
    fs,
    net::{Ipv4Addr, UdpSocket},
    io::{BufRead, BufReader, Write},
    process::{Child, ChildStdin, Stdio},
    sync::mpsc::{self, Receiver},
    thread,
    time::{Duration, Instant},
};

use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use tempfile::TempDir;

const HELPER: &[u8] = include_bytes!("../../../../obj/steam/Directory.exe");
const STEAM_API: &[u8] = include_bytes!("../../../../obj/steam/steam_api64.dll");

struct Client {
    child: Child,
    input: Option<ChildStdin>,
    responses: Receiver<Value>,
    _dir: TempDir,
}

impl Client {
    fn spawn() -> Result<Self> {
        let dir = tempfile::Builder::new().prefix("gbt-steam-").tempdir()?;
        let exe = dir.path().join("Directory.exe");
        fs::write(&exe, HELPER)?;
        fs::write(dir.path().join("steam_api64.dll"), STEAM_API)?;
        fs::write(dir.path().join("steam_appid.txt"), b"480")?;
        let mut child = crate::process::command(&exe)
            .current_dir(dir.path())
            .env("SteamAppId", "480").env("SteamGameId", "480")
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
            .spawn().context("无法启动 Steam 大厅组件")?;
        let input = child.stdin.take().context("Steam 大厅输入通道不可用")?;
        let output = child.stdout.take().context("Steam 大厅输出通道不可用")?;
        let (send, responses) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(output).split(b'\n').map_while(Result::ok) {
                let line = line.strip_prefix(b"GBT ").unwrap_or(&line);
                if let Ok(value) = serde_json::from_slice::<Value>(line)
                    && value["ok"].is_boolean()
                    && send.send(value).is_err() { break; }
            }
        });
        Ok(Self { child, input: Some(input), responses, _dir: dir })
    }

    fn request(&mut self, request: &Value) -> Result<Value> {
        let input = self.input.as_mut().context("Steam 大厅组件已停止")?;
        serde_json::to_writer(&mut *input, request)?;
        input.write_all(b"\n")?;
        input.flush()?;
        self.responses.recv_timeout(Duration::from_secs(32))
            .context("Steam 大厅组件未响应，请确认 Steam 已登录后重试")
    }
}

impl Drop for Client {
    fn drop(&mut self) {
        drop(self.input.take()); // EOF lets the helper leave the Steam lobby and shut down.
        let until = Instant::now() + Duration::from_millis(650);
        while Instant::now() < until {
            if matches!(self.child.try_wait(), Ok(Some(_))) { return; }
            thread::sleep(Duration::from_millis(15));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
pub struct Directory {
    client: Option<Client>,
    room_id: Option<String>,
    host_port: Option<UdpSocket>,
}

impl Directory {
    pub fn close(&mut self) {
        self.client.take();
        self.room_id.take();
        self.host_port.take();
    }

    pub fn joined(&self) -> bool { self.room_id.is_some() }

    pub fn room_id(&self) -> Option<&str> { self.room_id.as_deref() }

    pub fn host(&mut self, name: &Value, public: &Value, capacity: u64) -> Result<Value> {
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = socket.local_addr()?.port();
        let state = self.call(json!({"action":"host", "name":name, "public":public,
            "capacity":capacity, "version":crate::gbt_coop::PROTOCOL, "gamePort":port}))?;
        ensure!(self.joined(), "Steam 建房后未返回房间");
        self.host_port = Some(socket);
        Ok(state)
    }

    pub fn release_host_port(&mut self, id: &str, port: u16) -> Result<()> {
        ensure!(self.room_id() == Some(id), "准备启动期间 Steam 房间已变更");
        if let Some(reservation) = self.host_port.take() {
            ensure!(reservation.local_addr()?.port() == port, "房间端口已变更");
        } else {
            UdpSocket::bind((Ipv4Addr::LOCALHOST, port)).context("房间本机端口已被占用，请重新建房")?;
        }
        Ok(())
    }

    pub fn call(&mut self, request: Value) -> Result<Value> {
        if self.client.is_none() {
            self.client = Some(Client::spawn()?);
        }
        let response = match self.client.as_mut().unwrap().request(&request) {
            Ok(response) => response,
            Err(error) => {
                self.close();
                return Err(error);
            }
        };
        if response["ok"] != true {
            bail!("{}", response["error"].as_str().unwrap_or("Steam 大厅操作失败"));
        }
        let state = response.get("state").context("Steam 大厅缺少状态")?.clone();
        ensure!(state.is_object(), "Steam 大厅返回的状态无效");
        let id = state["room"]["id"].as_str().map(str::to_owned);
        if id != self.room_id { self.host_port.take(); }
        self.room_id = id;
        Ok(state)
    }

    pub fn selected_room(&mut self) -> Result<Option<Value>> {
        let Some(expected) = self.room_id.clone() else { return Ok(None); };
        let state = self.call(json!({"action":"session"}))?;
        ensure!(state["room"]["id"].as_str() == Some(&expected), "已离开 Steam 房间，请重新加入");
        Ok(Some(state["room"].clone()))
    }
}
