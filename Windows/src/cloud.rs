use flate2::{write::GzEncoder, Compression};
use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::{ptr, slice, time::Duration};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
};

pub struct Cloud(pub Client);

impl Cloud {
    pub fn new() -> Self {
        let http = Client::builder()
            .redirect(Policy::none())
            .connect_timeout(Duration::from_secs(7))
            .timeout(Duration::from_secs(90))
            .pool_max_idle_per_host(3)
            .tcp_nodelay(true)
            .build()
            .expect("无法初始化网络");
        Self(http)
    }
}

#[derive(Serialize, Deserialize)]
struct Account {
    url: String,
    token: String,
}

// Protect the endpoint together with the bearer token, so a modified project
// cannot redirect a saved credential to another server.
pub(crate) fn protect(mut input: Vec<u8>, seal: bool) -> Result<Vec<u8>, String> {
    if input.is_empty() || input.len() > 16384 {
        return Err("连接信息无效".into());
    }
    let data = CRYPT_INTEGER_BLOB {
        cbData: input.len() as u32,
        pbData: input.as_mut_ptr(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: DPAPI reads the input during this call only. It returns a buffer
    // allocated by Windows, copied here and freed exactly once via LocalFree.
    unsafe {
        let ok = if seal {
            CryptProtectData(
                &data,
                ptr::null(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &data,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return Err("请重新输入连接码".into());
        }
        let bytes = slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData.cast());
        Ok(bytes)
    }
}

#[tauri::command]
pub fn cloud_seal(url: String, token: String) -> Result<Vec<u8>, String> {
    let parsed = Url::parse(url.trim()).map_err(|_| "请输入完整的服务器地址")?;
    let local = matches!(parsed.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
    if !(parsed.scheme() == "https" || (local && parsed.scheme() == "http"))
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || url.len() > 1024
    {
        return Err("请使用 HTTPS 地址".into());
    }
    if !(32..=256).contains(&token.len())
        || !token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
    {
        return Err("连接码格式无效".into());
    }
    let account = Account {
        url: parsed.as_str().trim_end_matches('/').into(),
        token,
    };
    protect(
        serde_json::to_vec(&account).map_err(|_| "连接信息无效")?,
        true,
    )
}

#[tauri::command]
pub async fn cloud_request(
    cloud: tauri::State<'_, Cloud>,
    auth: Vec<u8>,
    action: String,
    body: String,
    compress: Option<bool>,
) -> Result<String, String> {
    if !matches!(
        action.as_str(),
        "info" | "init" | "sync" | "watch" | "presence" | "images"
    ) {
        return Err("请求无效".into());
    }
    let account: Account =
        serde_json::from_slice(&protect(auth, false)?).map_err(|_| "连接信息无效")?;
    let endpoint = format!("{}/v1/{}", account.url, action);
    let mut request = cloud
        .0
        .post(endpoint)
        .bearer_auth(account.token)
        .header("Content-Type", "application/json");
    // A stalled announcement must not hold newer cursor positions behind a
    // long sync timeout. Watch and manuscript transfers keep their own budget.
    if action == "presence" {
        request = request.timeout(Duration::from_secs(6));
    }
    // Avoid compressing the frequent small edits. Offload large snapshots so
    // they don't delay the network runtime or the window event loop.
    if compress.unwrap_or(false) && body.len() >= 4096 {
        let payload = tauri::async_runtime::spawn_blocking(move || {
            let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
            encoder.write_all(body.as_bytes())?;
            encoder.finish()
        })
        .await
        .map_err(|_| "压缩中断")?
        .map_err(|_| "压缩失败")?;
        request = request.header("Content-Encoding", "gzip").body(payload);
    } else {
        request = request.body(body);
    }
    let mut response = request.send().await.map_err(|err| {
        if err.is_timeout() {
            "连接超时"
        } else {
            "无法连接服务器"
        }
    })?;
    if !response.status().is_success() {
        return Err(match response.status().as_u16() {
            401 | 403 => "连接码无效",
            404 => "请检查服务地址",
            409 => "云端作品已更换，请重新连接",
            413 => "作品超出服务容量",
            400 | 422 => "服务器拒绝了无效数据",
            429 => "请求过于频繁",
            423 => "设备已暂停",
            _ => "同步服务暂不可用",
        }
        .into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "传输中断")? {
        if bytes.len() + chunk.len() > 192 * 1024 * 1024 {
            return Err("作品超出服务容量".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    String::from_utf8(bytes).map_err(|_| "服务响应无效".into())
}
