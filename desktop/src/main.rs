#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod remote;

use tauri::{webview::PageLoadEvent, Manager};

// A window around the deployed app: deploys reach the TV as they do in a browser. The app finds `__TAURI__`
// and makes this window fullscreen itself, which (unlike the browser's fullscreen) needs no press on the TV.
// `--hidden` (the sign-in start) loads the app out of sight; the remote's Home brings it up.
fn main() {
    let hidden = std::env::args().any(|a| a == "--hidden");
    tauri::Builder::default()
        // A second start (Start menu, taskbar) shows the running window instead of a second copy reading the remote.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| remote::show(app)))
        .setup(move |app| {
            if !hidden {
                if let Some(splash) = app.get_webview_window("splash") {
                    let _ = splash.show();
                }
            }
            remote::start(app.handle().clone());
            Ok(())
        })
        // Closing (Alt+F4) hides instead, so the remote's Home still finds the app.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if let Some(w) = window.app_handle().get_webview_window(window.label()) {
                    if w.label() == "main" {
                        api.prevent_close();
                        remote::hide(&w);
                    }
                }
            }
        })
        // The splash (local, instant) shows while the hidden main window loads the app; then they swap, with no blank flash.
        .on_page_load(move |webview, payload| {
            if webview.label() == "main" && payload.event() == PageLoadEvent::Finished {
                if let Some(splash) = webview.app_handle().get_webview_window("splash") {
                    let _ = splash.close();
                    if !hidden {
                        let _ = webview.window().show();
                        let _ = webview.window().set_focus();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("couch potato failed to start");
}
