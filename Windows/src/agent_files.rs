//! Session files live under the current profile. Paths are never supplied by a model.
//! Each entry has a random ID, so identical names remain independently addressable.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
use std::{
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
const CHUNK: u64 = 384 * 1024;
const MAX: u64 = 192 * 1024 * 1024;
const BAD: &str = "agent.file";
const LIMIT: &str = "agent.fileLimit";
static ACCESS: Mutex<()> = Mutex::new(());
type Result<T> = std::result::Result<T, &'static str>;
fn key(s: &str) -> bool {
    s.len() == 24
        && s.bytes()
            .all(|c| c.is_ascii_digit() || matches!(c, b'a'..=b'f'))
}
fn filename(s: &str) -> bool {
    !s.is_empty()
        && s.chars().count() <= 96
        && !s.ends_with([' ', '.'])
        && !s.starts_with('.')
        && !s
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
}
fn plain(m: &fs::Metadata) -> bool {
    #[cfg(windows)]
    if m.file_attributes() & 0x400 != 0 {
        return false;
    }
    !m.file_type().is_symlink()
}
fn folder(dir: &Path, name: &str, create: bool) -> Result<PathBuf> {
    let p = dir.join(name);
    if create && !p.exists() {
        fs::create_dir(&p).map_err(|_| BAD)?;
    }
    let m = fs::symlink_metadata(&p).map_err(|_| BAD)?;
    if !m.is_dir() || !plain(&m) {
        return Err(BAD);
    }
    Ok(p)
}
fn list(root: &Path, session: &str) -> Result<Vec<Value>> {
    let mut rows = vec![];
    for entry in fs::read_dir(root).map_err(|_| BAD)?.flatten() {
        let sid = entry.file_name().to_string_lossy().to_string();
        if !key(&sid) || (!session.is_empty() && session != sid) {
            continue;
        }
        let Ok(base) = folder(root, &sid, false) else {
            continue;
        };
        for kind in ["uploads", "downloads"] {
            let Ok(dir) = folder(&base, kind, false) else {
                continue;
            };
            for f in fs::read_dir(dir).map_err(|_| BAD)?.flatten() {
                let name = f.file_name().to_string_lossy().to_string();
                let Some((id, name)) = name.split_once("--") else {
                    continue;
                };
                let Ok(meta) = fs::symlink_metadata(f.path()) else {
                    continue;
                };
                if !key(id)
                    || !filename(name)
                    || !plain(&meta)
                    || !meta.is_file()
                    || meta.len() > MAX
                {
                    continue;
                }
                let at = meta
                    .modified()
                    .ok()
                    .and_then(|d| d.duration_since(std::time::UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_millis() as u64);
                rows.push(json!({"id":id,"name":name,"session":sid,"kind":kind,"size":meta.len(),"at":at}));
                if rows.len() > 1024 {
                    return Err(LIMIT);
                }
            }
        }
    }
    Ok(rows)
}
fn handle(root: &Path, q: &Value) -> Result<Value> {
    let _guard = ACCESS.lock().map_err(|_| BAD)?;
    let param = |k: &str| q[k].as_str().unwrap_or("");
    let (action, book, sid, kind, id, name) = (
        param("action"),
        param("book"),
        param("session"),
        param("kind"),
        param("id"),
        param("name"),
    );
    if !key(book) || (!sid.is_empty() && !key(sid)) {
        return Err(BAD);
    }
    let agent = folder(root, "agent-data", true)?;
    let root = folder(&folder(&agent, "sessions", true)?, book, true)?;
    if action == "list" {
        return Ok(Value::Array(list(&root, sid)?));
    }
    if !key(sid) {
        return Err(BAD);
    }
    if matches!(action, "load_chat" | "save_chat" | "delete_chat") {
        let path = root.join(format!("{sid}.qchat"));
        let bound = format!("chat-{book}-{sid}");
        let old = crate::agent_settings::read(&path, &bound)?;
        if action == "load_chat" {
            return Ok(json!(old));
        }
        if action == "delete_chat" {
            if old.is_some() {
                fs::remove_file(path).map_err(|_| BAD)?;
            }
        } else {
            let data = param("value");
            if data.len() > 4 * 1024 * 1024 {
                return Err(LIMIT);
            }
            crate::agent_settings::write(&path, &bound, data, old.as_deref())?;
        }
        return Ok(json!(true));
    }
    let base = folder(&root, sid, matches!(action, "put" | "folder"))?;
    if action == "folder" {
        for d in ["uploads", "downloads"] {
            folder(&base, d, true)?;
        }
        open::that(base).map_err(|_| BAD)?;
        return Ok(json!(true));
    }
    if !key(id) || !filename(name) || !matches!(kind, "uploads" | "downloads") {
        return Err(BAD);
    }
    let dir = folder(&base, kind, action == "put")?;
    let path = dir.join(format!("{id}--{name}"));
    let part = dir.join(format!(".{id}.part"));
    let offset = q["offset"].as_u64().unwrap_or(0);
    if offset > MAX || offset % CHUNK != 0 {
        return Err(BAD);
    }
    if action == "abort" {
        if fs::symlink_metadata(&part).is_ok_and(|m| m.is_file() && plain(&m)) {
            fs::remove_file(part).map_err(|_| BAD)?;
        }
        return Ok(Value::Null);
    }
    if action == "put" {
        let size = q["size"].as_u64().ok_or(BAD)?;
        if size == 0 || size > MAX || param("data").len() > 524288 {
            return Err(LIMIT);
        }
        let data = STANDARD.decode(param("data")).map_err(|_| BAD)?;
        if offset >= size || data.len() as u64 != CHUNK.min(size - offset) || path.exists() {
            return Err(BAD);
        }
        if offset == 0 {
            let rows = list(&root, "")?;
            if rows.len() >= 1000
                || rows
                    .iter()
                    .map(|r| r["size"].as_u64().unwrap_or(0))
                    .sum::<u64>()
                    + size
                    > 1024 * 1024 * 1024
            {
                return Err(LIMIT);
            }
        } else {
            let m = fs::symlink_metadata(&part).map_err(|_| BAD)?;
            if !plain(&m) || !m.is_file() || m.len() != offset {
                return Err(BAD);
            }
        }
        let mut file = fs::OpenOptions::new()
            .create_new(offset == 0)
            .append(true)
            .open(&part)
            .map_err(|_| BAD)?;
        file.write_all(&data).map_err(|_| BAD)?;
        if offset + data.len() as u64 == size {
            file.sync_all().map_err(|_| BAD)?;
            drop(file);
            fs::rename(part, path).map_err(|_| BAD)?;
        }
        return Ok(json!(true));
    }
    let m = fs::symlink_metadata(&path).map_err(|_| "agent.fileMissing")?;
    if !plain(&m) || !m.is_file() || m.len() > MAX || Some(m.len()) != q["size"].as_u64() {
        return Err(BAD);
    }
    match action {
        "export" => {
            let Some(dest) = rfd::FileDialog::new().set_file_name(name).save_file() else {
                return Ok(json!(false));
            };
            if dest == path {
                return Ok(json!(false));
            }
            fs::copy(path, dest).map_err(|_| BAD)?;
            Ok(json!(true))
        }
        "remove" => {
            fs::remove_file(path).map_err(|_| BAD)?;
            Ok(json!(true))
        }
        "get" => {
            if offset >= m.len() {
                return Err(BAD);
            }
            let mut file = fs::File::open(path).map_err(|_| BAD)?;
            file.seek(SeekFrom::Start(offset)).map_err(|_| BAD)?;
            let mut block = vec![0; CHUNK.min(m.len() - offset) as usize];
            file.read_exact(&mut block).map_err(|_| BAD)?;
            Ok(json!(STANDARD.encode(block)))
        }
        _ => Err(BAD),
    }
}
#[tauri::command]
pub(crate) async fn agent_files(
    core: tauri::State<'_, crate::Core>,
    request: Value,
) -> std::result::Result<Value, String> {
    let root = crate::agent_settings::data_root(&core.dir);
    tauri::async_runtime::spawn_blocking(move || handle(&root, &request))
        .await
        .map_err(|_| BAD.to_owned())?
        .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn session_boundary_and_stream() {
        let root = std::env::temp_dir().join(format!("qi-files-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let mut q = json!({"book":"a".repeat(24),"session":"b".repeat(24),"id":"c".repeat(24),"name":"笔记.md","kind":"uploads","action":"put","size":4,"data":"dGVzdA=="});
        for field in ["name", "id", "session", "kind", "book"] {
            let mut bad = q.clone();
            bad[field] = json!("../escape");
            assert!(handle(&root, &bad).is_err());
        }
        handle(&root, &q).unwrap();
        assert!(handle(&root, &q).is_err());
        q["action"] = json!("get");
        assert_eq!(handle(&root, &q).unwrap(), "dGVzdA==");
        let mut other = q.clone();
        other["book"] = json!("e".repeat(24));
        assert!(handle(&root, &other).is_err());
        q["action"] = json!("list");
        assert_eq!(handle(&root, &q).unwrap().as_array().unwrap().len(), 1);
        q["action"] = json!("remove");
        handle(&root, &q).unwrap();
        q["action"] = json!("get");
        assert!(handle(&root, &q).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
