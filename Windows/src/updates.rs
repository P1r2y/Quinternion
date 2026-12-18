use flate2::read::GzDecoder;
use reqwest::{redirect::Policy, Client};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap, fs, io::{Read, Write}, path::Path, ptr,
    sync::Mutex, time::Duration,
};
use windows_sys::Win32::Security::Cryptography::*;

const CHANNEL: &str = "https://raw.githubusercontent.com/P1r2y/Quinternion/main/Windows/update.json";
const MIRROR: &str = "https://api.github.com/repos/P1r2y/Quinternion/contents/Windows/update.json?ref=main";
const SOURCE: &str = "https://github.com/P1r2y/Quinternion/releases";
const KEY: &str = include_str!("../../server/update-public.hex");
const INVALID: &str = "更新校验失败";
const FETCH: &str = "无法访问更新服务";
const DISK: &str = "更新文件不可写";
const LIMIT: usize = 48 * 1024 * 1024;
const VERSION: &str = env!("CARGO_PKG_VERSION");
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
struct Envelope { payload: String, signature: String }
#[derive(Deserialize)]
struct Manifest { channel: String, version: String, project: String, files: HashMap<String, File>, releases: Vec<serde_json::Value> }
#[derive(Clone, Deserialize)]
struct File { name: String, size: usize, sha256: String, version: String }
#[derive(Clone)]
struct Offer { version: String, asset: File, releases: Vec<serde_json::Value> }
#[derive(Default)]
pub struct Updates {
    offer: Mutex<Option<Offer>>,
    verified: Mutex<Option<Vec<u8>>>,
}

// The release key is a pinned P-256 point (x || y). CNG accepts P1363 r || s.
fn verify(payload: &[u8], signature: &[u8]) -> bool {
    let Ok(point) = hex::decode(KEY.trim()) else {return false};
    if signature.len()!=64 || point.len()!=64 {return false}
    let mut blob = Vec::with_capacity(72);
    blob.extend_from_slice(&BCRYPT_ECDSA_PUBLIC_P256_MAGIC.to_le_bytes());
    blob.extend_from_slice(&32u32.to_le_bytes());
    blob.extend_from_slice(&point);
    let digest = Sha256::digest(payload);
    let mut provider = ptr::null_mut();
    let mut key = ptr::null_mut();
    // SAFETY: input buffers outlive each call. Only initialized handles are released.
    unsafe {
        if BCryptOpenAlgorithmProvider(&mut provider, BCRYPT_ECDSA_P256_ALGORITHM, ptr::null(), 0)!=0 {
            return false;
        }
        let loaded = BCryptImportKeyPair(provider,ptr::null_mut(),BCRYPT_ECCPUBLIC_BLOB,
            &mut key,blob.as_ptr(),blob.len() as u32,0)==0;
        let valid = loaded && BCryptVerifySignature(key,ptr::null(),digest.as_ptr(),32,
            signature.as_ptr(),64,0)==0;
        if loaded {BCryptDestroyKey(key);}
        BCryptCloseAlgorithmProvider(provider,0);
        valid
    }
}
fn numbers(s: &str) -> Result<[u32;3]> {
    let mut a=[0;3];
    let mut parts=s.split('.');
    for n in &mut a {
        let part=parts.next().ok_or(INVALID)?;
        *n=part.parse::<u32>().map_err(|_|INVALID)?;
        if *n>99 || n.to_string()!=part {return Err(INVALID)}
    }
    if parts.next().is_some() {return Err(INVALID)}
    Ok(a)
}
fn offer(body: &[u8], installed:&str) -> Result<Option<Offer>> {
    let signed:Envelope=serde_json::from_slice(body).map_err(|_|INVALID)?;
    if !verify(signed.payload.as_bytes(),&hex::decode(signed.signature).map_err(|_|INVALID)?) {
        return Err(INVALID)
    }
    let mut data:Manifest=serde_json::from_str(&signed.payload).map_err(|_|INVALID)?;
    if data.project!="P1r2y/Quinternion" || data.channel!="windows" || data.files.len()!=1 {return Err(INVALID)}
    let asset=data.files.remove("windows").ok_or(INVALID)?;
    if asset.version!=data.version {return Err(INVALID)}
    if asset.name!=format!("Quinternion-{}.exe.gz", asset.version)
        || asset.size==0 || asset.size>LIMIT || asset.sha256.len()!=64
        || !asset.sha256.bytes().all(|b|b.is_ascii_hexdigit()) {return Err(INVALID)}
    if numbers(&asset.version)?<=numbers(installed)? {return Ok(None)}
    Ok(Some(Offer{version:asset.version.clone(),asset,releases:data.releases}))
}

async fn get(url:String, limit:usize) -> Result<Option<Vec<u8>>> {
    let checking=matches!(url.as_str(),CHANNEL|MIRROR);
    let client=Client::builder().user_agent("Quinternion updater")
        .connect_timeout(Duration::from_secs(6)).timeout(Duration::from_secs(if checking {10} else {100}))
        .redirect(Policy::custom(|a|{
            if a.previous().len()<5 && a.url().scheme()=="https" &&
                matches!(a.url().host_str(),Some("github.com"|"release-assets.githubusercontent.com"|"objects.githubusercontent.com")){
                a.follow()
            }else{a.stop()}
        })).build().map_err(|_|FETCH)?;
    let mut request=client.get(url).header("Accept-Encoding","identity");
    if checking { request=request.header("Accept","application/vnd.github.raw+json").header("Cache-Control","no-cache"); }
    let mut res=request.send().await.map_err(|_|FETCH)?;
    if res.status().as_u16()==404{return Ok(None)}
    if !res.status().is_success() || res.content_length().is_some_and(|n|n>limit as u64){return Err(FETCH)}
    let mut bytes=Vec::new();
    while let Some(chunk)=res.chunk().await.map_err(|_|FETCH)?{
        if bytes.len()+chunk.len()>limit{return Err(INVALID)}
        bytes.extend_from_slice(&chunk);
    }
    Ok(Some(bytes))
}
fn decompress(data:&[u8], file:&File) -> Result<Vec<u8>> {
    if data.len()!=file.size || hex::encode(Sha256::digest(data))!=file.sha256{return Err(INVALID)}
    let mut bytes=Vec::new();
    GzDecoder::new(data).take(LIMIT as u64+1).read_to_end(&mut bytes).map_err(|_|INVALID)?;
    if !bytes.starts_with(b"MZ") || bytes.len()>LIMIT{return Err(INVALID)}
    Ok(bytes)
}

#[tauri::command]
pub async fn update_check(state:tauri::State<'_,Updates>)->Result<String>{
    if cfg!(feature="ui-preview"){return Ok("unpublished".into());}
    *state.offer.lock().map_err(|_|INVALID)?=None;
    *state.verified.lock().map_err(|_|INVALID)?=None;
    let bytes=match get(CHANNEL.to_owned(),65536).await {
        Ok(Some(bytes))=>bytes,
        Ok(None) | Err(FETCH)=>get(MIRROR.to_owned(),65536).await?.ok_or(FETCH)?,
        Err(error)=>return Err(error),
    };
    let Some(item)=offer(&bytes,VERSION)? else{return Ok("current".into())};
    let version=serde_json::json!({"version":item.version,"size":item.asset.size,"releases":item.releases}).to_string();
    *state.offer.lock().map_err(|_|INVALID)?=Some(item);
    Ok(version)
}
#[tauri::command]
pub async fn update_download(state:tauri::State<'_,Updates>)->Result<()>{
    let item=state.offer.lock().map_err(|_|INVALID)?.clone().ok_or(INVALID)?;
    let body=get(format!("{SOURCE}/download/windows-v{}/{}",item.version,item.asset.name),item.asset.size)
        .await?.ok_or(FETCH)?;
    let image=decompress(&body,&item.asset)?;
    let offer=state.offer.lock().map_err(|_|INVALID)?;
    if !offer.as_ref().is_some_and(|current|current.asset.sha256==item.asset.sha256){return Err(INVALID)}
    *state.verified.lock().map_err(|_|INVALID)?=Some(image);
    Ok(())
}

fn replace(target:&Path,bytes:&[u8])->Result<()> {
    let nonce=chrono::Utc::now().timestamp_nanos_opt().ok_or(DISK)?;
    let fresh=target.with_extension(format!("next-{nonce}"));
    let previous=target.with_extension(format!("previous-{VERSION}-{nonce}"));
    let mut file=fs::OpenOptions::new().create_new(true).write(true).open(&fresh).map_err(|_|DISK)?;
    file.write_all(bytes).and_then(|_|file.sync_all()).map_err(|_|DISK)?;
    drop(file);
    fs::rename(target,&previous).map_err(|_|DISK)?;
    if fs::rename(&fresh,target).is_err(){
        fs::rename(previous,target).map_err(|_|DISK)?;
        return Err(DISK);
    }
    Ok(())
}
#[tauri::command]
pub fn update_install(state:tauri::State<'_,Updates>,app:tauri::AppHandle)->Result<()>{
    let bytes=state.verified.lock().map_err(|_|INVALID)?.take().ok_or(INVALID)?;
    // Resolve the installed executable before replacing it. Tauri relaunches this path.
    let current=std::env::current_exe().map_err(|_|DISK)?;
    replace(&current,&bytes)?;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_signatures_and_versions() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let record = root.join("Windows/update.json");
        if !record.exists() { return; } // An unreleased change may have no manifest yet.
        let signed = fs::read(record).unwrap();
        let android=root.join("Android/update.json");
        if android.exists() {assert!(offer(&fs::read(android).unwrap(),"0.0.0").is_err());}
        let update = offer(&signed, "0.0.0").unwrap().unwrap();
        assert!(offer(&signed, VERSION).unwrap().is_none());
        let blob = root.join("release/Windows").join(&update.version).join(&update.asset.name);
        if blob.exists() {
            let mut bytes=fs::read(blob).unwrap();
            let image=decompress(&bytes,&update.asset).unwrap();
            assert!(image.starts_with(b"MZ"));
            bytes[0]^=1;
            assert!(decompress(&bytes,&update.asset).is_err());
        }
        let mut altered:serde_json::Value=serde_json::from_slice(&signed).unwrap();
        altered["payload"]=format!("{} ",altered["payload"].as_str().unwrap()).into();
        assert!(offer(&serde_json::to_vec(&altered).unwrap(),"0.0.0").is_err());
    }
}
