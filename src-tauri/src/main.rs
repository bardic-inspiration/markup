#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;
mod cli;
mod files;

use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() {
    let launch = cli::Launch::from_env();
    let headless = launch.headless;
    if headless {
        cli::attach_console();
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(launch)
        .manage(bridge::Bridge::default())
        .invoke_handler(tauri::generate_handler![
            cli::launch,
            cli::finish,
            files::read_file,
            files::write_file,
            files::remove_file,
            files::list_files,
            files::kind_of,
            files::home,
            bridge::bridge_start,
            bridge::bridge_send,
        ])
        .setup(move |app| {
            // A command-line run uses the same page in a window that is never shown,
            // so there is one implementation of every export.
            WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Markup")
                .inner_size(1440.0, 900.0)
                .min_inner_size(720.0, 480.0)
                .visible(!headless)
                .focused(!headless)
                .skip_taskbar(headless)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Markup could not start")
        .run(|_, event| {
            if let tauri::RunEvent::Exit = event {
                bridge::forget();
            }
        });
}
