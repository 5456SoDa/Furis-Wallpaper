//! Download a direct image or video URL into the local library.
//!
//! Only `https` is accepted. The response must be a known media
//! type, and the body is capped at 512 MiB. HTML pages are rejected so a
//! website link has to be the file itself, not a gallery page.
//!
//! The host must resolve to a public address. Redirects are followed by this
//! module, not by the HTTP client, so every hop is checked before it is
//! requested. That blocks a public link that redirects to the local network.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

const MAX_BYTES: u64 = 512 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

/// A file saved from a remote URL.
#[derive(Debug, Clone, Serialize)]
pub struct ImportedMedia {
    /// Absolute path of the saved file.
    pub path: String,
    /// `image` or `video`.
    pub kind: String,
    /// Bytes written.
    pub bytes: u64,
}

/// Fetch `url` and store it under `Pictures/Furis/Imports`.
#[tauri::command]
pub async fn import_media_url(url: String) -> Result<ImportedMedia, String> {
    let start = validate_url(&url)?;
    let response = fetch(start).await?;
    if !response.status().is_success() {
        return Err(format!("download: HTTP {}", response.status()));
    }
    let final_url = response.url().clone();
    let declared_length = response.content_length();
    if let Some(length) = declared_length {
        if length > MAX_BYTES {
            return Err("download: file is larger than 512 MiB".to_owned());
        }
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let extension = media_extension(final_url.path(), content_type.as_deref())?;
    let kind = if is_video(extension) {
        "video"
    } else {
        "image"
    };
    let directory = import_dir()?;
    let stem = stem_from(final_url.path());
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Vec<u8>>(4);
    let writer_dir = directory.clone();
    let writer = tokio::task::spawn_blocking(move || -> Result<(PathBuf, u64), String> {
        fs::create_dir_all(&writer_dir)
            .map_err(|err| format!("{}: {err}", writer_dir.display()))?;
        let (destination, mut file) = create_unique(&writer_dir, &stem, extension)?;
        let mut written = 0u64;
        while let Some(chunk) = rx.blocking_recv() {
            written = written.saturating_add(chunk.len() as u64);
            if written > MAX_BYTES {
                drop(file);
                let _ = fs::remove_file(&destination);
                return Err("download: file is larger than 512 MiB".to_owned());
            }
            if let Err(err) = file.write_all(&chunk) {
                drop(file);
                let _ = fs::remove_file(&destination);
                return Err(format!("{}: {err}", destination.display()));
            }
        }
        if written == 0 {
            drop(file);
            let _ = fs::remove_file(&destination);
            return Err("download: the server returned an empty file".to_owned());
        }
        Ok((destination, written))
    });

    let mut total = 0u64;
    let mut response = response;
    let mut stream_err: Option<String> = None;
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                total = total.saturating_add(chunk.len() as u64);
                if total > MAX_BYTES {
                    stream_err = Some("download: file is larger than 512 MiB".to_owned());
                    break;
                }
                if tx.send(chunk.to_vec()).await.is_err() {
                    break;
                }
            }
            Ok(None) => break,
            Err(err) => {
                stream_err = Some(format!("download: {err}"));
                break;
            }
        }
    }
    drop(tx);
    let result = writer
        .await
        .map_err(|err| format!("download write failed: {err}"))?;
    if let Some(err) = stream_err {
        if let Ok((destination, _)) = result {
            let _ = fs::remove_file(destination);
        }
        return Err(err);
    }
    let (destination, total) = result?;
    if let Some(length) = declared_length {
        if total != length {
            let _ = fs::remove_file(&destination);
            return Err("download: the file ended early".to_owned());
        }
    }
    Ok(ImportedMedia {
        path: destination.display().to_string(),
        kind: kind.to_owned(),
        bytes: total,
    })
}

/// Follow up to five redirects, checking the link and the address that the
/// host resolves to before each request.
async fn fetch(start: reqwest::Url) -> Result<reqwest::Response, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(180))
        .user_agent(concat!("Furis/", env!("CARGO_PKG_VERSION")))
        // A system proxy would resolve the host again and bypass the address
        // pinning below, so direct downloads never use one.
        .no_proxy()
        .build()
        .map_err(|err| format!("download: {err}"))?;
    let mut url = start;
    for hop in 0..=MAX_REDIRECTS {
        let (host, addresses) = checked_addresses(&url).await?;
        // Pinning is a builder option, so each hop builds its client with
        // the addresses checked above. A literal public IP needs no pin.
        let hop_client = if addresses.len() == 1 && addresses[0].ip().to_string() == host {
            client.clone()
        } else {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(180))
                .user_agent(concat!("Furis/", env!("CARGO_PKG_VERSION")))
                .no_proxy()
                .resolve_to_addrs(&host, &addresses)
                .build()
                .map_err(|err| format!("download: {err}"))?
        };
        let response = hop_client
            .get(url.clone())
            .send()
            .await
            .map_err(|err| format!("download: {err}"))?;
        if !response.status().is_redirection() {
            return Ok(response);
        }
        if hop == MAX_REDIRECTS {
            break;
        }
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| "download: the redirect has no location".to_owned())?;
        let next = url
            .join(location)
            .map_err(|err| format!("download: redirect: {err}"))?;
        url = validate_url(next.as_str())?;
    }
    Err("download: too many redirects".to_owned())
}

/// True for addresses that no download may reach: loopback, private,
/// link-local, multicast, unspecified, the IPv6 unique-local range, the
/// IPv4-mapped IPv6 forms of any of those, and the 100.64.0.0/10
/// carrier-grade NAT range (routers and other local gear live there).
fn is_disallowed_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => is_disallowed_v4(v4),
        std::net::IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_disallowed_v4(v4);
            }
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xffc0) == 0xfe80
                || (v6.segments()[0] & 0xfe00) == 0xfc00
        }
    }
}

fn is_disallowed_v4(v4: std::net::Ipv4Addr) -> bool {
    let o = v4.octets();
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_multicast()
        // 100.64.0.0/10 shared address space.
        || (o[0] == 100 && (o[1] & 0xc0) == 0x40)
}

/// Resolve the host once, reject when any answer is not public, and hand
/// back the checked addresses. `fetch` pins these into the client with
/// `resolve_to_addrs`, so the connection uses exactly the addresses that
/// were checked here: a DNS answer that flips to a local address between
/// the check and the connect (rebinding) can no longer reach the machine.
/// The Host header and TLS SNI still come from the URL, unchanged.
async fn checked_addresses(
    url: &reqwest::Url,
) -> Result<(String, Vec<std::net::SocketAddr>), String> {
    let host = host_for_pinning(url).ok_or_else(|| "url: the link has no host".to_owned())?;
    let port = url.port_or_known_default().unwrap_or(443);
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        // validate_url already rejected a private literal.
        return Ok((host, vec![std::net::SocketAddr::new(ip, port)]));
    }
    let addresses: Vec<std::net::SocketAddr> = tokio::net::lookup_host((host.as_str(), port))
        .await
        .map_err(|err| format!("url: cannot resolve {host}: {err}"))?
        .collect();
    if addresses.is_empty() {
        return Err(format!("url: {host} did not resolve"));
    }
    if addresses.iter().any(|addr| is_disallowed_ip(addr.ip())) {
        return Err("url: the host resolves to a local or private address".to_owned());
    }
    Ok((host, addresses))
}

fn host_for_pinning(url: &reqwest::Url) -> Option<String> {
    let host = url.host_str()?;
    let bare = host
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host);
    Some(bare.to_owned())
}

fn validate_url(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|err| format!("url: {err}"))?;
    if url.scheme() != "https" {
        return Err("url: only https links can be downloaded".to_owned());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("url: links with a username or password are rejected".to_owned());
    }
    let host = host_for_pinning(&url).ok_or_else(|| "url: the link has no host".to_owned())?;
    let lowered = host.to_ascii_lowercase();
    let bare = lowered.as_str();
    if bare == "localhost" || bare.ends_with(".localhost") || bare.ends_with(".local") {
        return Err("url: local addresses are rejected".to_owned());
    }
    if let Ok(ip) = bare.parse::<std::net::IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err("url: local or private addresses are rejected".to_owned());
        }
    }
    Ok(url)
}

fn media_extension(path: &str, content_type: Option<&str>) -> Result<&'static str, String> {
    if let Some(extension) = path_extension(path) {
        return Ok(extension);
    }
    let mime = content_type
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let extension = match mime.as_str() {
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        "video/x-matroska" => "mkv",
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        _ => {
            return Err(
                "url: the link is not a direct mp4, webm, mov, mkv, png, jpeg, gif, or bmp file"
                    .to_owned(),
            );
        }
    };
    Ok(extension)
}

fn path_extension(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next().unwrap_or(path);
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(match extension.as_str() {
        "mp4" => "mp4",
        "webm" => "webm",
        "mkv" => "mkv",
        "mov" => "mov",
        "m4v" => "m4v",
        "png" => "png",
        "jpg" | "jpeg" => "jpg",
        "gif" => "gif",
        "bmp" => "bmp",
        _ => return None,
    })
}

fn is_video(extension: &str) -> bool {
    matches!(extension, "mp4" | "webm" | "mkv" | "mov" | "m4v")
}

fn stem_from(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or("wallpaper");
    let stem = name.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(name);
    let mut cleaned = String::new();
    for ch in stem.chars() {
        if cleaned.len() >= 80 {
            break;
        }
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            cleaned.push(ch);
        } else if ch == ' ' && !cleaned.ends_with('-') {
            cleaned.push('-');
        }
    }
    let cleaned = cleaned.trim_matches('-').to_owned();
    if cleaned.is_empty() {
        "wallpaper".to_owned()
    } else {
        cleaned
    }
}

/// Create the destination with `create_new`, walking to the next name
/// when one is taken. Checking `exists()` first and creating later would
/// let a pre-planted symlink at that name redirect the download onto its
/// target; `create_new` refuses instead.
pub(crate) fn create_unique(
    directory: &Path,
    stem: &str,
    extension: &str,
) -> Result<(PathBuf, File), String> {
    for index in 0..10_000u32 {
        let name = if index == 0 {
            format!("{stem}.{extension}")
        } else {
            format!("{stem}-{}.{extension}", index + 1)
        };
        let candidate = directory.join(name);
        match File::options()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => return Ok((candidate, file)),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(format!("{}: {err}", candidate.display())),
        }
    }
    Err(format!(
        "{}: too many files with this name",
        directory.display()
    ))
}

pub(crate) fn import_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "download: HOME is not set".to_owned())?;
    // One fixed folder on every platform, so the path in the UI is the path
    // the file lands in.
    Ok(import_dir_under(&home))
}

pub(crate) fn import_dir_under(home: &Path) -> PathBuf {
    home.join("Pictures").join("Furis").join("Imports")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

    #[test]
    fn mapped_and_cgnat_addresses_are_disallowed() {
        let cases = [IpAddr::V6(Ipv6Addr::from([
            0,
            0,
            0,
            0,
            0,
            0,
            0xffff,
            0x7f00_0001_u32 as u16,
        ]))];
        let _ = cases;
        // ::ffff:127.0.0.1 and friends
        assert!(is_disallowed_ip("::ffff:127.0.0.1".parse().unwrap()));
        assert!(is_disallowed_ip("::ffff:10.0.0.1".parse().unwrap()));
        assert!(is_disallowed_ip("::ffff:192.168.1.1".parse().unwrap()));
        assert!(is_disallowed_ip(IpAddr::V4(Ipv4Addr::new(100, 64, 0, 1))));
        assert!(is_disallowed_ip(IpAddr::V4(Ipv4Addr::new(
            100, 127, 255, 254
        ))));
        assert!(is_disallowed_ip("::ffff:100.64.0.1".parse().unwrap()));
        // public stays allowed, including just outside the CGNAT block
        assert!(!is_disallowed_ip(IpAddr::V4(Ipv4Addr::new(100, 63, 0, 1))));
        assert!(!is_disallowed_ip(IpAddr::V4(Ipv4Addr::new(100, 128, 0, 1))));
        assert!(!is_disallowed_ip("8.8.8.8".parse().unwrap()));
        assert!(!is_disallowed_ip("::ffff:8.8.8.8".parse().unwrap()));
        assert!(!is_disallowed_ip("2606:4700:4700::1111".parse().unwrap()));
        assert!(is_disallowed_ip("fe80::1".parse().unwrap()));
        assert!(is_disallowed_ip("fd00::1".parse().unwrap()));
        assert!(validate_url("https://[::ffff:127.0.0.1]/x.png").is_err());
        assert!(validate_url("https://100.64.0.1/x.png").is_err());
    }

    #[test]
    fn create_unique_refuses_an_existing_name() {
        let dir = std::env::temp_dir().join(format!(
            "furis-import-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&dir).expect("dir");
        // a symlink planted at the first name must not be followed
        let target = dir.join("outside.txt");
        fs::write(&target, b"keep").expect("target");
        let planted = dir.join("wallpaper.png");
        let link_ok = {
            #[cfg(unix)]
            {
                std::os::unix::fs::symlink(&target, &planted).is_ok()
            }
            #[cfg(windows)]
            {
                // Unprivileged Windows refuses symlink creation; a plain
                // file at the same name still exercises the walk-on.
                std::os::windows::fs::symlink_file(&target, &planted)
                    .or_else(|_| fs::write(&planted, b"keep"))
                    .is_ok()
            }
            #[cfg(not(any(unix, windows)))]
            {
                fs::write(&planted, b"keep").is_ok()
            }
        };
        assert!(link_ok, "plant the first name");
        let (path, mut file) = create_unique(&dir, "wallpaper", "png").expect("create");
        assert_ne!(path, dir.join("wallpaper.png"));
        file.write_all(b"new").expect("write");
        drop(file);
        assert_eq!(fs::read(&target).expect("target"), b"keep");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn http_links_are_rejected() {
        assert!(validate_url("http://example.com/a.png").is_err());
        assert!(validate_url("https://example.com/a.png").is_ok());
    }

    #[test]
    fn ipv6_literal_host_has_no_brackets_for_pinning() {
        let url = reqwest::Url::parse("https://[2606:4700:4700::1111]/a.png").unwrap();
        assert_eq!(
            host_for_pinning(&url).as_deref(),
            Some("2606:4700:4700::1111")
        );
    }

    #[test]
    fn imports_land_in_pictures_furis_imports() {
        let dir = import_dir_under(Path::new("/home/a"));
        assert_eq!(
            dir,
            Path::new("/home/a")
                .join("Pictures")
                .join("Furis")
                .join("Imports")
        );
    }
}
