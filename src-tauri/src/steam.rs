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
                            games[n.to_lowercase()] = json!(id)
                        }
                    }
                }
            }
        }
    }
    games
}
