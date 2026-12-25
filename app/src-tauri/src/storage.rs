use super::*;

// Check write access with a unique file. A read-only recording drive can still be indexed.
fn writable(dir: &Path) -> bool {
    if !dir.is_absolute() || fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(".starframe-{}", uuid::Uuid::new_v4()));
    if let Ok(file) = fs::File::create_new(&probe) {
        drop(file);
        return fs::remove_file(probe).is_ok();
    }
    false
}
fn choose(recordings: Option<&Path>, videos: &Path, local: &Path) -> Result<Value> {
    let mut candidates = Vec::new();
    if let Some(path) = recordings.filter(|p| p.is_dir() && p.is_absolute()) {
        if path.ancestors().last() != videos.ancestors().last() {
            if let Some(root) = path.ancestors().last() {
                candidates.push(root.join("Starframe"))
            }
            candidates.push(path.join("Starframe"));
        } else {
            candidates.push(videos.join("Starframe"));
            candidates.push(path.join("Starframe"));
        }
    }
    if !candidates.contains(&videos.join("Starframe")) {
        candidates.push(videos.join("Starframe"))
    }
    candidates.push(local.join("Media"));
    for dir in candidates {
        if writable(&dir)
            && writable(&dir.join("Exports"))
            && writable(&dir.join(".starframe-cache"))
        {
            return Ok(json!({"cache":dir,"folder":dir.join("Exports")}));
        }
    }
    Err("No writable Starframe media folder available".into())
}
pub fn locations(app: &AppHandle, recordings: Option<&Path>) -> Result<Value> {
    #[cfg(feature = "smoke")]
    let local = PathBuf::from(app.state::<Db>().0.lock().unwrap().path().unwrap())
        .parent()
        .unwrap()
        .to_owned();
    #[cfg(feature = "smoke")]
    let videos = local.join("Videos");
    #[cfg(not(feature = "smoke"))]
    let local = app.path().app_local_data_dir()?;
    #[cfg(not(feature = "smoke"))]
    let videos = app
        .path()
        .video_dir()
        .unwrap_or(app.path().home_dir()?.join("Videos"));
    choose(recordings, &videos, &local)
}
pub fn initialize(app: &AppHandle, p: &mut Value) -> Result<()> {
    let legacy = !p["storageAuto"].is_boolean()
        && (s(p, "cache") == r"F:\Starframe" || s(p, "folder") == r"F:\Starframe\Exports")
        && !Path::new(r"F:\").exists();
    let cache = s(p, "cache").is_empty() || (legacy && s(p, "cache") == r"F:\Starframe");
    let folder = s(p, "folder").is_empty() || (legacy && s(p, "folder") == r"F:\Starframe\Exports");
    if cache || folder {
        let recordings = p["folders"][0].as_str().map(Path::new);
        let paths = locations(app, recordings)?;
        p["storageAuto"] = json!(cache && folder && recordings.is_none());
        if cache {
            p["cache"] = paths["cache"].clone()
        }
        if folder {
            p["folder"] = paths["folder"].clone()
        }
    } else if !p["storageAuto"].is_boolean() {
        p["storageAuto"] = json!(false)
    }
    Ok(())
}
#[test]
fn first_run() -> Result<()> {
    let base = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let videos = base.join("Videos");
    let prefs = choose(None, &videos, &base)?;
    assert_eq!(
        media::cache(&prefs)?,
        videos.join(r"Starframe\.starframe-cache")
    );
    assert!(videos.join(r"Starframe\Exports").is_dir());
    let blocked = base.join("blocked");
    fs::write(&blocked, "x")?;
    assert_eq!(
        choose(None, &blocked, &base)?["cache"],
        json!(base.join("Media"))
    );
    Ok(())
}

fn available(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetDiskFreeSpaceExW(
            directory: *const u16,
            available: *mut u64,
            total: *mut u64,
            free: *mut u64,
        ) -> i32;
    }
    let mut bytes = 0;
    let parent = path.ancestors().find(|dir| dir.is_dir())?;
    let wide: Vec<_> = parent.as_os_str().encode_wide().chain([0]).collect();
    let ok = unsafe {
        GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut bytes,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some(bytes)
}
pub fn dashboard(db: &Db, p: &Value, detect: bool) -> Result<Value> {
    use sha2::{Digest, Sha256};
    use std::collections::BTreeMap;
    let mut sizes = BTreeMap::<u64, Vec<Value>>::new();
    let mut games = BTreeMap::<String, u64>::new();
    let (mut original, mut edited, mut skipped) = (0u64, 0u64, 0u64);
    // Avoid materializing audio tracks, tags and unrelated library fields in the dashboard.
    {
        let connection = db.0.lock().unwrap();
        let mut stmt=connection.prepare("SELECT json_object('path',body->'$.path','game',body->'$.game','size',body->'$.size','stamp',body->'$.stamp','offline',body->'$.offline','edited',body->'$.edited') FROM clips")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        for row in rows {
            let clip: Value = serde_json::from_str(&row?)?;
            if clip["offline"] == true {
                skipped += 1;
                continue;
            }
            let n = clip["size"].as_u64().unwrap_or(0);
            if clip["edited"] == true {
                edited += n
            } else {
                original += n
            }
            *games.entry(s(&clip, "game").to_owned()).or_default() += n;
            if detect && n > 0 {
                sizes.entry(n).or_default().push(clip)
            }
        }
    }
    let mut duplicates = Vec::new();
    let mut redundant = 0u64;
    for (size, group) in sizes {
        if group.len() < 2 {
            continue;
        }
        let mut hashes = BTreeMap::<[u8; 32], Vec<String>>::new();
        for v in group {
            let hash = || -> Result<[u8; 32]> {
                let path = library::check(&v)?;
                let mut file = fs::File::open(path)?;
                let mut hash = Sha256::new();
                if std::io::copy(&mut file, &mut hash)? != size {
                    return Err("Changed file".into());
                }
                library::check(&v)?;
                Ok(hash.finalize().into())
            };
            match hash() {
                Ok(h) => hashes.entry(h).or_default().push(s(&v, "path").to_owned()),
                Err(_) => skipped += 1,
            }
        }
        for paths in hashes.into_values().filter(|g| g.len() > 1) {
            redundant += size * (paths.len() - 1) as u64;
            duplicates.push(json!({"paths":paths,"size":size}))
        }
    }
    let (mut thumbs, mut temporary) = (0u64, 0u64);
    let dir = Path::new(s(p, "cache")).join(".starframe-cache");
    let folder = Path::new(s(p, "folder"));
    for location in [&dir, folder] {
        if !location.is_absolute() {
            continue;
        }
        for entry in fs::read_dir(location).into_iter().flatten().flatten() {
            let path = entry.path();
            let Ok(m) = entry.metadata() else { continue };
            if !m.is_file() {
                continue;
            }
            let ext = path.extension().and_then(|x| x.to_str()).unwrap_or("");
            if location == dir && ext == "jpg" {
                thumbs += m.len()
            } else if (location == dir && matches!(ext, "mp4" | "tmp" | "png"))
                || (ext == "partial"
                    && path
                        .file_stem()
                        .and_then(|x| x.to_str())
                        .and_then(|x| x.rsplit('.').next())
                        .is_some_and(|x| uuid::Uuid::parse_str(x).is_ok()))
            {
                temporary += m.len()
            }
        }
    }
    Ok(
        json!({"games":games,"original":original,"edited":edited,"skipped":skipped,"duplicates":duplicates,"redundant":redundant,"thumbs":thumbs,"temporary":temporary,"free":available(folder),"folder":folder,"checked":detect}),
    )
}
#[test]
fn identical_files_only() -> Result<()> {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    fs::create_dir_all(&dir)?;
    let db = Db::open(":memory:".into())?;
    let p = json!({"cache":dir,"folder":dir,"folders":[dir]});
    for (name, body) in [("a", "same"), ("b", "same"), ("c", "diff")] {
        fs::write(dir.join(format!("{name}.mp4")), body)?
    }
    library::scan(&db, &p, None, |_| {})?;
    let report = dashboard(&db, &p, true)?;
    assert_eq!(report["original"], 12);
    assert_eq!(report["redundant"], 4);
    assert_eq!(
        report["duplicates"][0]["paths"].as_array().unwrap().len(),
        2
    );
    assert!(report["free"].as_u64().unwrap() > 0);
    for name in ["a", "b", "c"] {
        fs::remove_file(dir.join(format!("{name}.mp4")))?
    }
    fs::remove_dir(dir)?;
    Ok(())
}

#[test]
fn benchmark_dashboard() -> Result<()> {
    let db = Db::open(":memory:".into())?;
    let body=json!({"path":"test.mp4","size":1000,"game":"Fixture","tags":["win"],"extra":"x".repeat(1024)}).to_string();
    {
        let mut c = db.0.lock().unwrap();
        let tx = c.transaction()?;
        for id in 0..10000 {
            tx.execute(
                "INSERT INTO clips(id,body) VALUES(?,?)",
                rusqlite::params![id, body],
            )?;
        }
        tx.commit()?;
    }
    let start = std::time::Instant::now();
    let report = dashboard(&db, &json!({}), false)?;
    assert_eq!(report["original"], 10000000);
    eprintln!(
        "Dashboard 10000 clips {:?}, excluded {} bytes of unrelated metadata",
        start.elapsed(),
        1024 * 10000
    );
    Ok(())
}
