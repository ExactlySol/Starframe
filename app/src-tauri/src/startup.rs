use super::*;
use winreg::{enums::*, RegKey};
const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APPROVAL: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const NAME: &str = "Starframe";

fn enabled(root: &RegKey, exe: &Path) -> Result<bool> {
    let value = match root
        .open_subkey(RUN)
        .and_then(|k| k.get_value::<String, _>(NAME))
    {
        Ok(v) => v,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(e.into()),
    };
    if !value
        .trim()
        .trim_matches('"')
        .eq_ignore_ascii_case(&exe.to_string_lossy())
    {
        return Ok(false);
    }
    match root
        .open_subkey(APPROVAL)
        .and_then(|k| k.get_raw_value(NAME))
    {
        Ok(v) => Ok(!matches!(v.bytes.first(), Some(3 | 7))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e.into()),
    }
}
fn apply(root: &RegKey, exe: &Path, set: Option<bool>) -> Result<bool> {
    if let Some(on) = set {
        let run = root.create_subkey(RUN)?.0;
        if on {
            run.set_value(NAME, &format!("\"{}\"", exe.display()))?;
        } else if let Err(e) = run.delete_value(NAME) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(e.into());
            }
        }
        if enabled(root, exe)? != on {
            return Err("Windows has disabled Starframe. Check Settings → Apps → Startup.".into());
        }
    }
    enabled(root, exe)
}
pub fn status(set: Option<bool>) -> Result<bool> {
    apply(
        &RegKey::predef(HKEY_CURRENT_USER),
        &std::env::current_exe()?,
        set,
    )
}
#[test]
fn isolated_run_key() -> Result<()> {
    let parent = RegKey::predef(HKEY_CURRENT_USER);
    let path = format!(r"Software\StarframeTest-{}", uuid::Uuid::new_v4());
    let root = parent.create_subkey(&path)?.0;
    let exe = Path::new(r"C:\Program Files\Starframe.exe");
    assert!(!apply(&root, exe, None)?);
    assert!(apply(&root, exe, Some(true))?);
    assert!(!enabled(&root, Path::new("old.exe"))?);
    root.create_subkey(APPROVAL)?.0.set_raw_value(
        NAME,
        &winreg::RegValue {
            bytes: vec![3; 12].into(),
            vtype: REG_BINARY,
        },
    )?;
    assert!(!enabled(&root, exe)?);
    assert!(!apply(&root, exe, Some(false))?);
    assert!(root.open_subkey(RUN)?.get_raw_value(NAME).is_err());
    parent.delete_subkey_all(path)?;
    Ok(())
}
