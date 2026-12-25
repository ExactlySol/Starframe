use super::*;
use notify::Watcher;
use rusqlite::{params, Connection};
use std::{collections::HashMap, time::UNIX_EPOCH};

pub struct Db(pub Mutex<Connection>);
impl Db {
    pub fn open(path: PathBuf) -> Result<Self> {
        let c = recovery::open(&path)?;
        Ok(Self(Mutex::new(c)))
    }
    pub fn all(&self) -> Result<Vec<Value>> {
        let c = self.0.lock().unwrap();
        let mut stmt = c.prepare("select body from clips")?;
        let mut out = vec![];
        for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
            out.push(serde_json::from_str(&row?)?)
        }
        Ok(out)
    }
    pub fn get(&self, id: &str) -> Result<Value> {
        let s: String =
            self.0
                .lock()
                .unwrap()
                .query_row("select body from clips where id=?", [id], |r| r.get(0))?;
        Ok(serde_json::from_str(&s)?)
    }
    pub fn patch(&self, id: &str, v: Value) -> Result<Value> {
        let c = self.0.lock().unwrap();
        let s: String = c.query_row(
            "update clips set body=json_patch(body,?1) where id=?2 returning body",
            params![v.to_string(), id],
            |r| r.get(0),
        )?;
        Ok(serde_json::from_str(&s)?)
    }
    // Forget metadata only. A remounted or replaced file always wins over a stale selection.
    pub fn forget_missing(&self, entries: &Value) -> Result<Vec<String>> {
        self.forget(entries, true)
    }
    pub fn forget(&self, entries: &Value, missing_only: bool) -> Result<Vec<String>> {
        let mut c = self.0.lock().unwrap();
        let tx = c.transaction()?;
        let mut removed = vec![];
        for v in entries.as_array().ok_or("Select missing clips")? {
            let id = s(v, "id");
            let path = s(v, "path");
            if !Path::new(path).is_absolute()
                || (missing_only && !matches!(Path::new(path).try_exists(), Ok(false)))
            {
                continue;
            }
            if tx.execute(
                "DELETE FROM clips WHERE id=? AND json_extract(body,'$.path')=?",
                params![id, path],
            )? == 1
            {
                if !missing_only {
                    tx.execute_batch(EXCLUSIONS)?;
                    tx.execute(
                        "INSERT OR IGNORE INTO excluded(path) VALUES (?)",
                        [path.to_lowercase()],
                    )?;
                }
                removed.push(id.to_owned())
            }
        }
        tx.commit()?;
        Ok(removed)
    }
    pub fn remove_category(&self, name: &str) -> Result<Value> {
        if name.trim().is_empty() || name == "Uncategorized" {
            return Err("Choose a named category".into());
        }
        let mut c = self.0.lock().unwrap();
        let tx = c.transaction()?;
        let body: String = tx.query_row("SELECT body FROM prefs WHERE id=1", [], |r| r.get(0))?;
        let mut p: Value = serde_json::from_str(&body)?;
        for k in ["games", "pins"] {
            if let Some(list) = p[k].as_array_mut() {
                list.retain(|x| x != name)
            }
        }
        for k in ["icons", "art"] {
            if k == "art"
                && p["collections"]
                    .as_array()
                    .is_some_and(|a| a.iter().any(|v| v == name))
            {
                continue;
            }
            if let Some(map) = p[k].as_object_mut() {
                map.remove(name);
            }
        }
        if !p["aliases"].is_object() {
            p["aliases"] = json!({})
        }
        for dest in p["aliases"].as_object_mut().unwrap().values_mut() {
            if dest == name {
                *dest = json!("Uncategorized")
            }
        }
        p["aliases"][name] = json!("Uncategorized");
        tx.execute("UPDATE clips SET body=json_set(body,'$.game','Uncategorized') WHERE json_extract(body,'$.game')=?",[name])?;
        tx.execute("UPDATE prefs SET body=? WHERE id=1", [p.to_string()])?;
        tx.commit()?;
        Ok(p)
    }
    pub fn prefs(&self) -> Result<Value> {
        use rusqlite::OptionalExtension;
        let s: Option<String> = self
            .0
            .lock()
            .unwrap()
            .query_row("select body from prefs", [], |r| r.get(0))
            .optional()?;
        Ok(serde_json::from_str(s.as_deref().unwrap_or("{}"))?)
    }
    pub fn save(&self, v: &Value) -> Result<()> {
        self.0
            .lock()
            .unwrap()
            .execute("insert or replace into prefs values(1,?)", [v.to_string()])?;
        Ok(())
    }
}
pub fn video(p: &Path) -> bool {
    matches!(
        p.extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase()
            .as_str(),
        "mp4" | "mkv" | "webm" | "mov" | "avi"
    )
}
#[test]
fn rule_priority() {
    let p = Path::new("Videos/Action/Replay.MP4");
    let mut prefs = json!({"gameRules":[{"pattern":"play","target":"Game A"},{"folder":true,"pattern":"ACTION","target":"Game B"}]});
    assert_eq!(game(p, &prefs), "Game A");
    prefs["gameRules"][0]["pattern"] = json!("");
    assert_eq!(game(p, &prefs), "Game B");
}
fn game(p: &Path, prefs: &Value) -> String {
    for rule in prefs["gameRules"].as_array().into_iter().flatten() {
        let pattern = s(rule, "pattern").trim().to_lowercase();
        let target = s(rule, "target").trim();
        if pattern.is_empty() || target.is_empty() {
            continue;
        }
        let source = if rule["folder"] == true {
            p.parent().and_then(Path::to_str)
        } else {
            p.file_stem().and_then(|n| n.to_str())
        };
        if source.unwrap_or_default().to_lowercase().contains(&pattern) {
            return prefs["aliases"][target].as_str().unwrap_or(target).into();
        }
    }
    for parent in p.ancestors().skip(1) {
        let Some(name) = parent.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if matches!(
            name.to_lowercase().as_str(),
            "videos"
                | "clips"
                | "recordings"
                | "obs recordings"
                | "obs"
                | "games"
                | "captures"
                | "exports"
                | "starframe"
                | "desktop"
                | "downloads"
                | "medal"
        ) || !name.chars().any(char::is_alphabetic)
        {
            continue;
        }
        return prefs["aliases"][name].as_str().unwrap_or(name).into();
    }
    "Uncategorized".into()
}
pub fn stamp(m: &fs::Metadata) -> u64 {
    m.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |t| t.as_millis() as u64)
}
pub fn check(v: &Value) -> Result<PathBuf> {
    let path = PathBuf::from(s(v, "path"));
    let m = path.metadata()?;
    if !video(&path) || !m.is_file() || v["size"] != m.len() || v["stamp"] != stamp(&m) {
        return Err("File has changed. Refresh the library first.".into());
    }
    Ok(path)
}
const EXCLUSIONS: &str = "CREATE TABLE IF NOT EXISTS excluded(path TEXT PRIMARY KEY)";
pub fn scan(
    db: &Db,
    prefs: &Value,
    extra: Option<&Path>,
    mut emit: impl FnMut(Vec<Value>),
) -> Result<Value> {
    let mut paths = HashMap::new();
    let excluded = {
        let conn = db.0.lock().unwrap();
        conn.execute_batch(EXCLUSIONS)?;
        if let Some(file) = extra.filter(|p| p.is_file()) {
            conn.execute(
                "DELETE FROM excluded WHERE path=?",
                [file.to_string_lossy().to_lowercase()],
            )?;
        }
        let mut stmt = conn.prepare("SELECT path FROM excluded")?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<std::collections::HashSet<_>>>()?;
        rows
    };
    let mut lost = HashMap::new();
    for mut v in db.all()? {
        let exists = Path::new(s(&v, "path")).is_file();
        if !exists {
            lost.insert(
                (v["size"].to_string(), v["stamp"].to_string()),
                s(&v, "id").to_owned(),
            );
        }
        if v["offline"] != !exists {
            v = db.patch(s(&v, "id"), json!({"offline":!exists}))?;
            emit(vec![v.clone()])
        }
        paths.insert(s(&v, "path").to_lowercase(), v);
    }
    let mut batch = vec![];
    let mut last = Value::Null;
    let mut skipped = 0;
    let roots: Vec<_> = if let Some(p) = extra {
        vec![p.to_owned()]
    } else {
        prefs["folders"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|f| f.as_str().map(PathBuf::from))
            .collect()
    };
    for root in roots {
        for item in walkdir::WalkDir::new(root)
            .max_depth(if prefs["recursive"] == false {
                1
            } else {
                usize::MAX
            })
            .into_iter()
            .filter_entry(|e| {
                !matches!(
                    e.file_name().to_str(),
                    Some("$RECYCLE.BIN" | "System Volume Information" | ".starframe-cache")
                )
            })
        {
            let Ok(item) = item else {
                skipped += 1;
                continue;
            };
            let p = item.path();
            if !item.file_type().is_file() || !video(p) {
                continue;
            }
            let Ok(m) = item.metadata() else { continue };
            let path = p.to_string_lossy().to_lowercase();
            if excluded.contains(&path) {
                continue;
            }
            let time = stamp(&m);
            let existing = paths.get(&path);
            if let Some(v) = existing {
                if v["stamp"] == time && v["size"] == m.len() {
                    if extra.is_some() {
                        last = v.clone()
                    }
                    continue;
                }
            }
            let moved = lost.remove(&(m.len().to_string(), time.to_string()));
            let id = existing
                .map(|v| s(v, "id").to_owned())
                .or(moved)
                .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            let mut v = json!({"id":id,"path":p,"size":m.len(),"stamp":time,"offline":false,"duration":0,"tracks":null,"codec":"","thumb":"","error":""});
            if db.patch(&id, v.clone()).is_err() {
                v["title"] = json!(p.file_stem().unwrap().to_string_lossy());
                v["game"] = json!(game(p, prefs));
                v["tags"] = json!([]);
                v["collections"] = json!([]);
                db.0.lock()
                    .unwrap()
                    .execute("insert into clips values(?,?)", params![id, v.to_string()])?;
            } else {
                v = db.get(&id)?
            }
            last = v.clone();
            paths.insert(path, v.clone());
            batch.push(v);
            if batch.len() == 50 || paths.len() == 1 {
                emit(std::mem::take(&mut batch))
            }
        }
    }
    if !batch.is_empty() {
        emit(batch)
    }
    if extra.is_some() {
        Ok(last)
    } else {
        Ok(json!(skipped))
    }
}
pub type Watch = Mutex<Option<notify::RecommendedWatcher>>;
pub fn watch(app: AppHandle, p: &Value) -> Result<()> {
    let mut watcher = notify::recommended_watcher(move |e: notify::Result<notify::Event>| {
        if let Ok(e) = e {
            if e.paths.iter().any(|p| video(p) || p.is_dir()) {
                let _ = app.emit("changed", ());
            }
        }
    })?;
    if p["auto"] != false {
        for root in p["folders"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
        {
            let _ = watcher.watch(
                Path::new(root),
                if p["recursive"] == false {
                    notify::RecursiveMode::NonRecursive
                } else {
                    notify::RecursiveMode::Recursive
                },
            );
        }
    }
    // Installed by caller through a separate handle.
    *WATCH.lock().unwrap() = Some(watcher);
    Ok(())
}
static WATCH: Watch = Mutex::new(None);
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn library_lifecycle() -> Result<()> {
        let dir = std::env::temp_dir()
            .join(uuid::Uuid::new_v4().to_string())
            .join("Deadlock");
        fs::create_dir_all(&dir)?;
        let file = dir.join("a.MKV");
        fs::write(&file, b"fixture")?;
        let db = Db::open(":memory:".into())?;
        let prefs = json!({"folders":[dir,dir]});
        let run = || scan(&db, &prefs, None, |_| {});
        run()?;
        let v = db.all()?.pop().unwrap();
        assert_eq!(v["game"], "Deadlock");
        db.patch(s(&v, "id"), json!({"favorite":true}))?;
        let new = dir.join("b.MKV");
        fs::rename(&file, &new)?;
        run()?;
        assert_eq!(db.all()?.len(), 1);
        assert_eq!(db.all()?[0]["favorite"], true);
        fs::remove_file(&new)?;
        run()?;
        assert_eq!(db.all()?[0]["offline"], true);
        fs::remove_dir(&dir)?;
        fs::remove_dir(dir.parent().unwrap())?;
        Ok(())
    }
}

#[test]
fn cleanup_keeps_files_and_rechecks_paths() -> Result<()> {
    let dir = std::env::temp_dir()
        .join(uuid::Uuid::new_v4().to_string())
        .join("Deadlock");
    fs::create_dir_all(&dir)?;
    let path = dir.join("clip.mp4");
    fs::write(&path, b"fixture")?;
    let p = json!({"folders":[dir],"games":["Deadlock"],"pins":["Deadlock"],"aliases":{"Old":"Deadlock"}});
    let db = Db::open(":memory:".into())?;
    db.save(&p)?;
    scan(&db, &p, None, |_| {})?;
    let clip = db.all()?.pop().unwrap();
    db.patch(s(&clip, "id"), json!({"favorite":true}))?;
    let updated = db.remove_category("Deadlock")?;
    assert_eq!(updated["pins"], json!([]));
    assert_eq!(updated["aliases"]["Old"], "Uncategorized");
    assert_eq!(game(&path, &updated), "Uncategorized");
    let saved = db.get(s(&clip, "id"))?;
    assert_eq!(saved["game"], "Uncategorized");
    assert_eq!(saved["favorite"], true);
    let request = json!([clip]);
    assert!(db.forget_missing(&request)?.is_empty());
    assert_eq!(fs::read(&path)?, b"fixture");
    fs::remove_file(&path)?;
    assert!(db
        .forget_missing(&json!([{"id":clip["id"],"path":dir.join("other.mp4")}]))?
        .is_empty());
    assert_eq!(db.forget_missing(&request)?.len(), 1);
    assert!(db.all()?.is_empty());
    fs::write(&path, b"fixture")?;
    scan(&db, &updated, None, |_| {})?;
    let row = db.all()?.pop().unwrap();
    assert_eq!(db.forget(&json!([row]), false)?.len(), 1);
    scan(&db, &updated, None, |_| {})?;
    assert!(db.all()?.is_empty());
    assert_eq!(fs::read(&path)?, b"fixture");
    scan(&db, &updated, Some(&path), |_| {})?;
    let row = db.all()?.pop().unwrap();
    fs::remove_file(&path)?;
    assert_eq!(db.forget(&json!([row]), false)?.len(), 1);
    fs::remove_dir(&dir)?;
    fs::remove_dir(dir.parent().unwrap())?;
    Ok(())
}
