//! The connector bridge: newline-delimited JSON over TCP, on the loopback address only.
//!
//! This side does framing and access control. What the messages mean is decided by the
//! page (`src/shell/link.ts`). See `connectors/PROTOCOL.md`.
//!
//! The port and a fresh token are written to `~/.markup/bridge.json`. A caller has to be
//! able to read that file to get in, and a connection whose first line is not a valid
//! hello is dropped, which also turns away web pages poking at local ports.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// Longest accepted line. A pose is under 2 KB.
const MAX_LINE: u64 = 1 << 20;

#[derive(Default)]
pub struct Bridge {
    peers: Mutex<HashMap<u32, TcpStream>>,
    port: Mutex<Option<u16>>,
    next: AtomicU32,
}

#[derive(Clone, Serialize)]
struct Line {
    peer: u32,
    /// None when the peer has gone.
    text: Option<String>,
}

fn address_file() -> Option<std::path::PathBuf> {
    crate::files::home_dir().map(|d| d.join("bridge.json"))
}

#[tauri::command]
pub fn bridge_start(app: AppHandle, bridge: State<'_, Bridge>) -> Result<u16, String> {
    let mut port = bridge.port.lock().unwrap();
    if let Some(p) = *port {
        return Ok(p);
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|e| e.to_string())?;
    let p = listener.local_addr().map_err(|e| e.to_string())?.port();

    let mut raw = [0u8; 24];
    getrandom::fill(&mut raw).map_err(|e| e.to_string())?;
    let token: String = raw.iter().map(|b| format!("{b:02x}")).collect();
    publish(p, &token).map_err(|e| e.to_string())?;

    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (app, token) = (app.clone(), token.clone());
            std::thread::spawn(move || serve(app, stream, &token));
        }
    });
    *port = Some(p);
    Ok(p)
}

#[tauri::command]
pub fn bridge_send(bridge: State<'_, Bridge>, peer: u32, text: String) -> bool {
    match bridge.peers.lock().unwrap().get_mut(&peer) {
        Some(stream) => stream.write_all(format!("{text}\n").as_bytes()).is_ok(),
        None => false,
    }
}

fn publish(port: u16, token: &str) -> std::io::Result<()> {
    let Some(path) = address_file() else { return Ok(()) };
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let body = json!({ "protocol": 1, "port": port, "token": token, "pid": std::process::id() });
    options.open(path)?.write_all(body.to_string().as_bytes())
}

/// Remove the address file on exit, unless a newer instance has replaced it.
pub fn forget() {
    let Some(path) = address_file() else { return };
    let Ok(text) = std::fs::read_to_string(&path) else { return };
    let ours = serde_json::from_str::<Value>(&text)
        .is_ok_and(|v| v["pid"].as_u64() == Some(std::process::id() as u64));
    if ours {
        let _ = std::fs::remove_file(path);
    }
}

fn read_line(reader: &mut impl BufRead) -> Option<String> {
    let mut line = String::new();
    let n = reader.by_ref().take(MAX_LINE).read_line(&mut line).ok()?;
    (n > 0 && line.ends_with('\n')).then(|| line.trim_end().to_owned())
}

/// A valid first line is `{"type":"hello","token":"..."}`.
fn is_hello(line: &str, token: &str) -> bool {
    serde_json::from_str::<Value>(line)
        .is_ok_and(|v| v["type"] == "hello" && v["token"].as_str() == Some(token))
}

fn serve(app: AppHandle, stream: TcpStream, token: &str) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let Ok(writer) = stream.try_clone() else { return };
    let _ = writer.set_write_timeout(Some(Duration::from_secs(5)));
    let mut reader = BufReader::new(stream);

    let Some(hello) = read_line(&mut reader).filter(|l| is_hello(l, token)) else { return };
    let _ = reader.get_ref().set_read_timeout(None);

    let bridge = app.state::<Bridge>();
    let peer = bridge.next.fetch_add(1, Ordering::Relaxed);
    bridge.peers.lock().unwrap().insert(peer, writer);

    let mut next = Some(hello);
    while let Some(text) = next {
        if app.emit("bridge", Line { peer, text: Some(text) }).is_err() {
            break;
        }
        next = read_line(&mut reader);
    }
    bridge.peers.lock().unwrap().remove(&peer);
    let _ = app.emit("bridge", Line { peer, text: None });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn hello_needs_the_token() {
        assert!(is_hello(r#"{"type":"hello","token":"abc"}"#, "abc"));
        assert!(!is_hello(r#"{"type":"hello","token":"abd"}"#, "abc"));
        assert!(!is_hello(r#"{"type":"hello"}"#, "abc"));
        assert!(!is_hello("POST / HTTP/1.1", "abc"));
    }

    #[test]
    fn lines_are_bounded_and_complete() {
        assert_eq!(read_line(&mut Cursor::new("{}\r\nrest")).as_deref(), Some("{}"));
        assert_eq!(read_line(&mut Cursor::new("cut off")), None);
        assert_eq!(read_line(&mut Cursor::new(vec![b'a'; MAX_LINE as usize + 5])), None);
    }
}
