use crate::gbt_roster::Car;
use std::ffi::OsString;
use std::fmt::Write;
use std::fs;
use std::io;
use std::os::windows::{ffi::OsStringExt, process::CommandExt};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::time::{SystemTime, UNIX_EPOCH};
use windows_sys::Win32::System::LibraryLoader::{GetModuleFileNameW, GetModuleHandleW};

fn field(text: &str) -> String {
    text.replace(['\t', '\r', '\n'], " ")
}

pub(super) fn row(output: &mut String, id: usize, house: &str, slot: &str, car: Option<&Car>) {
    let _ = writeln!(
        output,
        "{id}\t{}\t{}\t{}\t{}",
        field(house),
        field(slot),
        car.map_or_else(|| "空位".into(), |c| field(&c.name)),
        if car.is_some_and(|c| c.active) {
            "个人载具"
        } else {
            ""
        }
    );
}

fn executable() -> io::Result<PathBuf> {
    let name: Vec<_> = "GBTGarage.dll\0".encode_utf16().collect();
    let module = unsafe { GetModuleHandleW(name.as_ptr()) };
    if module.is_null() {
        return Err(io::Error::last_os_error());
    }
    let mut path = vec![0u16; 32768];
    let len = unsafe { GetModuleFileNameW(module, path.as_mut_ptr(), path.len() as u32) } as usize;
    if len == 0 || len >= path.len() {
        return Err(io::Error::last_os_error());
    }
    Ok(PathBuf::from(OsString::from_wide(&path[..len])).with_file_name("GBTGarageDisplay.exe"))
}

struct Session {
    child: Child,
    dir: PathBuf,
    last: String,
}
impl Drop for Session {
    fn drop(&mut self) {
        if self.child.try_wait().ok().flatten().is_none() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
        clean(&self.dir);
    }
}
fn clean(dir: &Path) {
    let _ = fs::remove_file(dir.join("next"));
    let _ = fs::remove_file(dir.join("roster"));
    let _ = fs::remove_dir(dir);
}
fn publish(dir: &Path, frame: &str) -> io::Result<()> {
    let next = dir.join("next");
    fs::write(&next, frame)?;
    fs::rename(next, dir.join("roster"))
}

#[derive(Default)]
pub(super) struct Board(Option<Session>);
impl Board {
    pub(super) fn close(&mut self) {
        self.0 = None;
    }
    pub(super) fn is_open(&self) -> bool {
        self.0.is_some()
    }
    pub(super) fn reap(&mut self) -> bool {
        if self
            .0
            .as_mut()
            .is_some_and(|s| matches!(s.child.try_wait(), Ok(Some(_))))
        {
            self.close();
            return true;
        }
        false
    }
    pub(super) fn show(
        &mut self,
        mode: &str,
        message: &str,
        selected: Option<usize>,
        rows: &str,
        open: bool,
    ) -> io::Result<()> {
        if let Some(s) = &mut self.0 {
            if s.child.try_wait()?.is_some() {
                self.close();
            }
        }
        let frame = format!(
            "{}\t{}\t{}\n{rows}",
            field(mode),
            field(message),
            selected.map_or_else(String::new, |n| n.to_string())
        );
        if let Some(s) = &mut self.0 {
            if frame != s.last {
                publish(&s.dir, &frame)?;
                s.last = frame;
            }
        } else if open {
            let exe = executable()?;
            let pid = std::process::id();
            let stamp = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!("GBTGarageDisplay-{pid}-{stamp}"));
            fs::create_dir(&dir)?;
            let child = publish(&dir, &frame).and_then(|()| {
                Command::new(exe)
                    .arg(pid.to_string())
                    .arg(dir.join("roster"))
                    .creation_flags(0x08000000)
                    .spawn()
            });
            match child {
                Ok(child) => {
                    self.0 = Some(Session {
                        child,
                        dir,
                        last: frame,
                    })
                }
                Err(e) => {
                    clean(&dir);
                    return Err(e);
                }
            }
        }
        Ok(())
    }
}

#[link(name = "user32")]
unsafe extern "system" {
    fn GetAsyncKeyState(vk: i32) -> i16;
}
pub(super) struct ToggleKey {
    config: Option<PathBuf>,
    next_read: std::time::Instant,
    vk: Option<u8>,
    held: bool,
}
impl ToggleKey {
    pub(super) fn new() -> Self {
        let config = executable()
            .ok()
            .and_then(|p| Some(p.parent()?.parent()?.join("menyooConfig.ini")));
        Self {
            config,
            next_read: std::time::Instant::now(),
            vk: None,
            held: false,
        }
    }
    fn configured(src: &str) -> Option<u8> {
        let mut settings = false;
        for line in src.lines() {
            let line = line.trim_start_matches('\u{feff}').trim();
            if line.starts_with('[') {
                settings = line.eq_ignore_ascii_case("[settings]");
            } else if settings
                && let Some((key, value)) = line.split_once('=')
                && key.trim().eq_ignore_ascii_case("open_key")
            {
                let value = value.split([';', '#']).next()?.trim();
                let number = match value
                    .strip_prefix("0x")
                    .or_else(|| value.strip_prefix("0X"))
                {
                    Some(hex) => u8::from_str_radix(hex, 16).ok(),
                    None => value.parse().ok(),
                };
                return number.filter(|n| *n != 0);
            }
        }
        None
    }
    pub(super) fn pressed(&mut self) -> bool {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetForegroundWindow, GetWindowThreadProcessId,
        };
        let now = std::time::Instant::now();
        if now >= self.next_read {
            self.next_read = now + std::time::Duration::from_secs(1);
            if let Some(text) = self
                .config
                .as_ref()
                .and_then(|p| fs::read_to_string(p).ok())
            {
                self.vk = Self::configured(&text);
            }
        }
        let Some(vk) = self.vk else {
            return false;
        };
        let down = unsafe { GetAsyncKeyState(i32::from(vk)) < 0 };
        let edge = down && !self.held;
        self.held = down;
        if !edge {
            return false;
        }
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        }
        // Ctrl + the menu key reloads configuration rather than toggling the menu.
        pid == std::process::id() && unsafe { GetAsyncKeyState(0x11) >= 0 }
    }
}

#[cfg(test)]
mod tests {
    use super::ToggleKey;
    #[test]
    fn reads_the_active_menu_binding() {
        assert_eq!(
            ToggleKey::configured("[other]\nopen_key=12\n[settings]\nopen_key=0x77\n"),
            Some(119)
        );
        assert_eq!(
            ToggleKey::configured("[settings]\nopen_key=118 ; saved"),
            Some(118)
        );
        assert_eq!(ToggleKey::configured("[other]\nopen_key=118"), None);
    }
}
