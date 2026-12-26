//! Per-installation preferences. Only the native folder picker supplies a new
//! directory. The renderer can neither name a file nor read arbitrary paths.
use crate::{Core, PROFILE};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    ptr, slice,
    sync::Mutex,
};
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
};

const LIMIT: usize = 4 * 1024 * 1024;
const ENCRYPTED_LIMIT: usize = LIMIT + 16384;
const STORAGE: &str = "agent.storage";
const CONFIG: &str = "agent.config";
const SETTINGS: &str = "settings";
const LOCATION: &str = "location";
const DATA: &str = "metrics";
static ACCESS: Mutex<()> = Mutex::new(());
type Result<T> = std::result::Result<T, &'static str>;

pub(crate) fn data_root(work: &Path) -> PathBuf {
    if std::env::var_os("NOVEL_TEST_DATA").is_some() {
        work.to_owned()
    } else {
        work.parent().unwrap_or(work).to_owned()
    }
}

fn filename(dir: &Path, kind: &str) -> PathBuf {
    dir.join(format!("{PROFILE}.{kind}.dpapi"))
}

// Existing connection credentials use cloud::protect (16 KiB). Protect the
// larger outer envelope separately, binding it to its edition and purpose.
fn crypt(mut bytes: Vec<u8>, kind: &str, seal: bool) -> Result<Vec<u8>> {
    if bytes.is_empty() || bytes.len() > if seal { LIMIT } else { ENCRYPTED_LIMIT } {
        return Err(STORAGE);
    }
    let mut salt = format!("{PROFILE}:v1:{kind}").into_bytes();
    let blob = |data: &mut [u8]| CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_mut_ptr(),
    };
    let input = blob(&mut bytes);
    let entropy = blob(&mut salt);
    let mut out = CRYPT_INTEGER_BLOB::default();
    // SAFETY: Both inputs remain alive through the synchronous call. DPAPI
    // allocates the output with LocalAlloc. Copy it and free it exactly once.
    unsafe {
        let ok = if seal {
            CryptProtectData(
                &input,
                ptr::null(),
                &entropy,
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                &entropy,
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out,
            )
        };
        if ok == 0 || out.pbData.is_null() {
            return Err(STORAGE);
        }
        let result = slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData.cast());
        Ok(result)
    }
}

fn inspect(value: &Value) -> Result<()> {
    match value {
        Value::Object(fields) => {
            for (key, child) in fields {
                let name = key.to_ascii_lowercase().replace(['_', '-'], "");
                match name.as_str() {
                    "key" | "token" | "apikey" | "agentkey" | "searchkey" | "secret"
                    | "password" | "authorization" | "accesstoken" | "refreshtoken" => {
                        return Err(CONFIG)
                    }
                    "auth" => {
                        // Only agent_seal can supply a credential with this binding.
                        let bytes = child
                            .as_array()
                            .filter(|a| !a.is_empty() && a.len() <= 16384)
                            .ok_or(CONFIG)?;
                        let sealed = bytes
                            .iter()
                            .map(|b| b.as_u64().and_then(|n| u8::try_from(n).ok()).ok_or(CONFIG))
                            .collect::<Result<Vec<_>>>()?;
                        let raw = crate::cloud::protect(sealed, false).map_err(|_| CONFIG)?;
                        let provider: Value = serde_json::from_slice(&raw).map_err(|_| CONFIG)?;
                        if !provider["agent_key"].is_string()
                            || provider["agent_url"] != value["url"]
                            || provider["kind"] != value["kind"]
                        {
                            return Err(CONFIG);
                        }
                    }
                    _ => inspect(child)?,
                }
            }
        }
        Value::Array(items) => {
            for child in items {
                inspect(child)?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn validate(text: &str) -> Result<()> {
    if text.len() > LIMIT {
        return Err("agent.limit");
    }
    let value: Value = serde_json::from_str(text).map_err(|_| CONFIG)?;
    if !value.is_object() {
        return Err(CONFIG);
    }
    inspect(&value)
}

pub(crate) fn read(path: &Path, kind: &str) -> Result<Option<String>> {
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(STORAGE),
    };
    if !meta.is_file() || meta.len() > ENCRYPTED_LIMIT as u64 {
        return Err(STORAGE);
    }
    let mut bytes = Vec::new();
    File::open(path)
        .and_then(|file| {
            file.take(ENCRYPTED_LIMIT as u64 + 1)
                .read_to_end(&mut bytes)
        })
        .map_err(|_| STORAGE)?;
    let text = String::from_utf8(crypt(bytes, kind, false)?).map_err(|_| STORAGE)?;
    if kind == LOCATION {
        if !Path::new(&text).is_absolute() {
            return Err(STORAGE);
        }
    } else {
        validate(&text).map_err(|_| STORAGE)?;
    }
    Ok(Some(text))
}

// An existing destination must first be a valid document of the same kind.
// New files are created exclusively. Updates replace the old file only once
// the synced staging copy has been read and authenticated successfully.
pub(crate) fn write(path: &Path, kind: &str, value: &str, previous: Option<&str>) -> Result<()> {
    if previous == Some(value) {
        return Ok(());
    }
    let encrypted = crypt(value.as_bytes().to_vec(), kind, true)?;
    let pending = if previous.is_some() {
        path.with_extension(format!("pending-{}", std::process::id()))
    } else {
        path.to_owned()
    };
    let mut file = File::create_new(&pending).map_err(|_| STORAGE)?;
    let result = (|| {
        file.write_all(&encrypted)
            .and_then(|_| file.sync_all())
            .map_err(|_| STORAGE)?;
        drop(file);
        if read(&pending, kind)?.as_deref() != Some(value) {
            return Err(STORAGE);
        }
        if previous.is_some() {
            if read(path, kind)?.as_deref() != previous {
                return Err(STORAGE);
            }
            fs::rename(&pending, path).map_err(|_| STORAGE)?;
        }
        Ok(())
    })();
    if result.is_err() {
        // Only this invocation's newly created staging file is disposable.
        let _ = fs::remove_file(&pending);
    }
    result
}

fn operation(
    work: &Path,
    root: &Path,
    action: &str,
    value: Option<&str>,
    picked: Option<PathBuf>,
) -> Result<Value> {
    let _guard = ACCESS.lock().map_err(|_| STORAGE)?;
    let home = root.join(SETTINGS);
    let stats = root.join("agent-data");
    if action == "load" {
        for dir in [
            work.join("backups"),
            home.clone(),
            stats.clone(),
            root.join("cache").join("images"),
        ] {
            fs::create_dir_all(dir).map_err(|_| STORAGE)?;
        }
    }
    let input = match action {
        "save" | "pick" | "reset" | "data_save" => {
            let text = value.ok_or(CONFIG)?;
            validate(text)?;
            Some(text)
        }
        "load" | "data_load" | "options_read" | "options_folder" | "options_write" | "options_image" => None,
        _ => return Err(CONFIG),
    };
    let data = matches!(action, "data_load" | "data_save");
    if data {
        fs::create_dir_all(&stats).map_err(|_| STORAGE)?;
        let path = filename(&stats, DATA);
        let old = read(&path, DATA)?;
        if let Some(text) = input {
            write(&path, DATA, text, old.as_deref())?;
        }
        return Ok(json!({"location":stats,"custom":false,"value":input.or(old.as_deref())}));
    }
    fs::create_dir_all(&home).map_err(|_| STORAGE)?;
    let pointer = filename(&home, LOCATION);
    let saved = read(&pointer, LOCATION)?;
    let current = saved
        .as_ref()
        .map(PathBuf::from)
        .unwrap_or_else(|| home.clone());
    if action.starts_with("options_") {
        return crate::options::operation(&current, action, value);
    }
    let dir = match action {
        "pick" => match picked {
            Some(dir) => dir,
            None => {
                return Ok(
                    json!({"location":current,"custom":current!=home,"value":input,"cancelled":true}),
                )
            }
        },
        "reset" => home.clone(),
        _ => current,
    };
    if !dir.is_absolute() || !dir.is_dir() {
        return Err(STORAGE);
    }
    let path = filename(&dir, SETTINGS);
    let old = read(&path, SETTINGS)?;
    // Re-selecting a valid directory restores that copy. Reset explicitly
    // migrates current settings home. Neither operation removes old copies.
    let text = if action == "pick" {
        old.as_deref().or(input)
    } else {
        input.or(old.as_deref())
    };
    if let Some(value) = text {
        if action != "load" {
            write(&path, SETTINGS, value, old.as_deref())?;
        }
    }
    if matches!(action, "pick" | "reset") {
        write(
            &pointer,
            LOCATION,
            dir.to_str().ok_or(STORAGE)?,
            saved.as_deref(),
        )?;
    }
    Ok(json!({"location":dir,"custom":dir!=home,"value":text}))
}

#[tauri::command]
pub async fn agent_settings(
    core: tauri::State<'_, Core>,
    action: String,
    value: Option<String>,
) -> std::result::Result<Value, String> {
    let work = std::path::absolute(&core.dir).map_err(|_| STORAGE)?;
    let root = data_root(&work);
    let picked = if action == "pick" {
        if value.as_ref().is_none_or(|s| s.len() > LIMIT) {
            return Err(if value.is_none() {
                CONFIG
            } else {
                "agent.limit"
            }
            .into());
        }
        rfd::AsyncFileDialog::new()
            .pick_folder()
            .await
            .map(|f| f.path().to_path_buf())
    } else {
        None
    };
    tauri::async_runtime::spawn_blocking(move || {
        operation(&work, &root, &action, value.as_deref(), picked)
    })
    .await
    .map_err(|_| STORAGE)?
    .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sandbox(name: &str, test: impl FnOnce(&Path)) {
        let dir = std::env::temp_dir().join(format!(
            "qi-settings-{}-{name}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        test(&dir);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn wallpaper_replacements_are_verified_and_confined_to_the_active_settings_folder() {
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        use sha2::{Digest, Sha256};
        sandbox("wallpaper", |root| {
            let work = root.join("work");
            let dir = root.join("settings");
            let call = |action: &str, value: Option<&str>| operation(&work, root, action, value, None);
            let write = |previous: Value, content: &str, image: &str| {
                let args = json!({"previous":previous,"content":content,"image":image}).to_string();
                call("options_write", Some(&args))
            };
            let entry = |bytes: &[u8]| {
                let name = format!("qi-bg-{}.webp", hex::encode(Sha256::digest(bytes)));
                let content = json!({"appearance.backgroundImage":name}).to_string();
                (name, content, STANDARD.encode(bytes))
            };
            let (first, one, a) = entry(b"RIFF0000WEBP-first");
            let (second, two, b) = entry(b"RIFF0000WEBP-second");
            assert!(call("options_image", Some("../setting.json")).is_err());
            assert!(write(Value::Null, &one, &b).is_err());
            assert!(!dir.join(&first).exists());
            write(Value::Null, &one, &a).unwrap();
            assert_eq!(call("options_image", Some(&first)).unwrap(), a);
            assert!(write(Value::Null, &two, &b).is_err());
            assert!(!dir.join(&second).exists());
            fs::write(dir.join(&second), b"local file").unwrap();
            assert!(write(json!(one), &two, &b).is_err());
            assert_eq!(fs::read(dir.join(&second)).unwrap(), b"local file");
            assert_eq!(fs::read_to_string(dir.join("setting.json")).unwrap(), one);
            fs::remove_file(dir.join(&second)).unwrap();
            write(json!(one), &two, &b).unwrap();
            assert!(!dir.join(&first).exists());
            fs::write(dir.join(&second), b"changed externally").unwrap();
            assert!(call("options_image", Some(&second)).is_err());
            write(json!(two), "{}", "").unwrap();
            assert_eq!(fs::read(dir.join(&second)).unwrap(), b"changed externally");
        });
    }

    #[test]
    fn editable_settings_are_separate_and_never_overwrite_external_edits() {
        sandbox("options", |root| {
            let work=root.join("work");
            let call = |action: &str, value: Option<&str>| operation(&work, root, action, value, None);
            let protected=r#"{"version":1}"#;
            call("save",Some(protected)).unwrap();
            assert_eq!(call("options_read",None).unwrap()["value"],Value::Null);
            let first=r#"{"history.perChapter":8,"appearance.transparency":30}"#;
            let write=|previous:Value,content:&str|{
                let args=json!({"previous":previous,"content":content}).to_string();
                call("options_write",Some(&args))
            };
            write(Value::Null,first).unwrap();
            let path=root.join("settings").join("setting.json");
            assert_eq!(fs::read_to_string(&path).unwrap(),first);
            assert_eq!(call("load",None).unwrap()["value"],protected);
            assert!(write(json!(first),r#"{"agent.key":"bad"}"#).is_err());
            fs::write(&path,"{broken").unwrap();
            assert_eq!(write(json!(first),"{}").unwrap_err(),"settings.changed");
            assert_eq!(call("options_read",None).unwrap()["value"],"{broken");
            write(json!("{broken"),"{}").unwrap();
            assert_eq!(call("options_read",None).unwrap()["value"],"{}");
            let selected=root.join("custom");
            fs::create_dir(&selected).unwrap();
            operation(&work,root,"pick",Some(protected),Some(selected.clone())).unwrap();
            assert_eq!(call("options_read",None).unwrap()["value"],Value::Null);
            write(Value::Null,first).unwrap();
            assert_eq!(fs::read_to_string(selected.join("setting.json")).unwrap(),first);
            assert_eq!(fs::read_to_string(path).unwrap(),"{}");
        });
    }

    #[test]
    fn prepares_folders_and_keeps_statistics_independent() {
        sandbox("directories", |root| {
            let work = root.join("work");
            let call = |action, value| operation(&work, root, action, value, None);
            assert_eq!(call("load", None).unwrap()["value"], Value::Null);
            for rel in ["work/backups", "settings", "agent-data", "cache/images"] {
                assert!(root.join(rel).is_dir());
            }
            let metrics = r#"{"models":[],"sum":{"tokens":4}}"#;
            call("data_save", Some(metrics)).unwrap();
            call("save", Some("{}")).unwrap();
            assert_eq!(call("load", None).unwrap()["value"], "{}");
            assert_eq!(call("data_load", None).unwrap()["value"], metrics);
            let data = filename(&root.join("agent-data"), DATA);
            assert_eq!(read(&data, SETTINGS), Err(STORAGE));
            assert_eq!(read(&data, LOCATION), Err(STORAGE));
            assert!(call("data_save", None).is_err());
            assert!(call("unknown", Some("{}")).is_err());
        });
    }

    #[test]
    fn verifies_credentials_and_roundtrips_large_encrypted_profiles() {
        sandbox("profile", |root| {
            let url = "https://example.org/v1/responses";
            let auth =
                crate::agent::agent_seal(url.into(), "synthetic-only".into(), "responses".into())
                    .unwrap();
            let mut cfg = json!({"version":1,"profile":{"name":"synthetic-profile","avatar":"A".repeat(64000)},
                "agent":{"api":{"url":url,"kind":"responses","auth":auth},"search":null}});
            let call = |action, value| operation(root, root, action, value, None);
            let text = cfg.to_string();
            call("save", Some(&text)).unwrap();
            let bytes = fs::read(filename(&root.join(SETTINGS), SETTINGS)).unwrap();
            assert!(!String::from_utf8_lossy(&bytes).contains("synthetic-profile"));
            cfg["agent"]["api"]["url"] = json!("https://other.example.org");
            assert_eq!(validate(&cfg.to_string()), Err(CONFIG));
            for invalid in [
                "null",
                "[]",
                "",
                r#"{"token":"raw"}"#,
                r#"{"agent":{"api":{"auth":"raw"}}}"#,
                r#"{"agent":{"api":{"auth":[1,2]}}}"#,
            ] {
                assert_eq!(call("save", Some(invalid)), Err(CONFIG));
            }
            assert_eq!(call("save", None), Err(CONFIG));
            assert_eq!(validate(&"a".repeat(LIMIT + 1)), Err("agent.limit"));
            assert_eq!(call("load", None).unwrap()["value"], text);
        });
    }

    #[test]
    fn folder_switch_copies_restores_and_preserves_unrelated_files() {
        sandbox("switch", |root| {
            let other = root.join("设置副本");
            let bad = root.join("other");
            fs::create_dir(&other).unwrap();
            fs::create_dir(&bad).unwrap();
            let foreign = filename(&bad, SETTINGS);
            fs::write(&foreign, b"unrelated").unwrap();
            let call = |action, value, picked| operation(root, root, action, value, picked);
            let a = r#"{"name":"first"}"#;
            let b = r#"{"name":"next"}"#;
            call("save", Some(a), None).unwrap();
            assert_eq!(call("pick", Some(a), None).unwrap()["cancelled"], true);
            assert_eq!(call("load", None, None).unwrap()["custom"], false);
            call("pick", Some(a), Some(other.clone())).unwrap();
            assert_eq!(call("load", None, None).unwrap()["location"], json!(other));
            assert_eq!(call("load", None, None).unwrap()["value"], a);
            call("save", Some(b), None).unwrap();
            assert_eq!(call("pick", Some(b), Some(bad)), Err(STORAGE));
            assert_eq!(fs::read(foreign).unwrap(), b"unrelated");
            assert_eq!(call("load", None, None).unwrap()["value"], b);
            assert_eq!(call("reset", Some(b), None).unwrap()["custom"], false);
            assert_eq!(call("load", None, None).unwrap()["value"], b);
            call("save", Some(a), None).unwrap();
            assert_eq!(call("pick", Some(a), Some(other)).unwrap()["value"], b);
            assert_eq!(call("load", None, None).unwrap()["value"], b);
        });
    }

    #[test]
    fn failed_switch_keeps_the_pointer_and_offline_storage_can_reset() {
        sandbox("offline", |root| {
            let active = root.join("active");
            let blocked = root.join("blocked");
            fs::create_dir(&active).unwrap();
            fs::create_dir(&blocked).unwrap();
            let call = |action, value, picked| operation(root, root, action, value, picked);
            call("pick", Some("{}"), Some(active.clone())).unwrap();
            let pending = filename(&root.join(SETTINGS), LOCATION)
                .with_extension(format!("pending-{}", std::process::id()));
            fs::write(&pending, b"unrelated").unwrap();
            assert_eq!(call("pick", Some("{}"), Some(blocked)), Err(STORAGE));
            assert_eq!(call("load", None, None).unwrap()["location"], json!(active));
            assert_eq!(fs::read(&pending).unwrap(), b"unrelated");
            fs::remove_file(pending).unwrap();
            fs::rename(&active, root.join("detached")).unwrap();
            assert_eq!(call("load", None, None), Err(STORAGE));
            assert_eq!(call("reset", Some("{}"), None).unwrap()["custom"], false);
            assert_eq!(call("load", None, None).unwrap()["value"], "{}");
        });
    }
}
