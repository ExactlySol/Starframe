use super::*;
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Seek, SeekFrom, Write},
    net::TcpListener,
    ptr::{null, null_mut},
    time::{Duration, Instant},
};
use url::Url;
use windows_sys::Win32::Security::Cryptography::*;

fn http_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(45)))
        .build()
        .new_agent()
}
pub fn file(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_local_data_dir()?.join("youtube.dpapi"))
}
fn protect(mut bytes: Vec<u8>, encrypt: bool) -> Result<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_mut_ptr(),
    };
    unsafe {
        let mut output: CRYPT_INTEGER_BLOB = std::mem::zeroed();
        let ok = if encrypt {
            CryptProtectData(&input, null(), null(), null(), null(), 1, &mut output)
        } else {
            CryptUnprotectData(&input, null_mut(), null(), null(), null(), 1, &mut output)
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        let data = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        windows_sys::Win32::Foundation::LocalFree(output.pbData.cast());
        Ok(data)
    }
}
fn token(fields: &[(&str, &str)]) -> Result<Value> {
    let body = url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(fields.iter().copied())
        .finish();
    Ok(http_agent()
        .post("https://oauth2.googleapis.com/token")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .send(body).map_err(|_|"Google could not renew access. Reconnect with the original desktop client. Testing grants can expire.")?
        .body_mut()
        .read_json()?)
}
fn client(path: &Path) -> Result<Value> {
    if !path
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("json"))
        || path.metadata()?.len() > 65536
    {
        return Err("Choose the small JSON file downloaded from Google Auth Platform.".into());
    }
    let config: Value = serde_json::from_slice(&fs::read(path)?)
        .map_err(|_| "This file is not valid JSON. Download the Desktop app client again.")?;
    let client = &config["installed"];
    let id = s(client, "client_id");
    if !id.ends_with(".apps.googleusercontent.com") || s(client, "client_secret").is_empty() {
        return Err("Choose a Desktop app OAuth client JSON. Web clients, service accounts and API keys won't work.".into());
    }
    Ok(client.clone())
}
pub fn info(path: &Path) -> Result<Value> {
    let c = client(path)?;
    Ok(json!({"path":path,"project":s(&c,"project_id")}))
}
pub fn downloads(folder: &Path) -> Result<Vec<Value>> {
    let mut candidates = vec![];
    for item in fs::read_dir(folder)?.flatten() {
        if !item
            .file_name()
            .to_string_lossy()
            .starts_with("client_secret")
            || !item.file_type().is_ok_and(|t| t.is_file())
        {
            continue;
        }
        if let Ok(v) = info(&item.path()) {
            candidates.push((item.metadata()?.modified()?, v));
        }
    }
    candidates.sort_by_key(|x| std::cmp::Reverse(x.0));
    Ok(candidates.into_iter().map(|(_, v)| v).collect())
}
use std::sync::atomic::{AtomicUsize, Ordering};
static SESSION: AtomicUsize = AtomicUsize::new(0);
pub fn cancel() {
    SESSION.fetch_add(1, Ordering::SeqCst);
}
static VAULT: Mutex<()> = Mutex::new(());
fn load(app: &AppHandle) -> Result<Value> {
    read_vault(&file(app)?)
}
fn read_vault(path: &Path) -> Result<Value> {
    if path.exists() {
        let v: Value = serde_json::from_slice(&protect(fs::read(path)?, false)?)?;
        if v["profiles"].is_object() {
            return Ok(v);
        }
        if !s(&v, "id").is_empty() && !s(&v, "secret").is_empty() {
            return Ok(json!({"selected":"","profiles":{},"legacy":v}));
        }
    }
    Ok(json!({"selected":"","profiles":{}}))
}
fn store(app: &AppHandle, v: &Value) -> Result<()> {
    write_vault(&file(app)?, v)
}
fn write_vault(path: &Path, v: &Value) -> Result<()> {
    let tmp = path.with_extension("new");
    fs::write(&tmp, protect(serde_json::to_vec(v)?, true)?)?;
    fs::rename(tmp, path)?;
    Ok(())
}
fn profile(body: &Value) -> Result<Value> {
    let items = body["items"].as_array().ok_or("No YouTube channel found")?;
    if items.len() != 1 || s(&items[0], "id").is_empty() {
        return Err("Sign in with exactly one YouTube channel.".into());
    }
    let sn = &items[0]["snippet"];
    Ok(json!({"id":items[0]["id"],"name":sn["title"],"image":sn["thumbnails"]["default"]["url"]}))
}
fn identify(auth: &str) -> Result<Value> {
    let mut response = http_agent()
        .get("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true")
        .header("Authorization", auth)
        .call()
        .map_err(|_| "Could not verify your channel. Reconnect and allow channel access.")?;
    profile(&response.body_mut().read_json()?)
}
fn summary(v: &Value) -> Value {
    let profiles: Vec<_> = v["profiles"]
        .as_object()
        .unwrap()
        .values()
        .map(|p| p["profile"].clone())
        .collect();
    json!({"profiles":profiles,"selected":v["selected"],"legacy":v["legacy"].is_object()})
}
pub fn accounts(app: &AppHandle, action: &str, id: &str) -> Result<Value> {
    let _lock = VAULT.lock().unwrap();
    let mut v = load(app)?;
    if action == "select_channel" || action == "disconnect" {
        if id.is_empty() || v["profiles"][id].is_null() {
            return Err("Choose a connected channel".into());
        }
        if action == "disconnect" {
            v["profiles"].as_object_mut().unwrap().remove(id);
            if v["selected"] == id {
                v["selected"] = json!("")
            }
        } else {
            v["selected"] = json!(id)
        }
        store(app, &v)?;
    }
    Ok(summary(&v))
}
fn verify(expected: &str, selected: &str, actual: &str) -> Result<()> {
    if expected.is_empty() || expected != selected || actual != expected {
        return Err("Channel mismatch. Upload blocked. Select the intended channel again.".into());
    }
    Ok(())
}
#[test]
fn channel_guard() {
    let p = profile(&json!({"items":[{"id":"A","snippet":{"title":"Demo"}}]})).unwrap();
    assert!(verify("A", "A", s(&p, "id")).is_ok());
    assert!(verify("B", "A", "A").is_err());
    assert!(verify("A", "A", "B").is_err());
    assert!(verify("", "", "").is_err());
    assert!(profile(&json!({"items":[{},{}]})).is_err());
    let v = json!({"selected":"A","profiles":{"A":{"profile":p,"refresh":"hidden"},"B":{"profile":{"id":"B"}}}});
    assert_eq!(summary(&v)["profiles"].as_array().unwrap().len(), 2);
    assert!(!summary(&v).to_string().contains("hidden"));
}
fn permissions(response: &Value) -> Result<()> {
    if let Some(scopes) = response["scope"].as_str() {
        for required in [
            "https://www.googleapis.com/auth/youtube.upload",
            "https://www.googleapis.com/auth/youtube.readonly",
        ] {
            if !scopes.split_whitespace().any(|v| v == required) {
                return Err("Google did not grant both permissions. Sign in again and allow channel identification and uploads.".into());
            }
        }
    }
    Ok(())
}
#[test]
fn limited_grants() {
    assert!(
        permissions(&json!({"scope":"https://www.googleapis.com/auth/youtube.upload"})).is_err()
    );
    assert!(permissions(&json!({"scope":"https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload"})).is_ok());
}
fn saved_client(v: &Value) -> Result<Value> {
    let c = if v["legacy"].is_object() {
        &v["legacy"]
    } else {
        &v["profiles"][s(v, "selected")]
    };
    if !s(c, "id").ends_with(".apps.googleusercontent.com") || s(c, "secret").is_empty() {
        return Err("Choose a Desktop client JSON to connect.".into());
    }
    Ok(json!({"client_id":c["id"],"client_secret":c["secret"]}))
}
#[test]
fn old_connection_is_not_an_upload_target() {
    let old = json!({"selected":"","profiles":{},"legacy":{"id":"test.apps.googleusercontent.com","secret":"hidden","refresh":"private"}});
    assert_eq!(
        summary(&old),
        json!({"selected":"","profiles":[],"legacy":true})
    );
    assert!(verify("", "", "channel").is_err());
    let client = saved_client(&old).unwrap();
    assert_eq!(client["client_id"], "test.apps.googleusercontent.com");
    assert!(client.get("refresh").is_none());
    assert!(saved_client(&json!({"profiles":{},"selected":""})).is_err());
}
pub fn connect(app: &AppHandle, path: &str) -> Result<()> {
    connect_at(&file(app)?, path, None)
}
fn connect_at(location: &Path, path: &str, expected: Option<&str>) -> Result<()> {
    let session = SESSION.fetch_add(1, Ordering::SeqCst) + 1;
    let client = if path.is_empty() {
        let vault = read_vault(location)?;
        saved_client(&vault)?
    } else {
        client(Path::new(path))?
    };
    let id = s(&client, "client_id");
    let secret = s(&client, "client_secret");
    let listener = TcpListener::bind("127.0.0.1:0")?;
    listener.set_nonblocking(true)?;
    let redirect = format!("http://{}/", listener.local_addr()?);
    let state = uuid::Uuid::new_v4().to_string();
    let verifier = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let challenge = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(Sha256::digest(verifier.as_bytes()));
    let mut auth = Url::parse("https://accounts.google.com/o/oauth2/v2/auth")?;
    auth.query_pairs_mut().extend_pairs([
        ("client_id", id),
        ("redirect_uri", &redirect),
        ("scope", "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"),
        ("response_type", "code"),
        ("access_type", "offline"),
        ("prompt", "select_account consent"),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    browser(auth.as_str())?;
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(420) {
        if SESSION.load(Ordering::SeqCst) != session {
            return Err("Sign-in cancelled".into());
        }
        if let Ok((mut conn, _)) = listener.accept() {
            conn.set_read_timeout(Some(Duration::from_secs(3)))?;
            let mut buf = [0; 8192];
            let n = conn.read(&mut buf)?;
            let request = String::from_utf8_lossy(&buf[..n]);
            let url =
                Url::parse(&redirect)?.join(request.split_whitespace().nth(1).unwrap_or("/"))?;
            let params: std::collections::HashMap<_, _> = url.query_pairs().into_owned().collect();
            let _=conn.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nReturn to Starframe to check connection status.");
            drop(conn);
            if params.get("state") != Some(&state) {
                continue;
            }
            if params.contains_key("error") {
                return Err("Google denied sign-in. Check the Audience list for this client project, then choose a Google account that manages the Brand Account.".into());
            }
            let response = token(&[
                ("code", params.get("code").ok_or("Authorization declined")?),
                ("client_id", id),
                ("client_secret", secret),
                ("redirect_uri", &redirect),
                ("grant_type", "authorization_code"),
                ("code_verifier", &verifier),
            ])?;
            permissions(&response)?;
            let refresh = response["refresh_token"]
                .as_str()
                .ok_or("No refresh token returned")?;
            if SESSION.load(Ordering::SeqCst) != session {
                return Err("Sign-in cancelled".into());
            }
            let profile = identify(&format!("Bearer {}", s(&response, "access_token")))?;
            if SESSION.load(Ordering::SeqCst) != session {
                return Err("Sign-in cancelled".into());
            }
            if expected.is_some_and(|name| s(&profile, "name") != name) {
                return Err("Different channel selected. No changes saved.".into());
            }
            let _lock = VAULT.lock().unwrap();
            let mut vault = read_vault(location)?;
            let channel = s(&profile, "id").to_string();
            vault["profiles"][&channel] =
                json!({"profile":profile,"id":id,"secret":secret,"refresh":refresh});
            vault["selected"] = json!(channel);
            vault.as_object_mut().unwrap().remove("legacy");
            write_vault(location, &vault)?;
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(150))
    }
    Err("Sign-in timed out".into())
}
static UPLOAD: Mutex<()> = Mutex::new(());
static CANCEL: AtomicUsize = AtomicUsize::new(0);
pub fn cancel_upload() {
    CANCEL.fetch_add(1, Ordering::SeqCst);
}
fn checkpoint(app: &AppHandle, key: &str) -> Result<PathBuf> {
    let job = uuid::Uuid::parse_str(key)?;
    Ok(file(app)?.with_file_name(format!("upload-{job}.dpapi")))
}
pub fn discard(app: &AppHandle, key: &str) -> Result<()> {
    let _guard = UPLOAD
        .try_lock()
        .map_err(|_| "Wait for the active transfer to finish")?;
    let path = checkpoint(app, key)?;
    if path.exists() {
        fs::remove_file(path)?
    }
    Ok(())
}
fn next_byte(range: Option<&str>, total: u64) -> Result<u64> {
    let Some(r) = range else { return Ok(0) };
    let last = r
        .strip_prefix("bytes=0-")
        .ok_or("Invalid server offset")?
        .parse::<u64>()?;
    if last >= total.saturating_sub(1) {
        return Err("Invalid resume position".into());
    }
    Ok(last + 1)
}
#[test]
fn resume_ranges() {
    assert_eq!(next_byte(Some("bytes=0-99"), 200).unwrap(), 100);
    assert_eq!(next_byte(None, 200).unwrap(), 0);
    assert!(next_byte(Some("bytes=0-200"), 200).is_err());
    assert!(next_byte(Some("bytes=3-10"), 200).is_err());
}
fn upload_changes(vid:&str, title:&str)->Value{
    let mut changes = json!({"link":format!("https://youtu.be/{vid}")});
    let title=title.trim().trim_end_matches(" [Uploaded]");
    if !title.is_empty() { changes["title"] = json!(format!("{title} [Uploaded]")); }
    changes
}
#[test]
fn uploaded_name(){
    let patch=upload_changes("example","New title [Uploaded]");
    assert_eq!(patch["title"],"New title [Uploaded]");
    assert!(patch.get("path").is_none());
    assert_eq!(patch["link"],"https://youtu.be/example");
}

pub fn upload(app: &AppHandle, db: &Db, a: &Value) -> Result<Value> {
    let id = s(a, "id");
    let _guard = UPLOAD.try_lock().map_err(|_| "Another upload is active")?;
    let generation = CANCEL.load(Ordering::SeqCst);
    let checkpoint = checkpoint(app, s(a, "job"))?;
    let source = db.get(id)?;
    let path = library::check(&source)?;
    let fingerprint =
        json!({"request":a,"path":source["path"],"size":source["size"],"stamp":source["stamp"]});
    let guard = || -> Result<()> {
        if generation != CANCEL.load(Ordering::SeqCst) {
            return Err("Transfer stopped".into());
        }
        let prefs = db.prefs()?;
        if prefs["offlineMode"] == true || prefs["nativeYoutube"] == false {
            return Err("Uploads disabled".into());
        }
        verify(s(a, "channel"), s(&load(app)?, "selected"), s(a, "channel"))
    };
    if a["confirmed"] != true || !matches!(s(a, "privacy"), "private" | "public" | "unlisted") {
        return Err("Confirm the upload first".into());
    }
    let vault = load(app)?;
    let expected = s(a, "channel");
    verify(expected, s(&vault, "selected"), expected)?;
    let c = &vault["profiles"][expected];
    let t = token(&[
        ("client_id", s(&c, "id")),
        ("client_secret", s(&c, "secret")),
        ("refresh_token", s(&c, "refresh")),
        ("grant_type", "refresh_token"),
    ])?;
    let auth = format!("Bearer {}", s(&t, "access_token"));
    verify(
        expected,
        s(&load(app)?, "selected"),
        s(&identify(&auth)?, "id"),
    )?;
    let mut input = fs::File::open(path)?;
    let total = input.metadata()?.len();
    let thumb = Path::new(s(a, "thumbnail"));
    if !s(a, "thumbnail").is_empty()
        && (thumb.metadata()?.len() > 2097152
            || !matches!(
                thumb
                    .extension()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_lowercase()
                    .as_str(),
                "jpg" | "png" | "jpeg"
            ))
    {
        return Err("Use a JPEG or PNG up to 2 MB".into());
    }
    guard()?;
    let resume = checkpoint.exists();
    let location = if resume {
        let saved: Value = serde_json::from_slice(&protect(fs::read(&checkpoint)?, false)?)?;
        if saved["fingerprint"] != fingerprint {
            return Err("Source or upload details changed. Remove the old job.".into());
        }
        s(&saved, "session").to_owned()
    } else {
        let response=http_agent().post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status")
 .header("Authorization",&auth).header("X-Upload-Content-Length",total.to_string()).header("X-Upload-Content-Type","application/octet-stream")
 .send_json(json!({"snippet":{"title":a["title"],"description":a["description"],"tags":a["tags"],"categoryId":"20"},"status":{"privacyStatus":a["privacy"]}}))?;
        let session = response
            .headers()
            .get("Location")
            .ok_or("Upload session unavailable")?
            .to_str()?;
        let record = json!({"session":session,"fingerprint":fingerprint});
        fs::write(&checkpoint, protect(serde_json::to_vec(&record)?, true)?)?;
        session.to_owned()
    };
    let session = location.as_str();
    if !session.starts_with("https://www.googleapis.com/")
        && !session.starts_with("https://youtube.googleapis.com/")
    {
        return Err("Unexpected upload host".into());
    }
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(300)))
        .max_redirects(0)
        .build()
        .new_agent();
    let mut buf = vec![0; 8 * 1024 * 1024];
    let mut pos = 0u64;
    let mut query = resume;
    while pos < total {
        guard()?;
        let mut res = if query {
            query = false;
            let r = agent
                .put(session)
                .header("Authorization", &auth)
                .header("Content-Range", format!("bytes */{total}"))
                .header("Content-Length", "0")
                .send_empty()
                .map_err(|_| {
                    "Cannot resume. Check the connection or whether the upload session expired."
                })?;
            if r.status().as_u16() == 308 {
                pos = next_byte(
                    r.headers().get("Range").and_then(|v| v.to_str().ok()),
                    total,
                )?;
                input.seek(SeekFrom::Start(pos))?;
                continue;
            }
            r
        } else {
            let count = (total - pos).min(buf.len() as u64) as usize;
            input.read_exact(&mut buf[..count])?;
            let end = pos + count as u64;
            let r = agent
                .put(session)
                .header("Authorization", &auth)
                .header("Content-Type", "application/octet-stream")
                .header("Content-Range", format!("bytes {pos}-{}/{total}", end - 1))
                .send(&buf[..count])
                .map_err(|_| "Upload interrupted. Resume from Uploads.")?;
            if r.status().as_u16() == 308 {
                let next = next_byte(
                    r.headers().get("Range").and_then(|v| v.to_str().ok()),
                    total,
                )?;
                if next <= pos || next > end {
                    return Err("Unexpected server offset".into());
                }
                input.seek(SeekFrom::Start(next))?;
                pos = next;
                app.emit("upload-progress", pos as f64 / total as f64)?;
                continue;
            }
            r
        };
        if res.status().is_success() {
            let result: Value = res.body_mut().read_json()?;
            let vid = result["id"]
                .as_str()
                .ok_or("YouTube returned no video ID")?;
            let title = result["snippet"]["title"].as_str().unwrap_or(s(a, "title"));
            let clip = db.patch(id, upload_changes(vid, title))?;
            let mut warning = "";
            if !s(a, "thumbnail").is_empty() {
                let send = || -> Result<()> {
                    http_agent().post(format!("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId={vid}&uploadType=media")).header("Authorization",&auth).header("Content-Type","application/octet-stream").send(fs::read(thumb)?.as_slice())?;
                    Ok(())
                };
                if send().is_err() {
                    warning = "Video uploaded. Set the thumbnail in YouTube Studio."
                }
            }
            return Ok(
                json!({"clip":clip,"warning":warning,"privacy":result["status"]["privacyStatus"]}),
            );
        }
        return Err("Unexpected upload response. Check the channel before retrying.".into());
    }
    Err("No completion received".into())
}
#[test]
fn secure_roundtrip() {
    let data = b"sample".to_vec();
    let enc = protect(data.clone(), true).unwrap();
    assert_ne!(data, enc);
    assert_eq!(protect(enc, false).unwrap(), data)
}

#[test]
fn client_picker() -> Result<()> {
    let folder = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    fs::create_dir(&folder)?;
    let good = folder.join("client_secret_fixture.json");
    let bad = folder.join("client_secret_web.json");
    let unrelated = folder.join("unrelated.json");
    let sample = json!({"client_id":"example.apps.googleusercontent.com","client_secret":"test-only","project_id":"test-project"});
    fs::write(&good, json!({"installed":sample}).to_string())?;
    fs::copy(&good, &unrelated)?;
    fs::write(&bad, json!({"web":sample}).to_string())?;
    let found = downloads(&folder)?;
    assert_eq!(found, vec![json!({"project":"test-project","path":good})]);
    assert!(info(&bad).is_err());
    for path in [good, bad, unrelated] {
        fs::remove_file(path)?
    }
    fs::remove_dir(folder)?;
    Ok(())
}
