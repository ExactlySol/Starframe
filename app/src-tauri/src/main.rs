#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use base64::{engine::general_purpose::STANDARD, Engine};
use library::Db;
use serde_json::{json, Value};
use std::{
    fs,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager};
mod library;
mod media;
mod playback;
mod recovery;
mod share_links;
mod startup;
mod steam;
mod storage;
mod updates;
mod youtube;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
fn hidden(exe: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut c = Command::new(exe);
    c.creation_flags(0x08000000);
    c
}
fn browser(url: &str) -> Result<()> {
    if ![
        "https://github.com/ExactlySol/Starframe/",
        "https://studio.youtube.com/",
        "https://console.cloud.google.com/",
        "https://youtu.be/",
        "https://accounts.google.com/",
    ]
    .iter()
    .any(|p| url.starts_with(p))
    {
        return Err("Invalid URL".into());
    }
    hidden("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(url)
        .spawn()?;
    Ok(())
}
fn sharex(custom: &str) -> Result<PathBuf> {
    let mut options = vec![];
    if custom.is_empty() {
        for key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(key) {
                for suffix in [
                    r"ShareX\ShareX.exe",
                    r"Programs\ShareX\ShareX.exe",
                    r"Steam\steamapps\common\ShareX\ShareX.exe",
                    r"Steam\steamapps\common\ShareX\Updates\ShareX.exe",
                ] {
                    options.push(PathBuf::from(&base).join(suffix))
                }
            }
        }
        for drive in ["C", "D", "E", "F"] {
            for file in [r"Updates\ShareX.exe", "ShareX.exe"] {
                options
                    .push(format!(r"{drive}:\SteamLibrary\steamapps\common\ShareX\{file}").into())
            }
        }
    } else {
        options.push(PathBuf::from(custom))
    }
    options
        .into_iter()
        .find(|p| {
            p.is_absolute()
                && p.is_file()
                && p.file_name().unwrap().eq_ignore_ascii_case("ShareX.exe")
        })
        .ok_or_else(|| "ShareX.exe not found. Select it under Settings → Integrations.".into())
}
static SCAN: Mutex<()> = Mutex::new(());
static PREVIEWS: Mutex<Vec<(String, PathBuf)>> = Mutex::new(Vec::new());
fn release(id: &str) {
    playback::release(id);
    PREVIEWS.lock().unwrap().retain(|(key, path)| {
        if !id.is_empty() && key != id {
            return true;
        }
        fs::remove_file(path).is_err()
    });
}
fn version_parts(tag: &str) -> Result<[u32; 3]> {
    let mut parts = tag.trim_start_matches('v').split('.');
    let mut result = [0; 3];
    for value in &mut result {
        *value = parts.next().ok_or("Missing version")?.parse()?
    }
    if parts.next().is_some() {
        return Err("Invalid version".into());
    }
    Ok(result)
}
#[test]
fn compare_releases() {
    assert!(version_parts("v1.10.0").unwrap() > version_parts("1.9.0").unwrap());
    assert!(version_parts("v1.0.0-alpha").is_err());
}
fn check_version(app: &AppHandle, open: bool, install: bool) -> Result<Value> {
    let client = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(15)))
        .build()
        .new_agent();
    let release: Value = client
        .get("https://api.github.com/repositories/1510775895/releases/latest")
        .header("User-Agent", "Starframe")
        .call()?
        .body_mut()
        .read_json()?;
    let tag = s(&release, "tag_name");
    let newer = version_parts(tag)? > version_parts(env!("CARGO_PKG_VERSION"))?;
    if install && newer {
        updates::install(app, &release)?;
        return Ok(json!({"tag":tag,"newer":true,"started":true}));
    }
    if open && newer {
        let url = url::Url::parse(s(&release, "html_url"))?;
        if url.scheme() != "https"
            || url.host_str() != Some("github.com")
            || !url
                .path()
                .ends_with(&format!("/Starframe/releases/tag/{tag}"))
        {
            return Err("Unexpected release URL".into());
        }
        hidden("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(url.as_str())
            .spawn()?;
    }
    Ok(json!({"tag":tag,"newer":newer}))
}
fn run(app: AppHandle, op: &str, a: Value) -> Result<Value> {
    let Some(db) = app.try_state::<Db>() else {
        let error = app.state::<recovery::Failure>();
        if op != "rescue" || error.1.contains("Unsupported library version") {
            return Ok(
                json!({"failure":error.1,"recoverable":!error.1.contains("Unsupported library version")}),
            );
        }
        let _lock = error.2.lock().unwrap();
        if app.try_state::<Db>().is_some() {
            return Err("Library already recovered.".into());
        }
        let (db, archive) = recovery::rescue(&error.0, Path::new(s(&a, "path")))?;
        app.manage(db);
        return Ok(json!(archive));
    };
    let p = db.prefs()?;
    if p["nativeYoutube"] == false
        && !(op == "browser" && s(&a, "url").starts_with("https://github.com/ExactlySol/Starframe/"))
        && matches!(
            op,
            "browser" | "find_client" | "client_info" | "connect" | "upload"
        )
    {
        return Err("Native YouTube is disabled in Settings.".into());
    }
    if p["offlineMode"] == true
        && matches!(
            op,
            "check_version" | "browser" | "steam_title" | "steam_search" | "connect" | "upload" | "share"
        )
    {
        return Err("Offline mode is on. Turn it off in Settings to go online.".into());
    }
    let id = s(&a, "id");
    let mut out = Value::Null;
    match op {
        "check_version" => {
            out = check_version(
                &app,
                a["open"] == true,
                a["install"] == true && updates::automatic(&p),
            )?
        }
        #[cfg(feature = "smoke")]
        "report" => {
            use std::io::Write;
            if a["refresh"] == true {
                app.emit("batch", db.all()?)?;
            }
            let mut f = fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(std::env::current_dir()?.join("report.txt"))?;
            writeln!(f, "{a}")?;
            if a["exit"] == true {
                app.exit(0)
            }
        }
        "maintain_cache" => media::maintain(
            &p,
            p["cacheMB"].as_u64().unwrap_or(512).clamp(64, 4096) * 1048576,
            86400,
        )?,
        "dashboard" => out = storage::dashboard(&db, &p, a["detect"] == true)?,
        "storage" => out = storage::locations(&app, Some(Path::new(s(&a, "path"))))?,
        "init" => {
            let mut p = p;
            updates::initialize_preferences(&mut p);
            storage::initialize(&app, &mut p)?;
            db.save(&p)?;
            out = json!({"prefs":p,"clips":db.all()?,"sharex":sharex(s(&p,"sharex")).ok(),"channels":youtube::accounts(&app,"","").ok()})
        }
        "save" => db.save(&a)?,
        "startup" => out = json!(startup::status(a["enabled"].as_bool())?),
        "backup" => out = json!(recovery::backup(&db, Path::new(s(&a, "path")))?),
        "restore" => {
            let _guard = SCAN.lock().unwrap();
            out = json!(recovery::restore(&db, Path::new(s(&a, "path")))?);
        }
        "settings_export" => {
            out = json!(recovery::export(
                a.get("preferences").unwrap_or(&p),
                Path::new(s(&a, "path"))
            )?)
        }
        "settings_import" => out = recovery::import(Path::new(s(&a, "path")))?,
        "drop_import" => {
            let _guard = SCAN.lock().unwrap();
            let mut folders = Vec::new();
            let mut files = Vec::new();
            for name in a
                .as_array()
                .ok_or("Choose files")?
                .iter()
                .filter_map(Value::as_str)
            {
                let path = Path::new(name);
                if !path.is_absolute() {
                    continue;
                }
                if path.is_dir() {
                    folders.push(path)
                } else if path.is_file() && library::video(path) {
                    let clip = library::scan(&db, &p, Some(path), |_| {})?;
                    if clip.is_object() {
                        files.push(clip)
                    }
                }
            }
            out = json!({"folders":folders,"files":files})
        }
        "scan" => {
            let _lock = SCAN.lock().unwrap();
            library::watch(app.clone(), &p)?;
            out = library::scan(&db, &p, None, |items| {
                let _ = app.emit("batch", items);
            })?;
        }
        "drives" => {
            out = json!(a
                .as_array()
                .into_iter()
                .flatten()
                .map(|x| Path::new(x.as_str().unwrap_or_default()).exists())
                .collect::<Vec<_>>())
        }
        "patch" => {
            let mut changes = json!({});
            for key in [
                "title",
                "mix",
                "favorite",
                "game",
                "tags",
                "collections",
                "last",
                "link",
                "edited",
                "thumb",
                "error",
            ] {
                if let Some(v) = a.get(key) {
                    changes[key] = v.clone()
                }
            }
            out = db.patch(id, changes)?
        }
        "metadata" => {
            let v = db.get(id)?;
            out = db.patch(id, media::probe(&app, &library::check(&v)?)?)?;
        }
        "installed_games" => out = steam::installed(),
        "steam_title" => out = steam::title(a["appId"].as_u64().ok_or("Invalid game")?)?,
        "epic_icon" => out = steam::epic_icon(s(&a,"app"))?,
        "steam_search" => out = steam::search(s(&a, "query"))?,
        "steam_icon" => {
            out = steam::icon(
                &app,
                a["appId"].as_u64().ok_or("Invalid game")?,
                p["offlineMode"] != true,
            )?
        }
        "rename_file" => {
            let _lock = SCAN.lock().unwrap();
            let v = db.get(id)?;
            let path = library::check(&v)?;
            let name = s(&a, "name").trim();
            if a["confirmed"] != v["path"]
                || name.is_empty()
                || name.ends_with('.')
                || name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
                || name.chars().any(char::is_control)
            {
                return Err("Choose a valid filename.".into());
            }
            let target = path.with_file_name(format!(
                "{}.{}",
                name,
                path.extension().unwrap().to_string_lossy()
            ));
            if target.exists() {
                return Err("A file with this name already exists.".into());
            }
            media::move_new(&path, &target)?;
            let mut changes = json!({"path":target});
            if path.file_stem().unwrap().to_string_lossy() == s(&v, "title") {
                changes["title"] = json!(name);
            }
            out = db.patch(id, changes).inspect_err(|_| {
                let _ = media::move_new(&target, &path);
            })?;
        }
        "bulk" => {
            for x in a.as_array().ok_or("Invalid changes")? {
                if !x["game"].is_null() {
                    db.patch(s(x, "id"), json!({"game":x["game"]}))?;
                }
            }
        }
        "clear" => {
            media::clear(&p)?;
            db.0.lock()
                .unwrap()
                .execute("update clips set body=json_set(body,'$.thumb','')", [])?;
        }
        "asset" => {
            let v = db.get(id)?;
            let path = if a["poster"] == true {
                PathBuf::from(s(&v, "thumb"))
            } else {
                library::check(&v)?
            };
            if !path.is_file() {
                return Err("File unavailable".into());
            }
            if a["poster"] == true {
                app.asset_protocol_scope().allow_file(&path)?;
                out = json!(path);
            } else {
                let key = if let Some(key) = a["hover"].as_str() {
                    format!("hover:{key}")
                } else {
                    id.to_owned()
                };
                out = json!(playback::open(&key, path)?);
            }
        }
        "sound" => out = media::sound(&app, &p, &a)?,
        "image" => {
            let path = Path::new(s(&a, "path"));
            if path.metadata()?.len() > 5_000_000 {
                return Err("Choose an image smaller than 5 MB".into());
            }
            let mime = match path
                .extension()
                .unwrap_or_default()
                .to_string_lossy()
                .to_lowercase()
                .as_str()
            {
                "png" => "png",
                "jpg" | "jpeg" => "jpeg",
                "webp" => "webp",
                _ => return Err("Use a PNG, WebP or JPEG image".into()),
            };
            out = json!(format!(
                "data:image/{mime};base64,{}",
                STANDARD.encode(fs::read(path)?)
            ))
        }
        "thumb" => out = media::thumb(&app, &db, &db.get(id)?, &a, &p)?,
        "frame" => {
            out = json!(format!(
                "data:image/jpeg;base64,{}",
                STANDARD.encode(media::frame(
                    &app,
                    &library::check(&db.get(id)?)?,
                    a["time"].as_f64().unwrap_or_default(),
                    1,
                    a["large"] != true
                )?)
            ))
        }
        "sequence" => {
            let preview = a["preview"] == true;
            let (path, ids) = media::sequence(&app, &db, &a, &p, preview)?;
            if preview {
                PREVIEWS.lock().unwrap().push((id.into(), path.clone()));
                out = json!(playback::open(id, path)?);
            } else {
                let _lock = SCAN.lock().unwrap();
                let new = library::scan(&db, &p, Some(&path), |_| {})?;
                let first = db.get(&ids[0])?;
                out=db.patch(s(&new,"id"),json!({"game":first["game"],"tags":first["tags"],"edited":true,"parentId":ids[0],"parentIds":ids}))?;
            }
        }
        "export" => {
            let v = db.get(id)?;
            let path = media::export(&app, &v, &a, &p)?;
            if matches!(s(&a, "format"), "gif" | "m4a") {
                return Ok(json!({"path":path}));
            }
            let _lock = SCAN.lock().unwrap();
            let new = library::scan(&db, &p, Some(&path), |_| {})?;
            out = db.patch(
                s(&new, "id"),
                json!({"game":v["game"],"tags":v["tags"],"edited":true,"parentId":v["id"]}),
            )?;
        }
        "cancel" => media::CANCEL.store(true, std::sync::atomic::Ordering::Relaxed),
        "compat" => {
            let v = db.get(id)?;
            let path = library::check(&v)?;
            let info = media::probe(&app, &path)?;
            let target = media::export(
                &app,
                &v,
                &json!({"folder":media::cache(&p)?,"name":format!("preview-{}",uuid::Uuid::new_v4()),"format":"mp4","end":info["duration"],"quality":"Balanced"}),
                &p,
            )?;
            PREVIEWS.lock().unwrap().push((id.into(), target.clone()));
            out = json!(playback::open(id, target)?)
        }
        "release" => release(id),
        "forget_clip" => {
            let _guard = SCAN.lock().unwrap();
            out = json!(db.forget(&json!([a]), false)?);
        }
        "forget_missing" => {
            let _guard = SCAN.lock().unwrap();
            out = json!(db.forget_missing(&a)?);
        }
        "remove_category" => {
            let _guard = SCAN.lock().unwrap();
            out = db.remove_category(s(&a, "name"))?;
        }
        "delete" => {
            let v = db.get(id)?;
            let path = library::check(&v)?;
            if a["confirmed"] != v["path"] {
                return Err("Confirm the exact file before deletion".into());
            }
            trash::delete(path)?;
            db.0.lock()
                .unwrap()
                .execute("delete from clips where id=?", [id])?;
        }
        "location" => {
            hidden("explorer.exe")
                .arg("/select,")
                .arg(library::check(&db.get(id)?)?)
                .spawn()?;
        }
        "running_sharex" => out = json!(share_links::running()?),
        "test" => out = json!(sharex(s(&a, "path"))?),
        "share_link" => out = share_links::poll(id)?,
        "stop_share_link" => share_links::stop(id),
        "share" => {
            if a["confirmed"] != true {
                return Err("Confirmation required".into());
            }
            let exe = sharex(s(&p, "sharex"))?;
            let stamp = share_links::stamp();
            let mut proc = Command::new(exe)
                .arg(library::check(&db.get(id)?)?)
                .spawn()?;
            std::thread::sleep(std::time::Duration::from_millis(500));
            if proc.try_wait()?.is_some_and(|x| !x.success()) {
                return Err("ShareX rejected the launch. Check its configuration.".into());
            }
            share_links::begin(id, stamp, sharex(s(&p, "sharex"))?);
        }
        "browser" => browser(s(&a, "url"))?,
        "find_client" => out = json!(youtube::downloads(&app.path().download_dir()?)?),
        "client_info" => out = youtube::info(Path::new(s(&a, "path")))?,
        "cancel_connect" => youtube::cancel(),
        "connect" => youtube::connect(&app, s(&a, "path"))?,
        "accounts" | "select_channel" | "disconnect" => out = youtube::accounts(&app, op, id)?,
        "cancel_upload" => youtube::cancel_upload(),
        "discard_upload" => youtube::discard(&app, id)?,
        "upload" => out = youtube::upload(&app, &db, &a)?,
        _ => return Err("Unknown command".into()),
    }
    Ok(out)
}
#[tauri::command]
async fn call(app: AppHandle, op: String, a: Value) -> std::result::Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || run(app, &op, a).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}
fn main() {
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            #[cfg(not(feature="smoke"))]
            let dir=app.path().app_local_data_dir()?;
            #[cfg(feature="smoke")]
            let review=std::env::current_exe()?.with_extension("review").is_file();
            #[cfg(feature="smoke")]
            let dir=if review {std::env::current_exe()?.parent().unwrap().join("sandbox")} else {std::env::current_dir()?.join("sandbox")};
            fs::create_dir_all(&dir)?;
            let path=dir.join("library.sqlite");
            match Db::open(path.clone()){
            Err(e)=>{app.manage(recovery::Failure(path,e.to_string(),Mutex::new(())));},
            Ok(db)=>{
            if db.prefs().ok().is_some_and(|p|p["hardware"]==false){
                std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS","--disable-accelerated-video-decode --disable-gpu")
            }
            #[cfg(feature="smoke")]
            db.save(&json!({"sequenceTest":std::env::var_os("STARFRAME_SEQUENCE_TEST").is_some(),"offlineMode":std::env::var_os("STARFRAME_OFFLINE_TEST").is_some(),"started":true,"folders":[dir.parent().unwrap().join("Deadlock")],"auto":false,"autoplay":false})).unwrap();
            app.manage(db);
            }}
            let builder=tauri::WebviewWindowBuilder::from_config(app,&app.config().app.windows[0])?;
            #[cfg(feature="smoke")]
            let builder=if review {builder}else{builder.initialization_script(include_str!("../smoke.js"))};
            builder.build()?;
            Ok(())
        })
        .on_window_event(|_,event|if matches!(event,tauri::WindowEvent::Destroyed){media::CANCEL.store(true,std::sync::atomic::Ordering::Relaxed);release("")})
        .invoke_handler(tauri::generate_handler![call,media::pcm])
        .run(tauri::generate_context!()).expect("Starframe could not start")
}
