//! The editable file contains only non-secret, explicitly supported preferences.
//! Its directory comes from the same native picker as the protected profile.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::Path,
};

const LIMIT: usize = 128 * 1024;
const IMAGE_LIMIT: usize = 4 * 1024 * 1024;
const IMAGE: &str = "appearance.backgroundImage";
const STORAGE: &str = "agent.storage";
const INVALID: &str = "settings.invalid";
const STALE: &str = "settings.changed";
type Result<T> = std::result::Result<T, &'static str>;

fn image_hash(name: &str) -> Result<&str> {
    name.strip_prefix("qi-bg-")
        .and_then(|s| s.strip_suffix(".webp"))
        .filter(|s| s.len() == 64 && s.bytes().all(|c| matches!(c,b'0'..=b'9'|b'a'..=b'f')))
        .ok_or(INVALID)
}

fn picture(dir: &Path, name: &str) -> Result<Option<Vec<u8>>> {
    let hash = image_hash(name)?;
    let path = dir.join(name);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Ok(meta) if meta.is_file() && meta.len() <= IMAGE_LIMIT as u64 => {}
        _ => return Err(STORAGE),
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|_| STORAGE)?
        .take(IMAGE_LIMIT as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| STORAGE)?;
    if !crate::image_cache::valid(&bytes, hash) {
        return Err(STORAGE);
    }
    Ok(Some(bytes))
}

// Image names are content-addressed. Never overwrite an existing file, and
// retire only the previously referenced, verified copy after JSON commits.
fn prepare(dir: &Path, name: &str, encoded: Option<&str>) -> Result<bool> {
    let hash = image_hash(name)?;
    if picture(dir, name)?.is_some() {
        return Ok(false);
    }
    let src = encoded
        .filter(|s| s.len() <= IMAGE_LIMIT.div_ceil(3) * 4)
        .ok_or(INVALID)?;
    let bytes = STANDARD.decode(src).map_err(|_| INVALID)?;
    if !crate::image_cache::valid(&bytes, hash) {
        return Err(INVALID);
    }
    let path = dir.join(name);
    let mut f = fs::File::create_new(&path).map_err(|_| STORAGE)?;
    let result = f.write_all(&bytes).and_then(|_| f.sync_all());
    drop(f);
    if result.is_err() || !matches!(picture(dir, name), Ok(Some(_))) {
        let _ = fs::remove_file(path);
        return Err(STORAGE);
    }
    Ok(true)
}

fn retire(dir: &Path, name: &str) {
    if matches!(picture(dir, name), Ok(Some(_))) {
        let _ = fs::remove_file(dir.join(name));
    }
}

fn read(path: &Path) -> Result<Option<String>> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Ok(meta) if meta.is_file() && meta.len() <= LIMIT as u64 => {}
        _ => return Err(STORAGE),
    }
    let mut text = String::new();
    fs::File::open(path)
        .map_err(|_| STORAGE)?
        .take(LIMIT as u64 + 1)
        .read_to_string(&mut text)
        .map_err(|_| STORAGE)?;
    if text.len() > LIMIT {
        return Err(STORAGE);
    }
    Ok(Some(text))
}

pub fn operation(dir: &Path, action: &str, input: Option<&str>) -> Result<Value> {
    if !dir.is_absolute() || !dir.is_dir() {
        return Err(STORAGE);
    }
    let path = dir.join("setting.json");
    if action == "options_image" {
        return Ok(json!(
            picture(dir, input.ok_or(INVALID)?)?.map(|bytes| STANDARD.encode(bytes))
        ));
    }
    if action == "options_folder" {
        open::that(dir).map_err(|_| STORAGE)?;
        return Ok(Value::Null);
    }
    let old = read(&path)?;
    if action == "options_read" {
        return Ok(json!({"value":old}));
    }
    if action != "options_write" {
        return Err(INVALID);
    }
    let data: Value = serde_json::from_str(input.ok_or(INVALID)?).map_err(|_| INVALID)?;
    let text = data["content"]
        .as_str()
        .filter(|s| s.len() <= LIMIT)
        .ok_or(INVALID)?;
    let prefs: Value = serde_json::from_str(text).map_err(|_| INVALID)?;
    let keys = prefs.as_object().ok_or(INVALID)?;
    for key in keys.keys() {
        if !matches!(
            key.as_str(),
            "appearance.theme"
                | "appearance.colors"
                | "appearance.transparency"
                | "appearance.backgroundImage"
                | "appearance.imageOpacity"
                | "appearance.uiFont"
                | "editor.fontFamily"
                | "editor.fontSize"
                | "editor.lineHeight"
                | "editor.measure"
                | "editor.minimap"
                | "backup.format"
                | "backup.include"
                | "backup.history"
                | "backup.perChapter"
                | "backup.historyMB"
                | "history.perChapter"
                | "history.maxMB"
                | "history.intervalMinutes"
                | "history.backupCopies"
                | "agent.showSpeed"
                | "agent.showContext"
                | "agent.showUsage"
                | "ui.scale"
                | "ui.language"
        ) {
            return Err(INVALID);
        }
    }
    if data.get("previous") != Some(&json!(old)) {
        return Err(STALE);
    }
    let prior = old
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok());
    let previous = prior.as_ref().and_then(|v| v[IMAGE].as_str()).unwrap_or("");
    let name = match keys.get(IMAGE) {
        Some(v) => v.as_str().ok_or(INVALID)?,
        None => "",
    };
    let changing = name != previous;
    if !name.is_empty() {
        image_hash(name)?;
    }
    if old.as_deref() != Some(text) {
        let temp = dir.join(format!(
            ".setting-{}-{}.tmp",
            std::process::id(),
            chrono::Utc::now().timestamp_nanos_opt().ok_or(STORAGE)?
        ));
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|_| STORAGE)?;
        let save = || -> Result<()> {
            f.write_all(text.as_bytes())
                .and_then(|_| f.sync_all())
                .map_err(|_| STORAGE)?;
            drop(f);
            if read(&temp)?.as_deref() != Some(text) {
                return Err(STORAGE);
            }
            if read(&path)? != old {
                return Err(STALE);
            }
            let created = !name.is_empty()
                && (changing || data.get("image").is_some())
                && prepare(dir, name, data["image"].as_str())?;
            let result = match read(&path) {
                Ok(version) if version == old => fs::rename(&temp, &path).map_err(|_| STORAGE),
                _ => Err(STALE),
            };
            if result.is_ok() && changing && !previous.is_empty() {
                retire(dir, previous);
            }
            if result.is_err() && created && read(&path).is_ok_and(|v| v == old) {
                retire(dir, name);
            }
            result
        };
        let result = save();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result?;
    } else if !name.is_empty() && data.get("image").is_some() {
        prepare(dir, name, data["image"].as_str())?;
    }
    Ok(json!({"value":text}))
}
