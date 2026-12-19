use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use std::{ffi::OsString, fs, io::{Read, Seek, SeekFrom, Write}, net::{Ipv4Addr, SocketAddr}, path::{Path, PathBuf}, process::Command};
use tempfile::{NamedTempFile, TempDir};

pub const PROTOCOL: &str = "gbt-coop-3";
pub const ENV: &str = "GBT_COOP_SESSION";
const GAME_BUILD: u32 = 1794606036;
const HOOK: &[u8] = include_bytes!("../../../../obj/coop/ViceHook-0.6.1/bin/ViceHook.dll");
const PLUGIN: &[u8] = include_bytes!("../../../../obj/coop/GBTCoop.asi");
const LICENSE: &[u8] = include_bytes!("../../../../obj/coop/ViceHook-0.6.1/LICENSE");
const NOTICE: &[u8] = include_bytes!("../../../../obj/coop/ViceHook-0.6.1/NOTICE.md");
const MINHOOK_LICENSE: &[u8] = include_bytes!("../../../../obj/coop/MinHook-LICENSE.txt");
const MOD_NAME: &str = "GBTCoop.asi";
const LEGACY_MOD_NAME: &str = "Z-GBTCoop.asi";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Role { Host(u16), Guest(u16) }

pub fn check_game(game_dir: &Path) -> Result<()> {
    let mut file = fs::File::open(game_dir.join("game_scarlett_master.exe")).context("无法读取所选游戏的版本")?;
    let mut dos = [0; 64];
    file.read_exact(&mut dos).context("游戏程序头不完整")?;
    ensure!(&dos[..2] == b"MZ", "游戏程序格式无效");
    file.seek(SeekFrom::Start(u32::from_le_bytes(dos[60..64].try_into()?).into()))?;
    let mut pe = [0; 12];
    file.read_exact(&mut pe).context("游戏程序头不完整")?;
    ensure!(&pe[..4] == b"PE\0\0" && u32::from_le_bytes(pe[8..12].try_into()?) == GAME_BUILD,
        "此版 GBT 联机支持 Xbox Series 1.0.2.1，请检查所选游戏目录");
    Ok(())
}

impl Role {
    pub fn from_room(room: &Value) -> Result<Self> {
        if room["isHost"].as_bool().context("Steam 房间缺少本机身份")? {
            let port = room["gamePort"].as_u64().and_then(|v| u16::try_from(v).ok()).filter(|p| *p != 0);
            return Ok(Self::Host(port.context("房主的本机端口无效")?));
        }
        let address: SocketAddr = room["gameAddress"].as_str().context("Steam 本机通道尚未建立，请稍后再启动")?
            .parse().context("无效的 Steam 本机地址")?;
        ensure!(address.ip() == Ipv4Addr::LOCALHOST && address.port() != 0, "无效的 Steam 本机地址");
        Ok(Self::Guest(address.port()))
    }
}

// A clean installation gets a private mods folder passed only to the coop child.
// If the player already has ViceHook, its ASIs must live beside that exact DLL.
pub struct Mods {
    created: Vec<(PathBuf, &'static [u8])>,
    private: Option<TempDir>,
}

fn child_env(cmd: &Command, key: &str) -> Option<OsString> {
    cmd.get_envs().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v.map(|v| v.to_owned()))
        .unwrap_or_else(|| std::env::var_os(key)).filter(|v| !v.is_empty())
}

impl Mods {
    fn place(&mut self, dir: &Path, name: &str, bytes: &'static [u8]) -> Result<()> {
        let target = dir.join(name);
        if !target.exists() {
            let mut tmp = NamedTempFile::new_in(dir)?;
            tmp.write_all(bytes)?;
            match tmp.persist_noclobber(&target) {
                Ok(_) => { self.created.push((target, bytes)); return Ok(()); }
                Err(e) if !target.exists() => return Err(e.into()),
                Err(_) => {}
            }
        }
        ensure!(fs::read(&target)?.as_slice() == bytes, "已有文件与 GBT 组件版本不一致：{}", target.display());
        Ok(())
    }

    pub fn attach(cmd: &mut Command, role: Role, track: &str) -> Result<Self> {
        ensure!(!child_env(cmd,"LARP_NO_MODS").is_some_and(|v| v.to_string_lossy().trim() == "1"),
            "当前设置关闭了游戏扩展。启用扩展后可使用 GBT 联机。");
        let exe = Path::new(cmd.get_program());
        let bin = exe.parent().context("未找到所选线路的运行目录")?;
        let target = exe.file_name().and_then(|name| name.to_str()).unwrap_or("");
        let mut folders = Vec::new();
        let mut add = |path: PathBuf| {
            if !folders.iter().any(|p: &PathBuf| p == &path ||
                p.canonicalize().ok().zip(path.canonicalize().ok()).is_some_and(|(a,b)| a==b)) {
                folders.push(path);
            }
        };
        let (default_dir, can_use_private) = match track {
            "vodka" => {
                ensure!(
                    target.eq_ignore_ascii_case("vodka.exe") || target.eq_ignore_ascii_case("vodka-zh.exe"),
                    "VODKA 线路的运行程序与启动计划不匹配"
                );
                let extra = child_env(cmd, "LARP_MODS_DIR").map(PathBuf::from);
                let has_extra = extra.is_some();
                if let Some(path) = extra { add(if path.is_absolute() { path } else { cmd.get_current_dir().unwrap_or(bin).join(path) }); }
                let default = bin.join("mods");
                add(default.clone());
                (default, !has_extra)
            }
            "nvidia" | "amd" | "lowvram" | "morebetter" => {
                ensure!(target.eq_ignore_ascii_case("larp.exe"), "所选 LARP 线路的运行程序与启动计划不匹配");
                let upper = bin.parent().map(|dir| dir.join("mods"));
                if let Some(dir) = &upper { add(dir.clone()); }
                add(bin.join("mods"));
                if let Some(local) = child_env(cmd,"LOCALAPPDATA") { add(PathBuf::from(local).join("larp/mods")); }
                // A portable flat layout also searches its parent's mods, but never
                // create a shared folder outside the selected runtime for that layout.
                let default = if bin.file_name().is_some_and(|name| name.eq_ignore_ascii_case("bin")) {
                    upper.unwrap_or_else(|| bin.join("mods"))
                } else { bin.join("mods") };
                (default, false)
            }
            _ => bail!("所选线路没有 GBT 联机适配"),
        };
        let mut found = folders.iter().filter(|dir| dir.join("ViceHook.dll").exists());
        let hook_dir = found.next();
        ensure!(found.next().is_none(), "有两个已启用的 ViceHook，请只留一个后再启动联机。");
        let mut mods = Self { created: Vec::new(), private: None };
        let dir = if let Some(existing) = hook_dir {
            ensure!(fs::read(existing.join("ViceHook.dll"))?.as_slice() == HOOK,
                "GBT 联机需要 ViceHook 0.6.1，已有版本不匹配：{}", existing.display());
            existing.clone()
        } else if !can_use_private {
            // The LARP family enumerates installed mods directories; VODKA alone
            // accepts an additional, private one. Never redirect unrelated mods.
            fs::create_dir_all(&default_dir)?;
            default_dir
        } else {
            let tmp = tempfile::Builder::new().prefix("gbt-coop-").tempdir()?;
            let path = tmp.path().to_owned();
            cmd.env("LARP_MODS_DIR", &path);
            mods.private = Some(tmp);
            path
        };
        // CNF/Delusion load every mod in filename order. ViceHook.dll must already
        // be loaded before these older loaders resolve the ASI's SDK imports.
        let plugin_name = if matches!(track, "amd" | "lowvram") { LEGACY_MOD_NAME } else { MOD_NAME };
        for folder in &folders {
            for name in [MOD_NAME, LEGACY_MOD_NAME] {
                if (folder != &dir || name != plugin_name) && folder.join(name).exists() {
                    bail!("扩展目录中已有另一份 GBT 联机组件，请先停用重复文件：{}", folder.join(name).display());
                }
            }
        }
        mods.place(&dir, "ViceHook.dll", HOOK)?;
        mods.place(&dir, plugin_name, PLUGIN)?;
        mods.place(&dir, "GBT-ViceHook-LICENSE.txt", LICENSE)?;
        mods.place(&dir, "GBT-ViceHook-NOTICE.md", NOTICE)?;
        mods.place(&dir, "GBT-MinHook-LICENSE.txt", MINHOOK_LICENSE)?;
        let value = match role { Role::Host(p) => format!("host:{p}"), Role::Guest(p) => format!("guest:{p}") };
        cmd.env(ENV, value);
        Ok(mods)
    }
}

impl Drop for Mods {
    fn drop(&mut self) {
        for (path, bytes) in self.created.drain(..).rev() {
            if fs::read(&path).is_ok_and(|actual| actual == bytes) { let _ = fs::remove_file(path); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn accepts_only_the_supported_game_build() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("game_scarlett_master.exe");
        let mut image = [0; 76];
        image[..2].copy_from_slice(b"MZ");
        image[60..64].copy_from_slice(&64u32.to_le_bytes());
        image[64..68].copy_from_slice(b"PE\0\0");
        fs::write(&target,image).unwrap();
        assert!(check_game(root.path()).is_err());
        image[72..76].copy_from_slice(&GAME_BUILD.to_le_bytes());
        fs::write(target,image).unwrap();
        assert!(check_game(root.path()).is_ok());
    }
    #[test]
    fn takes_only_the_room_role_and_local_bridge_address() {
        assert_eq!(Role::from_room(&json!({"isHost":true,"gamePort":27020})).unwrap(), Role::Host(27020));
        assert_eq!(Role::from_room(&json!({"isHost":false,"gameAddress":"127.0.0.1:27020"})).unwrap(), Role::Guest(27020));
        for ip in ["8.8.8.8:10","127.0.0.1:0","bad"] {
            assert!(Role::from_room(&json!({"isHost":false,"gameAddress":ip})).is_err());
        }
    }
    #[test]
    fn clean_install_loads_only_for_the_game_session() {
        let root = tempfile::tempdir().unwrap();
        let mut cmd = Command::new(root.path().join("vodka.exe"));
        cmd.env_remove("LARP_MODS_DIR").env_remove("LARP_NO_MODS");
        let mods = Mods::attach(&mut cmd,Role::Guest(34567),"vodka").unwrap();
        let dir = mods.private.as_ref().unwrap().path().to_owned();
        assert_eq!(fs::read(dir.join("GBTCoop.asi")).unwrap(), PLUGIN);
        assert!(!dir.join("ViceMenu.asi").exists());
        assert_eq!(child_env(&cmd, ENV).as_deref(), Some(std::ffi::OsStr::new("guest:34567")));
        drop(mods);
        assert!(!dir.exists());
        assert!(!root.path().join("mods").exists());
    }
    #[test]
    fn uses_existing_compatible_loader_and_preserves_player_files() {
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("mods"); fs::create_dir(&target).unwrap();
        let hook = target.join("ViceHook.dll"); fs::write(&hook, HOOK).unwrap();
        let mut cmd = Command::new(root.path().join("vodka.exe"));
        cmd.env_remove("LARP_MODS_DIR").env_remove("LARP_NO_MODS");
        let mods = Mods::attach(&mut cmd, Role::Host(34567), "vodka").unwrap();
        assert!(mods.private.is_none());
        fs::write(target.join("GBTCoop.asi"), b"player replacement").unwrap();
        drop(mods);
        assert_eq!(fs::read(target.join("GBTCoop.asi")).unwrap(), b"player replacement");
        assert_eq!(fs::read(&hook).unwrap(), HOOK);
        fs::write(&hook,b"another version").unwrap();
        assert!(Mods::attach(&mut cmd, Role::Host(34567), "vodka").is_err());
    }

    #[test]
    fn larp_routes_search_their_real_mods_folders_and_preserve_external_ones() {
        for track in ["nvidia", "amd", "lowvram"] {
            for choice in ["clean", "bin", "user"] {
                let root = tempfile::tempdir().unwrap();
                let bin = root.path().join("bin"); fs::create_dir(&bin).unwrap();
                let local = root.path().join("profile");
                let expected = match choice {
                    "bin" => bin.join("mods"), "user" => local.join("larp/mods"), _ => root.path().join("mods"),
                };
                if choice != "clean" {
                    fs::create_dir_all(&expected).unwrap(); fs::write(expected.join("ViceHook.dll"),HOOK).unwrap();
                }
                let mut cmd = Command::new(bin.join("larp.exe"));
                cmd.env("LOCALAPPDATA",&local).env("LARP_MODS_DIR",root.path().join("unused-for-larp")).env_remove("LARP_NO_MODS");
                let plan = Mods::attach(&mut cmd,Role::Guest(29565),track).unwrap();
                assert!(plan.private.is_none());
                let file = if track == "nvidia" { MOD_NAME } else { LEGACY_MOD_NAME };
                assert_eq!(fs::read(expected.join(file)).unwrap(),PLUGIN);
                assert!(!root.path().join("unused-for-larp").exists());
                drop(plan);
                assert!(!expected.join(file).exists());
                assert_eq!(expected.join("ViceHook.dll").exists(),choice != "clean");
            }
        }
    }

    // Runs copies of the installed executables against a deliberately absent title. This
    // exercises the real pre-game mod loader without a save, title data or the user's mods.
    #[cfg(windows)]
    #[test]
    #[ignore = "requires a directory with four installed release runtimes"]
    fn installed_releases_load_gbt_from_the_normal_entry() {
        let installs = PathBuf::from(std::env::var_os("GBT_COOP_ROUTE_FIXTURES").expect("GBT_COOP_ROUTE_FIXTURES"));
        for (track, release, program) in [("vodka","VODKA","vodka.exe"), ("nvidia","Larp","bin/larp.exe"),
            ("amd","Larp-AMD","bin/larp.exe"),("lowvram","Larp-Delusion","bin/larp.exe")] {
            let fixture=tempfile::tempdir().unwrap();
            let src=installs.join(release).join(program);
            let exe=fixture.path().join(release).join(program);
            fs::create_dir_all(exe.parent().unwrap()).unwrap(); fs::copy(&src,&exe).unwrap();
            for lib in ["msvcp140.dll","vcruntime140.dll","vcruntime140_1.dll","SDL3.dll"] {
                let dep=src.with_file_name(lib); if dep.is_file() { fs::copy(dep,exe.with_file_name(lib)).unwrap(); }
            }
            let mut cmd=Command::new(&exe);
            let home=fixture.path().join("profile"); fs::create_dir_all(&home).unwrap();
            cmd.current_dir(fixture.path()).env("LOCALAPPDATA",&home).env("APPDATA",&home)
                .env("LARP_DATA_DIR",fixture.path().join("data")).env("LARP_CACHE_DIR",fixture.path().join("cache"))
                .env("LARP_LOG","info").env("NO_COLOR","1").env_remove("LARP_NO_MODS").env_remove("LARP_MODS_DIR")
                .env_remove("LARP_HOST_NAME").env_remove("LARP_MFG_UNLOCKER")
                .args(["run", "missing-gbt-test-title.exe", "--execute"]);
            let plan=Mods::attach(&mut cmd, Role::Host(35999),track).unwrap();
            let out=cmd.output().unwrap(); drop(plan);
            let log=format!("{}\n{}",String::from_utf8_lossy(&out.stdout),String::from_utf8_lossy(&out.stderr));
            assert!(!out.status.success(),"unexpected title execution");
            let loaded=log.lines().find(|line| {
                let l=line.to_ascii_lowercase();
                l.contains("vicehook") && l.contains("loaded") && !l.contains("failed") && !l.contains("did not")
            });
            assert!(loaded.is_some(),"{track} release did not report loading ViceHook:\n{log}");
            println!("{track} actual release {}: {}",src.display(),loaded.unwrap());
            let plugin_logs: Vec<_> = log.lines().filter(|s| s.to_ascii_lowercase().contains("gbtcoop")).collect();
            assert!(!plugin_logs.is_empty(),"{track} release did not enumerate GBTCoop.asi:\n{log}");
            assert!(plugin_logs.iter().all(|s| !s.contains("mod failed") && !s.contains("did not load")),
                "{track} release could not load GBTCoop.asi:\n{log}");
            println!("{track} actual pre-title ASI discovery: {}",plugin_logs.join(" | "));
        }
    }
}
