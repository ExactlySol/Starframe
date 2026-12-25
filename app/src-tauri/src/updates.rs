use super::*;
use ring::signature::{UnparsedPublicKey, RSA_PKCS1_2048_8192_SHA256};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

pub fn initialize_preferences(p: &mut Value) {
    let fresh = p.get("checkUpdates").is_none() && p.get("autoInstall").is_none();
    if p.get("checkUpdates").is_none() {
        p["checkUpdates"] = json!(true);
    }
    if p.get("autoInstall").is_none() || p["checkUpdates"] != true {
        p["autoInstall"] = json!(fresh);
    }
}

pub fn automatic(p: &Value) -> bool {
    p["checkUpdates"] == true && p["autoInstall"] == true && p["offlineMode"] != true
}

#[test]
fn update_preferences() {
    let mut p = json!({});
    initialize_preferences(&mut p);
    assert!(automatic(&p));
    p["offlineMode"] = json!(true);
    assert!(!automatic(&p));
    for mut saved in [
        json!({"checkUpdates":false,"autoInstall":true}),
        json!({"checkUpdates":true,"autoInstall":false}),
        json!({"checkUpdates":true}),
    ] {
        initialize_preferences(&mut saved);
        assert_eq!(saved["autoInstall"], false);
        assert!(!automatic(&saved));
    }
}

fn verify(tag: &str, digest: &str, signature: &[u8]) -> Result<()> {
    let signed = format!("Starframe Windows x64\n{tag}\n{digest}\n");
    UnparsedPublicKey::new(
        &RSA_PKCS1_2048_8192_SHA256,
        include_bytes!("update-public.der"),
    )
    .verify(signed.as_bytes(), signature)
    .map_err(|_| "Installer signature invalid. Nothing was started.".into())
}
fn asset(release: &Value, name: &str) -> Result<u64> {
    release["assets"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|a| a["name"] == name && a["state"] == "uploaded")
        .and_then(|a| a["id"].as_u64())
        .ok_or_else(|| "No signed installer for this version.".into())
}
fn fetch(id: u64) -> Result<impl Read> {
    let client = ureq::Agent::config_builder()
        .https_only(true)
        .timeout_global(Some(std::time::Duration::from_secs(300)))
        .build()
        .new_agent();
    Ok(client
        .get(format!(
            "https://api.github.com/repositories/1510775895/releases/assets/{id}"
        ))
        .header("User-Agent", "Starframe")
        .header("Accept", "application/octet-stream")
        .call()?
        .into_body()
        .into_reader())
}
pub fn install(app: &AppHandle, release: &Value) -> Result<()> {
    let tag = s(release, "tag_name");
    let [a, b, c] = version_parts(tag)?;
    if tag != format!("v{a}.{b}.{c}") || [a, b, c] <= version_parts(env!("CARGO_PKG_VERSION"))? {
        return Err("Not a newer stable release".into());
    }
    let name = format!("Starframe_{a}.{b}.{c}_x64-setup.exe");
    let sig_id = asset(release, &format!("{name}.sig"))?;
    let id = asset(release, &name)?;
    let mut sig = Vec::new();
    fetch(sig_id)?.take(513).read_to_end(&mut sig)?;
    if sig.len() != 384 {
        return Err("Missing update signature".into());
    }
    let base = app
        .path()
        .app_local_data_dir()?
        .join("updates")
        .join(uuid::Uuid::new_v4().to_string());
    fs::create_dir_all(&base)?;
    let path = base.join(&name);
    let result = (|| -> Result<()> {
        let mut file = fs::File::create_new(&path)?;
        let mut stream = fetch(id)?;
        let mut digest = Sha256::new();
        let mut bytes = [0u8; 65536];
        let mut total = 0u64;
        loop {
            let n = stream.read(&mut bytes)?;
            if n == 0 {
                break;
            }
            total += n as u64;
            if total > 512 * 1024 * 1024 {
                return Err("Installer too large".into());
            }
            digest.update(&bytes[..n]);
            file.write_all(&bytes[..n])?;
        }
        file.sync_all()?;
        drop(file);
        verify(tag, &format!("{:x}", digest.finalize()), &sig)?;
        let prefs = app.state::<Db>().prefs()?;
        if !automatic(&prefs) {
            return Err("Update cancelled".into());
        }
        Command::new(&path).current_dir(&base).spawn()?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&path);
        let _ = fs::remove_dir(&base);
    }
    result
}
#[test]
fn update_guards() {
    assert!(asset(&json!({"assets":[]}), "missing").is_err());
    assert!(verify("v1.2.3", "bad", &[0; 384]).is_err());
    if let Ok(path) = std::env::var("STARFRAME_SIGNATURE_TEST") {
        let sig = fs::read(path).unwrap();
        assert!(verify("v1.2.3", "fixture", &sig).is_ok());
        assert!(verify("v1.2.4", "fixture", &sig).is_err());
        assert!(verify("v1.2.3", "changed", &sig).is_err());
    }
}
