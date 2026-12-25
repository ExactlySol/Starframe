use super::*;
use std::time::Duration;
fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .new_agent()
}
pub fn search(query: &str) -> Result<Value> {
    let query = query.trim();
    if query.len() < 2 || query.len() > 120 {
        return Err("Enter a game title.".into());
    }
    let mut url =
        url::Url::parse("https://store.steampowered.com/api/storesearch/?l=english&cc=US")?;
    url.query_pairs_mut().append_pair("term", query);
    let body: Value = agent().get(url.as_str()).call()?.body_mut().read_json()?;
    Ok(json!(body["items"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|v| v["id"].is_u64() && v["name"].is_string())
        .take(12)
        .map(|v| json!({"id":v["id"],"name":v["name"]}))
        .collect::<Vec<_>>()))
}
pub fn icon(app: &AppHandle, id: u64, online: bool) -> Result<Value> {
    let dir = app.path().app_local_data_dir()?.join("game-icons");
    fs::create_dir_all(&dir)?;
    let file = dir.join(format!("{id}.jpg"));
    let cached = file.is_file();
    let bytes = if cached {
        fs::read(file)?
    } else {
        if !online {
            return Err("Artwork unavailable offline".into());
        }
        let client = agent();
        let html = client
            .get(format!("https://steamcommunity.com/app/{id}"))
            .call()?
            .body_mut()
            .read_to_string()?;
        let url = html
            .split_once("class=\"apphub_AppIcon\"")
            .and_then(|(_, t)| t.split_once("src=\""))
            .and_then(|(_, t)| t.split_once('"'))
            .map(|(u, _)| u)
            .ok_or("No Steam icon found for this game.")?;
        let parsed = url::Url::parse(url)?;
        if parsed.scheme() != "https"
            || !parsed
                .host_str()
                .is_some_and(|h| h.ends_with(".steamstatic.com"))
            || !parsed.path().contains(&format!("/apps/{id}/"))
        {
            return Err("Unexpected artwork source.".into());
        }
        let bytes = client
            .get(url)
            .call()?
            .body_mut()
            .with_config()
            .limit(512000)
            .read_to_vec()?;
        if !bytes.starts_with(&[255, 216]) {
            return Err("Unexpected icon format.".into());
        }
        fs::write(file, &bytes)?;
        bytes
    };
    Ok(json!({"src":format!("data:image/jpeg;base64,{}",STANDARD.encode(bytes)),"cached":cached}))
}

pub fn installed() -> Value {
    let mut games = json!({});
    for game in epic_manifests() {
        add_epic(&mut games, &game);
    }
    let Some(root) = std::env::var_os("ProgramFiles(x86)") else {
        return games;
    };
    let steam = PathBuf::from(root).join(r"Steam\steamapps");
    let mut folders = vec![steam.clone()];
    let field = |line: &str, key: &str| -> Option<String> {
        let mut parts = line.split('"');
        parts.next()?;
        if parts.next()? != key {
            return None;
        }
        parts.nth(1).map(|v| v.replace("\\\\", "\\"))
    };
    if let Ok(vdf) = fs::read_to_string(steam.join("libraryfolders.vdf")) {
        for line in vdf.lines() {
            if let Some(path) = field(line, "path") {
                let dir = PathBuf::from(path).join("steamapps");
                if dir.is_absolute() && !dir.starts_with(r"\\") && !folders.contains(&dir) {
                    folders.push(dir)
                }
            }
        }
    }
    for folder in folders {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if !path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .starts_with("appmanifest_")
                || path.extension().unwrap_or_default() != "acf"
            {
                continue;
            }
            if let Ok(body) = fs::read_to_string(path) {
                if let Some(id) = body
                    .lines()
                    .find_map(|l| field(l, "appid"))
                    .and_then(|s| s.parse::<u64>().ok())
                {
                    for k in ["name", "installdir"] {
                        if let Some(n) = body.lines().find_map(|l| field(l, k)) {
                            let name = body
                                .lines()
                                .find_map(|l| field(l, "name"))
                                .unwrap_or_else(|| n.clone());
                            games[n.to_lowercase()] = json!({"id":id,"title":name})
                        }
                    }
                }
            }
        }
    }
    games
}

pub fn title(id: u64) -> Result<Value> {
    let url = format!(
        "https://store.steampowered.com/api/appdetails?appids={id}&filters=basic&l=english"
    );
    let body: Value = agent().get(url).call()?.body_mut().read_json()?;
    Ok(body[id.to_string()]["data"]["name"].clone())
}

fn epic_manifests() -> Vec<Value> {
    let Some(base) = std::env::var_os("ProgramData") else {
        return vec![];
    };
    let dir = PathBuf::from(base).join(r"Epic\EpicGamesLauncher\Data\Manifests");
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            if path.extension()?.to_str()? != "item" || e.metadata().ok()?.len() > 2_000_000 {
                return None;
            }
            serde_json::from_slice(&fs::read(path).ok()?).ok()
        })
        .collect()
}
fn add_epic(games: &mut Value, v: &Value) {
    let title = s(v, "DisplayName").trim();
    let app = s(v, "AppName");
    if title.is_empty() || app.is_empty() || v["bIsIncompleteInstall"] == true {
        return;
    }
    let exe = Path::new(s(v, "LaunchExecutable"))
        .file_stem()
        .and_then(|x| x.to_str())
        .unwrap_or("");
    let folder = Path::new(s(v, "InstallLocation"))
        .file_name()
        .and_then(|x| x.to_str())
        .unwrap_or("");
    for alias in [title, app, exe, folder] {
        if alias.len() > 1
            && !matches!(
                alias.to_lowercase().as_str(),
                "launcher" | "game" | "client" | "start"
            )
        {
            games[alias.to_lowercase()] = json!({"title":title,"epic":app});
        }
    }
}
pub fn epic_icon(app: &str) -> Result<Value> {
    let game = epic_manifests()
        .into_iter()
        .find(|v| !app.is_empty() && s(v, "AppName") == app)
        .ok_or("Unknown Epic game")?;
    let base = Path::new(s(&game, "InstallLocation"));
    let exe = Path::new(s(&game, "LaunchExecutable"));
    if !matches!(base.components().next(),Some(std::path::Component::Prefix(p)) if matches!(p.kind(),std::path::Prefix::Disk(_)))
        || !base.is_absolute()
        || !exe
            .components()
            .all(|x| matches!(x, std::path::Component::Normal(_)))
        || !exe
            .extension()
            .is_some_and(|x| x.eq_ignore_ascii_case("exe"))
    {
        return Err("Invalid game path".into());
    }
    let path = base.join(exe).canonicalize()?;
    if !path.starts_with(base.canonicalize()?) {
        return Err("Invalid icon location".into());
    }
    // Pass the filename as data only. Read the associated icon without starting the game.
    let shell = PathBuf::from(std::env::var_os("SystemRoot").ok_or("Windows unavailable")?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let result=hidden(shell).env("STARFRAME_ICON",path.to_string_lossy().trim_start_matches(r"\\?\"))
        .args(["-NoProfile","-NonInteractive","-Command",r#"$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Drawing; $i=[Drawing.Icon]::ExtractAssociatedIcon($env:STARFRAME_ICON); $m=New-Object IO.MemoryStream; $i.ToBitmap().Save($m,[Drawing.Imaging.ImageFormat]::Png); [Convert]::ToBase64String($m.ToArray())"#]).output()?;
    let encoded = std::str::from_utf8(&result.stdout)?.trim();
    if !result.status.success() || !encoded.starts_with("iVBOR") || encoded.len() > 512000 {
        return Err("Icon unavailable".into());
    }
    Ok(json!({"src":format!("data:image/png;base64,{encoded}")}))
}

#[test]
fn epic_aliases() {
    let mut games = json!({});
    add_epic(
        &mut games,
        &json!({"DisplayName":"Example Game","AppName":"Example","LaunchExecutable":"Bin/ExampleClient.exe","InstallLocation":"D:/ExampleFolder"}),
    );
    assert_eq!(games["exampleclient"]["title"], "Example Game");
    assert_eq!(games["examplefolder"]["epic"], "Example");
}
