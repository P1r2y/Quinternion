//! Only validated WebP derivatives enter the bounded, disposable cache.
//! No JS-supplied strings are interpreted as paths.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use sha2::{Digest, Sha256};
use std::{fs, path::Path, sync::Mutex};

const LIMIT: u64 = 64 * 1024 * 1024;
const ONE: usize = 4 * 1024 * 1024;
static GATE: Mutex<()> = Mutex::new(());
const ERR: &str = "cache";

pub(crate) fn valid(b: &[u8], hash: &str) -> bool {
    b.len() >= 12 && b.len() <= ONE && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP"
        && hex::encode(Sha256::digest(b)) == hash
}

fn cache(dir: &Path, action: &str, scope: &str, hash: &str, data: &str) -> Result<String, &'static str> {
    let _lock = GATE.lock().map_err(|_| ERR)?;
    fs::create_dir_all(dir).map_err(|_| ERR)?;
    for place in [dir, dir.parent().ok_or(ERR)?] {
        if fs::symlink_metadata(place).map_err(|_| ERR)?.file_type().is_symlink() {
            return Err(ERR);
        }
    }
    if !matches!(action, "clear" | "size") && (scope.is_empty() || scope.len() > 1024 ||
        hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit())) {
        return Err(ERR);
    }
    let key=hex::encode(Sha256::digest(format!("{scope}/{hash}")));
    let target=dir.join(format!("qi-{key}.webp"));
    if let Ok(meta) = fs::symlink_metadata(&target) {
        if !meta.is_file() { return Err(ERR); }
        if action=="remove" {
            fs::remove_file(&target).map_err(|_| ERR)?;
            return Ok(String::new());
        }
        if action=="get" && meta.len() <= ONE as u64 {
            let bytes = fs::read(&target).map_err(|_| ERR)?;
            if valid(&bytes,hash) { return Ok(STANDARD.encode(bytes)); }
        }
    }
    if matches!(action,"get"|"remove") { return Ok(String::new()); }
    if action=="put" {
        if data.len()>5_700_000 {return Err(ERR);}
        let bytes = STANDARD.decode(data).map_err(|_| ERR)?;
        if !valid(&bytes,hash) {return Err(ERR);}
        // Cache loss on a crash is harmless. Never truncate a pre-existing
        // file or follow a redirect while writing a new entry.
        if target.exists() {fs::remove_file(&target).map_err(|_| ERR)?;}
        use std::io::Write;
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&target).map_err(|_| ERR)?;
        file.write_all(&bytes).map_err(|_| ERR)?;
    } else if !matches!(action,"size"|"clear") {return Err(ERR);}
    let mut entries=Vec::new();
    let mut size=0;
    for item in fs::read_dir(dir).map_err(|_| ERR)?.flatten() {
        let name=item.file_name();
        let Some(name)=name.to_str() else {continue};
        let Some(id)=name.strip_prefix("qi-").and_then(|s|s.strip_suffix(".webp")) else {continue};
        if id.len()!=64 || !id.bytes().all(|b|b.is_ascii_hexdigit()){continue;}
        let meta=item.metadata().map_err(|_| ERR)?;
        if !meta.is_file(){continue;}
        size+=meta.len();
        entries.push((meta.modified().ok(),item.path(),meta.len()));
    }
    if action!="size" {
        entries.sort_unstable_by_key(|e|e.0);
        let mut count=entries.len();
        for (_,path,n) in entries {
            if action!="clear" && size<=LIMIT && count<=256 {break;}
            fs::remove_file(path).map_err(|_| ERR)?;
            size-=n;
            count-=1;
        }
    }
    Ok(size.to_string())
}

#[tauri::command]
pub(crate) async fn image_cache(core:tauri::State<'_,crate::Core>,action:String,scope:Option<String>,
    hash:Option<String>,data:Option<String>) -> Result<String,String> {
    let dir=crate::agent_settings::data_root(&core.dir).join("cache").join("images");
    tauri::async_runtime::spawn_blocking(move||cache(&dir,&action,scope.as_deref().unwrap_or(""),
        hash.as_deref().unwrap_or(""),data.as_deref().unwrap_or("")))
        .await.map_err(|_| ERR.to_owned())?.map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_rejects_altered_content_and_separates_books(){
        let root=std::env::temp_dir().join(format!("qi-pic-{}",std::process::id()));
        fs::create_dir(&root).unwrap();
        let bytes=b"RIFF0000WEBP-test";
        let hash=hex::encode(Sha256::digest(bytes));
        let data=STANDARD.encode(bytes);
        assert!(cache(&root,"put","a",&hash,"AAAA").is_err());
        assert!(cache(&root,"put","a","../../bad",&data).is_err());
        cache(&root,"put","a",&hash,&data).unwrap();
        assert_eq!(cache(&root,"get","a",&hash,"").unwrap(),data);
        assert_eq!(cache(&root,"get","b",&hash,"").unwrap(),"");
        assert_eq!(cache(&root,"clear","","","").unwrap(),"0");
        fs::remove_dir(root).unwrap();
    }
}
