//! Command-line launch. Arguments are parsed by the page (`src/core/commands.ts`);
//! this side only decides whether to show a window, and prints the result.

use serde::Serialize;
use std::io::Write;
use tauri::{AppHandle, State};

/// First arguments that run without a window. Anything else is a file to open.
const COMMANDS: [&str; 7] = ["export", "merge", "help", "--help", "-h", "version", "--version"];

#[derive(Clone, Serialize)]
pub struct Launch {
    pub args: Vec<String>,
    pub headless: bool,
}

impl Launch {
    pub fn from_env() -> Self {
        let args: Vec<String> = std::env::args_os()
            .skip(1)
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        let headless = args.first().is_some_and(|a| COMMANDS.contains(&a.as_str()));
        Launch { args, headless }
    }
}

#[tauri::command]
pub fn launch(state: State<'_, Launch>) -> Launch {
    state.inner().clone()
}

#[tauri::command]
pub fn finish(app: AppHandle, code: i32, out: String, err: String) {
    if !out.is_empty() {
        let _ = writeln!(std::io::stdout(), "{out}");
    }
    if !err.is_empty() {
        let _ = writeln!(std::io::stderr(), "{err}");
    }
    let _ = std::io::stdout().flush();
    app.exit(code);
}

/// Release builds on Windows have no console of their own; borrow the caller's.
pub fn attach_console() {
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Console::{AttachConsole, ATTACH_PARENT_PROCESS};
        AttachConsole(ATTACH_PARENT_PROCESS);
    }
}
