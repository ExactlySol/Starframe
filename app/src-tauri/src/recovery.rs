use super::*;
use rusqlite::{params, Connection, OpenFlags};
use std::io::Write;
const SCHEMA:&str="CREATE TABLE clips(id TEXT PRIMARY KEY, body TEXT);CREATE TABLE prefs(id INTEGER PRIMARY KEY, body TEXT); PRAGMA user_version=1;";

fn verify(c: &Connection) -> Result<i64> {
    let v: i64 = c.query_row("pragma user_version", [], |r| r.get(0))?;
    if !(0..=1).contains(&v) {
        return Err("Unsupported library version. Use a newer Starframe build.".into());
    }
    let ok: String = c.query_row("pragma quick_check", [], |r| r.get(0))?;
    if ok != "ok" {
        return Err("SQLite integrity check failed".into());
    }
    for table in ["clips", "prefs"] {
        let sql = format!("SELECT id,body FROM {table} LIMIT 0");
        c.prepare(&sql)?;
    }
    Ok(v)
}
pub fn open(path: &Path) -> Result<Connection> {
    let existing = path != Path::new(":memory:") && path.try_exists()?;
    if existing && path.metadata()?.len() == 0 {
        return Err("The database file is empty.".into());
    }
    let mut c = Connection::open(path)?;
    if existing {
        if verify(&c)? == 0 {
            snapshot(&c, &path.with_file_name("backups"), "before-migration")?;
            let tx = c.transaction()?;
            tx.execute_batch("PRAGMA user_version=1")?;
            tx.commit()?;
        }
    } else {
        c.execute_batch(&format!("BEGIN; {SCHEMA} COMMIT;"))?
    }
    c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;")?;
    if c.query_row("SELECT EXISTS(SELECT 1 FROM clips WHERE NOT json_valid(body) UNION ALL SELECT 1 FROM prefs WHERE NOT json_valid(body))",[],|r|r.get::<_,bool>(0))?{
        return Err("The library contains unreadable records.".into())
    }
    Ok(c)
}
fn destination(dir: &Path, label: &str, ext: &str) -> Result<PathBuf> {
    if !dir.is_absolute() {
        return Err("Choose a backup folder".into());
    }
    fs::create_dir_all(dir)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_secs();
    Ok(dir.join(format!(
        "Starframe-{label}-{stamp}-{}.{}",
        uuid::Uuid::new_v4(),
        ext
    )))
}
fn snapshot(c: &Connection, dir: &Path, label: &str) -> Result<PathBuf> {
    let path = destination(dir, label, "sqlite")?;
    c.execute("VACUUM INTO ?1", [path.to_str().ok_or("Invalid path")?])?;
    verify(&Connection::open_with_flags(
        &path,
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?)?;
    Ok(path)
}
pub fn backup(db: &Db, dir: &Path) -> Result<PathBuf> {
    snapshot(&db.0.lock().unwrap(), dir, "library")
}
// Only portable preferences are allowed in settings files. Keep this list explicit.
fn portable(p: &Value) -> Result<Value> {
    if !p.is_object() {
        return Err("Invalid settings".into());
    }
    let mut out = json!({});
    for k in [
        "checks",
        "remember",
        "recursive",
        "auto",
        "compact",
        "collapsed",
        "steam",
        "animations",
        "hardware",
        "autoplay",
        "low",
        "pause",
        "nativeYoutube",
        "offlineMode",
    ] {
        if let Some(x) = p.get(k) {
            out[k] = json!(x.as_bool().ok_or("Invalid switch")?)
        }
    }
    for (k, min, max) in [
        ("size", 245., 500.),
        ("speed", 0.25, 2.),
        ("volume", 0., 1.),
        ("threads", 1., 8.),
        ("parallel", 1., 3.),
    ] {
        if let Some(x) = p.get(k) {
            let n = x.as_f64().ok_or("Invalid setting")?;
            if !(min..=max).contains(&n)
                || (matches!(k, "threads" | "parallel" | "size") && !x.is_u64())
            {
                return Err("Setting out of range".into());
            }
            out[k] = x.clone()
        }
    }
    for (k,values) in [
 ("view","Grid|List"),("sort","Newest first|Oldest first|Alphabetical|Longest first|Shortest first|Largest first|Smallest first"),
 ("format","mp4|webm|mkv"),("resolution","Original|1440|1080|720"),("quality","Original|High|Balanced|Compact|Lossless"),
 ("encoder","libx264|h264_nvenc|h264_qsv|h264_amf"),("provider","Ask every time|ShareX|YouTube")]{
   if let Some(x)=p.get(k){
     if !values.split('|').any(|v|x==v){return Err(format!("Invalid {k}").into())}
     out[k]=x.clone()
   }
 }
    if let Some(x) = p.get("accent") {
        let hex = s(p, "accent").strip_prefix('#').ok_or("Invalid accent")?;
        if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Invalid accent".into());
        }
        out["accent"] = x.clone()
    }
    for k in ["layout", "pins", "hidden", "folded"] {
        if let Some(v) = p.get(k) {
            if !strings(v) {
                return Err("Invalid sidebar items".into());
            }
            out[k] = v.clone()
        }
    }
    if let Some(v) = p.get("symbols") {
        if !v
            .as_object()
            .is_some_and(|m| m.values().all(Value::is_string))
        {
            return Err("Invalid sidebar icons".into());
        }
        out["symbols"] = v.clone()
    }
    if let Some(v) = p.get("theme") {
        out["theme"] = json!(v.as_str().ok_or("Invalid theme name")?)
    }
    if let Some(v) = p.get("palette") {
        validate_colors(v, false)?;
        out["palette"] = v.clone()
    }
    if let Some(v) = p.get("themes") {
        let mut themes = vec![];
        for theme in v.as_array().ok_or("Invalid themes")? {
            validate_colors(&theme["colors"], true)?;
            if s(theme, "name").trim().is_empty() {
                return Err("Missing theme name".into());
            }
            themes.push(json!({"name":theme["name"],"colors":theme["colors"]}))
        }
        out["themes"] = json!(themes)
    }
    Ok(out)
}
fn validate_colors(value: &Value, full: bool) -> Result<()> {
    let fields = [
        "Background",
        "Sidebar",
        "Panel",
        "Accent",
        "Secondary",
        "Highlight",
        "Text",
        "Muted",
    ];
    let colors = value.as_object().ok_or("Invalid palette")?;
    if full && colors.len() != fields.len() {
        return Err("Incomplete palette".into());
    }
    for (k, v) in colors {
        if !fields.contains(&k.as_str())
            || !v
                .as_str()
                .and_then(|s| s.strip_prefix('#'))
                .is_some_and(|h| h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit()))
        {
            return Err("Invalid theme color".into());
        }
    }
    Ok(())
}
pub fn export(p: &Value, dir: &Path) -> Result<PathBuf> {
    let body = json!({"starframeSettings":1,"preferences":portable(p)?});
    let path = destination(dir, "settings", "json")?;
    fs::File::create_new(&path)?.write_all(&serde_json::to_vec_pretty(&body)?)?;
    Ok(path)
}
pub fn import(path: &Path) -> Result<Value> {
    if path.metadata()?.len() > 4 * 1024 * 1024 {
        return Err("Settings file too large".into());
    }
    let v: Value = serde_json::from_slice(&fs::read(path)?)?;
    if v["starframeSettings"] != 1 {
        return Err("Choose a Starframe settings export".into());
    }
    portable(&v["preferences"])
}
fn valid_drafts(p: &Value) -> bool {
    if let Some(sounds) = p.get("sounds") {
        if !sounds.as_array().is_some_and(|v| {
            v.iter().all(|x| {
                x["name"].is_string()
                    && x["category"].is_string()
                    && x["path"].is_string()
                    && x["duration"].as_f64().is_some_and(|d| d > 0.)
            })
        }) {
            return false;
        }
    }
    let Some(value) = p.get("sequences") else {
        return true;
    };
    value.as_array().is_some_and(|drafts| {
        drafts.iter().all(|d| {
            !s(d, "id").is_empty()
                && d.get("layers").is_none_or(|layers| {
                    layers.as_array().is_some_and(|xs| {
                        xs.iter().all(|l| {
                            matches!(s(l, "kind"), "text" | "image" | "audio" | "video")
                                && l["name"].is_string()
                                && l["key"].is_string()
                                && [
                                    "x", "y", "width", "opacity", "gain", "start", "offset",
                                    "length", "size", "duration",
                                ]
                                .iter()
                                .all(|k| l[k].is_number())
                        })
                    })
                })
                && d["name"].is_string()
                && d["fill"].is_boolean()
                && matches!(
                    s(d, "shape"),
                    "Landscape" | "Square" | "Vertical" | "4:3" | "Custom"
                )
                && d["parts"].as_array().is_some_and(|parts| {
                    !parts.is_empty()
                        && parts.iter().all(|part| {
                            !s(part, "id").is_empty()
                                && part["start"]
                                    .as_f64()
                                    .zip(part["end"].as_f64())
                                    .is_some_and(|(a, b)| a >= 0. && b > a)
                        })
                })
        })
    })
}
fn strings(x: &Value) -> bool {
    x.as_array().is_some_and(|a| a.iter().all(Value::is_string))
}
pub fn restore(db: &Db, path: &Path) -> Result<PathBuf> {
    let mut src = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    src.execute_batch("PRAGMA trusted_schema=OFF;")?;
    let source = src.transaction()?;
    verify(&source)?;
    let mut c = db.0.lock().unwrap();
    let live = PathBuf::from(c.path().ok_or("Missing library path")?);
    if live.canonicalize()? == path.canonicalize()? {
        return Err("Choose a different database".into());
    }
    let safety = snapshot(&c, &live.with_file_name("backups"), "before-restore")?;
    let tx = c.transaction()?;
    tx.execute_batch("DELETE FROM clips; DELETE FROM prefs;")?;
    // Reinsert data only, never copy external triggers or schema.
    let mut clips = source.prepare("SELECT id,body FROM clips")?;
    let mut rows = clips.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let body: String = row.get(1)?;
        let v: Value = serde_json::from_str(&body)?;
        if id.is_empty()
            || v["id"] != id
            || !library::video(Path::new(s(&v, "path")))
            || !v["title"].is_string()
            || !v["game"].is_string()
            || !strings(&v["tags"])
            || !strings(&v["collections"])
            || !v["stamp"].is_u64()
            || !v["size"].is_u64()
        {
            return Err("Invalid clip in backup".into());
        }
        tx.execute("INSERT INTO clips VALUES(?,?)", params![id, body])?;
    }
    let mut prefs = source.prepare("SELECT id,body FROM prefs")?;
    let mut rows = prefs.query([])?;
    while let Some(row) = rows.next()? {
        let body: String = row.get(1)?;
        let p: Value = serde_json::from_str(&body)?;
        portable(&p)?;
        if !valid_drafts(&p)
            || row.get::<_, i64>(0)? != 1
            || ["folders", "games", "collections"]
                .iter()
                .any(|k| p.get(k).is_some_and(|x| !strings(x)))
            || ["art", "icons", "aliases"].iter().any(|k| {
                p.get(k).is_some_and(|x| {
                    !x.as_object()
                        .is_some_and(|o| o.values().all(Value::is_string))
                })
            })
            || ["cache", "folder", "sharex"]
                .iter()
                .any(|k| p.get(k).is_some_and(|x| !x.is_string()))
        {
            return Err("Invalid library preferences".into());
        }
        tx.execute("INSERT INTO prefs VALUES(1,?)", [body])?;
    }
    tx.commit()?;
    Ok(safety)
}

pub struct Failure(pub PathBuf, pub String, pub Mutex<()>);

// Build and validate a replacement before touching the unreadable database.
// Keep the old SQLite file and any crash journals together for manual recovery.
pub fn rescue(live: &Path, source: &Path) -> Result<(Db, PathBuf)> {
    if live.try_exists()? && live.canonicalize()? == source.canonicalize()? {
        return Err("Select a backup, not the current library.".into());
    }
    let base = live
        .with_file_name("backups")
        .join(format!("recovery-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&base)?;
    let stage = base.join("replacement.sqlite");
    let replacement = Db::open(stage.clone())?;
    restore(&replacement, source)?;
    replacement
        .0
        .lock()
        .unwrap()
        .execute_batch("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;")?;
    drop(replacement);
    let mut moved = Vec::new();
    let result = (|| -> Result<()> {
        for name in [
            "library.sqlite-wal",
            "library.sqlite-shm",
            "library.sqlite-journal",
            "library.sqlite",
        ] {
            let file = live.with_file_name(name);
            if file.try_exists()? {
                let target = base.join(name);
                fs::rename(&file, &target)?;
                moved.push((file, target));
            }
        }
        fs::rename(&stage, live)?;
        Ok(())
    })();
    if let Err(e) = result {
        for (file, target) in moved.into_iter().rev() {
            fs::rename(target, file)?
        }
        return Err(e);
    }
    Ok((Db::open(live.to_owned())?, base))
}
#[cfg(test)]
mod tests {
    use super::*;
    fn temp() -> Result<PathBuf> {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }
    #[test]
    fn upgrade_restore_rollback() -> Result<()> {
        let dir = temp()?;
        let path = dir.join("library.sqlite");
        let prefs = json!({"games":["Deadlock"],"icons":{"Deadlock":"data:image/png;base64,AA"},"provider":"ShareX","collections":["wins"],"drafts":[1]});
        let old = Connection::open(&path)?;
        old.execute_batch(SCHEMA)?;
        old.execute_batch("PRAGMA user_version=0;")?;
        old.execute("INSERT INTO prefs VALUES(1,?)", [prefs.to_string()])?;
        let clip = json!({"id":"a","path":"C:\\game.mp4","title":"match","game":"Deadlock","tags":[],"favorite":true,"link":"test","collections":["wins"],"size":1,"stamp":1});
        old.execute("INSERT INTO clips VALUES('a',?)", [clip.to_string()])?;
        drop(old);
        let db = Db::open(path.clone())?;
        let before = fs::read_dir(dir.join("backups"))?.next().unwrap()?.path();
        assert_eq!(verify(&Connection::open(&before)?)?, 0);
        assert_eq!(db.get("a")?, clip);
        db.save(&json!({"volume":0.25}))?;
        let manual = backup(&db, &dir)?;
        db.patch("a", json!({"favorite":false}))?;
        let safety = restore(&db, &before)?;
        assert_eq!(db.prefs()?, prefs);
        assert_eq!(db.get("a")?, clip);
        restore(&db, &safety)?;
        assert_eq!(db.get("a")?["favorite"], false);
        assert_eq!(db.prefs()?["volume"], 0.25);
        let bad = Connection::open(&manual)?;
        bad.execute_batch("UPDATE prefs SET body='invalid'")?;
        assert!(restore(&db, &manual).is_err());
        assert_eq!(db.get("a")?["favorite"], false);
        assert_eq!(db.prefs()?["volume"], 0.25);
        bad.execute_batch("PRAGMA user_version=2")?;
        assert!(Db::open(manual).is_err());
        drop(db);
        assert_eq!(verify(&open(&path)?)?, 1);
        Ok(())
    }
    #[test]
    fn rescue_corrupt_library() -> Result<()> {
        let dir = temp()?;
        let live = dir.join("library.sqlite");
        let good = Db::open(dir.join("test.sqlite"))?;
        good.save(&json!({"games":["Deadlock"]}))?;
        let copy = backup(&good, &dir)?;
        fs::write(&live, b"broken")?;
        assert!(Db::open(live.clone()).is_err());
        assert!(rescue(&live, &dir.join("absent")).is_err());
        assert_eq!(fs::read(&live)?, b"broken");
        let (restored, archive) = rescue(&live, &copy)?;
        assert_eq!(restored.prefs()?, good.prefs()?);
        assert_eq!(fs::read(archive.join("library.sqlite"))?, b"broken");
        Ok(())
    }
    #[test]
    fn sequence_backup() -> Result<()> {
        let dir = temp()?;
        let db = Db::open(dir.join("library.sqlite"))?;
        let prefs = json!({"sounds":[{"name":"Bell","category":"Hits","path":"D:/SFX/bell.wav","duration":2.0}],"sequences":[{"id":"a","name":"Draft","shape":"Custom","fill":true,"parts":[{"id":"source","start":0,"end":1.5}]}]});
        db.save(&prefs)?;
        let file = backup(&db, &dir)?;
        db.save(&json!({}))?;
        restore(&db, &file)?;
        assert_eq!(db.prefs()?, prefs);
        assert!(portable(&prefs)?.get("sequences").is_none());
        assert!(!valid_drafts(&json!({"sequences":[{}]})));
        Ok(())
    }
    #[test]
    fn settings_round_trip() -> Result<()> {
        let path = export(
            &json!({"startup":true,"sharex":"private","token":"private","volume":0.5,"provider":"ShareX","secret":"private"}),
            &temp()?,
        )?;
        assert_eq!(import(&path)?, json!({"volume":0.5,"provider":"ShareX"}));
        assert!(!fs::read_to_string(path)?.contains("private"));
        let layout = json!({"layout":["Library","#Games"],"palette":{"Panel":"#123ABC"},"pins":["Deadlock"]});
        assert_eq!(portable(&layout)?, layout);
        assert!(portable(&json!({"palette":{"Panel":"bad"}})).is_err());
        assert!(portable(&json!({"threads":0})).is_err());
        assert!(portable(&json!({"provider":"unknown"})).is_err());
        Ok(())
    }
}
