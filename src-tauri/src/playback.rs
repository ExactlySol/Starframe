//! A WebView2 media request can cover the entire remaining file. Tauri's
//! asset handler caps each response, so stream the requested range directly.
//! Only the open clip has a URL. Dropping the player closes the listener.
use super::*;
use std::{
    io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc,
    },
    time::Duration,
};

struct Session {
    address: SocketAddr,
    closed: Arc<AtomicBool>,
}
impl Drop for Session {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::Release);
        let _ = TcpStream::connect_timeout(&self.address, Duration::from_millis(100));
    }
}
static HOVER: Mutex<Option<(String, Session)>> = Mutex::new(None);
fn slot(id: &str) -> &'static Mutex<Option<(String, Session)>> {
    if id.starts_with("hover:") {
        &HOVER
    } else {
        &ACTIVE
    }
}
static ACTIVE: Mutex<Option<(String, Session)>> = Mutex::new(None);
pub fn release(id: &str) {
    let mut current = slot(id).lock().unwrap();
    if current.as_ref().is_some_and(|(key, _)| key == id) {
        current.take();
    }
}
pub fn open(id: &str, path: PathBuf) -> Result<String> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let address = listener.local_addr()?;
    let token = format!("/{}", uuid::Uuid::new_v4());
    let url = format!("http://{address}{token}");
    let closed = Arc::new(AtomicBool::new(false));
    let session = Session {
        address,
        closed: closed.clone(),
    };
    let clients = Arc::new(AtomicUsize::new(0));
    std::thread::spawn(move || {
        for socket in listener.incoming() {
            if closed.load(Ordering::Acquire) {
                break;
            }
            let Ok(socket) = socket else { break };
            if clients.load(Ordering::Relaxed) >= 8 {
                continue;
            }
            clients.fetch_add(1, Ordering::Relaxed);
            let (key, path, closed, clients) =
                (token.clone(), path.clone(), closed.clone(), clients.clone());
            std::thread::spawn(move || {
                let _ = serve(socket, &key, &path, &closed);
                clients.fetch_sub(1, Ordering::Relaxed);
            });
        }
    });
    *slot(id).lock().unwrap() = Some((id.to_owned(), session));
    Ok(url)
}
fn range(header: &str, len: u64) -> Option<(u64, u64)> {
    if len == 0 {
        return None;
    }
    let (a, b) = header.strip_prefix("bytes=")?.split_once('-')?;
    let start = if a.is_empty() {
        len.saturating_sub(b.parse().ok()?)
    } else {
        a.parse().ok()?
    };
    let end = if b.is_empty() || a.is_empty() {
        len - 1
    } else {
        (len - 1).min(b.parse().ok()?)
    };
    (start <= end).then_some((start, end))
}
fn serve(mut socket: TcpStream, token: &str, path: &Path, closed: &AtomicBool) -> Result<()> {
    socket.set_read_timeout(Some(Duration::from_secs(3)))?;
    socket.set_write_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new((&socket).take(16384));
    let mut request = String::new();
    reader.read_line(&mut request)?;
    let mut words = request.split_ascii_whitespace();
    let method = words.next().unwrap_or("");
    if !matches!(method, "GET" | "HEAD") || words.next() != Some(token) {
        socket.write_all(
            b"HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
        )?;
        return Ok(());
    }
    let mut requested = None;
    for line in reader.lines() {
        let line = line?;
        if line.is_empty() {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            if key.eq_ignore_ascii_case("range") {
                requested = Some(value.trim().to_owned());
            }
        }
    }
    let mut file = fs::File::open(path)?;
    let len = file.metadata()?.len();
    let Some((start, end)) = range(requested.as_deref().unwrap_or("bytes=0-"), len) else {
        write!(socket,"HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
        return Ok(());
    };
    let mime = match path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase()
        .as_str()
    {
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        _ => "video/mp4",
    };
    if requested.is_some() {
        write!(
            socket,
            "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {start}-{end}/{len}\r\n"
        )?
    } else {
        socket.write_all(b"HTTP/1.1 200 OK\r\n")?
    }
    let mut remaining = end - start + 1;
    write!(socket,"Content-Type: {mime}\r\nContent-Length: {remaining}\r\nAccept-Ranges: bytes\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n")?;
    if method == "HEAD" {
        return Ok(());
    }
    file.seek(SeekFrom::Start(start))?;
    let mut buf = vec![0u8; 65536];
    while remaining > 0 && !closed.load(Ordering::Acquire) {
        let n = file.read(&mut buf[..remaining.min(65536) as usize])?;
        if n == 0 {
            break;
        }
        socket.write_all(&buf[..n])?;
        remaining -= n as u64;
    }
    Ok(())
}

#[test]
fn range_stream() -> Result<()> {
    let path = std::env::temp_dir().join(format!("{}.mp4", uuid::Uuid::new_v4()));
    let data: Vec<_> = (0..3_100_000).map(|n| (n % 241) as u8).collect();
    fs::write(&path, &data)?;
    let url = open("test", path.clone())?;
    let (address, token) = url
        .strip_prefix("http://")
        .unwrap()
        .split_once('/')
        .unwrap();
    let request = |key: &str, r: &str| -> Result<Vec<u8>> {
        let mut stream = TcpStream::connect(address)?;
        write!(stream, "GET /{key} HTTP/1.1\r\nRange: bytes={r}\r\n\r\n")?;
        let mut body = vec![];
        stream.read_to_end(&mut body)?;
        Ok(body)
    };
    for (header, a, b) in [
        ("0-", 0, data.len()),
        ("1023999-2300000", 1023999, 2300001),
        ("-100", data.len() - 100, data.len()),
    ] {
        let body = request(token, header)?;
        let pos = body.windows(4).position(|v| v == b"\r\n\r\n").unwrap() + 4;
        assert!(body.starts_with(b"HTTP/1.1 206"));
        assert!(body[pos..] == data[a..b]);
    }
    assert!(request("other", "0-")?.starts_with(b"HTTP/1.1 404"));
    assert!(request(token, "3300000-")?.starts_with(b"HTTP/1.1 416"));
    release("test");
    fs::remove_file(path)?;
    Ok(())
}

#[test]
fn decode_long_clip() -> Result<()> {
    let Some(path) = std::env::var_os("STARFRAME_TEST_CLIP") else {
        return Ok(());
    };
    let input = PathBuf::from(path);
    let ffmpeg = Path::new(env!("CARGO_MANIFEST_DIR")).join("../tools/ffmpeg.exe");
    // Compare decoded frame checksums, including seeking past the first MiB.
    let decode = |source: &str, seek: &str| -> Result<Vec<u8>> {
        let out = hidden(&ffmpeg)
            .args([
                "-v",
                "error",
                "-ss",
                seek,
                "-i",
                source,
                "-t",
                "4",
                "-map",
                "0:v:0",
                "-map",
                "0:a",
                "-f",
                "framehash",
                "pipe:1",
            ])
            .output()?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned().into());
        }
        Ok(out.stdout)
    };
    let url = open("fixture", input.clone())?;
    let mut points = vec!["0", "8.3"];
    if std::env::var_os("STARFRAME_LONG_TEST").is_some() {
        points.extend(["899", "1800"])
    }
    for seek in points {
        let expected = decode(input.to_str().unwrap(), seek)?;
        let actual = decode(&url, seek)?;
        assert!(
            expected.len() > 10000 && expected == actual,
            "streamed frame data changed"
        );
    }
    release("fixture");
    Ok(())
}
