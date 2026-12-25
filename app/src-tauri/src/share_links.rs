use super::*;
use std::time::Instant;
use windows_sys::Win32::{
    Foundation::CloseHandle,
    System::{DataExchange::*, Memory::*, Threading::*},
    UI::WindowsAndMessaging::GetWindowThreadProcessId,
};
struct Watch {
    id: String,
    stamp: u32,
    exe: PathBuf,
    start: Instant,
}
static CURRENT: Mutex<Option<Watch>> = Mutex::new(None);
pub fn stamp() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}
pub fn begin(id: &str, stamp: u32, exe: PathBuf) {
    *CURRENT.lock().unwrap() = Some(Watch {
        id: id.into(),
        stamp,
        exe,
        start: Instant::now(),
    });
}
pub fn stop(id: &str) {
    let mut w = CURRENT.lock().unwrap();
    if w.as_ref().is_some_and(|w| w.id == id) {
        *w = None
    }
}
fn link(text: &str) -> Option<String> {
    let url = tauri::Url::parse(text.trim()).ok()?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let path = url.path().trim_matches('/');
    let id = match url.host_str()? {
        "youtu.be" => path.to_owned(),
        "youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com" => match path {
            "watch" => url.query_pairs().find(|(k, _)| k == "v")?.1.into_owned(),
            _ => path
                .strip_prefix("shorts/")
                .or_else(|| path.strip_prefix("live/"))
                .or_else(|| path.strip_prefix("embed/"))?
                .to_owned(),
        },
        _ => return None,
    };
    (id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'))
    .then(|| format!("https://youtu.be/{id}"))
}
fn process_path(pid: u32) -> Option<PathBuf> {
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return None;
        }
        let mut buf = [0u16; 2048];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len) != 0;
        CloseHandle(h);
        if !ok {
            return None;
        }
        String::from_utf16(&buf[..len as usize])
            .ok()
            .map(PathBuf::from)
    }
}
fn owner_matches(path: &Path) -> bool {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(GetClipboardOwner(), &mut pid);
    }
    process_path(pid).is_some_and(|p| {
        p.to_string_lossy()
            .eq_ignore_ascii_case(&path.to_string_lossy())
    })
}
pub fn running() -> Result<PathBuf> {
    use windows_sys::Win32::{Foundation::INVALID_HANDLE_VALUE, System::Diagnostics::ToolHelp::*};
    let mut paths = std::collections::BTreeSet::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err("Cannot read running processes.".into());
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snapshot, &mut entry);
        while more != 0 {
            let name = &entry.szExeFile;
            let len = name.iter().position(|x| *x == 0).unwrap_or(name.len());
            if String::from_utf16_lossy(&name[..len]).eq_ignore_ascii_case("ShareX.exe") {
                if let Some(path) = process_path(entry.th32ProcessID) {
                    if path.is_file()
                        && path
                            .file_name()
                            .unwrap_or_default()
                            .eq_ignore_ascii_case("ShareX.exe")
                    {
                        paths.insert(path);
                    }
                }
            }
            more = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
    }
    match paths.len() {
        0 => Err("Start ShareX first, then try again.".into()),
        1 => Ok(paths.into_iter().next().unwrap()),
        _ => {
            Err("Several ShareX installations are running. Choose the executable manually.".into())
        }
    }
}
#[test]
fn process_lookup() {
    assert_eq!(
        process_path(std::process::id()).unwrap(),
        std::env::current_exe().unwrap()
    );
    if std::env::var_os("STARFRAME_SHAREX_PATH_CHECK").is_some() {
        assert!(running().unwrap().is_file());
    }
}
pub fn poll(id: &str) -> Result<Value> {
    let mut state = CURRENT.lock().unwrap();
    let w = state
        .as_mut()
        .filter(|x| x.id == id && x.start.elapsed().as_secs() < 1800)
        .ok_or("ShareX link detection ended")?;
    let seq = stamp();
    if seq == w.stamp {
        return Ok(Value::Null);
    }
    // Never send unrelated clipboard text to the UI.
    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return Ok(Value::Null);
        }
        let trusted = owner_matches(&w.exe);
        let h = GetClipboardData(13);
        let mut result = None;
        if !h.is_null() {
            let n = GlobalSize(h) / 2;
            if (1..=4096).contains(&n) {
                let p = GlobalLock(h) as *const u16;
                if !p.is_null() {
                    let raw = std::slice::from_raw_parts(p, n);
                    if let Some(end) = raw.iter().position(|&x| x == 0) {
                        if let Ok(text) = String::from_utf16(&raw[..end]) {
                            result = link(&text)
                        }
                    }
                    GlobalUnlock(h);
                }
            }
        }
        w.stamp = stamp();
        CloseClipboard();
        Ok(result
            .map(|link| json!({"link":link,"trusted":trusted}))
            .unwrap_or(Value::Null))
    }
}
#[test]
fn urls() {
    for x in [
        "youtu.be/abcdefg-_12?si=other",
        "www.youtube.com/watch?t=9&v=abcdefg-_12",
        "youtube.com/shorts/abcdefg-_12",
        "m.youtube.com/live/abcdefg-_12",
    ] {
        assert_eq!(
            link(&format!("https://{x}")).unwrap(),
            "https://youtu.be/abcdefg-_12"
        )
    }
    for x in [
        "https://youtu.be.evil.org/abcdefg-_12",
        "https://example.com/watch?v=abcdefg-_12",
        "https://youtube.com/watch?v=oops",
        "not a link",
    ] {
        assert!(link(x).is_none())
    }
}
