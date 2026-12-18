// Subscribe only on the window's UI thread. Do not change any machine,
// account or input method settings. Leave composition and conversion intact.
use std::cell::RefCell;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::UI::TextServices::{
    CLSID_TF_ThreadMgr, ITfCandidateListUIElement, ITfSource, ITfThreadMgr, ITfUIElementMgr,
    ITfUIElementSink, ITfUIElementSink_Impl,
};
use windows_core::{implement, Interface, Result, BOOL};

#[implement(ITfUIElementSink)]
struct Candidates {
    elements: ITfUIElementMgr,
}
#[allow(non_snake_case)]
impl ITfUIElementSink_Impl for Candidates_Impl {
    fn BeginUIElement(&self, id: u32, show: *mut BOOL) -> Result<()> {
        // SAFETY: TSF supplies the out-parameter for the duration of this call.
        unsafe {
            if !show.is_null() {
                if let Ok(element) = self.elements.GetUIElement(id) {
                    if element.cast::<ITfCandidateListUIElement>().is_ok() {
                        *show = BOOL(0);
                    }
                }
            }
        }
        Ok(())
    }
    fn UpdateUIElement(&self, _: u32) -> Result<()> { Ok(()) }
    fn EndUIElement(&self, _: u32) -> Result<()> { Ok(()) }
}

struct Registration(ITfSource, u32);
impl Drop for Registration {
    fn drop(&mut self) {
        // SAFETY: same apartment as the corresponding AdviseSink.
        let _ = unsafe { self.0.UnadviseSink(self.1) };
    }
}
thread_local! {
    static REG: RefCell<Option<Registration>> = const { RefCell::new(None) };
}
fn register() -> Result<Registration> {
    // SAFETY: the Tauri window has already initialized COM on this thread.
    unsafe {
        let manager: ITfThreadMgr = CoCreateInstance(&CLSID_TF_ThreadMgr, None, CLSCTX_INPROC_SERVER)?;
        let source: ITfSource = manager.cast()?;
        let sink: ITfUIElementSink = Candidates { elements: manager.cast()? }.into();
        let cookie = source.AdviseSink(&ITfUIElementSink::IID, &sink)?;
        Ok(Registration(source, cookie))
    }
}
pub fn attach() {
    REG.with(|r| *r.borrow_mut() = register().ok());
}
pub fn detach() {
    REG.with(|r| { r.borrow_mut().take(); });
}
