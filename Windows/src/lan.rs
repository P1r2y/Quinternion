//! Bounded transport for the shared LAN protocol. No room key or book is stored here.
use std::{
    collections::HashMap,
    io::{Read, Write},
    net::{Ipv4Addr, Shutdown, SocketAddrV4, TcpListener, TcpStream},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use windows_sys::Win32::NetworkManagement::IpHelper::{GetAdaptersInfo, IP_ADAPTER_INFO};

const BAD: &str = "局域网地址无效";
const BUSY: &str = "请求繁忙";
const FAILED: &str = "局域网连接中断";
const MAX: usize = 24 * 1024 * 1024;
type Result<T> = std::result::Result<T, &'static str>;

fn allowed(ip: Ipv4Addr) -> bool {
    ip.is_private() || (ip == Ipv4Addr::LOCALHOST && std::env::var_os("NOVEL_TEST_DATA").is_some())
}
fn addresses() -> Vec<String> {
    let mut out = Vec::new();
    let mut size = 0u32;
    // SAFETY: the adapter and address chains belong to the aligned backing buffer,
    // which is kept alive, stationary and unmodified throughout traversal.
    unsafe {
        GetAdaptersInfo(std::ptr::null_mut(), &mut size);
        if size > 0 && size < 4 * 1024 * 1024 {
            let count = (size as usize).div_ceil(std::mem::size_of::<IP_ADAPTER_INFO>());
            let mut data = vec![IP_ADAPTER_INFO::default(); count];
            let mut ptr = data.as_mut_ptr();
            if GetAdaptersInfo(ptr, &mut size) == 0 {
                while let Some(adapter) = ptr.as_ref() {
                    let mut row = Some(&adapter.IpAddressList);
                    while let Some(entry) = row {
                        let ip: String = entry
                            .IpAddress
                            .String
                            .iter()
                            .take_while(|v| **v != 0)
                            .map(|v| *v as u8 as char)
                            .collect();
                        if ip.parse::<Ipv4Addr>().is_ok_and(|a| a.is_private())
                            && !out.contains(&ip)
                        {
                            out.push(ip);
                        }
                        row = entry.Next.as_ref();
                    }
                    ptr = adapter.Next;
                }
            }
        }
    }
    if allowed(Ipv4Addr::LOCALHOST) {
        out.insert(0, "127.0.0.1".into());
    }
    out
}

#[derive(Default)]
struct Connections {
    listening: Option<Arc<TcpListener>>,
    sockets: HashMap<String, (TcpStream, Instant)>,
    next: u64,
    epoch: u64,
}
#[derive(Default)]
pub struct Lan(Arc<Mutex<Connections>>);

fn frame(mut stream: TcpStream, data: String, limit: usize) -> Result<String> {
    if data.len() > MAX || limit > MAX {
        return Err(BAD);
    }
    stream
        .set_write_timeout(Some(Duration::from_secs(10)))
        .map_err(|_| FAILED)?;
    stream
        .set_read_timeout(Some(Duration::from_secs(if limit <= 1024 {
            5
        } else {
            18
        })))
        .map_err(|_| FAILED)?;
    if !data.is_empty() {
        stream
            .write_all(&(data.len() as u32).to_be_bytes())
            .map_err(|_| FAILED)?;
        stream.write_all(data.as_bytes()).map_err(|_| FAILED)?;
    }
    if limit == 0 {
        return Ok(String::new());
    }
    let mut header = [0u8; 4];
    stream.read_exact(&mut header).map_err(|_| FAILED)?;
    let n = u32::from_be_bytes(header) as usize;
    if n == 0 || n > limit {
        return Err(FAILED);
    }
    let mut bytes = vec![0; n];
    let deadline = Instant::now() + Duration::from_secs(20);
    for part in bytes.chunks_mut(16384) {
        if Instant::now() > deadline {
            return Err(FAILED);
        }
        stream.read_exact(part).map_err(|_| FAILED)?;
    }
    String::from_utf8(bytes).map_err(|_| FAILED)
}

fn operate(
    state: &Mutex<Connections>,
    op: &str,
    address: &str,
    slot: &str,
    data: String,
    limit: usize,
) -> Result<String> {
    let lock = || state.lock().map_err(|_| FAILED);
    match op {
        "addresses" => return Ok(addresses().join(",")),
        "listen" => {
            let ip = address.parse::<Ipv4Addr>().map_err(|_| BAD)?;
            if !allowed(ip) {
                return Err(BAD);
            }
            let server = TcpListener::bind((ip, 0)).map_err(|_| FAILED)?;
            server.set_nonblocking(true).map_err(|_| FAILED)?;
            let actual = server.local_addr().map_err(|_| FAILED)?.to_string();
            let mut s = lock()?;
            if s.listening.is_some() {
                return Err(BUSY);
            }
            s.listening = Some(Arc::new(server));
            return Ok(actual);
        }
        "stop" => {
            let mut s = lock()?;
            s.epoch += 1;
            for (_, (sock, _)) in s.sockets.drain() {
                let _ = sock.shutdown(Shutdown::Both);
            }
            s.listening = None;
            return Ok(String::new());
        }
        "drop" => {
            if let Some((sock, _)) = lock()?.sockets.remove(slot) {
                let _ = sock.shutdown(Shutdown::Both);
            }
            return Ok(String::new());
        }
        "io" => {
            let stream = lock()?
                .sockets
                .get(slot)
                .ok_or(FAILED)?
                .0
                .try_clone()
                .map_err(|_| FAILED)?;
            return frame(stream, data, limit);
        }
        "connect" | "accept" => (),
        _ => return Err(BAD),
    }
    let epoch = lock()?.epoch;
    let stream = if op == "accept" {
        let server = lock()?.listening.clone().ok_or(FAILED)?;
        // A disconnected network adapter must not strand a blocking accept.
        let (stream, peer) = loop {
            if lock()?.epoch != epoch {
                return Err(FAILED);
            }
            match server.accept() {
                Ok(pair) => break pair,
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(16))
                }
                Err(_) => return Err(FAILED),
            }
        };
        stream.set_nonblocking(false).map_err(|_| FAILED)?;
        if !matches!(peer.ip(),std::net::IpAddr::V4(ip) if allowed(ip)) {
            return Err(BAD);
        }
        stream
    } else {
        let endpoint = address.parse::<SocketAddrV4>().map_err(|_| BAD)?;
        if !allowed(*endpoint.ip()) || endpoint.port() < 1024 {
            return Err(BAD);
        }
        TcpStream::connect_timeout(&endpoint.into(), Duration::from_secs(5)).map_err(|_| FAILED)?
    };
    let mut s = lock()?;
    if s.epoch != epoch {
        return Err(FAILED);
    }
    s.sockets.retain(|_, (stream, opened)| {
        if opened.elapsed().as_secs() < 45 {
            return true;
        }
        let _ = stream.shutdown(Shutdown::Both);
        false
    });
    if s.sockets.len() >= 24 {
        return Err(BUSY);
    }
    stream.set_nodelay(true).map_err(|_| FAILED)?;
    s.next += 1;
    let id = s.next.to_string();
    s.sockets.insert(id.clone(), (stream, Instant::now()));
    Ok(id)
}

#[tauri::command]
pub async fn lan(
    state: tauri::State<'_, Lan>,
    op: String,
    address: String,
    slot: String,
    data: String,
    limit: usize,
) -> Result<String> {
    let shared = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        operate(&shared, &op, &address, &slot, data, limit)
    })
    .await
    .map_err(|_| FAILED)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_endpoints_and_bounds_frames() {
        let state = Mutex::new(Connections::default());
        for address in ["0.0.0.0", "203.0.113.1", "[::]", "host.invalid"] {
            assert_eq!(
                operate(&state, "listen", address, "", String::new(), 0),
                Err(BAD)
            );
        }
        for address in [
            "10.0.0.1:80",
            "192.168.2.3:0",
            "example.org:9000",
            "203.0.113.1:4000",
        ] {
            assert_eq!(
                operate(&state, "connect", address, "", String::new(), 0),
                Err(BAD)
            );
        }
        let server = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let mut client = TcpStream::connect(server.local_addr().unwrap()).unwrap();
        let (stream, _) = server.accept().unwrap();
        client.write_all(&4096u32.to_be_bytes()).unwrap();
        assert_eq!(frame(stream, String::new(), 256), Err(FAILED));
    }
}
