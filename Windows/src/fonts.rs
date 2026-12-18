use std::collections::BTreeSet;
use std::ptr::null_mut;
use windows_sys::Win32::Graphics::Gdi::{
    EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, TEXTMETRICW,
};

unsafe extern "system" fn collect_face(
    font: *const LOGFONTW,
    _: *const TEXTMETRICW,
    _: u32,
    target: isize,
) -> i32 {
    // GDI supplies a LOGFONTW and our borrowed collection for the duration of
    // the synchronous enumeration. The fixed-size name can fill all 32 slots.
    let raw = unsafe { &(*font).lfFaceName };
    let len = raw.iter().position(|&c| c == 0).unwrap_or(raw.len());
    let name = String::from_utf16_lossy(&raw[..len]);
    if !name.is_empty() && !name.starts_with('@') {
        unsafe { &mut *(target as *mut BTreeSet<String>) }.insert(name);
    }
    1
}

#[tauri::command]
pub async fn system_fonts() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut families = BTreeSet::<String>::new();
        let query = LOGFONTW {
            lfCharSet: DEFAULT_CHARSET,
            ..Default::default()
        };
        // GetDC and ReleaseDC must run on the same thread.
        unsafe {
            let dc = GetDC(null_mut());
            if dc.is_null() {
                return Err("字体列表读取失败".to_string());
            }
            EnumFontFamiliesExW(
                dc,
                &query,
                Some(collect_face),
                &mut families as *mut _ as isize,
                0,
            );
            ReleaseDC(null_mut(), dc);
        }
        Ok(families.into_iter().collect())
    })
    .await
    .map_err(|e| e.to_string())?
}
