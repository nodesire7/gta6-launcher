// Windows launcher plumbing.

pub(crate) mod dll_search;

/// Tao sets ICON_SMALL only. Supply the taskbar and Alt+Tab icon directly
/// from the same multi-size resource that Explorer shows for the executable.
pub(crate) fn set_taskbar_icon(window: &tauri::WebviewWindow) {
    use windows::{
        Win32::{
            Foundation::{HWND, LPARAM, WPARAM},
            System::LibraryLoader::GetModuleHandleW,
            UI::WindowsAndMessaging::{ICON_BIG, LoadIconW, SendMessageW, WM_SETICON},
        },
        core::PCWSTR,
    };

    let Ok(hwnd) = window.hwnd() else { return };
    let resource = tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID;
    // SAFETY: called on the UI thread immediately after creating the window.
    // LoadIconW takes a MAKEINTRESOURCE identifier and returns a shared icon
    // owned by the process module for its lifetime.
    unsafe {
        let Ok(module) = GetModuleHandleW(None) else { return };
        let name = PCWSTR(resource as usize as *const u16);
        let Ok(icon) = LoadIconW(Some(module.into()), name) else { return };
        SendMessageW(
            HWND(hwnd.0),
            WM_SETICON,
            Some(WPARAM(ICON_BIG as usize)),
            Some(LPARAM(icon.0 as isize)),
        );
    }
}
