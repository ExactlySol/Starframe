use super::*;
use std::{
    io::{BufRead, BufReader, Read},
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering},
};
pub static CANCEL: AtomicBool = AtomicBool::new(false);
static BUSY: Mutex<()> = Mutex::new(());
// Windows closes the job handle on process exit, including after a crash.
fn tie_to_app(child: &std::process::Child) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::JobObjects::*;
    static JOB: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    unsafe {
        let handle = *JOB.get_or_init(|| {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&info) as u32,
            );
            job as usize
        });
        AssignProcessToJobObject(handle as _, child.as_raw_handle());
    }
}
fn tool(app: &AppHandle, name: &str) -> Command {
    let mut c = hidden(
        app.path()
            .resource_dir()
            .unwrap()
            .join(format!("{name}.exe")),
    );
    c.args(["-v", "error", "-protocol_whitelist", "file,pipe"]);
    c
}
pub fn cache(p: &Value) -> Result<PathBuf> {
    let dir = PathBuf::from(s(p, "cache"));
    if !dir.is_absolute() {
        return Err("Choose an absolute cache location in Settings.".into());
    }
    let dir = dir.join(".starframe-cache");
    fs::create_dir_all(&dir)?;
    Ok(dir)
}
pub fn clear(p: &Value) -> Result<()> {
    for f in fs::read_dir(cache(p)?)?.flatten() {
        let path = f.path();
        if path.extension().is_some_and(|e| e == "jpg")
            && path
                .file_stem()
                .and_then(|n| n.to_str())
                .is_some_and(|n| uuid::Uuid::parse_str(n).is_ok())
        {
            fs::remove_file(path)?
        }
    }
    Ok(())
}
pub fn probe(app: &AppHandle, path: &Path) -> Result<Value> {
    let output = tool(app, "ffprobe")
        .args(["-show_format", "-show_streams", "-of", "json", "-i"])
        .arg(path)
        .output()?;
    let data: Value = serde_json::from_slice(&output.stdout)?;
    let v = data["streams"]
        .as_array()
        .and_then(|a| {
            a.iter()
                .find(|x| x["codec_type"] == "video" && x["disposition"]["attached_pic"] != 1)
        })
        .ok_or("No readable video stream")?;
    let f = &data["format"];
    let (a, b) = s(v, "avg_frame_rate").split_once('/').unwrap_or(("0", "1"));
    let fps = a.parse::<f64>().unwrap_or_default() / b.parse::<f64>().unwrap_or_default().max(1.);
    let tracks:Vec<_>=data["streams"].as_array().unwrap().iter().filter(|x| x["codec_type"]=="audio").enumerate().map(|(i,x)|{
        let tags=&x["tags"];
        let label=["title","TITLE","handler_name","language"].iter().map(|k|s(tags,k)).find(|n|!matches!(*n,""|"und"|"SoundHandler"|"Core Media Audio"));
        json!({"index":i,"name":label.map(str::to_owned).unwrap_or_else(||format!("Track {}",i+1)),"codec":x["codec_name"],"channels":x["channels"]})
    }).collect();
    Ok(
        json!({"tracks":tracks,"codec":v["codec_name"],"width":v["width"],"height":v["height"],"fps":fps,"duration":s(f,"duration").parse::<f64>().or_else(|_|s(v,"duration").parse()).unwrap_or_default(),"date":f["tags"]["creation_time"].as_str().unwrap_or(""),"audio":data["streams"].as_array().unwrap().iter().any(|x|x["codec_type"]=="audio"),"error":""}),
    )
}
pub fn frame(app: &AppHandle, path: &Path, t: f64, threads: usize, small: bool) -> Result<Vec<u8>> {
    let output = tool(app, "ffmpeg")
        .args([
            "-threads",
            &threads.to_string(),
            "-ss",
            &t.max(0.).to_string(),
            "-i",
        ])
        .arg(path)
        .args([
            "-frames:v",
            "1",
            "-vf",
            if small {
                "scale=160:-2"
            } else {
                "scale=540:-2"
            },
            "-threads",
            "1",
            "-f",
            "image2pipe",
            "-c:v",
            "mjpeg",
            "pipe:1",
        ])
        .output()?;
    if output.stdout.is_empty() {
        return Err("Cannot decode this frame".into());
    }
    Ok(output.stdout)
}
pub fn threads(p: &Value) -> usize {
    if p["low"] == true {
        1
    } else {
        p["threads"].as_u64().unwrap_or(2).clamp(1, 12) as usize
    }
}
pub fn thumb(app: &AppHandle, db: &Db, v: &Value, a: &Value, p: &Value) -> Result<Value> {
    let path = library::check(v)?;
    let id = s(v, "id");
    let meta = if s(v, "codec") == "" || a["force"] == true {
        match probe(app, &path) {
            Ok(m) => db.patch(id, m)?,
            Err(e) => return db.patch(id, json!({"error":e.to_string()})),
        }
    } else {
        v.clone()
    };
    let target = cache(p)?.join(format!("{id}.jpg"));
    if !target.exists() || s(v, "thumb") == "" || a["force"] == true {
        let t = a["time"]
            .as_f64()
            .unwrap_or((meta["duration"].as_f64().unwrap_or_default() * 0.2).min(20.));
        let data = match frame(app, &path, t, threads(p), false)
            .or_else(|_| frame(app, &path, 0., 1, false))
        {
            Ok(b) => b,
            Err(e) => return db.patch(id, json!({"error":e.to_string()})),
        };
        let temp = target.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
        fs::write(&temp, data)?;
        fs::rename(temp, &target)?;
    }
    db.patch(
        id,
        json!({"thumb":target,"error":"","rev":uuid::Uuid::new_v4().to_string()}),
    )
}
pub fn output_path(a: &Value) -> Result<PathBuf> {
    let folder = PathBuf::from(s(a, "folder"));
    let name = s(a, "name").trim();
    let format = s(a, "format");
    if !folder.is_absolute()
        || name.is_empty()
        || name.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|'])
        || !matches!(format, "mp4" | "mkv" | "webm" | "gif" | "m4a")
    {
        return Err("Choose a valid export name, folder and format.".into());
    }
    let target = folder.join(format!("{name}.{format}"));
    if target.exists() {
        return Err("That filename is taken. Choose a new name.".into());
    }
    fs::create_dir_all(folder)?;
    Ok(target)
}
fn sync_filter(ms: i64) -> String {
    match ms.clamp(-2000, 2000) {
        0 => String::new(),
        n if n > 0 => format!("adelay={n}:all=1,"),
        n => format!("atrim=start_sample={},asetpts=PTS-STARTPTS,", -n * 48),
    }
}
#[test]
fn sync_filters() {
    assert_eq!(sync_filter(45), "adelay=45:all=1,");
    assert_eq!(
        sync_filter(-250),
        "atrim=start_sample=12000,asetpts=PTS-STARTPTS,"
    );
    assert_eq!(sync_filter(0), "");
}
pub fn export(app: &AppHandle, v: &Value, a: &Value, p: &Value) -> Result<PathBuf> {
    let _guard = BUSY
        .try_lock()
        .map_err(|_| "An export is already running")?;
    CANCEL.store(false, Ordering::Relaxed);
    let path = library::check(v)?;
    let target = output_path(a)?;
    let temp = target.with_extension(format!("{}.partial", uuid::Uuid::new_v4()));
    let start = a["start"].as_f64().unwrap_or_default();
    let len = a["end"].as_f64().unwrap_or_default() - start;
    if start < 0. || len <= 0. {
        return Err("Select a valid range.".into());
    }
    let mut cmd = tool(app, "ffmpeg");
    let n = threads(p).to_string();
    cmd.args([
        "-nostdin",
        "-n",
        "-threads",
        &n,
        "-ss",
        &start.to_string(),
        "-i",
    ])
    .arg(&path)
    .args(["-t", &len.to_string(), "-sn"]);
    let audio = a["format"] == "m4a";
    let gif = a["format"] == "gif";
    if !audio {
        cmd.args(["-map", "0:V:0"]);
    }
    let fast = a["fast"] == true;
    let webm = a["format"] == "webm";
    if gif {
        cmd.args([
            "-an",
            "-vf",
            "fps=15,scale=480:-2:flags=lanczos",
            "-loop",
            "0",
            "-progress",
            "pipe:1",
            "-f",
            "gif",
        ])
        .arg(&temp);
        return finish_render(app, cmd, temp, target, len, 0);
    } else if audio {
        cmd.arg("-vn");
    } else if fast {
        cmd.args(["-c:v", "copy", "-avoid_negative_ts", "make_zero"]);
    } else {
        let enc = if webm {
            "libvpx-vp9"
        } else {
            match s(a, "encoder") {
                "h264_nvenc" => "h264_nvenc",
                "h264_qsv" => "h264_qsv",
                "h264_amf" => "h264_amf",
                _ => "libx264",
            }
        };
        let quality = match s(a, "quality") {
            "Compact" => "26",
            "Balanced" => "21",
            "Lossless" => "0",
            _ => "16",
        };
        cmd.args(["-c:v", enc, "-pix_fmt", "yuv420p", "-threads", &n]);
        let bitrate = num(a, "videoRate", 0.);
        if bitrate > 0. {
            let rate = format!("{}k", bitrate.clamp(64., 200000.) as u32);
            cmd.args(["-b:v", &rate, "-maxrate", &rate, "-bufsize", &rate]);
        } else {
            match enc {
                "h264_nvenc" => cmd.args(["-cq", quality]),
                "h264_qsv" => cmd.args(["-global_quality", quality]),
                "h264_amf" => cmd.args(["-rc", "cqp", "-qp_i", quality, "-qp_p", quality]),
                "libvpx-vp9" => cmd.args(["-b:v", "0", "-crf", quality, "-cpu-used", "4"]),
                _ => cmd.args(["-crf", quality, "-preset", "veryfast"]),
            };
        }
        if a["portrait"] == true {
            cmd.args(["-vf","scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2"]);
        } else if matches!(s(a, "resolution"), "720" | "1080" | "1440") {
            cmd.args(["-vf", &format!("scale=-2:{}", s(a, "resolution"))]);
        }
        if matches!(s(a, "fps"), "30" | "60") {
            cmd.args(["-r", s(a, "fps")]);
        }
    }
    let volume = a["volume"].as_f64().unwrap_or(1.).clamp(0., 2.);
    let meta = if v["tracks"].is_array() {
        v.clone()
    } else {
        probe(app, &path)?
    };
    let tracks = meta["tracks"]
        .as_array()
        .ok_or("Audio metadata unavailable")?;
    let mix = a["mix"].as_array().unwrap_or(tracks);
    if mix.len() != tracks.len() {
        return Err("Audio tracks changed. Reopen the editor.".into());
    }
    let separate = a["separate"] == true;
    let solo = mix
        .iter()
        .any(|t| t["enabled"] != false && t["solo"] == true && t["mute"] != true);
    let mut labels = Vec::new();
    let mut filters = Vec::new();
    for (i, t) in mix.iter().enumerate() {
        if volume == 0. || t["enabled"] == false || t["mute"] == true || (solo && t["solo"] != true)
        {
            continue;
        }
        let gain = volume * t["gain"].as_f64().unwrap_or(1.).clamp(0., 2.);
        let name = s(t, "name").replace('\0', "");
        labels.push((i, name, gain));
    }
    if audio && labels.is_empty() {
        return Err("Enable an audio track and raise master volume.".into());
    }
    if labels.is_empty() {
        cmd.arg("-an");
    } else {
        let copy = fast
            && (separate || labels.len() == 1)
            && labels
                .iter()
                .all(|x| x.2 == 1. && mix[x.0]["offsetMs"].as_i64().unwrap_or(0) == 0);
        for (j, (i, name, gain)) in labels.iter().enumerate() {
            if copy {
                cmd.args(["-map", &format!("0:a:{i}")]);
            } else {
                let sync = sync_filter(mix[*i]["offsetMs"].as_i64().unwrap_or(0));
                let layout = if separate {
                    ""
                } else {
                    ",aformat=channel_layouts=stereo"
                };
                filters.push(format!(
                    "[0:a:{i}]aresample=48000:async=1:first_pts=0{layout},{sync}volume={gain}[sf{j}]"
                ));
                if separate {
                    cmd.args(["-map", &format!("[sf{j}]")]);
                }
            }
            if separate || labels.len() == 1 {
                for key in ["title", "handler_name"] {
                    cmd.args([format!("-metadata:s:a:{j}"), format!("{key}={name}")]);
                }
            }
        }
        if copy {
            cmd.args(["-c:a", "copy"]);
        } else {
            if !separate {
                let inputs = (0..labels.len())
                    .map(|i| format!("[sf{i}]"))
                    .collect::<String>();
                filters.push(format!(
                    "{inputs}amix=inputs={}:normalize=0:duration=longest:dropout_transition=0[mix]",
                    labels.len()
                ));
                cmd.args(["-map", "[mix]"]);
            }
            cmd.args([
                "-filter_complex_threads",
                "1",
                "-filter_complex",
                &filters.join(";"),
                "-c:a",
                if webm { "libopus" } else { "aac" },
                "-b:a",
                &format!("{}k", num(a, "audioRate", 192.).clamp(32., 320.) as u32),
            ]);
        }
    }
    if a["format"] == "mp4" {
        cmd.args(["-movflags", "+faststart"]);
    }
    cmd.args([
        "-progress",
        "pipe:1",
        "-f",
        if audio {
            "ipod"
        } else if webm {
            "webm"
        } else if a["format"] == "mp4" {
            "mp4"
        } else {
            "matroska"
        },
    ])
    .arg(&temp);
    finish_render(
        app,
        cmd,
        temp,
        target,
        len,
        a["limitBytes"].as_u64().unwrap_or(0),
    )
}
fn finish_render(
    app: &AppHandle,
    mut cmd: Command,
    temp: PathBuf,
    target: PathBuf,
    len: f64,
    limit: u64,
) -> Result<PathBuf> {
    let mut child = cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    tie_to_app(&child);
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let errors = std::thread::spawn(move || {
        let mut err = String::new();
        let _ = stderr.take(16384).read_to_string(&mut err);
        err
    });
    let handle = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(|r| r.ok()) {
            if let Some(x) = line
                .strip_prefix("out_time_us=")
                .and_then(|x| x.parse::<f64>().ok())
            {
                let _ = handle.emit("progress", (x / 1e6 / len).clamp(0., 0.999));
            }
        }
    });
    let status = loop {
        if CANCEL.load(Ordering::Relaxed) {
            let _ = child.kill();
        }
        if let Some(status) = child.try_wait()? {
            break status;
        }
        std::thread::sleep(std::time::Duration::from_millis(130))
    };
    let error = errors.join().unwrap_or_default();
    if !status.success() || CANCEL.load(Ordering::Relaxed) {
        let _ = fs::remove_file(temp);
        return Err(if CANCEL.load(Ordering::Relaxed) {
            "Export cancelled".into()
        } else {
            format!("Export failed. Try Precise with CPU encoding. {error}").into()
        });
    }
    if limit > 0 && fs::metadata(&temp)?.len() > limit {
        fs::remove_file(&temp)?;
        return Err(
            "Output exceeded the Discord preset. Shorten the clip or select a larger preset."
                .into(),
        );
    }
    move_new(&temp, &target).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })?;
    Ok(target)
}
pub fn move_new(temp: &Path, target: &Path) -> Result<()> {
    // Windows MoveFileW fails atomically if another process has claimed this name.
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<u16>>()
    };
    unsafe {
        extern "system" {
            fn MoveFileW(from: *const u16, to: *const u16) -> i32;
        }
        if MoveFileW(wide(&temp).as_ptr(), wide(&target).as_ptr()) == 0 {
            let err = std::io::Error::last_os_error();
            return Err(err.into());
        }
    }
    Ok(())
}

// A bounded block of stereo frames for each track. Decode one input per block,
// independent of source duration, and never write preview audio to disk.
#[tauri::command]
pub async fn pcm(
    app: AppHandle,
    id: String,
    start: f64,
    first: usize,
    offsets: Option<Vec<i64>>,
) -> std::result::Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move||->Result<_>{
        let v=app.state::<Db>().get(&id)?;
        let count=v["tracks"].as_array().ok_or("Probe audio first")?.len().saturating_sub(first).min(8);
        if count==0||!start.is_finite()||start<0.{return Err("Invalid audio block".into())}
        let mut filters=Vec::new();
        let mut inputs=String::new();
        let offsets=offsets.unwrap_or_default();
        let back=offsets.iter().copied().max().unwrap_or(0).clamp(0,2000).min((start*1000.).round() as i64);
        let seek=(start-back as f64/1000.).max(0.);
        for i in first..first+count{
            let delta=offsets.get(i).copied().unwrap_or(0).clamp(-2000,2000)-back;
            let sync=if delta<0 {format!("atrim=start_sample={},asetpts=PTS-STARTPTS,", -delta*48)} else {sync_filter(delta)};
            filters.push(format!("[0:a:{i}]aresample=48000:async=1:first_pts=0,aformat=sample_fmts=flt:channel_layouts=stereo,{sync}apad=whole_dur=8,atrim=duration=8[a{i}]"));
            inputs.push_str(&format!("[a{i}]"));
        }
        filters.push(format!("{inputs}amerge=inputs={count}[pcm]"));
        let mut cmd=tool(&app,"ffmpeg");
        let proc=cmd.args(["-nostdin","-threads","1","-ss",&seek.to_string(),"-t","12","-i"]).arg(library::check(&v)?)
        .args(["-filter_complex_threads","1","-filter_complex",&filters.join(";"),"-map","[pcm]","-t","8","-f","s16le","pipe:1"]).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
        tie_to_app(&proc);
        let output=proc.wait_with_output()?;
        if !output.status.success()||output.stdout.is_empty(){return Err(String::from_utf8_lossy(&output.stderr).into_owned().into())}
        Ok(tauri::ipc::Response::new(output.stdout))
    }).await.map_err(|e|e.to_string())?.map_err(|e|e.to_string())
}

pub fn sequence(
    app: &AppHandle,
    db: &Db,
    a: &Value,
    p: &Value,
    preview: bool,
) -> Result<(PathBuf, Vec<String>)> {
    let _guard = BUSY
        .try_lock()
        .map_err(|_| "An export is already running")?;
    CANCEL.store(false, Ordering::Relaxed);
    let parts = a["parts"]
        .as_array()
        .filter(|v| !v.is_empty())
        .ok_or("Add a clip first")?;
    let target = if preview {
        cache(p)?.join(format!("sequence-{}.mp4", uuid::Uuid::new_v4()))
    } else {
        output_path(&json!({"folder":a["folder"],"name":a["name"],"format":"mp4"}))?
    };
    let temp = target.with_extension(format!("{}.partial", uuid::Uuid::new_v4()));
    let mut cmd = tool(app, "ffmpeg");
    cmd.args(["-nostdin", "-n", "-filter_complex_threads", "2"]);
    let mut filters = Vec::new();
    let mut streams = String::new();
    let mut ids = vec![];
    let mut total = 0.;
    let (w, h) = canvas_size(a);
    let size = format!("{w}:{h}");
    for (i, part) in parts.iter().enumerate() {
        let id = s(part, "id");
        let clip = db
            .get(id)
            .map_err(|_| "A source clip is missing from the library")?;
        let path = library::check(&clip)?;
        let meta = if clip["tracks"].is_array() {
            clip
        } else {
            probe(app, &path)?
        };
        let start = part["start"].as_f64().ok_or("Missing start")?;
        let end = part["end"].as_f64().ok_or("Missing end")?;
        let len = end - start;
        if start < 0. || len < 0.04 || end > meta["duration"].as_f64().unwrap_or_default() + 0.05 {
            return Err(format!("Check the trim for segment {}", i + 1).into());
        }
        if !ids.iter().any(|v| v == id) {
            ids.push(id.to_string())
        }
        let speed = num(part, "speed", 1.).clamp(0.25, 4.);
        let source_len = len;
        let len = source_len / speed;
        total += len;
        cmd.args([
            "-threads",
            "2",
            "-ss",
            &start.to_string(),
            "-t",
            &source_len.to_string(),
            "-i",
        ])
        .arg(path);
        let crop = if let Some(rect) = part.get("crop").filter(|x| x.is_object()) {
            let x = num(rect, "x", 0.).clamp(0., 0.95);
            let y = num(rect, "y", 0.).clamp(0., 0.95);
            let width = num(rect, "w", 1.).clamp(0.04, 1. - x);
            let height = num(rect, "h", 1.).clamp(0.04, 1. - y);
            format!("crop=trunc(iw*{width}/2)*2:trunc(ih*{height}/2)*2:iw*{x}:ih*{y},")
        } else {
            String::new()
        };
        let fit = if a["fill"] == true {
            format!("scale={size}:force_original_aspect_ratio=increase,crop={size}")
        } else {
            format!("scale={size}:force_original_aspect_ratio=decrease,pad={size}:(ow-iw)/2:(oh-ih)/2:black")
        };
        let grade = grade_filter(&part["grade"]);
        let mut fade = String::new();
        let mut afade = String::new();
        for (key, mode) in [("fadeIn", "in"), ("fadeOut", "out")] {
            let d = num(part, key, 0.).clamp(0., len);
            if d > 0. {
                let start = if mode == "in" { 0. } else { len - d };
                fade.push_str(&format!(",fade=t={mode}:st={start}:d={d}"));
                afade.push_str(&format!(",afade=t={mode}:st={start}:d={d}"))
            }
        }
        let tempo = if speed == 1. {
            String::new()
        } else {
            format!("atempo={},atempo={},", speed.sqrt(), speed.sqrt())
        };
        filters.push(format!("[{i}:V:0]setpts=(PTS-STARTPTS)/{speed},fps=30,{crop}{grade}{fit},setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1,trim=duration={len}{fade}[v{i}]"));
        let tracks = meta["tracks"].as_array().ok_or("No audio metadata")?;
        let mix = meta["mix"].as_array().unwrap_or(tracks);
        let solo = mix.iter().enumerate().any(|(j, x)| {
            let t = if meta["mix"].is_array() {
                x
            } else {
                p["mixerDefaults"].get(j).unwrap_or(x)
            };
            t["solo"] == true && t["mute"] != true && t["enabled"] != false
        });
        let mut audio = String::new();
        let mut count = 0;
        for (j, original) in mix.iter().enumerate() {
            let t = if meta["mix"].is_array() {
                original
            } else {
                p["mixerDefaults"].get(j).unwrap_or(original)
            };
            let sync = sync_filter(t["offsetMs"].as_i64().unwrap_or(0));
            if t["mute"] == true || t["enabled"] == false || (solo && t["solo"] != true) {
                continue;
            }
            let gain = t["gain"].as_f64().unwrap_or(1.).clamp(0., 4.);
            filters.push(format!("[{i}:a:{j}]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,{sync}{tempo}volume={gain}[m{i}_{j}]"));
            audio.push_str(&format!("[m{i}_{j}]"));
            count += 1
        }
        let bed = if count == 0 {
            "anullsrc=r=48000:cl=stereo".to_string()
        } else {
            format!("{audio}amix=inputs={count}:normalize=0")
        };
        filters.push(format!(
            "{bed},apad,atrim=duration={len},asetpts=PTS-STARTPTS{afade}[a{i}]"
        ));
        streams.push_str(&format!("[v{i}][a{i}]"));
    }
    filters.push(format!(
        "{streams}concat=n={}:v=1:a=1[basev][basea]",
        parts.len()
    ));
    let _scratch = add_layers(
        db,
        a,
        p,
        &mut cmd,
        &mut filters,
        &mut ids,
        total,
        parts.len(),
    )?;
    cmd.args([
        "-filter_complex",
        &filters.join(";"),
        "-map",
        "[outv]",
        "-map",
        "[outa]",
        "-c:v",
        "libx264",
        "-threads",
        &threads(p).to_string(),
        "-preset",
        if preview { "ultrafast" } else { "veryfast" },
        "-crf",
        if preview { "27" } else { "18" },
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        "-progress",
        "pipe:1",
        "-f",
        "mp4",
    ])
    .arg(&temp);
    Ok((finish_render(app, cmd, temp, target, total, 0)?, ids))
}

fn num(v: &Value, k: &str, fallback: f64) -> f64 {
    v[k].as_f64().unwrap_or(fallback)
}
fn canvas_size(a: &Value) -> (u32, u32) {
    match s(a, "shape") {
        "Vertical" => (1080, 1920),
        "Square" => (1080, 1080),
        "4:3" => (1440, 1080),
        "Custom" => {
            let r = num(a, "ratio", 1.).clamp(0.25, 4.);
            let even = |x: f64| ((x / 2.).round() as u32) * 2;
            (even(1920. * r.min(1.)), even(1920. / r.max(1.)))
        }
        _ => (1920, 1080),
    }
}
fn audio_path(path: &Path) -> Result<()> {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if !path.is_absolute()
        || !path.is_file()
        || !matches!(ext.as_str(), "mp3" | "wav" | "ogg" | "flac" | "aac" | "m4a")
    {
        return Err("Select a local MP3, WAV, OGG, FLAC, AAC or M4A file".into());
    }
    Ok(())
}
pub fn sound(app: &AppHandle, p: &Value, a: &Value) -> Result<Value> {
    let path = Path::new(s(a, "path"));
    audio_path(path)?;
    if a["listen"] == true {
        let raw = tool(app, "ffmpeg")
            .args(["-ss", &num(a, "offset", 0.).max(0.).to_string(), "-i"])
            .arg(path)
            .args([
                "-t",
                &num(a, "length", 30.).clamp(0.04, 30.).to_string(),
                "-vn",
                "-ac",
                "2",
                "-ar",
                "44100",
                "-f",
                "wav",
                "pipe:1",
            ])
            .output()?;
        if !raw.status.success() {
            return Err("Unable to preview sound".into());
        }
        return Ok(json!(STANDARD.encode(raw.stdout)));
    }
    let raw = tool(app, "ffprobe")
        .args([
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=index:format=duration",
            "-of",
            "json",
            "-i",
        ])
        .arg(path)
        .output()?;
    let info: Value = serde_json::from_slice(&raw.stdout)?;
    let duration = s(&info["format"], "duration")
        .parse::<f64>()
        .unwrap_or_default();
    if !duration.is_finite() || duration <= 0. || info["streams"][0].is_null() {
        return Err("No playable audio found".into());
    }
    let mut file = path.to_path_buf();
    let id = uuid::Uuid::new_v4().to_string();
    if a["library"] == true {
        let dir = cache(p)?.parent().unwrap().join("SFX");
        fs::create_dir_all(&dir)?;
        file = dir.join(format!(
            "{id}.{}",
            path.extension().unwrap().to_string_lossy()
        ));
        let mut dest = fs::File::create_new(&file)?;
        std::io::copy(&mut fs::File::open(path)?, &mut dest)?;
    }
    Ok(
        json!({"id":id,"path":file,"name":path.file_stem().unwrap().to_string_lossy(),"duration":duration,"category":"","favorite":false}),
    )
}
#[derive(Default)]
struct Scratch(Vec<PathBuf>);
impl Drop for Scratch {
    fn drop(&mut self) {
        for file in &self.0 {
            let _ = fs::remove_file(file);
        }
    }
}
fn add_layers(
    db: &Db,
    a: &Value,
    p: &Value,
    cmd: &mut Command,
    filters: &mut Vec<String>,
    ids: &mut Vec<String>,
    total: f64,
    mut input: usize,
) -> Result<Scratch> {
    use std::io::Write;
    let mut scratch = Scratch::default();
    let (w, h) = canvas_size(a);
    let mut video = "basev".to_string();
    let layers = a["layers"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let solo = layers
        .iter()
        .any(|l| l["enabled"] != false && l["solo"] == true && l["mute"] != true);
    let mut audio = if solo {
        String::new()
    } else {
        "[basea]".to_owned()
    };
    if solo {
        filters.push("[basea]anullsink".into())
    }
    let mut tracks = if solo { 0 } else { 1 };
    for (li, layer) in layers.iter().enumerate() {
        if layer["enabled"] == false {
            continue;
        }
        let start = num(layer, "start", 0.).max(0.);
        let len = num(layer, "length", 0.).min(total - start);
        if len < 0.001 {
            continue;
        }
        let end = start + len;
        let offset = num(layer, "offset", 0.).max(0.);
        let kind = s(layer, "kind");
        if matches!(kind, "blur" | "pixelate" | "cover") {
            let axis = |key: &str, size: u32, default: f64| {
                ((num(layer, key, default).clamp(0., 1.) * size as f64).round() as u32) & !1
            };
            let x = axis("x", w, 0.).min(w - 2);
            let y = axis("y", h, 0.).min(h - 2);
            let mw = axis("width", w, 0.35).clamp(2, w - x);
            let mh = axis("height", h, 0.22).clamp(2, h - y);
            let when = format!("enable='gte(t,{start})*lt(t,{end})'");
            if kind == "cover" {
                let color = s(layer, "background").trim_start_matches('#');
                if color.len() != 6 || !color.bytes().all(|v| v.is_ascii_hexdigit()) {
                    return Err("Invalid box color".into());
                }
                filters.push(format!("[{video}]drawbox=x={x}:y={y}:w={mw}:h={mh}:color=0x{color}:t=fill:{when}[mask{li}]"));
            } else {
                let effect = if kind == "blur" {
                    "gblur=sigma=12".to_owned()
                } else {
                    format!(
                        "scale={}:{}:flags=area,scale={mw}:{mh}:flags=neighbor",
                        (mw / 18).max(1),
                        (mh / 18).max(1)
                    )
                };
                filters.push(format!("[{video}]split=2[under{li}][region{li}];[region{li}]crop={mw}:{mh}:{x}:{y},{effect}[fx{li}];[under{li}][fx{li}]overlay={x}:{y}:{when}[mask{li}]"));
            }
            video = format!("mask{li}");
            continue;
        }
        let sound = kind == "audio";
        let movie = kind == "video";
        let audible = layer["mute"] != true && (!solo || layer["solo"] == true);
        if sound && !audible {
            continue;
        }
        let mut has_audio = sound;
        cmd.args(["-protocol_whitelist", "file,pipe", "-threads", "1"]);
        if sound || movie {
            let path = if movie {
                let id = s(layer, "source");
                let v = db.get(id)?;
                has_audio =
                    v["tracks"].as_array().is_some_and(|x| !x.is_empty()) || v["audio"] == true;
                if !ids.iter().any(|v| v == id) {
                    ids.push(id.into())
                }
                library::check(&v)?
            } else {
                let path = PathBuf::from(s(layer, "path"));
                audio_path(&path)?;
                path
            };
            cmd.args(["-ss", &offset.to_string(), "-t", &len.to_string(), "-i"])
                .arg(path);
        } else {
            let bytes = STANDARD.decode(s(layer, "png"))?;
            if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err("Missing overlay image".into());
            }
            let path = cache(p)?.join(format!("{}.png", uuid::Uuid::new_v4()));
            let mut file = fs::File::create_new(&path)?;
            scratch.0.push(path.clone());
            file.write_all(&bytes)?;
            cmd.arg("-i").arg(path);
        }
        if has_audio && audible {
            let gain = num(layer, "gain", 1.).clamp(0., 4.);
            let delay = (start * 1000.).round() as u64;
            filters.push(format!("[{input}:a:0]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS,atrim=duration={len},volume={gain},adelay={delay}:all=1[extra{input}]"));
            audio.push_str(&format!("[extra{input}]"));
            tracks += 1
        }
        if !sound {
            let x = (num(layer, "x", 0.).clamp(0., 1.) * w as f64).round() as u32;
            let y = (num(layer, "y", 0.).clamp(0., 1.) * h as f64).round() as u32;
            let opacity = num(layer, "opacity", 1.).clamp(0., 1.);
            let width = (num(layer, "width", 0.4).clamp(0.02, 1.) * w as f64).round() as u32;
            let scale = if movie {
                format!("scale={width}:-2,")
            } else {
                String::new()
            };
            filters.push(format!("[{input}:v:0]{scale}format=rgba,colorchannelmixer=aa={opacity},setpts=PTS-STARTPTS+{start}/TB[layer{input}]"));
            filters.push(format!("[{video}][layer{input}]overlay=x={x}:y={y}:enable='gte(t,{start})*lt(t,{end})'[composite{input}]"));
            video = format!("composite{input}")
        }
        input += 1;
    }
    filters.push(format!("[{video}]format=yuv420p[outv]"));
    if tracks == 0 {
        filters.push(format!(
            "anullsrc=r=48000:cl=stereo,atrim=duration={total}[outa]"
        ))
    } else {
        filters.push(format!(
            "{audio}amix=inputs={tracks}:normalize=0,apad,atrim=duration={total}[outa]"
        ))
    }
    Ok(scratch)
}

fn grade_filter(g: &Value) -> String {
    if !g.is_object() {
        return String::new();
    }
    let sat = num(g, "saturation", 1.).clamp(0., 2.);
    let contrast = num(g, "contrast", 1.).clamp(0., 2.);
    let temp = num(g, "temperature", 0.).clamp(-1., 1.) * 0.35;
    let gain = 2f64.powf(num(g, "exposure", 0.).clamp(-2., 2.)) * contrast;
    let bias = 255. * num(g, "brightness", 0.).clamp(-1., 1.) + 128. * (1. - contrast);
    let mut matrix = Vec::new();
    for i in 0..3 {
        for (j, weight) in [0.2126, 0.7152, 0.0722].iter().enumerate() {
            matrix.push(((1. - sat) * weight + if i == j { sat } else { 0. }).to_string())
        }
    }
    format!("format=gbrp,colorchannelmixer={},lutrgb=r='val*{}+({bias})':g='val*{gain}+({bias})':b='val*{}+({bias})',", [matrix[0..3].join(":"),matrix[3..6].join(":"),matrix[6..9].join(":")].join(":0:"),gain*(1.+temp),gain*(1.-temp))
}

// Restrict maintenance to Starframe-generated cache names, never library roots.
pub fn maintain(p: &Value, limit: u64, age: u64) -> Result<()> {
    let folder = cache(p)?;
    let mut thumbnails = Vec::new();
    let mut total = 0u64;
    for entry in fs::read_dir(&folder)?.flatten() {
        if !entry.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let Ok(modified) = meta.modified() else {
            continue;
        };
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        let uuid = |s: &str| s.len() == 36 && uuid::Uuid::parse_str(s).is_ok();
        if name.strip_suffix(".jpg").is_some_and(uuid) {
            total += meta.len();
            thumbnails.push((modified, meta.len(), path));
            continue;
        }
        let stub = name
            .strip_suffix(".tmp")
            .and_then(|s| s.split_once('.'))
            .is_some_and(|(a, b)| uuid(a) && uuid(b));
        let preview = name
            .strip_suffix(".mp4")
            .and_then(|s| {
                s.strip_prefix("sequence-")
                    .or_else(|| s.strip_prefix("preview-"))
            })
            .is_some_and(uuid);
        if (stub || preview)
            && modified.elapsed().is_ok_and(|t| t.as_secs() >= age)
            && !PREVIEWS.lock().unwrap().iter().any(|(_, v)| v == &path)
        {
            let _ = fs::remove_file(path);
        }
    }
    if total > limit {
        thumbnails.sort_by_key(|t| t.0);
        for (_, size, path) in thumbnails {
            if total <= limit {
                break;
            }
            if fs::remove_file(path).is_ok() {
                total -= size
            }
        }
    }
    Ok(())
}
#[test]
fn cache_safety() -> Result<()> {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let p = json!({"cache":dir});
    let folder = cache(&p)?;
    let id = uuid::Uuid::new_v4();
    let thumb = folder.join(format!("{id}.jpg"));
    let stub = folder.join(format!("{id}.{id}.tmp"));
    let preview = folder.join(format!("sequence-{id}.mp4"));
    let keep = folder.join("movie.mp4");
    let original = dir.join(format!("sequence-{id}.mp4"));
    for path in [&thumb, &stub, &preview, &keep, &original] {
        fs::write(path, b"fixture")?
    }
    maintain(&p, 5, 86400)?;
    assert!(!thumb.exists() && stub.exists() && preview.exists());
    maintain(&p, 5, 0)?;
    assert!(!stub.exists() && !preview.exists());
    for path in [&keep, &original] {
        assert_eq!(fs::read(path)?, b"fixture");
        fs::remove_file(path)?
    }
    fs::remove_dir(folder)?;
    fs::remove_dir(dir)?;
    Ok(())
}
