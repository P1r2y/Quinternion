//! Built-in writing assistant. The model never selects a network destination.
use crate::cloud::{protect, Cloud};
use reqwest::{Client, Url};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::Emitter;

type Cancel = Box<dyn FnOnce() + Send>;
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String, Cancel>>);

// Use a separate encoding from collaboration credentials. An API key cannot
// be replayed through cloud_request or substituted into a different provider.
#[derive(Serialize, Deserialize)]
struct Provider {
    agent_url: String,
    agent_key: String,
    kind: String,
}
fn endpoint(url: &str) -> Result<Url, String> {
    let parsed = Url::parse(url).map_err(|_| "agent.address")?;
    let local = matches!(parsed.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
    if url.len() > 2048
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.fragment().is_some()
        || parsed.query().is_some()
        || !(parsed.scheme() == "https" || (local && parsed.scheme() == "http"))
    {
        return Err("agent.address".into());
    }
    Ok(parsed)
}
#[tauri::command]
pub fn agent_seal(url: String, token: String, kind: String) -> Result<Vec<u8>, String> {
    endpoint(&url)?;
    if !matches!(kind.as_str(), "chat" | "responses" | "search")
        || token.len() > 4096
        || !token.bytes().all(|b| b.is_ascii_graphic())
    {
        return Err("agent.config".into());
    }
    let cfg = Provider {
        agent_url: url,
        agent_key: token,
        kind,
    };
    protect(serde_json::to_vec(&cfg).map_err(|_| "agent.config")?, true)
}

#[derive(Deserialize)]
pub struct Request {
    url: String,
    kind: String,
    ticket: String,
    #[serde(default)]
    auth: Vec<u8>,
    #[serde(default)]
    body: String,
    #[serde(default)]
    meta: String,
}
async fn transmit(
    http: Client,
    window: tauri::WebviewWindow,
    input: Request,
) -> Result<String, String> {
    let url = endpoint(&input.url)?;
    if !matches!(input.kind.as_str(), "chat" | "responses" | "search") {
        return Err("agent.config".into());
    }
    let request = {
        if input.body.len() > if input.kind == "search" { 524288 } else { 12 * 1024 * 1024 } {
            return Err("agent.limit".into());
        }
        let sealed = protect(input.auth, false).map_err(|_| "agent.config")?;
        let cfg: Provider = serde_json::from_slice(&sealed).map_err(|_| "agent.config")?;
        if cfg.agent_url != input.url || cfg.kind != input.kind {
            return Err("agent.config".into());
        }
        let mut req = if input.meta.is_empty() {
            http.post(url)
                .header("Content-Type", "application/json")
                .body(input.body)
        } else {
            if cfg.kind == "search" || !matches!(input.meta.as_str(), "models" | "magpie/quotas") {
                return Err("agent.config".into());
            }
            let base = input
                .url
                .strip_suffix("/responses")
                .or_else(|| input.url.strip_suffix("/chat/completions"))
                .ok_or("agent.address")?;
            http.get(endpoint(&format!("{}/{}", base, input.meta))?)
        };
        if !cfg.agent_key.is_empty() {
            req = req.bearer_auth(cfg.agent_key);
        }
        req
    };
    // A generation can be actively streaming long after the old two-minute
    // deadline. The renderer cancels stalled jobs separately via agent_cancel.
    let generation = input.kind != "search" && input.meta.is_empty();
    let mut response = request
        .timeout(Duration::from_secs(if generation { 15 * 60 } else { 120 }))
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "agent.timeout"
            } else {
                "agent.network"
            }
        })?;
    if !response.status().is_success() {
        return Err(format!("agent.http.{}", response.status().as_u16()));
    }
    let mut data = Vec::new();
    let mut cursor = 0;
    let mut tick = Instant::now();
    // SSE framing and output-item snapshots can dwarf the actual answer.
    let limit = (if generation { 8 } else { 2 }) * 1024 * 1024;
    while let Some(chunk) = response.chunk().await.map_err(|e| {
        if e.is_timeout() { "agent.timeout" } else { "agent.network" }
    })? {
        if data.len() + chunk.len() > limit {
            return Err("agent.limit".into());
        }
        data.extend_from_slice(&chunk);
        if generation && tick.elapsed() >= Duration::from_millis(45) {
            let bytes = &data[cursor..];
            let valid = match std::str::from_utf8(bytes) {
                Ok(s) => s,
                Err(e) if e.error_len().is_none() => {
                    std::str::from_utf8(&bytes[..e.valid_up_to()]).unwrap_or("")
                }
                _ => return Err("agent.invalid".into()),
            };
            if !valid.is_empty() {
                let _ = window.emit("agent:chunk", (&input.ticket, valid));
                cursor += valid.len();
            }
            tick = Instant::now();
        }
    }
    String::from_utf8(data).map_err(|_| "agent.invalid".into())
}

#[tauri::command]
pub async fn agent_request(
    cloud: tauri::State<'_, Cloud>,
    jobs: tauri::State<'_, Jobs>,
    window: tauri::WebviewWindow,
    input: Request,
) -> Result<String, String> {
    let key = input.ticket.clone();
    if key.len() > 64 || key.is_empty() {
        return Err("agent.config".into());
    }
    let job = {
        let mut pending = jobs.0.lock().map_err(|_| "agent.busy")?;
        if pending.len() >= 8 || pending.contains_key(&key) {
            return Err("agent.busy".into());
        }
        let job = tauri::async_runtime::spawn(transmit(cloud.0.clone(), window, input));
        let cancel = job.inner().abort_handle();
        pending.insert(key.clone(), Box::new(move || cancel.abort()));
        job
    };
    let result = job.await;
    jobs.0.lock().map_err(|_| "agent.busy")?.remove(&key);
    result.map_err(|_| "agent.cancelled")?
}

#[tauri::command]
pub fn agent_cancel(jobs: tauri::State<'_, Jobs>, ticket: String) {
    if let Ok(mut pending) = jobs.0.lock() {
        if let Some(cancel) = pending.remove(&ticket) {
            cancel();
        }
    }
}

#[tauri::command]
pub fn agent_link(url: String) -> Result<(), String> {
    let dest = Url::parse(&url).map_err(|_| "agent.address")?;
    if dest.scheme() != "https"
        || dest.host_str().is_none()
        || !dest.username().is_empty()
        || dest.password().is_some()
        || url.len() > 2048
    {
        return Err("agent.address".into());
    }
    open::that(dest.as_str()).map_err(|_| "agent.address".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn provider_boundaries() {
        for value in [
            "https://example.com/v1/chat/completions",
            "http://127.0.0.1:9000/v1/responses",
        ] {
            assert!(endpoint(value).is_ok());
        }
        for value in [
            "file:///bad",
            "https://user:pw@example.org",
            "http://example.org",
            "https://example.org?key=a",
            "https://example.org#path",
        ] {
            assert!(endpoint(value).is_err());
        }
        assert!(agent_seal("https://example.org".into(), "a\nb".into(), "chat".into()).is_err());
    }
}
