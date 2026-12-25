#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod benchmark;
mod bindings;
mod save_import;
mod config;
mod cpu;
mod hardware;
mod gbt;
mod game_presence;
mod lobby;
mod steam_lobby;
mod gbt_coop;
mod room_ports;
mod pcsetup;
mod process;
mod profiles;
mod mods;
mod runtimes;
mod settings;
#[cfg(windows)]
mod platform;
#[cfg(test)]
mod updater;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
};

use anyhow::{Context, Result, ensure};
use config::{Config, LaunchOptions, validate_path};
use serde::Serialize;
use settings::Values;
use tauri::{AppHandle, Manager, State, WindowEvent, async_runtime};

#[derive(Clone)]
struct Launcher {
    base: PathBuf,
    install: PathBuf,
    operations: Arc<Mutex<()>>,
    settings_io: Arc<Mutex<()>>,
    runner: process::Runner,
    benchmark: Arc<benchmark::Control>,
    lobby: Arc<lobby::Lobby>,
    online_enabled: Arc<AtomicBool>,
    steam: Arc<Mutex<steam_lobby::Directory>>,
    room_ports: Arc<Mutex<Option<(String, room_ports::RoomPorts)>>>,
}

type Reply<T> = std::result::Result<T, String>;

impl Launcher {
    fn online_snapshot(&self, mut lan: serde_json::Value) -> serde_json::Value {
        lan["lanListening"] = lan["enabled"].clone();
        lan["enabled"] = self.online_enabled.load(Ordering::Acquire).into();
        lan
    }

    fn close_lobby(&self) {
        self.online_enabled.store(false, Ordering::Release);
        self.steam.lock().unwrap().close();
        let mut ports = self.room_ports.lock().unwrap();
        let _ = self.lobby.command(&self.base, "disable", &serde_json::Value::Null, None);
        ports.take();
    }
}

fn reply<T>(result: Result<T>) -> Reply<T> {
    result.map_err(|error| format!("{error:#}"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    app_version: String,
    just_updated: bool,
    quick_play: bool,
    config: Config,
    config_path: PathBuf,
    first_run: bool,
    default_launch: LaunchOptions,
    single_key_actions: &'static [&'static str],
    definitions: Vec<settings::Definition>,
    notice: Option<String>,
}

#[tauri::command]
fn bootstrap(state: State<'_, Launcher>) -> Bootstrap {
    let profile = Config::profile(&state.base, &state.install);
    let (config, notice) = match Config::for_install(&state.base, &state.install) {
        Ok(config) => (config, None),
        Err(error) => (Config::initial(&profile), Some(format!("{error:#}"))),
    };
    Bootstrap {
        app_version: env!("CARGO_PKG_VERSION").to_owned(),
        just_updated: std::env::args().nth(1).as_deref() == Some("--updated"),
        quick_play: std::env::args().any(|arg| arg == "--quick-play"),
        config,
        first_run: !profile.join("launcher-config.json").is_file(),
        config_path: profile.join("launcher-config.json"),
        default_launch: LaunchOptions::default(),
        single_key_actions: bindings::SINGLE_KEY_ACTIONS,
        definitions: settings::definitions(),
        notice,
    }
}

#[tauri::command]
fn hardware_info() -> hardware::Hardware {
    hardware::detect()
}

#[tauri::command]
fn check_path(key: String, path: PathBuf) -> Reply<()> {
    reply(validate_path(&key, &path))
}

#[tauri::command]
fn save_config(state: State<'_, Launcher>, config: Config) -> Reply<()> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config.save(&Config::profile(&state.base, &state.install)))
}

fn check_profile_track(config: &Config) -> Result<()> {
    let selected = gbt::call("state", "", Path::new(""), "")?;
    ensure!(selected["track"] == "vodka" && config.selected_launch_track == "vodka", "profile-busy");
    if !config.paths.data_dir.as_os_str().is_empty() {
        let folder = selected["save"].as_str().context("profile-data")?;
        ensure!(config.paths.data_dir == Path::new(folder), "profile-data");
    }
    Ok(())
}

#[tauri::command]
fn edit_profile(state: State<'_, Launcher>, config: Config, action: profiles::Action) -> Reply<(Config, Values)> {
    let _operation = state.operations.try_lock().map_err(|_| "profile-busy")?;
    let _settings = state.settings_io.lock().unwrap();
    if state.runner.busy() { return Err("profile-busy".into()); }
    reply(check_profile_track(&config))?;
    let install = Config::profile(&state.base, &state.install);
    profiles::edit(&install, &state.base, config, action).map_err(|error| error.to_string())
}

#[tauri::command]
fn export_profile(state: State<'_, Launcher>, config: Config, path: PathBuf) -> Reply<()> {
    let _operation = state.operations.try_lock().map_err(|_| "profile-busy")?;
    let _settings = state.settings_io.lock().unwrap();
    reply(check_profile_track(&config))?;
    reply(profiles::export(&state.base, config, &path))
}

#[tauri::command]
fn load_settings(state: State<'_, Launcher>, data_dir: PathBuf, track: String) -> Reply<Values> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::load_tracked(&state.base, &dir, &track)))
}

#[tauri::command]
fn save_settings(state: State<'_, Launcher>, data_dir: PathBuf, track: String, changes: Values) -> Reply<Values> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::save_tracked(&state.base, &dir, &track, &changes)))
}

#[tauri::command]
fn settings_definitions(track: String) -> Vec<settings::Definition> {
    settings::definitions_for(&track)
}

#[tauri::command]
fn capture_track_settings(state: State<'_, Launcher>, data_dir: PathBuf, track: String) -> Reply<()> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::capture(&state.base, &dir, &track)))
}

#[tauri::command]
fn activate_track_settings(state: State<'_, Launcher>, data_dir: PathBuf, track: String) -> Reply<()> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::activate(&state.base, &dir, &track)))
}

#[tauri::command]
fn reconcile_track_settings(state: State<'_, Launcher>, data_dir: PathBuf, track: String) -> Reply<()> {
    let _lock = state.settings_io.lock().unwrap();
    reply(config::data_dir(&data_dir).and_then(|dir| settings::reconcile(&state.base, &dir, &track)))
}

#[tauri::command]
fn load_bindings(
    state: State<'_, Launcher>,
    bindings_path: PathBuf,
    game_dir: PathBuf,
) -> Reply<bindings::BindingsPayload> {
    let _lock = state.settings_io.lock().unwrap();
    let target = bindings::resolve_path(&bindings_path, &game_dir, &state.base);
    reply(bindings::load(&target))
}

#[tauri::command]
fn save_bindings(
    state: State<'_, Launcher>,
    bindings_path: PathBuf,
    game_dir: PathBuf,
    bindings: bindings::Bindings,
) -> Reply<bindings::BindingsPayload> {
    let _lock = state.settings_io.lock().unwrap();
    let target = bindings::resolve_path(&bindings_path, &game_dir, &state.base);
    reply(bindings::save(&target, bindings))
}

#[tauri::command]
fn reset_bindings(
    state: State<'_, Launcher>,
    bindings_path: PathBuf,
    game_dir: PathBuf,
) -> Reply<bindings::BindingsPayload> {
    let _lock = state.settings_io.lock().unwrap();
    let target = bindings::resolve_path(&bindings_path, &game_dir, &state.base);
    reply(bindings::reset(&target))
}

// Read-only inspection of unified input status. It deliberately bypasses the
// exclusive "operations" lock used by gbt_action: opening Settings -> Keybinds must
// never block a track switch or install, and the helper's inspect op writes no native
// config. Save/reset/toggle still go through gbt_action and its lock.
#[tauri::command]
async fn unified_input_status(arg: String, game: PathBuf) -> Reply<serde_json::Value> {
    async_runtime::spawn_blocking(move || reply(gbt::call("workspace", &arg, &game, "")))
        .await.map_err(|err| err.to_string())?
}

#[tauri::command]
async fn gbt_action(app: AppHandle, state: State<'_, Launcher>, action: String, arg: String, game: PathBuf) -> Reply<serde_json::Value> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || reply((|| {
    if matches!(action.as_str(), "trainer-status" | "vodka-zh-status" | "vodka-continued-zh-status") {
            return gbt::call(&action, &arg, &game, "");
        }
        if action == "vodka-latest" {
            return gbt::call("vodka-latest", "", Path::new(""), "");
        }
        ensure!(matches!(action.as_str(), "state" | "select" | "install" | "sources" | "check-save" | "set-save" | "set-game" | "set-core" | "workspace"), "未知操作");
        // The background runtime detector polls "state" (read-only) while the
        // user may be installing or switching a track; never let that read
        // block the mutation. Mutating actions still take the exclusive lock.
        let _lock = if action == "state" { None } else {
            Some(state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?)
        };
        ensure!(!state.runner.busy() || action == "state", "请先关闭游戏");
        gbt::call_ui(&app, &action, &arg, &game)
    })())).await.map_err(|err| err.to_string())?
}

#[tauri::command]
async fn lobby_action(state: State<'_, Launcher>, action: String, mut args: serde_json::Value,
                      track: String, game: PathBuf) -> Reply<serde_json::Value> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || reply((|| {
        if action == "inspect-invite" {
            let invitation = args["invite"].as_str().context("请粘贴好友的完整邀请")?;
            return lobby::inspect_invite(invitation);
        }
        if action == "status" {
            let mut snapshot = state.lobby.command(&state.base, "status", &serde_json::Value::Null, None)?;
            if let Some((room_id, ports)) = state.room_ports.lock().unwrap().as_ref()
                && snapshot["room"]["id"].as_str() == Some(room_id.as_str())
                && let Some(message) = ports.notice.lock().unwrap().as_ref() {
                snapshot["room"]["networkNotice"] = message.as_str().into();
            }
            return Ok(state.online_snapshot(snapshot));
        }
        if let Some(method) = action.strip_prefix("steam-") {
            ensure!(matches!(method, "state" | "refresh" | "host" | "join" | "leave"), "未知 Steam 大厅操作");
            let mutating = matches!(method, "host" | "join" | "leave");
            let _operation = if mutating {
                Some(state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?)
            } else { None };
            let mut steam = state.steam.lock().unwrap();
            let lan = state.lobby.command(&state.base, "status", &serde_json::Value::Null, None)?;
            ensure!(state.online_enabled.load(Ordering::Acquire), "请先开启联机模式");
            let mut request = serde_json::json!({"action":method});
            if mutating {
                ensure!(!state.runner.busy(), "请先结束游戏或任务，再更改 Steam 房间");
            }
            if matches!(method, "host" | "join") {
                ensure!(lan["room"].is_null() && !steam.joined(), "请先离开当前房间");
                ensure!(gbt_track(&track), "请选择有效的游戏线路");
                if method == "host" {
                    let capacity = args["capacity"].as_u64().filter(|value| (2..=16).contains(value))
                        .context("房间人数上限须为 2 至 16 人（含房主）")?;
                    return steam.host(&args["name"], &args["public"], capacity);
                }
                request["id"] = args["id"].clone();
                request["version"] = gbt_coop::PROTOCOL.into();
            }
            return steam.call(request);
        }
        ensure!(matches!(action.as_str(), "enable" | "disable" | "lan-open" | "host" | "join" | "leave"), "未知联机操作");
        let _operation = state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?;
        if action == "lan-open" {
            ensure!(state.online_enabled.load(Ordering::Acquire), "请先开启联机模式");
            return Ok(state.online_snapshot(state.lobby.command(&state.base, "enable", &args, None)?));
        }
        ensure!(!state.runner.busy(), "请先结束正在运行的游戏或任务，再更改联机房间");
        if action == "enable" {
            let cmd = if args["directory"] == "steam" { "status" } else { "enable" };
            let lan = state.lobby.command(&state.base, cmd, &args, None)?;
            state.online_enabled.store(true, Ordering::Release);
            return Ok(state.online_snapshot(lan));
        }
        let mut mappings = None;
        let mut verified_version = None;
        if action == "host" || action == "join" {
            ensure!(!state.steam.lock().unwrap().joined(), "请先离开当前 Steam 房间");
            let before = state.lobby.command(&state.base, "status", &serde_json::Value::Null, None)?;
            ensure!(before["enabled"] == true, "请先开启联机模式");
            ensure!(before["room"].is_null(), "请先离开当前房间");
            let component = verify_online_component(&track, &game)?;
            if action == "host" {
                let lobby_port = before["port"].as_u64().and_then(|p| u16::try_from(p).ok())
                    .filter(|p| *p != 0).context("无法读取正在监听的大厅端口，请重新打开联机模式")?;
                mappings = room_ports::configure_host(&mut args, lobby_port, component.game_port, room_ports::RoomPorts::open)?;
            }
            verified_version = Some(component.version);
        }
        let room_ports = matches!(action.as_str(), "host" | "disable" | "leave")
            .then(|| state.room_ports.lock().unwrap());
        let snapshot = state.lobby.command(&state.base, &action, &args, verified_version.as_deref())?;
        if action == "disable" {
            state.online_enabled.store(false, Ordering::Release);
            state.steam.lock().unwrap().close();
        }
        if let Some(mut room_ports) = room_ports {
            *room_ports = match mappings {
                Some(ports) => Some((snapshot["room"]["id"].as_str().context("房间编号缺失")?.to_owned(), ports)),
                None => None,
            };
        }
        Ok(state.online_snapshot(snapshot))
    })())).await.map_err(|err| err.to_string())?
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct OnlineComponent { version: String, game_port: u16, invite_file: PathBuf }

#[derive(Clone)]
enum RoomSource {
    Lan(Arc<lobby::Lobby>, PathBuf),
    Steam(Arc<Mutex<steam_lobby::Directory>>),
}

impl RoomSource {
    fn room(&self) -> Result<serde_json::Value> {
        match self {
            Self::Lan(lobby, base) => Ok(lobby.command(base, "status", &serde_json::Value::Null, None)?["room"].clone()),
            Self::Steam(steam) => Ok(steam.lock().unwrap().selected_room()?.unwrap_or_default()),
        }
    }

    fn set_ready(&self, id: &str, ready: bool) -> Result<()> {
        match self {
            Self::Lan(lobby, base) => {
                lobby.command(base, "game-state", &serde_json::json!({"roomId": id, "ready": ready}), None)?;
            }
            Self::Steam(steam) => {
                let mut steam = steam.lock().unwrap();
                ensure!(steam.room_id() == Some(id), "Steam 房间已变更");
                steam.call(serde_json::json!({"action": "ready", "id": id, "ready": ready}))?;
            }
        }
        Ok(())
    }
}

enum SessionMode {
    LanHost { marker: PathBuf, port: u16 },
    Gbt { role: gbt_coop::Role, track: String },
}

struct GameSession {
    source: RoomSource,
    id: String,
    mode: SessionMode,
}

impl GameSession {
    fn attach(&self, cmd: &mut std::process::Command) -> Result<Option<gbt_coop::Mods>> {
        let SessionMode::Gbt { role, track } = &self.mode else { return Ok(None); };
        let mods = gbt_coop::Mods::attach(cmd, *role, track)?;
        if let (gbt_coop::Role::Host(port), RoomSource::Steam(steam)) = (*role, &self.source) {
            steam.lock().unwrap().release_host_port(&self.id, port)?;
        }
        Ok(Some(mods))
    }

    fn observe(self, pid: u32, since: std::time::SystemTime) -> Option<std::sync::mpsc::Sender<()>> {
        use std::{sync::mpsc, thread, time::Duration};
        if matches!(self.mode, SessionMode::Gbt { role: gbt_coop::Role::Guest(_), .. }) { return None; }
        let (stop, receive) = mpsc::channel();
        thread::Builder::new().name("room-game-status".into()).spawn(move || {
            let mut announced = false;
            let mut session_start = since;
            while let Err(mpsc::RecvTimeoutError::Timeout) = receive.recv_timeout(Duration::from_millis(500)) {
                let ready = match &self.mode {
                    SessionMode::LanHost { marker, port } => game_presence::host_ready(pid, *port, marker, session_start),
                    SessionMode::Gbt { role: gbt_coop::Role::Host(port), .. } => game_presence::gbt_host_bound(pid, *port),
                    SessionMode::Gbt { role: gbt_coop::Role::Guest(_), .. } => unreachable!(),
                };
                if ready != announced {
                    if self.source.set_ready(&self.id, ready).is_err() { break; }
                    if !ready { session_start = std::time::SystemTime::now(); }
                    announced = ready;
                }
            }
            if announced { let _ = self.source.set_ready(&self.id, false); }
        }).ok()?;
        Some(stop)
    }
}

fn gbt_track(track: &str) -> bool { matches!(track, "vodka" | "vodka-rdna" | "vodka-continued" | "nvidia" | "amd" | "lowvram" | "morebetter" | "victory") }

fn verify_online_component(track: &str, game: &Path) -> Result<OnlineComponent> {
    ensure!(gbt_track(track), "请选择有效的运行线路");
    let installed: OnlineComponent = serde_json::from_value(gbt::call("coop-require", track, game, "")?)?;
    ensure!(!installed.version.is_empty() && installed.game_port != 0, "联机组件版本或端口无效");
    Ok(installed)
}

#[tauri::command]
async fn start_process(app: AppHandle, state: State<'_, Launcher>, config: Config, kind: process::Kind,
                       changes: Values, track: String) -> Reply<()> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || reply((|| {
        let _operation = state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?;
        ensure!(!state.runner.busy(), "已有游戏或任务在运行");
        let mut game_session = None;
        let mut selected_room = None;
        if kind == process::Kind::Play {
            let source = if state.steam.lock().unwrap().joined() {
                RoomSource::Steam(state.steam.clone())
            } else {
                RoomSource::Lan(state.lobby.clone(), state.base.clone())
            };
            let room = source.room()?;
            if let Some(version) = room["version"].as_str() {
                let id = room["id"].as_str().context("房间编号缺失")?.to_owned();
                selected_room = Some((source.clone(), id.clone()));
                match &source {
                    RoomSource::Steam(_) => {
                        ensure!(gbt_track(&track), "请选择有效的游戏线路");
                        ensure!(version == gbt_coop::PROTOCOL, "双方 GBT 联机协议不一致，请使用兼容版本的启动器");
                        let role = gbt_coop::Role::from_room(&room)?;
                        game_session = Some(GameSession { source, id, mode: SessionMode::Gbt { role, track: track.clone() } });
                    }
                    RoomSource::Lan(_, _) => {
                        let installed = verify_online_component(&track, &config.paths.game_dir)?;
                        ensure!(installed.version == version, "房间使用的 Menyoo 版本已过期，请更新后重新建房或入房");
                        if room["isHost"] == true {
                            ensure!(room["gamePort"].as_u64() == Some(installed.game_port.into()), "游戏端口已变更，请重新创建房间以更新邀请");
                            game_session = Some(GameSession { source, id, mode: SessionMode::LanHost {
                                marker: installed.invite_file, port: installed.game_port
                            } });
                        }
                    }
                }
            }
        }
        let prepared = if kind == process::Kind::Profile { None } else { Some(gbt::prepare(&track, &config, kind)?) };
        if game_session.as_ref().is_some_and(|s| matches!(s.mode, SessionMode::Gbt { .. })) {
            gbt_coop::check_game(&prepared.as_ref().context("缺少 GBT 游戏启动计划")?.game)?;
        }
        if let Some((source, id)) = selected_room {
            ensure!(source.room()?["id"].as_str() == Some(id.as_str()), "准备启动期间与房主的连接已中断，请重新加入房间");
        }
        let game = config.paths.game_dir.clone();
        state.runner.start(app, &state.base, config, kind, changes, prepared, track == "vodka" || track == "vodka-continued", game_session, &track)?;
        if kind == process::Kind::Play && track != "vodka" && track != "vodka-rdna" && track != "vodka-continued" && track != "victory" {
            std::thread::spawn(move || { let _ = gbt::call("sync-components", &track, &game, ""); });
        }
        Ok(())
    })())).await.map_err(|err| err.to_string())?
}

#[tauri::command]
fn stop_process(state: State<'_, Launcher>) -> Reply<()> {
    reply(state.runner.stop())
}

const VICTORY_HOTKEY_KEYS: [&str; 12] = [
    "menu_key", "clean_key", "ghost_key", "noclip_key", "first_person_key", "waypoint_key",
    "undo_teleport_key", "auto_drive_key", "vehicle_jump_key", "restore_character_key",
    "spooner_key", "reload_plugins_key",
];

fn victory_hotkey_file(root: &Path) -> PathBuf {
    root.join("mods").join("BogdyMenu").join("settings.ini")
}

#[tauri::command]
fn victory_hotkeys(root: PathBuf) -> Reply<std::collections::BTreeMap<String, String>> {
    reply((|| -> anyhow::Result<std::collections::BTreeMap<String, String>> {
        let mut values = std::collections::BTreeMap::new();
        if let Ok(text) = fs::read_to_string(victory_hotkey_file(&root)) {
            for line in text.lines() {
                if let Some((key, value)) = line.split_once('=') {
                    let key = key.trim();
                    if VICTORY_HOTKEY_KEYS.contains(&key) {
                        values.insert(key.to_string(), value.trim().to_string());
                    }
                }
            }
        }
        Ok(values)
    })())
}

#[tauri::command]
fn set_victory_hotkey(root: PathBuf, key: String, value: String) -> Reply<()> {
    reply((|| -> anyhow::Result<()> {
        ensure!(VICTORY_HOTKEY_KEYS.contains(&key.as_str()), "未知快捷键");
        let value = value.trim();
        ensure!(value.len() <= 40 && !value.chars().any(char::is_control), "快捷键无效");
        ensure!(
            value.is_empty()
                || value.eq_ignore_ascii_case("auto")
                || value.eq_ignore_ascii_case("none")
                || value.chars().all(|c| c.is_ascii_alphanumeric() || c == ' ' || "+;',./[]=-*".contains(c)),
            "快捷键包含不支持的字符"
        );
        let path = victory_hotkey_file(&root);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| anyhow::anyhow!(e.to_string()))?;
        }
        let text = fs::read_to_string(&path).unwrap_or_default();
        let mut lines: Vec<String> = text
            .lines()
            .filter(|line| line.split_once('=').map(|(k, _)| !k.trim().eq_ignore_ascii_case(&key)).unwrap_or(true))
            .map(str::to_string)
            .collect();
        if !value.is_empty() {
            lines.push(format!("{}={}", key, value));
        }
        let mut body = lines.join("\r\n");
        if !body.is_empty() {
            body.push_str("\r\n");
        }
        fs::write(&path, body.as_bytes()).map_err(|e| anyhow::anyhow!(e.to_string()))?;
        Ok(())
    })())
}

#[tauri::command]
async fn runtime_status(larp_exe: PathBuf) -> Reply<Vec<runtimes::Status>> {
    async_runtime::spawn_blocking(move || {
        let root = process::runtime_dir(&larp_exe).ok();
        runtimes::list(root.as_deref())
    })
    .await
    .map_err(|error| error.to_string())
}

fn runtime_operation(
    state: &Launcher,
    exe: &Path,
    action: impl FnOnce(&Path) -> Result<()>,
) -> Result<Vec<runtimes::Status>> {
    let _operation = state
        .operations
        .try_lock()
        .map_err(|_| anyhow::anyhow!("An installation is already in progress"))?;
    ensure!(
        !state.runner.busy(),
        "Stop the current LARP operation before installing runtimes"
    );
    let root = process::runtime_dir(exe)?;
    action(&root)?;
    Ok(runtimes::list(Some(&root)))
}

#[tauri::command]
async fn install_runtimes(
    app: AppHandle,
    state: State<'_, Launcher>,
    larp_exe: PathBuf,
    id: Option<String>,
) -> Reply<Vec<runtimes::Status>> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply(runtime_operation(&state, &larp_exe, |root| {
            runtimes::install(&app, root, id.as_deref())
        }))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn import_runtime(
    app: AppHandle,
    state: State<'_, Launcher>,
    larp_exe: PathBuf,
    id: String,
    files: Vec<PathBuf>,
) -> Reply<Vec<runtimes::Status>> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply(runtime_operation(&state, &larp_exe, |root| {
            runtimes::import(&app, root, &id, &files)
        }))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn newer_than(latest: &str, current: &str) -> bool {
    fn parts(value: &str) -> Vec<u64> {
        value.trim_start_matches(['v', 'V']).split('.')
            .map(|part| part.chars().take_while(|c| c.is_ascii_digit()).collect::<String>())
            .map(|part| part.parse::<u64>().unwrap_or(0))
            .collect()
    }
    parts(latest) > parts(current)
}

#[tauri::command]
async fn check_update() -> Reply<serde_json::Value> {
    async_runtime::spawn_blocking(|| reply((|| {
        let offer = gbt::call("self-info", "", Path::new(""), "")?;
        let latest = offer["tag"].as_str().unwrap_or("");
        Ok(serde_json::json!({"currentVersion":env!("CARGO_PKG_VERSION"),"latestVersion":latest,"updateAvailable":!latest.is_empty() && newer_than(latest, env!("CARGO_PKG_VERSION")),
            "releaseName":latest,"releaseUrl":"https://github.com/nodesire7/gta6-launcher/releases",
            "notes":offer["notes"].as_str().unwrap_or(""),"assetUrl":null,"assetSize":null,"checksumsUrl":null,"source":"GitHub"}))
    })())).await.map_err(|err| err.to_string())?
}

#[tauri::command]
async fn install_update(app: AppHandle, state: State<'_,Launcher>, tag: String) -> Reply<()> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || reply((|| {
        let _lock = state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?;
        ensure!(!state.runner.busy(), "请先结束游戏");
        let staged = gbt::call("self-prepare",&tag,Path::new(""),"")?;
        let staged = Path::new(staged.as_str().context("发行文件缺失")?);
        ensure!(staged.parent() == Some(state.install.as_path()), "更新文件不在当前启动器目录，已取消更新");
        process::command(staged).current_dir(&state.install).arg("--apply-launcher-update")
            .arg(std::env::current_exe()?).arg(std::process::id().to_string()).spawn()?;
        state.close_lobby();
        app.exit(0);
        Ok(())
    })())).await.map_err(|err| err.to_string())?
}

const COMMUNITY_LINKS: &[(&str, &str)] = &[
    ("website", "https://vodka.build/"),
    ("virage", "https://github.com/VIrage-bench/VIrage"),
    ("gbtgame-netdisk", "https://pan.gbtgame.me"),
    ("meritline", "https://github.com/iamdopamine/Meritline/releases"),
    ("larpcity-releases", "https://git.larpcity.xyz/larpcity/larp/releases"),
    ("nvidia-driver", "https://www.nvidia.com/en-us/geforce/drivers/"),
];

/// The folder `vodka.exe` runs from (its runtimes, the MFG ini), or the
/// launcher's own folder when vodka.exe is not chosen yet.
fn runtime_root(state: &Launcher, config: &Config) -> PathBuf {
    process::runtime_dir(&config.paths.larp_exe).unwrap_or_else(|_| state.base.clone())
}

#[tauri::command]
async fn pc_checks(state: State<'_, Launcher>, config: Config, console: String, texture: String) -> Reply<Vec<pcsetup::Check>> {
    let root = runtime_root(&state, &config);
    async_runtime::spawn_blocking(move || pcsetup::run_checks(&config, &root, &console, &texture))
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn pc_fix(state: State<'_, Launcher>, config: Config, id: String) -> Reply<String> {
    let root = runtime_root(&state, &config);
    let result = async_runtime::spawn_blocking(move || pcsetup::apply(&id, &config, &root))
        .await
        .map_err(|error| error.to_string())?;
    reply(result)
}

#[tauri::command]
fn find_saves(data_dir: PathBuf, extra: Option<PathBuf>) -> Vec<pcsetup::SaveSource> {
    pcsetup::find_saves(&data_dir, extra.as_deref())
}

#[tauri::command]
fn import_saves(state: State<'_, Launcher>, source: PathBuf, data_dir: PathBuf) -> Reply<String> {
    let _settings = state.settings_io.lock().unwrap();
    reply((|| {
        let _operation = state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?;
        ensure!(!state.runner.busy(), "请先关闭游戏再导入存档");
        save_import::import_saves(&source, &data_dir)
    })())
}

#[tauri::command]
fn open_link(name: String) -> Reply<()> {
    reply((|| {
        let url = COMMUNITY_LINKS
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, url)| *url)
            .context("Unknown link")?;
        let explorer = std::env::var_os("WINDIR")
            .map(PathBuf::from)
            .context("The Windows folder could not be located")?
            .join("explorer.exe");
        process::command(explorer)
            .arg(url)
            .spawn()
            .context("Opening the link in your browser")?;
        Ok(())
    })())
}

#[tauri::command]
fn export_log(state: State<'_, Launcher>) -> Reply<PathBuf> {
    reply((|| {
        let logs = state.base.join("logs");
        let source = logs.join("launcher.log");
        ensure!(source.is_file(), "尚无运行日志");
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_millis();
        let destination = logs.join(format!("GTA6-{stamp}.log"));
        fs::copy(source, &destination)?;
        Ok(destination)
    })())
}

#[tauri::command]
fn list_mods(config: Config) -> mods::ModList {
    mods::list(&config)
}

// Serialize changes with Play, shader preparation, save imports and updates.
fn change_mod<T>(state: &Launcher, change: impl FnOnce() -> Result<T>) -> Reply<T> {
    let _operation = state.operations.try_lock()
        .map_err(|_| "请等待当前操作完成".to_owned())?;
    if state.runner.busy() {
        return Err("请先停止当前操作，再更改模组。".into());
    }
    reply(change())
}

#[tauri::command]
async fn meritline_action(state: State<'_, Launcher>, config: Config, track: String, root: PathBuf,
                          action: String) -> Reply<mods::meritline::Status> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        let run = || mods::meritline::run(&config, &track, &root, &action);
        if action == "status" { reply(run()) } else { change_mod(&state, run) }
    }).await.map_err(|err| err.to_string())?
}

#[tauri::command]
fn check_mods_dir(config: Config, path: PathBuf) -> Reply<PathBuf> {
    reply(mods::validate_extra_dir(&config, &path))
}

#[tauri::command]
fn toggle_mod(state: State<'_, Launcher>, config: Config, path: PathBuf, enabled: bool) -> Reply<PathBuf> {
    change_mod(&state, || mods::set_enabled(&config, &path, enabled))
}

#[tauri::command]
fn toggle_vise(state: State<'_, Launcher>, config: Config, enabled: bool) -> Reply<()> {
    change_mod(&state, || mods::set_vise_enabled(&config, enabled))
}

#[tauri::command]
fn toggle_vise_item(state: State<'_, Launcher>, config: Config, kind: String, name: String, enabled: bool) -> Reply<()> {
    change_mod(&state, || mods::set_vise_item_enabled(&config, &kind, &name, enabled))
}

#[tauri::command]
fn open_mods_folder(config: Config, kind: String) -> Reply<()> {
    reply((|| {
        let dir = mods::open_target(&config, &kind)?;
        open_directory(&dir)
    })())
}

fn open_directory(path: &Path) -> Result<()> {
    let explorer = std::env::var_os("WINDIR")
        .map(PathBuf::from)
        .context("The Windows folder could not be located")?
        .join("explorer.exe");
    process::command(explorer)
        .arg(path)
        .spawn()
        .with_context(|| format!("Opening {}", path.display()))?;
    Ok(())
}

#[tauri::command]
fn open_cache(path: PathBuf) -> Reply<()> {
    reply((|| {
        validate_path("cacheDir", &path)?;
        ensure!(path.is_dir(), "当前缓存目录尚未创建。请先准备着色器。");
        open_directory(&path)
    })())
}

#[test]
fn open_cache_rejects_missing_or_relative_paths_without_creating_them() {
    let temp = tempfile::tempdir().unwrap();
    let missing = temp.path().join("missing");
    assert!(open_cache(missing.clone()).is_err());
    assert!(!missing.exists());
    assert!(open_cache(PathBuf::from(".")).is_err());
}

#[tauri::command]
fn open_logs(state: State<'_, Launcher>) -> Reply<()> {
    let logs = state.base.join("logs");
    reply(fs::create_dir_all(&logs).context("Creating the logs folder").and_then(|_| open_directory(&logs)))
}

/// The build's identity (`build.rs`), kept in the executable as
/// `VODKA-BUILD-ID:<id>;` for scripts/build-release.ps1 to check.
#[used]
static BUILD_ID: &str = concat!("VODKA-BUILD-ID:", env!("VODKA_BUILD_ID"), ";");

fn selected_save_data() -> Result<PathBuf> {
    let state = gbt::call("state", "", Path::new(""), "")?;
    let data = state["save"].as_str().context("请先选择共享存档目录")?;
    config::data_dir(Path::new(data))
}

#[tauri::command]
async fn list_save_backups(state: State<'_, Launcher>) -> Reply<Vec<String>> {
    let base = state.base.clone();
    async_runtime::spawn_blocking(move || {
        reply(save_import::backup::list(&base, selected_save_data().ok().as_deref()))
    }).await.map_err(|error| error.to_string())?
}

// Resolve the selected directory again while holding the operation lock.
// An old webview must never restore into an arbitrary or since-changed path.
async fn change_save_backup(
    state: State<'_, Launcher>,
    data_dir: PathBuf,
    work: impl FnOnce(&Path, &Path) -> Result<String> + Send + 'static,
) -> Reply<String> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        reply((|| {
            let _operation = state.operations.try_lock().map_err(|_| anyhow::anyhow!("请等待当前操作完成"))?;
            ensure!(!state.runner.busy(), "请先关闭游戏再操作存档");
            let _settings = state.settings_io.lock().unwrap();
            let selected = selected_save_data()?;
            ensure!(
                config::data_dir(&data_dir)?.canonicalize()? == selected.canonicalize()?,
                "当前共享存档目录已改变，请刷新后重试"
            );
            work(&state.base, &selected)
        })())
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn backup_saves(state: State<'_, Launcher>, data_dir: PathBuf) -> Reply<String> {
    change_save_backup(state, data_dir, save_import::backup::snapshot).await
}

#[tauri::command]
async fn restore_saves(state: State<'_, Launcher>, data_dir: PathBuf, name: String) -> Reply<String> {
    change_save_backup(state, data_dir, move |base, data| {
        save_import::backup::restore(base, data, &name)?;
        Ok(name)
    }).await
}

#[tauri::command]
fn create_quick_play_shortcut() -> Reply<String> {
    reply((|| {
        let exe = std::env::current_exe().context("Locating the launcher")?;
        let script = r#"
$ErrorActionPreference = 'Stop'
$exe = $env:GBT_QP_EXE
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop 'GTA6 快速开始.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnk)
$shortcut.TargetPath = $exe
$shortcut.IconLocation = $exe + ',0'
$shortcut.Arguments = '--quick-play'
$shortcut.WorkingDirectory = Split-Path -Parent $exe
$shortcut.Description = 'GTA6 快速开始'
$shortcut.Save()
Write-Output $lnk
"#;
        use std::os::windows::process::CommandExt;
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
            .env("GBT_QP_EXE", &exe)
            .creation_flags(0x0800_0000)
            .output()
            .context("Running PowerShell")?;
        ensure!(
            output.status.success(),
            "创建快捷方式失败：{}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
    })())
}

fn main() {
    // Before any DLL load: keep mod proxy DLLs beside the launcher out of this process.
    #[cfg(windows)]
    platform::windows::dll_search::restrict();
    let args: Vec<_> = std::env::args().collect();
    if args.len() == 4 && args[1] == "--apply-launcher-update" {
        std::process::exit(if gbt::swap(&args[2], &args[3]).is_ok() { 0 } else { 1 });
    }
    if args.get(1).is_some_and(|arg| matches!(arg.as_str(), "--selftest" | "--read-version" | "--diag" | "--metrics" | "--dry-run" | "--task" | "--check-update" | "--update-now")) {
        std::process::exit(gbt::legacy(&args[1..]).unwrap_or(1));
    }
    std::hint::black_box(BUILD_ID);
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let base = app.path().app_config_dir()?;
            let webview_data = base.join("webview");
            fs::create_dir_all(&webview_data)?;
            app.manage(Launcher {
                base,
                install: std::env::current_exe()?.parent().context("无法确定启动器目录")?.to_path_buf(),
                operations: Arc::default(),
                settings_io: Arc::default(),
                runner: process::Runner::default(),
                benchmark: Arc::default(),
                lobby: Arc::default(),
                online_enabled: Arc::default(),
                steam: Arc::default(),
                room_ports: Arc::default(),
            });
            let window = &app.config().app.windows[0];
            let main_window = tauri::WebviewWindowBuilder::from_config(app, window)?
                .data_directory(webview_data)
                .build()?;
            #[cfg(windows)]
            platform::windows::set_taskbar_icon(&main_window);
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::CloseRequested { .. }) {
                let state = window.state::<Launcher>();
                state.benchmark.stop();
                let _ = state.runner.stop();
                state.close_lobby();
            }
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            benchmark_history, open_benchmark_run, delete_benchmark_run,
            start_benchmark, stop_benchmark, save_benchmark_report,
            create_quick_play_shortcut,
            list_save_backups,
            backup_saves,
            restore_saves,
            lobby_action,
            gbt_action,
            unified_input_status,
            hardware_info,
            check_path,
            save_config,
            edit_profile,
            export_profile,
            load_settings,
            save_settings,
            settings_definitions,
            capture_track_settings,
            activate_track_settings,
            reconcile_track_settings,
            load_bindings,
            save_bindings,
            reset_bindings,
            start_process,
            stop_process,
    victory_hotkeys,
    set_victory_hotkey,
            runtime_status,
            install_runtimes,
            import_runtime,
            check_update,
            install_update,
            list_mods,
            meritline_action,
            check_mods_dir,
            toggle_mod,
            toggle_vise,
            toggle_vise_item,
            open_mods_folder,
            open_logs,
            open_cache,
            export_log,
            open_link,
            pc_checks,
            pc_fix,
            find_saves,
            import_saves,
        ])
        .run(tauri::generate_context!())
        .expect("LARP Launcher failed to start");
}

#[tauri::command]
fn benchmark_history(state: State<'_, Launcher>, cache_dir: PathBuf) -> benchmark::Overview {
    benchmark::overview(&state.base, &state.benchmark, &cache_dir)
}

#[tauri::command]
fn open_benchmark_run(state: State<'_, Launcher>, id: String) -> Reply<()> {
    reply(benchmark::run_directory(&state.base, &id).and_then(|dir| open_directory(&dir)))
}

#[tauri::command]
async fn delete_benchmark_run(state: State<'_, Launcher>, id: String) -> Reply<()> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        let _operation = state.operations.try_lock().map_err(|_| "请等待当前操作完成")?;
        reply(benchmark::delete_run(&state.base, &id, &state.benchmark))
    })
    .await
    .map_err(|error| error.to_string())?
}

struct ActiveBenchmark<'a>(&'a benchmark::Control);

impl Drop for ActiveBenchmark<'_> {
    fn drop(&mut self) {
        self.0.active.store(false, Ordering::Release);
    }
}

#[test]
fn benchmark_unwind_clears_active() {
    let control = benchmark::Control::default();
    control.active.store(true, Ordering::Release);
    let result = std::panic::catch_unwind(|| {
        let _active = ActiveBenchmark(&control);
        panic!("runner stopped unexpectedly");
    });
    assert!(result.is_err());
    assert!(!control.active.load(Ordering::Acquire));
}

#[tauri::command]
async fn start_benchmark(
    state: State<'_, Launcher>,
    config: Config,
    request: benchmark::Request,
) -> Reply<()> {
    let state = state.inner().clone();
    async_runtime::spawn_blocking(move || {
        let _operation = state.operations.try_lock().map_err(|_| "请等待当前操作完成")?;
        let root = process::runtime_dir(&config.paths.larp_exe).map_err(|e| e.to_string())?;
        if !process::supports_benchmark(&root) {
            return Err("VIrage 需要 VODKA v0.9.0 或更新版本的主线运行库".into());
        }
        if state.runner.busy() {
            return Err("Close the game before starting VIrage.".into());
        }
        // The operation lock serializes starts and run deletion.
        let cancel = state.benchmark.reset();
        state.benchmark.active.store(true, Ordering::Release);
        let _active = ActiveBenchmark(&state.benchmark);
        reply(benchmark::run(&state.base, &config, &request, &cancel))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn stop_benchmark(state: State<'_, Launcher>) {
    state.benchmark.stop();
}

#[tauri::command]
async fn save_benchmark_report(app: AppHandle, png: Vec<u8>) -> Reply<bool> {
    use tauri_plugin_dialog::DialogExt;

    if !png.starts_with(b"\x89PNG\r\n\x1a\n") || png.len() > 16 * 1024 * 1024 {
        return Err("Invalid benchmark report image".into());
    }
    async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("PNG", &["png"])
            .set_file_name("vodka-virage-benchmark.png")
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = file.into_path().map_err(|error| error.to_string())?;
        reply(settings::atomic_write(&path, &png))?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}
