//! Adapt a validated C# launch plan to the official process lifecycle.
use super::track_store::{read_or_edit, store_base};
use super::*;
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Deserialize)]
pub struct Prepared {
    pub exe: PathBuf,
    pub root: PathBuf,
    pub data: PathBuf,
    pub game: PathBuf,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
}

pub(crate) fn runtime_root(state: &Launcher, config: &Config, kind: Kind) -> Result<PathBuf> {
    let selected = selected(state)?;
    ensure!(
        selected.installed && selected.core().is_file(),
        "请先安装所选线路"
    );
    ensure!(
        selected.core() == config.paths.larp_exe,
        "线路已变更，请刷新后再启动"
    );
    if selected.id == CONTINUED {
        return crate::process::runtime_dir(&config.paths.larp_exe);
    }
    ensure!(kind == Kind::Play, "此线路仅支持直接启动");
    Ok(selected.root)
}

pub(crate) fn prepare(app: &AppHandle, config: &Config) -> Result<Prepared> {
    use tauri::Manager;
    let state = app.state::<Launcher>();
    let current = selected(&state)?;
    let track = current.id.as_str();
    let paths = &config.paths;
    config::validate_path("gameDir", &paths.game_dir)?;
    if track != "victory" {
        config::data_dir(&paths.data_dir)?;
        if current.data.as_os_str().is_empty() {
            call(
                "set-save",
                &paths.data_dir.to_string_lossy(),
                &paths.game_dir,
                "",
            )?;
        } else {
            ensure!(paths.data_dir == current.data, "存档目录已变更，请重新加载");
        }
    }
    let fresh = Selection::read(&call("state", "", &paths.game_dir, "")?)?;
    ensure!(
        fresh.id == current.id && fresh.installed && fresh.root == current.root,
        "当前线路已变更，请重新加载"
    );
    if matches!(
        track,
        "vodka" | CONTINUED | "vodka-rdna" | "victory" | "morebetter" | "amd"
    ) {
        let bindings = paths.game_dir.join("bindings.ini");
        if !paths.bindings.is_file() && !bindings.try_exists()? {
            crate::bindings::create_defaults(&bindings)?;
        }
    }
    // Play owns the installation and settings locks. It must never join
    // a translation download. "prepare" only uses verified local packages.
    let mut plan: Prepared = serde_json::from_value(call(
        "prepare",
        track,
        &paths.game_dir,
        &config.launch.console,
    )?)?;
    // Native has its own companion. A pending Legacy build must not strip
    // the verified launcher's dictionary from a Native launch.
    let native_dictionary = track == CONTINUED && config.launch.renderer == "native"
        && plan.exe == current.core() && plan.has_dictionary();
    if matches!(track, "vodka" | CONTINUED) && !plan.localized(track) && !native_dictionary {
        plan.use_original(&current);
    }
    ensure!(
        plan.root == current.root && plan.game == paths.game_dir,
        "启动路径已改变，请重新加载"
    );
    ensure!(
        track == "victory" || plan.data == paths.data_dir,
        "共用存档路径不匹配"
    );
    config::validate_path("larpExe", &plan.exe)?;
    Ok(plan)
}

// Fetch separately from the launch transaction, without holding the
// operation or settings locks. The helper checks the official build again
// before installing its sidecar and coalesces duplicate downloads.
#[tauri::command]
pub(crate) async fn gbt_prepare_zh(
    app: AppHandle,
    state: State<'_, Launcher>,
    track: String,
) -> Reply<Value> {
    let current = reply(selected(&state))?;
    if !current.installed || current.id != track || !matches!(track.as_str(), CONTINUED | "vodka") {
        return Err("当前线路无需修复中文".into());
    }
    async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        if track == CONTINUED && current.root.join("native").is_dir() {
            let snapshot = reply(call("state", "", &current.game, ""))?;
            let installed = reply(Selection::read(&snapshot))?;
            if installed.id != CONTINUED || installed.root != current.root {
                return Err("安装目录已变更，请重新检查中文包。".into());
            }
            let tag = version(&snapshot);
            // Fetch separately: either renderer can be used as soon as its own
            // verified package is ready. No network calls run on the Play path.
            let (legacy, native) = std::thread::scope(|scope| {
                let job = scope.spawn(|| call_ui(&app, "zh-prefetch", &track, &current.game));
                let native = crate::process::native_zh::prepare(&current.root, &tag);
                (job.join().unwrap_or_else(|_| Err(anyhow::anyhow!("Legacy 中文准备失败"))), native)
            });
            return match (legacy, native) {
                (Ok(_), Ok(())) => Ok(Value::String("Native 和 Legacy 游戏内中文均已就绪，未收录的词条保留英文。".into())),
                (Ok(_), Err(error)) => Err(format!("Legacy 中文已就绪，Native 中文待修复。{error}")),
                (Err(error), Ok(())) => Err(format!("Native 中文已就绪，Legacy 中文待修复。{error}")),
                (Err(error), Err(other)) => Err(format!("Native 中文待修复。{other}。Legacy 中文待修复。{error}")),
            };
        }
        reply(call_ui(&app, "zh-prefetch", &track, &current.game))
    })
    .await
    .map_err(|error| error.to_string())?
}

impl Prepared {
    pub(super) fn use_original(&mut self, selected: &Selection) {
        self.exe = selected.core();
        self.env.remove("LARP_LANGUAGE");
        self.env.remove("LARP_ZH_OVERLAY");
    }

    pub(crate) fn translation_notice(&self) -> Option<&'static str> {
        (self.exe == self.root.join("vodka-continued.exe")
            || self.exe == self.root.join("vodka.exe"))
        .then_some("中文包尚未就绪，本次使用官方原版启动。可在线路页查看中文包进度。")
    }

    pub(super) fn localized(&self, track: &str) -> bool {
        self.exe == self.root.join(format!("{track}-zh.exe"))
            && self.has_dictionary()
    }

    pub(crate) fn has_dictionary(&self) -> bool {
        self.env.get("LARP_LANGUAGE").is_some_and(|s| s == "zh-CN")
            && self
                .env
                .get("LARP_ZH_OVERLAY")
                .is_some_and(|s| Path::new(s).is_file())
    }

    pub(crate) fn apply_translation(&self, cmd: &mut std::process::Command, config: &Config) {
        cmd.env_remove("LARP_ZH_OVERLAY")
            .env_remove("LARP_LANGUAGE");
        for (key, value) in &self.env {
            if matches!(
                key.as_str(),
                "LARP_ZH_OVERLAY"
                    | "LARP_LANGUAGE"
                    | "SDL_GAMECONTROLLERCONFIG"
                    | "LARP_SDL_PATH"
                    | "LARP_MNK"
                    | "LARP_TRAINER"
                    | "LARP_CONTROLS_INI"
                    | "LARP_PROMPTS"
            ) || (key == "LARP_MODS_DIR" && config.paths.mods_dir.as_os_str().is_empty())
            {
                cmd.env(key, value);
            }
        }
    }

    pub(crate) fn external_command(
        &self,
        state: &Launcher,
        changes: &Values,
    ) -> Result<(std::process::Command, Values)> {
        use std::process::Stdio;
        let current = selected(state)?;
        let track = current.id.as_str();
        let mut command = crate::platform::command(&self.exe);
        command
            .current_dir(&self.root)
            .args(&self.args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (key, _) in std::env::vars_os() {
            if key
                .to_string_lossy()
                .to_ascii_uppercase()
                .starts_with("LARP_")
            {
                command.env_remove(key);
            }
        }
        command.envs(&self.env);
        let values = if track == "victory" {
            Values::new()
        } else {
            let base = store_base(&state.base, &self.data)?;
            legacy_settings::reconcile(&base, &self.data, track)?;
            read_or_edit(&base, &self.data, track, Some(changes))?
        };
        if let Some(size) = values
            .get("resolution")
            .filter(|s| *s != legacy_settings::DEFAULT)
        {
            command.env("LARP_RESOLUTION", size);
        }
        // RDNA's play.ps1 sets 60 fps unless the caller supplies a rate.
        if track == "vodka-rdna"
            && let Some(rate) = values.get("frame_rate")
            && !rate.is_empty()
            && rate.bytes().all(|v| v.is_ascii_digit())
        {
            command.env("LARP_FRAME_RATE", rate);
        }
        Ok((command, values))
    }
}
