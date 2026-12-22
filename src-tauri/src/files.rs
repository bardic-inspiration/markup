//! File access for the page. Paths are plain OS paths; relative ones resolve against
//! the directory the app was started from, so the command line behaves as expected.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};

type Result<T> = std::result::Result<T, String>;

fn explain<T>(path: &Path, r: std::io::Result<T>) -> Result<T> {
    r.map_err(|e| format!("{}: {e}", path.display()))
}

#[tauri::command(async)]
pub fn read_file(path: PathBuf) -> Result<Response> {
    explain(&path, fs::read(&path)).map(Response::new)
}

/// The body is the file's bytes; the path travels percent-encoded in a header.
#[tauri::command(async)]
pub fn write_file(request: Request<'_>) -> Result<()> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("write_file expects raw bytes".into());
    };
    let header = request.headers().get("x-path").and_then(|v| v.to_str().ok());
    let path = PathBuf::from(decode(header.ok_or("write_file needs an x-path header")?)?);
    if let Some(parent) = path.parent() {
        explain(parent, fs::create_dir_all(parent))?;
    }
    // Write beside the target, then swap, so a crash never leaves half a file.
    let mut name = path.file_name().ok_or("write_file needs a file name")?.to_os_string();
    name.push(".part");
    let part = path.with_file_name(name);
    explain(&part, fs::write(&part, bytes))?;
    explain(&path, fs::rename(&part, &path))
}

#[tauri::command(async)]
pub fn remove_file(path: PathBuf) -> Result<()> {
    match fs::remove_file(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        r => explain(&path, r),
    }
}

/// Every file under `path`, relative, with forward slashes.
#[tauri::command(async)]
pub fn list_files(path: PathBuf) -> Result<Vec<String>> {
    let mut found = Vec::new();
    let mut queue = vec![path.clone()];
    while let Some(dir) = queue.pop() {
        for entry in explain(&dir, fs::read_dir(&dir))? {
            let entry = explain(&dir, entry)?;
            let kind = explain(&dir, entry.file_type())?;
            if kind.is_dir() {
                queue.push(entry.path());
            } else if let Ok(relative) = entry.path().strip_prefix(&path) {
                let parts: Vec<_> = relative.iter().map(|p| p.to_string_lossy()).collect();
                found.push(parts.join("/"));
            }
        }
    }
    found.sort();
    Ok(found)
}

#[tauri::command(async)]
pub fn kind_of(path: PathBuf) -> &'static str {
    match fs::metadata(&path) {
        Ok(m) if m.is_dir() => "folder",
        Ok(_) => "file",
        Err(_) => "none",
    }
}

/// `~/.markup`: preferences, palette and the connector address.
pub fn home_dir() -> Option<PathBuf> {
    std::env::home_dir().map(|h| h.join(".markup"))
}

#[tauri::command]
pub fn home() -> Option<PathBuf> {
    home_dir()
}

fn decode(s: &str) -> Result<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3).ok_or("bad path encoding")?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::decode;

    #[test]
    fn decodes_paths() {
        assert_eq!(decode("C%3A%5Cr%C3%A9vis%C3%A9%20a.json").unwrap(), "C:\\révisé a.json");
        assert!(decode("%2").is_err());
        assert!(decode("%zz").is_err());
    }
}
