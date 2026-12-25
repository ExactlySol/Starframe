use super::*;
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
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
        .send(body)?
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
pub fn connect(app: &AppHandle, path: &str) -> Result<()> {
    let session = SESSION.fetch_add(1, Ordering::SeqCst) + 1;
    let client = client(Path::new(path))?;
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
        ("scope", "https://www.googleapis.com/auth/youtube.upload"),
        ("response_type", "code"),
        ("access_type", "offline"),
        ("prompt", "consent"),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
    ]);
    browser(auth.as_str())?;
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(180) {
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
            let response = token(&[
                ("code", params.get("code").ok_or("Authorization declined")?),
                ("client_id", id),
                ("client_secret", secret),
                ("redirect_uri", &redirect),
                ("grant_type", "authorization_code"),
                ("code_verifier", &verifier),
            ])?;
            let refresh = response["refresh_token"]
                .as_str()
                .ok_or("No refresh token returned")?;
            if SESSION.load(Ordering::SeqCst) != session {
                return Err("Sign-in cancelled".into());
            }
            fs::write(
                file(app)?,
                protect(
                    serde_json::to_vec(&json!({"id":id,"secret":secret,"refresh":refresh}))?,
                    true,
                )?,
            )?;
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(150))
    }
    Err("Sign-in timed out".into())
}
pub fn upload(app: &AppHandle, db: &Db, a: &Value) -> Result<Value> {
    let id = s(a, "id");
    let path = library::check(&db.get(id)?)?;
    if a["confirmed"] != true || !matches!(s(a, "privacy"), "private" | "public" | "unlisted") {
        return Err("Confirm the upload first".into());
    }
    let c: Value = serde_json::from_slice(&protect(fs::read(file(app)?)?, false)?)?;
    let t = token(&[
        ("client_id", s(&c, "id")),
        ("client_secret", s(&c, "secret")),
        ("refresh_token", s(&c, "refresh")),
        ("grant_type", "refresh_token"),
    ])?;
    let auth = format!("Bearer {}", s(&t, "access_token"));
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
    let response=http_agent().post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status")
 .header("Authorization",&auth).header("X-Upload-Content-Length",total.to_string()).header("X-Upload-Content-Type","application/octet-stream")
 .send_json(json!({"snippet":{"title":a["title"],"description":a["description"],"tags":a["tags"],"categoryId":"20"},"status":{"privacyStatus":a["privacy"]}}))?;
    let session = response
        .headers()
        .get("Location")
        .ok_or("Upload session unavailable")?
        .to_str()?;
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
    while pos < total {
        let count = (total - pos).min(buf.len() as u64) as usize;
        input.read_exact(&mut buf[..count])?;
        let end = pos + count as u64;
        let mut res = agent
            .put(session)
            .header("Authorization", &auth)
            .header("Content-Type", "application/octet-stream")
            .header("Content-Range", format!("bytes {pos}-{}/{total}", end - 1))
            .send(&buf[..count])?;
        if res.status().is_success() {
            let result: Value = res.body_mut().read_json()?;
            let vid = result["id"]
                .as_str()
                .ok_or("YouTube returned no video ID")?;
            let clip = db.patch(id, json!({"link":format!("https://youtu.be/{vid}")}))?;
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
        if res.status().as_u16() != 308
            || res.headers().get("Range").and_then(|v| v.to_str().ok())
                != Some(format!("bytes=0-{}", end - 1).as_str())
        {
            return Err("Upload interrupted. Check YouTube Studio before retrying.".into());
        }
        pos = end;
        app.emit("progress", pos as f64 / total as f64)?;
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
