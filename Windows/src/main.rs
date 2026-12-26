#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod cloud;
mod agent;
mod agent_settings;
mod options;
mod agent_files;
mod image_cache;
mod lan;
mod archives;
#[cfg(feature="input-ui")]
mod input_ui;
mod fonts;
mod storage;
mod updates;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use storage::{LocalStore, Patch};
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

struct Core {
    store: Arc<Mutex<Option<LocalStore>>>,
    dir: PathBuf,
    closing: AtomicBool,
}
const TITLE: &str = if cfg!(feature = "ui-preview") { "Quinternion Preview" } else { "Quinternion" };

const PROFILE: &str = if cfg!(feature = "ui-preview") { "Quinternion Preview" } else { "Quinternion" };

fn work_dir() -> PathBuf {
    std::env::var_os("NOVEL_TEST_DATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            let appdata = std::env::var_os("APPDATA").expect("APPDATA");
            PathBuf::from(appdata).join(PROFILE).join("work")
        })
}
#[tauri::command]
async fn work_load(core: tauri::State<'_, Core>) -> Result<Value, String> {
    let slot = core.store.clone();
    let dir = core.dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut slot = slot.lock().map_err(|_| "存储繁忙")?;
        if slot.is_none() {
            *slot = Some(LocalStore::open(&dir)?);
        }
        slot.as_ref().unwrap().load()
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn work_save(core: tauri::State<'_, Core>, patch: Patch) -> Result<Value, String> {
    save_work(core, move || Ok(patch)).await
}

#[tauri::command]
async fn work_save_bulk(
    core: tauri::State<'_, Core>,
    request: tauri::ipc::Request<'_>,
) -> Result<Value, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(data) if data.len() <= 150 * 1024 * 1024 => data.clone(),
        _ => return Err("记录无效".into()),
    };
    save_work(core, move || storage::decode_patch(&bytes)).await
}

async fn save_work(
    core: tauri::State<'_, Core>,
    parse: impl FnOnce() -> Result<Patch, String> + Send + 'static,
) -> Result<Value, String> {
    let slot = core.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let patch = parse()?;
        let mut slot = slot.lock().map_err(|_| "存储繁忙")?;
        let revision = slot.as_mut().ok_or("尚未打开作品")?.save(patch)?;
        Ok(json!({"revision":revision}))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn work_recovery(core: tauri::State<'_, Core>, state: Value) -> Result<(), String> {
    let slot = core.store.clone();
    tauri::async_runtime::spawn_blocking(move || {
        slot.lock()
            .map_err(|_| "存储繁忙")?
            .as_ref()
            .ok_or("尚未打开作品")?
            .recovery(&state)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn work_archive(core: tauri::State<'_, Core>, action:String, id:Option<i64>, keep:Option<usize>) -> Result<Value,String> {
    let dir=core.dir.clone();
    tauri::async_runtime::spawn_blocking(move || archives::archive(&dir,&action,id,keep.unwrap_or(12)).map_err(|e|e.to_string()))
        .await.map_err(|e|e.to_string())?
}
#[tauri::command]
async fn work_folder(core: tauri::State<'_, Core>) -> Result<(), String> {
    let dir = core.dir.clone();
    tauri::async_runtime::spawn_blocking(move || open::that(dir).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}
#[derive(Deserialize)]
struct Export {
    content: String,
    filename: String,
    #[serde(rename = "type")]
    kind: String,
}
#[tauri::command]
async fn work_export(request: Export) -> Result<bool, String> {
    let ext = match request.kind.as_str() {
        "json" | "json+gzip" => "json",
        "qbook" => "qbook",
        "md" => "md",
        "svg" => "svg",
        _ => "txt",
    };
    let filename = Path::new(&request.filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("作品");
    let target = if std::env::var_os("NOVEL_TEST_DATA").is_some() {
        if let Some(path) = std::env::var_os("NOVEL_TEST_EXPORT") {
            Some(PathBuf::from(path))
        } else {
            rfd::AsyncFileDialog::new()
                .set_file_name(filename)
                .add_filter(ext, &[ext])
                .save_file()
                .await
                .map(|p| p.path().to_path_buf())
        }
    } else {
        rfd::AsyncFileDialog::new()
            .set_file_name(filename)
            .add_filter(ext, &[ext])
            .save_file()
            .await
            .map(|p| p.path().to_path_buf())
    };
    let Some(target) = target else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        // Keep the original destination intact on cancellation or I/O failure.
        let nonce=chrono::Utc::now().timestamp_nanos_opt().ok_or("导出失败")?;
        let temp=target.with_file_name(format!(".quinternion-{nonce}.part"));
        let mut file=std::fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|e|e.to_string())?;
        let save=|| -> std::io::Result<()> {
            if matches!(request.kind.as_str(),"qbook" | "json+gzip") {
                let mut decoder=base64::read::DecoderReader::new(request.content.as_bytes(),&base64::engine::general_purpose::STANDARD);
                if request.kind=="json+gzip" {
                    use std::io::Read;
                    // Transfer large JSON through WebView2 in a compressed envelope.
                    // Always write ordinary UTF-8 JSON to the selected file.
                    const LIMIT:u64=150*1024*1024;
                    let mut source=flate2::read::GzDecoder::new(decoder).take(LIMIT+1);
                    if std::io::copy(&mut source,&mut file)?>LIMIT {
                        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData,"文件过大"));
                    }
                }else{std::io::copy(&mut decoder,&mut file)?;}
            }else{file.write_all(request.content.as_bytes())?;}
            file.sync_all()?;
            drop(file);
            std::fs::rename(&temp,&target)
        };
        if let Err(err)=save(){let _=std::fs::remove_file(&temp);return Err(err.to_string());}
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
fn ui_scale(window: tauri::WebviewWindow, percent:u16) -> Result<(), String> {
    window.set_zoom(percent.clamp(80,140) as f64 / 100.).map_err(|e| e.to_string())
}
#[tauri::command]
fn window_action(window: tauri::WebviewWindow, action: String) -> Result<(), String> {
    match action.as_str() {
        "minimize" => window.minimize(),
        "maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        "close" => window.close(),
        "english" => window.set_title("Quinternion"),
        "chinese" => window.set_title("五纸帖"),
        "drag" => window.start_dragging(),
        _ => return Err("操作无效".into()),
    }
    .map_err(|e| e.to_string())
}
#[tauri::command]
fn window_flushed(
    window: tauri::WebviewWindow,
    core: tauri::State<'_, Core>,
) -> Result<(), String> {
    core.closing.store(true, Ordering::SeqCst);
    window.close().map_err(|e| e.to_string())
}

fn main() {
    let test = std::env::var_os("NOVEL_TEST_DATA").is_some();
    let dir = work_dir();
    let core = Core {
        store: Arc::new(Mutex::new(None)),
        dir: dir.clone(),
        closing: AtomicBool::new(false),
    };
    let mut builder = tauri::Builder::default();
    if !test {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }));
    }
    builder
        .manage(core)
        .manage(updates::Updates::default())
        .manage(cloud::Cloud::new())
        .manage(agent::Jobs::default())
        .manage(lan::Lan::default())
        .invoke_handler(tauri::generate_handler![
            updates::update_check,
            updates::update_download,
            updates::update_install,
            fonts::system_fonts,
            lan::lan,
            agent::agent_seal,
            agent_settings::agent_settings,
            image_cache::image_cache,
            agent_files::agent_files,
            agent::agent_request,
            agent::agent_cancel,
            agent::agent_link,
            cloud::cloud_seal,
            cloud::cloud_request,
            work_load,
            work_save,
            work_save_bulk,
            work_recovery,
            work_folder,
            work_archive,
            work_export,
            window_action,
            ui_scale,
            window_flushed
        ])
        .setup(move |app| {
            let profile = if test {
                dir.join("webview")
            } else {
                dir.parent().unwrap().join("webview")
            };
            let mut window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title(TITLE)
                    .general_autofill_enabled(false)
                    .inner_size(1440.0, 960.0)
                    .min_inner_size(940.0, 640.0)
                    .decorations(false)
                    .transparent(true)
                    .disable_drag_drop_handler()
                    .data_directory(profile)
                    .visible(!test)
                    .focused(!test)
                    .on_navigation(|url| {
                        url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
                    });
            if test {
                window = window.position(-3000.0, 50.0);
            }
            let window = window.build()?;
            #[cfg(feature="input-ui")]
            input_ui::attach();
            if test {
                let _ = window.show();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(feature="input-ui")]
            if matches!(event,tauri::WindowEvent::Destroyed) {
                input_ui::detach();
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let core = window.state::<Core>();
                if !core.closing.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.emit("work:flush", ());
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("无法启动五纸帖");
}
