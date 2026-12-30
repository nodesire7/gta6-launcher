//! Runtime downloads share one client and cancellation lease across byte ranges.
//! All ranges stay in the original temporary file until the normal archive and
//! member checks pass. No server-supplied filename or redirect URL is persisted.
use super::*;
use reqwest::{Response, StatusCode, header};
use std::{cell::Cell, future::poll_fn, task::Poll};

const PARALLEL_MIN: u64 = 16 * 1024 * 1024;
const RETRIES: usize = 2;

fn approved(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port_or_known_default() == Some(443)
        && matches!(
            url.host_str(),
            Some(
                "api.nuget.org"
                    | "globalcdn.nuget.org"
                    | "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
                    | "raw.githubusercontent.com"
                    | "media.githubusercontent.com"
            )
        )
}

pub(super) fn client(url: &str, automatic: bool) -> Result<Client> {
    ensure!(
        approved(&reqwest::Url::parse(url)?),
        "Unexpected runtime source"
    );
    Ok(crate::gbt_network::client(url)?
        .https_only(true)
        .referer(false)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() <= 5 && approved(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("Unexpected runtime redirect")
            }
        }))
        // These limit the handshake and each stalled read separately. Every
        // request also receives the time remaining on the shared batch lease.
        .connect_timeout(Duration::from_secs(if automatic { 12 } else { 15 }))
        .read_timeout(Duration::from_secs(if automatic { 25 } else { 45 }))
        .user_agent(concat!("VODKA Launcher/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

#[derive(Debug)]
struct RangeUnavailable;
impl std::fmt::Display for RangeUnavailable {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("The server does not support byte ranges")
    }
}
impl std::error::Error for RangeUnavailable {}

fn retryable(error: &reqwest::Error) -> bool {
    if let Some(code) = error.status() {
        return matches!(code.as_u16(), 408 | 429 | 500 | 502 | 503 | 504);
    }
    if error.is_timeout() || error.is_body() || error.is_decode() {
        return true;
    }
    let mut cause: &(dyn std::error::Error + 'static) = error;
    loop {
        if let Some(io) = cause.downcast_ref::<std::io::Error>() {
            use std::io::ErrorKind::*;
            if matches!(
                io.kind(),
                BrokenPipe | ConnectionAborted | ConnectionReset | UnexpectedEof | TimedOut
            ) {
                return true;
            }
            if let Some(inner) = io.get_ref() {
                cause = inner;
                continue;
            }
        }
        let Some(inner) = cause.source() else {
            return false;
        };
        cause = inner;
    }
}

struct Download<'a> {
    client: &'a Client,
    package: &'a Package,
    batch: &'a InstallBatch,
    report: &'a dyn Fn(&str, u64, Option<u64>),
    name: &'a str,
    url: &'a str,
    bytes: Cell<u64>,
    last: Cell<Instant>,
}

impl Download<'_> {
    async fn retry(
        &self,
        error: reqwest::Error,
        attempts: &mut usize,
        total: Option<u64>,
        delay: Option<u64>,
    ) -> Result<()> {
        if *attempts == RETRIES || !retryable(&error) {
            return Err(download_error(self.package.title, &error));
        }
        let delay = delay
            .map(Duration::from_secs)
            .unwrap_or_else(|| Duration::from_millis([350, 1500][*attempts]));
        if delay > Duration::from_secs(20) || delay >= self.batch.remaining()? {
            return Err(download_error(self.package.title, &error));
        }
        *attempts += 1;
        (self.report)("Retrying download…", self.bytes.get(), total);
        tauri::async_runtime::spawn_blocking(move || std::thread::sleep(delay)).await?;
        self.batch.remaining()?;
        Ok(())
    }

    // Offsets are absolute, end-exclusive. A range must cover precisely the
    // requested interval of the same-sized asset, even when redirected.
    async fn request(
        &self,
        url: &str,
        range: Option<(u64, u64, u64)>,
        attempts: &mut usize,
    ) -> Result<Response> {
        loop {
            let mut req = self
                .client
                .get(url)
                .timeout(self.batch.remaining()?)
                .header(header::ACCEPT_ENCODING, "identity");
            if let Some((start, end, _)) = range {
                req = req.header(header::RANGE, format!("bytes={start}-{}", end - 1));
            }
            let mut delay = None;
            let response = req.send().await.and_then(|r| {
                delay = r
                    .headers()
                    .get(header::RETRY_AFTER)
                    .and_then(|v| v.to_str().ok()?.parse().ok());
                r.error_for_status()
            });
            let res = match response {
                Ok(res) => res,
                Err(e)
                    if range.is_some()
                        && matches!(
                            e.status(),
                            Some(StatusCode::RANGE_NOT_SATISFIABLE | StatusCode::FORBIDDEN)
                        ) =>
                {
                    return Err(RangeUnavailable.into());
                }
                Err(e) => {
                    self.retry(e, attempts, range.map(|r| r.2), delay).await?;
                    continue;
                }
            };
            if let Some((start, end, total)) = range {
                if res.status() == StatusCode::OK {
                    return Err(RangeUnavailable.into());
                }
                let expected = format!("bytes {start}-{}/{total}", end - 1);
                ensure!(
                    res.status() == StatusCode::PARTIAL_CONTENT
                        && res
                            .headers()
                            .get(header::CONTENT_RANGE)
                            .is_some_and(|v| v == expected.as_str())
                        && res.content_length().is_none_or(|len| len == end - start),
                    "Invalid runtime download range"
                );
            } else {
                ensure!(
                    res.status() == StatusCode::OK,
                    "Unexpected runtime download response"
                );
            }
            return Ok(res);
        }
    }

    async fn part(
        &self,
        mut file: File,
        url: &str,
        start: u64,
        end: u64,
        total: Option<u64>,
        first: Option<Response>,
        mut attempts: usize,
    ) -> Result<()> {
        let mut pos = start;
        file.seek(SeekFrom::Start(start))?;
        let mut response = match first {
            Some(res) => res,
            None => {
                self.request(url, Some((start, end, total.unwrap())), &mut attempts)
                    .await?
            }
        };
        while pos < end {
            self.batch.remaining()?;
            match response.chunk().await {
                Ok(Some(chunk)) => {
                    let n = (end - pos).min(chunk.len() as u64) as usize;
                    // Only the first (ordinary GET) can extend beyond its part.
                    ensure!(
                        n == chunk.len() || (start == 0 && total.is_some_and(|len| end < len)),
                        "Runtime exceeds the download size limit"
                    );
                    file.write_all(&chunk[..n])?;
                    pos += n as u64;
                    self.bytes.set(self.bytes.get() + n as u64);
                    if self.last.get().elapsed() >= Duration::from_millis(100) {
                        (self.report)(self.name, self.bytes.get(), total);
                        self.last.set(Instant::now());
                    }
                }
                Ok(None) if total.is_none() => return Ok(()),
                Ok(None) => bail!("Incomplete runtime download"),
                Err(error) => {
                    self.retry(error, &mut attempts, total, None).await?;
                    if let Some(len) = total {
                        (self.report)("Resuming download…", self.bytes.get(), total);
                        response = self
                            .request(self.url, Some((pos, end, len)), &mut attempts)
                            .await?;
                    } else {
                        return Err(RangeUnavailable.into());
                    }
                }
            }
        }
        if total.is_none() {
            ensure!(
                response
                    .chunk()
                    .await
                    .map_err(|e| download_error(self.package.title, &e))?
                    .is_none(),
                "Runtime exceeds the download size limit"
            );
        }
        Ok(())
    }

    async fn run(&self, file: &NamedTempFile, parallel_min: u64) -> Result<()> {
        let mut attempts = 0;
        let first = self.request(self.url, None, &mut attempts).await?;
        let total = first.content_length();
        let limit = self.package.download_limit();
        ensure!(
            total.is_none_or(|v| v > 0 && v <= limit),
            "Invalid runtime download size"
        );
        self.bytes.set(0);
        (self.report)(self.name, 0, total);
        if let Some(len) = total.filter(|v| *v >= parallel_min)
            && first
                .headers()
                .get(header::ACCEPT_RANGES)
                .is_some_and(|v| v == "bytes")
        {
            // Reuse the approved HTTPS destination and client pool. The initial
            // GET is the first third so there is no separate HEAD round trip.
            let url = first.url().as_str().to_owned();
            let mut parts = Vec::new();
            let mut initial = Some(first);
            for i in 0..3 {
                parts.push(Box::pin(self.part(
                    file.reopen()?,
                    &url,
                    len * i / 3,
                    len * (i + 1) / 3,
                    total,
                    initial.take(),
                    if i == 0 { attempts } else { 0 },
                )));
            }
            // Poll rather than spawn: cancellation and any error drop every
            // pending request and file handle before the installer returns.
            poll_fn(|cx| {
                let mut i = 0;
                while i < parts.len() {
                    match parts[i].as_mut().poll(cx) {
                        Poll::Pending => i += 1,
                        Poll::Ready(result) => {
                            result?;
                            drop(parts.swap_remove(i));
                        }
                    }
                }
                if parts.is_empty() {
                    Poll::Ready(Ok::<_, anyhow::Error>(()))
                } else {
                    Poll::Pending
                }
            })
            .await?;
        } else {
            self.part(
                file.reopen()?,
                self.url,
                0,
                total.unwrap_or(limit),
                total,
                Some(first),
                attempts,
            )
            .await?;
        }
        ensure!(
            total.is_none_or(|n| n == self.bytes.get()),
            "Incomplete runtime download"
        );
        (self.report)(self.name, self.bytes.get(), total);
        Ok(())
    }

    fn fetch(&self, dir: &Path, parallel_min: u64) -> Result<NamedTempFile> {
        let transfer = async {
            let file = NamedTempFile::new_in(dir)?;
            if let Err(error) = self.run(&file, parallel_min).await {
                if !error.is::<RangeUnavailable>() {
                    return Err(error);
                }
                // Some proxies strip Range. Restart once, never append a full
                // response to a partial file.
                file.as_file().set_len(0)?;
                self.run(&file, u64::MAX).await?;
            }
            self.batch.remaining()?;
            Ok(file)
        };
        tauri::async_runtime::block_on(self.batch.cancel.run_until_cancelled(transfer))
            .context(InstallCancelled)?
    }
}

pub(super) fn download(
    report: impl Fn(&str, u64, Option<u64>),
    client: &Client,
    package: &Package,
    dir: &Path,
    url: &str,
    name: &str,
    batch: &InstallBatch,
) -> Result<NamedTempFile> {
    Download {
        client,
        package,
        batch,
        report: &report,
        name,
        url,
        bytes: Cell::new(0),
        last: Cell::new(Instant::now()),
    }
    .fetch(dir, PARALLEL_MIN)
}

// A single pinned archive (notably the 745 MB NR package) may supply more
// than one component. Unpinned inputs never enter this cache.
pub(super) fn cached_archive(pin: &str) -> Option<PathBuf> {
    let base = std::env::var_os("LOCALAPPDATA")?;
    let dir = PathBuf::from(base).join("GBTGame/Launcher/runtime-cache");
    if !dir.is_absolute() || pin.len() != 64 || !pin.bytes().all(|v| v.is_ascii_hexdigit()) {
        return None;
    }
    fs::create_dir_all(&dir).ok()?;
    if !fs::symlink_metadata(&dir).ok()?.is_dir() {
        return None;
    }
    Some(dir.join(format!("{pin}.zip")))
}

pub(super) fn read_cached<'a>(
    path: &Path,
    dir: &Path,
    package: &'a Package,
    missing: Option<&[&str]>,
) -> Option<Staged<'a>> {
    let meta = fs::symlink_metadata(path).ok()?;
    if !meta.is_file() || meta.len() > package.download_limit() {
        return None;
    }
    extract(File::open(path).ok()?, dir, package, missing).ok()
}

// Never require cache space for a normal installation. Publishing on the
// same volume just renames the verified staging file. Across volumes copy
// to a sibling temporary first, and never expose a short write as a hit.
pub(super) fn publish_cache(file: NamedTempFile, path: &Path) {
    if let Err(error) = file.persist(path) {
        let copy = || -> std::io::Result<()> {
            let mut file = error.file;
            let mut temp = NamedTempFile::new_in(path.parent().unwrap())?;
            file.rewind()?;
            std::io::copy(&mut file, &mut temp)?;
            temp.persist(path)?;
            Ok(())
        };
        let _ = copy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader},
        net::{TcpListener, TcpStream},
        thread,
    };
    use tempfile::tempdir;

    #[test]
    fn only_official_runtime_hosts_and_https_are_allowed() {
        for p in PACKAGES {
            let url = match p.source {
                Source::Files { base } => base,
                Source::Archive { url, .. } => url,
            };
            assert!(approved(&reqwest::Url::parse(url).unwrap()), "{url}");
        }
        for url in [
            "http://github.com/x",
            "https://github.com.evil.invalid/x",
            "https://token@github.com",
            "https://api.nuget.org:8443",
        ] {
            assert!(!approved(&reqwest::Url::parse(url).unwrap()));
        }
    }

    fn accept(listener: &TcpListener) -> (TcpStream, String) {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let mut req = String::new();
        let mut reader = BufReader::new(&mut stream);
        while !req.ends_with("\r\n\r\n") {
            assert!(reader.read_line(&mut req).unwrap() > 0);
        }
        (stream, req.to_ascii_lowercase())
    }

    fn get(listener: &TcpListener, dir: &Path, parallel_min: u64) -> Result<Vec<u8>> {
        // Only the local proxy knows how to answer this reserved hostname.
        let proxy = reqwest::Proxy::all(format!("http://{}", listener.local_addr()?))?;
        let client = Client::builder()
            .no_proxy()
            .proxy(proxy)
            .timeout(Duration::from_secs(5))
            .read_timeout(Duration::from_secs(3))
            .build()?;
        let mut file = Download {
            client: &client,
            package: lookup("sdl")?,
            batch: &InstallBatch::new(false),
            report: &|_, _, _| {},
            name: "fixture",
            url: "http://runtime.invalid/dll?token=private",
            bytes: Cell::new(0),
            last: Cell::new(Instant::now()),
        }
        .fetch(dir, parallel_min)?;
        let mut data = Vec::new();
        file.read_to_end(&mut data)?;
        Ok(data)
    }

    #[test]
    fn segmented_download_uses_one_proxy_and_assembles_out_of_order_ranges() {
        let dir = tempdir().unwrap();
        let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
        let listener = proxy.try_clone().unwrap();
        let server = thread::spawn(move || {
            let (mut first, req) = accept(&listener);
            assert!(req.contains("runtime.invalid/dll"));
            first
                .write_all(b"HTTP/1.1 200 OK\r\nAccept-Ranges: bytes\r\nContent-Length: 9\r\n\r\n")
                .unwrap();
            // All three requests must be in flight before any body is sent.
            let mut a = accept(&listener);
            let mut b = accept(&listener);
            if a.1.contains("range: bytes=6-8") {
                std::mem::swap(&mut a, &mut b);
            }
            assert!(a.1.contains("range: bytes=3-5"));
            assert!(b.1.contains("range: bytes=6-8"));
            b.0.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 6-8/9\r\nContent-Length: 3\r\n\r\nghi").unwrap();
            a.0.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 3-5/9\r\nContent-Length: 3\r\n\r\ndef").unwrap();
            first.write_all(b"abc").unwrap();
        });
        assert_eq!(get(&proxy, dir.path(), 9).unwrap(), b"abcdefghi");
        server.join().unwrap();
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn stalled_or_broken_download_resumes_at_exact_offset_and_does_not_append_a_full_response() {
        for behavior in ["resume", "ignore", "wrong"] {
            let dir = tempdir().unwrap();
            let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
            let listener = proxy.try_clone().unwrap();
            let server = thread::spawn(move || {
                let (mut first, _) = accept(&listener);
                first
                    .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nabc")
                    .unwrap();
                thread::sleep(Duration::from_millis(100));
                drop(first);
                let (mut next, req) = accept(&listener);
                assert!(req.contains("range: bytes=3-5"), "{req}");
                match behavior {
                    "resume" => next.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 3-5/6\r\n\r\ndef").unwrap(),
                    "ignore" => {
                        next.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 6\r\n\r\nabcdef").unwrap();
                        drop(next);
                        let (mut whole, req) = accept(&listener);
                        assert!(!req.contains("range:"));
                        whole.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 6\r\n\r\nabcdef").unwrap();
                    }
                    _ => next.write_all(b"HTTP/1.1 206 Partial Content\r\nContent-Length: 3\r\nContent-Range: bytes 2-4/6\r\n\r\ncde").unwrap(),
                }
            });
            let data = get(&proxy, dir.path(), PARALLEL_MIN);
            if behavior == "wrong" {
                assert!(
                    data.unwrap_err()
                        .to_string()
                        .contains("Invalid runtime download range")
                );
            } else {
                assert_eq!(data.unwrap(), b"abcdef");
            }
            server.join().unwrap();
            assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
        }
    }

    #[test]
    fn transient_server_errors_retry_but_permanent_errors_are_redacted() {
        let dir = tempdir().unwrap();
        let proxy = TcpListener::bind("127.0.0.1:0").unwrap();
        let listener = proxy.try_clone().unwrap();
        let server = thread::spawn(move || {
            for code in [429, 503, 404] {
                let (mut socket, _) = accept(&listener);
                write!(socket, "HTTP/1.1 {code} Failure\r\nConnection: close\r\nRetry-After: 0\r\nContent-Length: 0\r\n\r\n").unwrap();
            }
        });
        let message = get(&proxy, dir.path(), PARALLEL_MIN)
            .unwrap_err()
            .to_string();
        assert!(message.contains("404"), "{message}");
        assert!(!message.contains("private"));
        server.join().unwrap();
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn corrupted_archive_cache_never_stages_a_runtime() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("fixture.zip");
        fs::write(&path, b"corrupt").unwrap();
        let package = PACKAGES
            .iter()
            .find(|p| matches!(p.source, Source::Archive { pin: Some(_), .. }))
            .unwrap();
        assert!(read_cached(&path, dir.path(), package, None).is_none());
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
