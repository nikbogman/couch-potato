//! The H96 Bluetooth remote (VID 2B54, PID 1600) on Windows. Its d-pad, OK and Back arrive as consumer-page HID codes
//! that Windows ignores, so they are read from the remote's consumer collection and typed as the keys the app already
//! handles (arrows, Enter, Escape). Home arrives as Browser Home: it is taken as a hotkey, which also stops Windows
//! opening the browser, and shows or hides this window. Volume and mute already work in Windows and are left alone.

use std::{thread, time::{Duration, Instant}};
use tauri::{AppHandle, Manager};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY};

const VID: u16 = 0x2B54;
const PID: u16 = 0x1600;
const BACK: u16 = 0x224; // AC Back; the ⌫ button sends it too

/// Consumer-page usage -> key. Read off the remote on 2026-11-29.
fn key_for(usage: u16) -> Option<VIRTUAL_KEY> {
    Some(match usage {
        0x40 | 0x41 => VK_RETURN, // OK (one of the two is OK; the other was an extra press while mapping)
        0x42 => VK_UP,
        0x43 => VK_DOWN,
        0x44 => VK_LEFT,
        0x45 => VK_RIGHT,
        0x9C => VK_PRIOR, // P^: the app jumps a page
        0x9D => VK_NEXT,  // Pv
        _ => return None,
    })
}

pub fn start(app: AppHandle) {
    thread::spawn(move || hotkey(app));
    // The remote sleeps and reconnects; when it isn't there, look again shortly.
    thread::spawn(|| loop {
        let _ = read();
        thread::sleep(Duration::from_secs(3));
    });
}

fn read() -> Result<(), Box<dyn std::error::Error>> {
    let api = hidapi::HidApi::new()?;
    let info = api
        .device_list()
        .find(|d| d.vendor_id() == VID && d.product_id() == PID && d.usage_page() == 0x0C)
        .ok_or("remote not connected")?;
    let dev = info.open_device(&api)?;
    let mut buf = [0u8; 16];
    let mut held: Option<(VIRTUAL_KEY, Instant)> = None;
    let mut last_repeat = Instant::now();
    loop {
        // Reports are [report id, usage lo, usage hi, ..]; usage 0 is the release.
        let n = dev.read_timeout(&mut buf, 40)?;
        if n >= 3 {
            if let Some((k, _)) = held.take() {
                send(k, false);
            }
            let usage = u16::from_le_bytes([buf[1], buf[2]]);
            if usage == BACK {
                back();
            } else if let Some(k) = key_for(usage) {
                send(k, true);
                held = Some((k, Instant::now()));
                last_repeat = Instant::now();
            }
        } else if let Some((k, since)) = held {
            // A held arrow repeats like a keyboard's; OK doesn't.
            if k != VK_RETURN && since.elapsed() > Duration::from_millis(400) && last_repeat.elapsed() > Duration::from_millis(90) {
                send(k, true);
                last_repeat = Instant::now();
            }
        }
    }
}

/// Back is Escape, the app's (and Windows') back. The page decides what it means: an open menu closes first, and only on the
/// home screen with nothing open does it leave for the desktop (it hides this window itself).
fn back() {
    send(VK_ESCAPE, true);
    send(VK_ESCAPE, false);
}

fn hotkey(app: AppHandle) {
    unsafe {
        if RegisterHotKey(None, 1, MOD_NOREPEAT, VK_BROWSER_HOME.0 as u32).is_err() {
            return;
        }
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            if msg.message == WM_HOTKEY {
                toggle(&app);
            }
        }
    }
}

/// Home: bring the app up full screen, or back to the desktop when it is already in front.
fn toggle(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
        hide(&w);
    } else {
        show(app);
    }
}

/// Back to the desktop. The page hears it first, so a playing video pauses.
pub fn hide(w: &tauri::WebviewWindow) {
    let _ = w.eval("dispatchEvent(new Event('couch-hide'))");
    let _ = w.set_fullscreen(false);
    let _ = w.hide();
}

pub fn show(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_fullscreen(true); // TV mode covers the screen; the player's own "full screen" only hides its bands
    // Windows only lets the process behind the last input take the foreground: an Alt tap makes that us.
    send(VK_MENU, true);
    send(VK_MENU, false);
    let _ = w.set_focus();
}

fn send(vk: VIRTUAL_KEY, down: bool) {
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if matches!(vk, VK_UP | VK_DOWN | VK_LEFT | VK_RIGHT | VK_PRIOR | VK_NEXT) {
        flags |= KEYEVENTF_EXTENDEDKEY;
    }
    if !down {
        flags |= KEYEVENTF_KEYUP;
    }
    let input = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
    };
    unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) };
}
