//! Sign-in through the system browser. The service sends the browser back to a
//! one-time listener on this computer, and the web side checks what it brought.

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread::sleep;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

const TIMEOUT: Duration = Duration::from_secs(5 * 60);
const SERVICES: [&str; 3] = [
    "https://openrouter.ai/",
    "https://auth.openai.com/",
    "https://byciwvigiakzbxnphuzz.supabase.co/auth/v1/authorize?",
];
const PAGE: &str = "<!doctype html><meta charset=utf-8><title>Helpmi</title>\
<body style='font:17px system-ui;text-align:center;padding-top:20vh'>\
<h1>Go back to Helpmi</h1><p>You can close this tab.</p>";

/// Counts sign-ins. A waiting one stops when the number moves on.
#[derive(Default)]
pub struct SignIns(AtomicU64);

#[derive(serde::Serialize)]
pub struct Callback {
    port: u16,
    query: String,
}

/// Opens `url`, with `__PORT__` replaced by the listener's port, and waits for the browser to come back.
#[tauri::command]
pub async fn browser_sign_in(app: AppHandle, url: String) -> Result<Callback, String> {
    if !SERVICES.iter().any(|service| url.starts_with(service)) {
        return Err("Unknown sign-in service.".into());
    }
    let attempt = app.state::<SignIns>().0.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn_blocking(move || {
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        app.opener()
            .open_url(url.replace("__PORT__", &port.to_string()), None::<&str>)
            .map_err(|_| "Could not open your browser.")?;
        let cancelled = || app.state::<SignIns>().0.load(Ordering::SeqCst) != attempt;
        let query = wait_for_callback(&listener, Instant::now() + TIMEOUT, cancelled)?;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_focus();
        }
        Ok(Callback { port, query })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel_sign_in(sign_ins: State<SignIns>) {
    sign_ins.0.fetch_add(1, Ordering::SeqCst);
}

fn wait_for_callback(
    listener: &TcpListener,
    deadline: Instant,
    cancelled: impl Fn() -> bool,
) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    loop {
        if cancelled() {
            return Err("Sign-in was cancelled.".into());
        }
        if Instant::now() > deadline {
            return Err("Sign-in took too long. Try again.".into());
        }
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(query) = answer(stream) {
                    return Ok(query);
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => sleep(Duration::from_millis(100)),
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Replies to one request. Browsers also ask for icons and open spare connections, which are not the callback.
fn answer(mut stream: TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(1))).ok()?;
    let mut request = Vec::new();
    let mut buffer = [0; 4096];
    while !request.windows(4).any(|w| w == b"\r\n\r\n") && request.len() < 64 * 1024 {
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(n) => request.extend_from_slice(&buffer[..n]),
        }
    }
    let request = String::from_utf8_lossy(&request);
    let query = request
        .strip_prefix("GET /auth/callback?")
        .and_then(|rest| rest.split_once(" HTTP/"))
        .map(|(query, _)| query.to_owned());
    let (status, body) = if query.is_some() { ("200 OK", PAGE) } else { ("404 Not Found", "") };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    query
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get(port: u16, path: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(stream, "GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
        let mut reply = String::new();
        stream.read_to_string(&mut reply).unwrap();
        reply
    }

    #[test]
    fn returns_the_callback_query_and_ignores_other_requests() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            drop(TcpStream::connect(("127.0.0.1", port)).unwrap());
            assert!(get(port, "/favicon.ico").starts_with("HTTP/1.1 404"));
            assert!(get(port, "/auth/callback?code=a%20b&state=c").contains("Go back to Helpmi"));
        });
        let deadline = Instant::now() + Duration::from_secs(10);
        assert_eq!(wait_for_callback(&listener, deadline, || false).unwrap(), "code=a%20b&state=c");
        browser.join().unwrap();
    }

    #[test]
    fn stops_when_cancelled_or_late() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let later = Instant::now() + Duration::from_secs(10);
        assert!(wait_for_callback(&listener, later, || true).unwrap_err().contains("cancelled"));
        let past = Instant::now() - Duration::from_secs(1);
        assert!(wait_for_callback(&listener, past, || false).unwrap_err().contains("too long"));
    }
}
