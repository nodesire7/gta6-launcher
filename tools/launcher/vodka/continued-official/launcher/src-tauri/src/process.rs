use std::{
    fs::{self, File, OpenOptions},
    io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    process::{Command, ExitStatus, Stdio},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

pub(crate) mod crash;

use crate::{
    config::{self, Config, PlayStationInput},
    settings::{self, DEFAULT, SETTINGS, Values},
};

#[cfg(all(test, windows))]
use crate::config::GAME_EXE;
mod diagnose;
use diagnose::*;
mod environment;
#[cfg(windows)]
mod native;
#[cfg(windows)]
pub(crate) use native::{EXE as NATIVE_EXE, native_zh};
use crate::platform::LaunchContext;
#[cfg(target_os = "linux")]
pub(crate) use environment::dry_check;
pub(crate) use environment::is_managed_larp_env;
pub(crate) use environment::LAUNCH_RT;
use environment::*;
mod evidence;
use evidence::*;
mod gpu_details;
mod output;
pub(crate) use output::Output;
use output::read_lines;
mod plan;
#[cfg(windows)]
pub(crate) use plan::export_playtest_plan;
use plan::*;
mod preparation;
use preparation::*;
mod runner;
use runner::*;
mod runtimes;
pub use runtimes::runtime_dir;
use runtimes::*;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Play,
    Shaders,
    Profile,
}

impl Kind {
    pub(crate) fn label(self) -> &'static str {
        match self {
            Self::Play => "Play",
            Self::Shaders => "Prepare Shaders",
            Self::Profile => "NVIDIA Shader Profile",
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    kind: Kind,
    active: bool,
    message: String,
    done: Option<u64>,
    total: Option<u64>,
    /// The game is to start in this run, but shaders are being prepared for it first.
    preparing: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    waiting_for_game: bool,
    failed: bool,
    cancelled: bool,
    startup_error: Option<StartupError>,
    crash: Option<crash::Crash>,
}

#[derive(Serialize, Clone)]
pub struct Line {
    pub source: &'static str,
    pub text: String,
}

#[derive(Default)]
struct Active {
    #[cfg(windows)]
    native_stop: Option<std::os::windows::io::OwnedHandle>,
    #[cfg(windows)]
    native_shortcuts: Option<crate::native_shortcuts::Channel>,
    kind: Option<Kind>,
    cancelled: bool,
}

#[derive(Clone, Default)]
pub struct Runner {
    active: Arc<Mutex<Active>>,
    pub(crate) history: Arc<Mutex<crate::diagnostics::History>>,
}

pub(crate) use crate::platform::{command, ensure_nvprofile, run_nvprofile_elevated};
#[cfg(all(test, windows))]
use crate::platform::{nvprofile_probe, ps_single_quote};

#[cfg(all(test, windows))]
mod tests_contract;

#[cfg(test)]
mod tests_evidence;
#[cfg(all(test, windows))]
mod tests_launch;
#[cfg(test)]
mod tests_preparation;

#[cfg(all(test, target_os = "linux"))]
mod tests_linux;

/// The Play command for a VIrage benchmark: the same environment and core
/// arguments as Play, without saving settings or reserving the runner.
#[cfg(windows)]
pub(crate) fn benchmark_command(mut config: Config) -> Result<Command> {
    config.validate()?;
    let ctx = LaunchContext::new(&mut config, Kind::Play)?;
    let root = runtime_dir(&config.paths.larp_exe)?;
    let hardware = crate::hardware::detect();
    configure_for_vendor(&mut config, Kind::Play, hardware.vendor_id)?;
    if native::chosen(&config, Kind::Play) {
        let any_radeon = config::custom_env(&config.launch.custom_env)?
            .iter()
            .any(|(name, value)| name == native::ANY_RADEON && value == "1");
        if let Some(why) = native::refused(&hardware.arch, &hardware.os, any_radeon) {
            anyhow::bail!(why);
        }
        native::ensure_ready(&root, false, || Ok(()), crate::cpu::incompatibility)?;
        return plan::planned_with_writes(&ctx, &config, &root, Kind::Play, false, false);
    }
    planned(&ctx, &config, &root, Kind::Play, false)
}
