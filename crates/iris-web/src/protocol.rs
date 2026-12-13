//! `iris://` asset map.
//!
//! WebKit and WebView2 block `file://` ES modules and WebGL loads. The webview
//! asks for `iris://wallpaper/...` and this module reads that path from the
//! wallpaper directory or package. `..`, absolute paths, and symlinks that
//! leave the root are rejected before any bytes are returned.

use std::borrow::Cow;
use std::fs;
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use http::header::{
    ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CONTENT_LENGTH, CONTENT_RANGE,
    CONTENT_SECURITY_POLICY, CONTENT_TYPE,
};
use http::{Response, StatusCode};
use iris_pkg::Package;

use crate::error::Error;

/// Custom scheme registered with wry.
pub const SCHEME: &str = "iris";

/// Document the webview loads when `project.json` does not name another file.
pub const ENTRY_URL: &str = "iris://wallpaper/index.html";

/// Content Security Policy sent with every wallpaper file.
///
/// A web wallpaper may load only its own files from `iris://wallpaper`.
/// Scripts, styles, images and media from the network, from `file:` and
/// from `data:` are denied, so a shipped page cannot reach the internet
/// or the local disk. Inline style is allowed because Wallpapers Engine
/// pages set styles from code; inline script is not, because every script
/// the wallpaper ships is already a file under the policy.
pub(crate) const WALLPAPER_CSP: &str = concat!(
    "default-src 'none'; ",
    "script-src 'self' iris://wallpaper; ",
    "style-src 'self' iris://wallpaper 'unsafe-inline'; ",
    "img-src 'self' iris://wallpaper; ",
    "media-src 'self' iris://wallpaper; ",
    "font-src 'self' iris://wallpaper; ",
    "connect-src 'none'; ",
    "object-src 'none'; ",
    "base-uri 'none'; ",
    "form-action 'none'; ",
    "frame-ancestors 'none'"
);

/// Microsoft Store page for the VP9 Video Extensions (free).
pub const VP9_CODEC_URL: &str = "https://apps.microsoft.com/detail/9n4d0msmp0pt";
/// Microsoft Store page for the AV1 Video Extensions (free).
pub const AV1_CODEC_URL: &str = "https://apps.microsoft.com/detail/9mvzqvxjbq9v";

/// Driver script for the generated single-video page. It lives in its own
/// file because `WALLPAPER_CSP` allows scripts only from `iris://wallpaper`
/// and never inline, so an inline driver would be blocked by WebView2.
const SINGLE_VIDEO_JS: &str = include_str!("single-video.js");

const MAX_ASSET_BYTES: u64 = 256 * 1024 * 1024;

/// Where wallpaper bytes live.
pub enum AssetRoot {
    /// Unpacked wallpaper directory. The path is canonical.
    Directory(PathBuf),
    /// `.pkg` archive already parsed into memory.
    Archive(Package),
    /// One loose video file played through a generated page.
    SingleFile(PathBuf),
}

/// Playback settings for a generated single-video page (`AssetRoot::SingleFile`).
/// `None` on every other project; the page then uses plain looping defaults.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VideoPageSettings {
    /// `fill` (cover), `fit`, `stretch`, or `center`.
    pub scale: &'static str,
    pub looping: bool,
    pub muted: bool,
    pub rate: f32,
}

/// One file the protocol is willing to return.
struct LoadedFile {
    mime: &'static str,
    bytes: Vec<u8>,
    /// `(start, end, total)` when the caller asked for one byte range.
    range: Option<(u64, u64, u64)>,
}

enum Miss {
    Traversal,
    Missing,
    Io(String),
    /// Range could not be satisfied; carries the total length for `416`.
    RangeNotSatisfiable {
        len: u64,
    },
}

impl AssetRoot {
    /// Canonicalize `path` and keep it as the only directory the protocol reads.
    pub fn directory(path: &Path) -> Result<Self, Error> {
        let root = fs::canonicalize(path)
            .map_err(|err| Error::Io(format!("{}: {err}", path.display())))?;
        if !root.is_dir() {
            return Err(Error::Message(format!(
                "{} is not a directory",
                root.display()
            )));
        }
        Ok(Self::Directory(root))
    }

    /// One loose video file. `index.html` is generated; the file itself is
    /// served at `media` (any other name also maps to it).
    pub fn single_file(path: &Path) -> Result<Self, Error> {
        let canon = fs::canonicalize(path)
            .map_err(|err| Error::Io(format!("{}: {err}", path.display())))?;
        if !canon.is_file() {
            return Err(Error::Message(format!("{} is not a file", canon.display())));
        }
        Ok(Self::SingleFile(canon))
    }

    /// Answer one webview request.
    ///
    /// Traversal is 403. A missing file is 404. The body is empty only when the
    /// response builder itself fails, and that response is 500.
    pub fn respond(&self, uri: &str) -> Response<Cow<'static, [u8]>> {
        self.respond_with_range(uri, None)
    }

    /// Answer one request, honouring a single `Range: bytes=...` header.
    ///
    /// Media elements in WebView2 ask for ranges (206) when they seek and
    /// when they probe the file; without range support VP9/AV1 playback
    /// through the generated page stalls. Traversal is 403, a missing file
    /// is 404, an unsatisfiable range is 416 with `bytes */len`.
    pub fn respond_with_range(
        &self,
        uri: &str,
        range: Option<&str>,
    ) -> Response<Cow<'static, [u8]>> {
        match self.lookup(uri, range) {
            Ok(file) => match file.range {
                Some((start, end, total)) => {
                    response_range(file.mime, file.bytes, start, end, total)
                }
                None => response(StatusCode::OK, file.mime, file.bytes),
            },
            Err(Miss::Traversal) => {
                response(StatusCode::FORBIDDEN, "text/plain", b"forbidden".to_vec())
            }
            Err(Miss::Missing) => {
                response(StatusCode::NOT_FOUND, "text/plain", b"not found".to_vec())
            }
            Err(Miss::RangeNotSatisfiable { len }) => response_extra(
                StatusCode::RANGE_NOT_SATISFIABLE,
                "text/plain",
                Vec::new(),
                &[(CONTENT_RANGE.as_str(), &format!("bytes */{len}"))],
            ),
            Err(Miss::Io(message)) => response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "text/plain",
                message.into_bytes(),
            ),
        }
    }

    fn lookup(&self, uri: &str, range: Option<&str>) -> Result<LoadedFile, Miss> {
        let relative = request_relative(uri)?;
        match self {
            Self::Directory(root) => read_inside(root, &relative, range),
            Self::Archive(package) => read_archive(package, &relative, range),
            Self::SingleFile(path) => read_single(path, &relative, range),
        }
    }
}

/// `iris://wallpaper/{file}` for a safe relative file, otherwise [`ENTRY_URL`].
pub fn entry_url(file: Option<&str>) -> String {
    match file.and_then(safe_file) {
        Some(relative) => format!("iris://wallpaper/{relative}"),
        None => ENTRY_URL.to_owned(),
    }
}

fn request_relative(uri: &str) -> Result<String, Miss> {
    if uri.contains('\0') {
        return Err(Miss::Traversal);
    }
    let bare = uri.split(['?', '#']).next().unwrap_or(uri);
    let (host, raw_path) = split_host_path(bare);
    if let Some(host) = host.as_deref() {
        if host != "wallpaper" && !host.eq_ignore_ascii_case("localhost") {
            return Err(Miss::Traversal);
        }
    }
    let decoded = percent_encoding::percent_decode_str(raw_path).decode_utf8_lossy();
    if decoded.contains('\0') {
        return Err(Miss::Traversal);
    }
    let normalized = decoded.replace('\\', "/");
    let mut text = normalized.trim_start_matches('/').to_owned();
    let host_is_root = matches!(host.as_deref(), Some("wallpaper") | Some("localhost"));
    if !host_is_root {
        if let Some(rest) = text.strip_prefix("wallpaper/") {
            text = rest.to_owned();
        }
    }
    if text.is_empty() {
        return Ok("index.html".to_owned());
    }
    if text.starts_with('/') || has_drive_prefix(&text) {
        return Err(Miss::Traversal);
    }
    let mut parts = Vec::new();
    for part in text.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." || part.contains(':') || part.contains('\0') {
            return Err(Miss::Traversal);
        }
        parts.push(part);
    }
    if parts.is_empty() {
        Ok("index.html".to_owned())
    } else {
        Ok(parts.join("/"))
    }
}

fn split_host_path(uri: &str) -> (Option<String>, &str) {
    if let Some(rest) = uri.strip_prefix("iris://") {
        return split_authority(rest);
    }
    if let Some(rest) = uri
        .strip_prefix("https://")
        .or_else(|| uri.strip_prefix("http://"))
    {
        return split_http(rest);
    }
    (None, uri)
}

fn split_authority(rest: &str) -> (Option<String>, &str) {
    match rest.split_once('/') {
        Some((host, path)) => (Some(host.to_owned()), path),
        None if rest.is_empty() => (None, ""),
        None => (Some(rest.to_owned()), ""),
    }
}

fn split_http(rest: &str) -> (Option<String>, &str) {
    let (host, path) = match rest.split_once('/') {
        Some(pair) => pair,
        None => (rest, ""),
    };
    if let Some(virtual_host) = host.strip_prefix("iris.") {
        (Some(virtual_host.to_owned()), path)
    } else {
        (Some(host.to_owned()), path)
    }
}

fn safe_file(raw: &str) -> Option<String> {
    match request_relative(&format!("iris://wallpaper/{raw}")) {
        Ok(relative) => Some(relative),
        Err(_) => None,
    }
}

fn has_drive_prefix(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic()
}

/// Bytes of one already-checked file, or the requested slice of it.
///
/// Without a range the whole file is read (capped at `MAX_ASSET_BYTES`).
/// With one, only the slice lands in memory, like `read_single`, so a
/// video inside a web folder streams instead of loading whole.
fn slice_or_whole(mut file: fs::File, len: u64, range: Option<&str>) -> Result<LoadedFile, Miss> {
    match range.and_then(|spec| byte_range(spec, len)) {
        Some((start, end)) => {
            file.seek(SeekFrom::Start(start))
                .map_err(|err| Miss::Io(err.to_string()))?;
            let count = usize::try_from(end - start + 1).unwrap_or(usize::MAX);
            let mut bytes = vec![0u8; count];
            file.read_exact(&mut bytes)
                .map_err(|err| Miss::Io(err.to_string()))?;
            Ok(LoadedFile {
                mime: "",
                bytes,
                range: Some((start, end, len)),
            })
        }
        None if range.is_some() => Err(Miss::RangeNotSatisfiable { len }),
        None => {
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes)
                .map_err(|err| Miss::Io(err.to_string()))?;
            Ok(LoadedFile {
                mime: "",
                bytes,
                range: None,
            })
        }
    }
}

fn read_inside(root: &Path, relative: &str, range: Option<&str>) -> Result<LoadedFile, Miss> {
    let candidate = root.join(relative);
    let canon = match candidate.canonicalize() {
        Ok(path) => path,
        Err(err) if err.kind() == ErrorKind::NotFound => return Err(Miss::Missing),
        Err(err) => return Err(Miss::Io(err.to_string())),
    };
    if !canon.starts_with(root) {
        return Err(Miss::Traversal);
    }
    let meta = match fs::metadata(&canon) {
        Ok(meta) => meta,
        Err(err) if err.kind() == ErrorKind::NotFound => return Err(Miss::Missing),
        Err(err) => return Err(Miss::Io(err.to_string())),
    };
    if !meta.is_file() {
        return Err(Miss::Missing);
    }
    if meta.len() > MAX_ASSET_BYTES {
        return Err(Miss::Io("asset exceeds 256 MiB".to_owned()));
    }
    let file = fs::File::open(&canon).map_err(|err| Miss::Io(err.to_string()))?;
    let mut loaded = slice_or_whole(file, meta.len(), range)?;
    loaded.mime = mime_of(relative);
    Ok(loaded)
}

fn read_archive(
    package: &Package,
    relative: &str,
    range: Option<&str>,
) -> Result<LoadedFile, Miss> {
    let Some(bytes) = package.get(relative) else {
        return Err(Miss::Missing);
    };
    if bytes.len() as u64 > MAX_ASSET_BYTES {
        return Err(Miss::Io("asset exceeds 256 MiB".to_owned()));
    }
    let len = bytes.len() as u64;
    match range.and_then(|spec| byte_range(spec, len)) {
        Some((start, end)) => Ok(LoadedFile {
            mime: mime_of(relative),
            bytes: bytes[start as usize..=end as usize].to_vec(),
            range: Some((start, end, len)),
        }),
        None if range.is_some() => Err(Miss::RangeNotSatisfiable { len }),
        None => Ok(LoadedFile {
            mime: mime_of(relative),
            bytes: bytes.to_vec(),
            range: None,
        }),
    }
}

const MAX_VIDEO_BYTES: u64 = 512 * 1024 * 1024;

fn read_single(path: &Path, relative: &str, range: Option<&str>) -> Result<LoadedFile, Miss> {
    if relative == "index.html" || relative == "index.htm" {
        let page = single_video_page();
        return Ok(LoadedFile {
            mime: "text/html",
            bytes: page.into_bytes(),
            range: None,
        });
    }
    if relative == "single-video.js" {
        return Ok(LoadedFile {
            mime: "application/javascript",
            bytes: SINGLE_VIDEO_JS.as_bytes().to_vec(),
            range: None,
        });
    }
    let meta = fs::metadata(path).map_err(|err| Miss::Io(err.to_string()))?;
    if meta.len() > MAX_VIDEO_BYTES {
        return Err(Miss::Io("video exceeds 512 MiB".to_owned()));
    }
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("media");
    let len = meta.len();
    // A range request reads only the requested slice, so a long WebM/AV1
    // clip never lands whole in memory. A plain request keeps the old
    // whole-file behaviour for small files used without seeking.
    let (read_start, read_end) = match range.and_then(|spec| byte_range(spec, len)) {
        Some(pair) => pair,
        None if range.is_some() => return Err(Miss::RangeNotSatisfiable { len }),
        None => (0, len.saturating_sub(1)),
    };
    let bytes = read_span(path, read_start, read_end).map_err(|err| Miss::Io(err.to_string()))?;
    Ok(LoadedFile {
        mime: mime_of(name),
        bytes,
        range: (range.is_some() && len > 0).then_some((read_start, read_end, len)),
    })
}

/// Read the inclusive byte span `start..=end` (clamped to the file size).
fn read_span(path: &Path, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    let mut file = fs::File::open(path)?;
    let len = file.metadata()?.len();
    if len == 0 || start >= len {
        return Ok(Vec::new());
    }
    let end = end.min(len - 1);
    let count = usize::try_from(end - start + 1).unwrap_or(usize::MAX);
    file.seek(SeekFrom::Start(start))?;
    let mut buffer = vec![0u8; count];
    file.read_exact(&mut buffer)?;
    Ok(buffer)
}

/// Inclusive byte range from a `Range` value such as `bytes=0-99`.
/// Mirrors `desktop_bg::byte_range` so both media paths agree.
fn byte_range(spec: &str, len: u64) -> Option<(u64, u64)> {
    if len == 0 {
        return None;
    }
    let spec = spec.trim().strip_prefix("bytes=")?;
    // One range only; a comma list is not something a media element sends
    // for a single <video>, and refusing it lets the caller answer 416.
    if spec.contains(',') {
        return None;
    }
    let (start_text, end_text) = spec.split_once('-')?;
    let last = len - 1;
    if start_text.is_empty() {
        let suffix = end_text.parse::<u64>().ok()?;
        if suffix == 0 {
            return None;
        }
        return Some((len.saturating_sub(suffix), last));
    }
    let start = start_text.parse::<u64>().ok()?;
    if start > last {
        return None;
    }
    let end = if end_text.is_empty() {
        last
    } else {
        end_text.parse::<u64>().ok()?.min(last)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn single_video_page() -> String {
    format!(
        concat!(
            "<!doctype html><html><head><meta charset=\"utf-8\">",
            "<style>html,body{{margin:0;padding:0;background:#000;overflow:hidden}}",
            "video{{position:fixed;inset:0;width:100vw;height:100vh;object-fit:cover}}",
            "#state{{position:fixed;inset:0;display:none;align-items:center;justify-content:center;color:#fff;",
            "font:16px sans-serif;background:#111;text-align:center;padding:24px}}",
            "#codec-links{{display:none;margin-top:12px}}",
            "</style></head><body>",
            "<video id=\"v\" autoplay loop muted playsinline></video>",
            "<div id=\"state\"><div>",
            "This computer cannot play this video codec (VP9/AV1). ",
            "Install the Microsoft VP9 or AV1 Video Extensions, then restart Lumora.",
            "<div id=\"codec-links\">",
            "Links: VP9 {vp9} \u{00b7} AV1 {av1}",
            "</div></div></div>",
            "<script src=\"single-video.js\"></script>",
            "</body></html>"
        ),
        vp9 = VP9_CODEC_URL,
        av1 = AV1_CODEC_URL,
    )
}

fn mime_of(relative: &str) -> &'static str {
    let ext = relative
        .rsplit_once('.')
        .map(|(_, ext)| ext)
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "html" | "htm" => "text/html",
        "js" | "mjs" => "application/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "wasm" => "application/wasm",
        "glb" => "model/gltf-binary",
        "gltf" => "model/gltf+json",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mov" => "video/quicktime",
        "avi" => "video/x-msvideo",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "txt" | "md" => "text/plain",
        "xml" => "application/xml",
        _ => "application/octet-stream",
    }
}

fn response_range(
    mime: &str,
    body: Vec<u8>,
    start: u64,
    end: u64,
    total: u64,
) -> Response<Cow<'static, [u8]>> {
    response_extra(
        StatusCode::PARTIAL_CONTENT,
        mime,
        body,
        &[
            (ACCEPT_RANGES.as_str(), "bytes"),
            (
                CONTENT_RANGE.as_str(),
                &format!("bytes {start}-{end}/{total}"),
            ),
            (CONTENT_LENGTH.as_str(), &format!("{}", end - start + 1)),
        ],
    )
}

fn response_extra(
    status: StatusCode,
    mime: &str,
    body: Vec<u8>,
    extra: &[(&str, &str)],
) -> Response<Cow<'static, [u8]>> {
    let mut builder = Response::builder()
        .status(status)
        .header(CONTENT_TYPE, mime)
        .header(CONTENT_SECURITY_POLICY, WALLPAPER_CSP)
        .header(ACCESS_CONTROL_ALLOW_ORIGIN, "iris://wallpaper")
        .header(ACCEPT_RANGES, "bytes");
    for (name, value) in extra {
        builder = builder.header(*name, *value);
    }
    match builder.body(Cow::Owned(body)) {
        Ok(response) => response,
        Err(_) => fallback_response(),
    }
}

/// Last-resort 500 when even the response builder fails. It still carries
/// the same CSP and CORS headers, so a broken response can never become
/// a page that loads network content.
fn fallback_response() -> Response<Cow<'static, [u8]>> {
    match Response::builder()
        .status(StatusCode::INTERNAL_SERVER_ERROR)
        .header(CONTENT_TYPE, "text/plain")
        .header(CONTENT_SECURITY_POLICY, WALLPAPER_CSP)
        .header(ACCESS_CONTROL_ALLOW_ORIGIN, "iris://wallpaper")
        .body(Cow::Owned(Vec::new()))
    {
        Ok(response) => response,
        Err(_) => Response::builder()
            .body(Cow::Owned(Vec::new()))
            .unwrap_or_else(|_| Response::new(Cow::Owned(Vec::new()))),
    }
}

fn response(status: StatusCode, mime: &str, body: Vec<u8>) -> Response<Cow<'static, [u8]>> {
    match Response::builder()
        .status(status)
        .header(CONTENT_TYPE, mime)
        .header(CONTENT_SECURITY_POLICY, WALLPAPER_CSP)
        .header(ACCESS_CONTROL_ALLOW_ORIGIN, "iris://wallpaper")
        .body(Cow::Owned(body))
    {
        Ok(response) => response,
        Err(_) => fallback_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "iris-web-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|elapsed| elapsed.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn traversal_and_mime_stay_inside_the_wallpaper_root() {
        let root = scratch("proto");
        let outside = scratch("outside");
        fs::write(outside.join("secret.txt"), b"secret").expect("secret");
        fs::write(root.join("index.html"), b"<html>ok</html>").expect("html");
        fs::write(root.join("app.js"), b"console.log(1)").expect("js");
        fs::create_dir(root.join("models")).expect("models");
        fs::write(root.join("models").join("hero.glb"), b"glb").expect("glb");
        fs::write(root.join("tex.png"), b"png").expect("png");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside.join("secret.txt"), root.join("leak.txt"))
                .expect("symlink");
        }
        let asset = AssetRoot::directory(&root).expect("root");

        let page = asset.respond("iris://wallpaper/index.html");
        assert_eq!(page.status(), StatusCode::OK);
        assert_eq!(
            page.headers()
                .get(CONTENT_TYPE)
                .and_then(|value| value.to_str().ok()),
            Some("text/html")
        );
        assert_eq!(page.body().as_ref(), b"<html>ok</html>");
        assert_eq!(
            page.headers()
                .get(ACCESS_CONTROL_ALLOW_ORIGIN)
                .and_then(|value| value.to_str().ok()),
            Some("iris://wallpaper")
        );
        let csp = page
            .headers()
            .get(CONTENT_SECURITY_POLICY)
            .and_then(|value| value.to_str().ok())
            .expect("csp header");
        assert!(csp.contains("default-src 'none'"), "{csp}");
        assert!(csp.contains("connect-src 'none'"), "{csp}");
        assert!(csp.contains("object-src 'none'"), "{csp}");
        assert!(!csp.contains("https:"), "{csp}");
        assert!(!csp.contains("http:"), "{csp}");
        assert!(!csp.contains("*"), "{csp}");

        let script = asset.respond("iris://wallpaper/app.js");
        assert_eq!(
            script
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|value| value.to_str().ok()),
            Some("application/javascript")
        );
        let model = asset.respond("iris://wallpaper/models/hero.glb");
        assert_eq!(model.status(), StatusCode::OK);
        assert_eq!(
            model
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|value| value.to_str().ok()),
            Some("model/gltf-binary")
        );
        let image = asset.respond("http://iris.wallpaper/tex.png");
        assert_eq!(image.status(), StatusCode::OK);
        assert_eq!(
            image
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|value| value.to_str().ok()),
            Some("image/png")
        );

        assert_eq!(
            asset.respond("iris://wallpaper/../secret.txt").status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            asset.respond("iris://wallpaper/%2e%2e/secret.txt").status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            asset
                .respond("iris://wallpaper/models/%2e%2e/%2e%2e/secret.txt")
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            asset.respond("iris://evil/index.html").status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            asset.respond("iris://wallpaper/missing.html").status(),
            StatusCode::NOT_FOUND
        );
        #[cfg(unix)]
        {
            assert_eq!(
                asset.respond("iris://wallpaper/leak.txt").status(),
                StatusCode::FORBIDDEN
            );
        }

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn single_file_serves_page_script_and_ranges() {
        let dir = scratch("single");
        let clip = dir.join("clip.webm");
        fs::write(&clip, b"0123456789").expect("clip");
        let asset = AssetRoot::single_file(&clip).expect("root");

        let page = asset.respond("iris://wallpaper/index.html");
        assert_eq!(page.status(), StatusCode::OK);
        let html = String::from_utf8_lossy(page.body()).into_owned();
        assert!(html.contains("single-video.js"), "{html}");
        assert!(html.contains(VP9_CODEC_URL), "{html}");
        assert!(html.contains(AV1_CODEC_URL), "{html}");
        // No inline script: the CSP would block it.
        assert!(!html.contains("<script>\n"), "{html}");

        let script = asset.respond("iris://wallpaper/single-video.js");
        assert_eq!(script.status(), StatusCode::OK);
        assert_eq!(
            script
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok()),
            Some("application/javascript")
        );
        assert!(
            String::from_utf8_lossy(script.body()).contains("codec-error"),
            "script should show the codec error"
        );

        let whole = asset.respond("iris://wallpaper/media");
        assert_eq!(whole.status(), StatusCode::OK);
        assert_eq!(whole.body().as_ref(), b"0123456789");
        assert_eq!(
            whole
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|v| v.to_str().ok()),
            Some("video/webm")
        );

        let part = asset.respond_with_range("iris://wallpaper/media", Some("bytes=2-5"));
        assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(part.body().as_ref(), b"2345");
        assert_eq!(
            part.headers()
                .get(CONTENT_RANGE)
                .and_then(|v| v.to_str().ok()),
            Some("bytes 2-5/10")
        );
        assert_eq!(
            part.headers()
                .get(CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok()),
            Some("4")
        );

        let tail = asset.respond_with_range("iris://wallpaper/media", Some("bytes=-3"));
        assert_eq!(tail.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(tail.body().as_ref(), b"789");

        let beyond = asset.respond_with_range("iris://wallpaper/media", Some("bytes=20-30"));
        assert_eq!(beyond.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(
            beyond
                .headers()
                .get(CONTENT_RANGE)
                .and_then(|v| v.to_str().ok()),
            Some("bytes */10")
        );

        assert_eq!(byte_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(byte_range("bytes=100-", 1000), Some((100, 999)));
        assert_eq!(byte_range("bytes=-10", 1000), Some((990, 999)));
        assert!(byte_range("bytes=5000-1", 1000).is_none());
        assert!(byte_range("bytes=0-1,3-4", 1000).is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn directory_and_archive_serve_ranges() {
        let root = scratch("range");
        fs::write(root.join("index.html"), b"<html>ok</html>").expect("html");
        fs::write(root.join("clip.mp4"), b"0123456789abcdef").expect("clip");
        let asset = AssetRoot::directory(&root).expect("root");
        let part = asset.respond_with_range("iris://wallpaper/clip.mp4", Some("bytes=2-5"));
        assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(part.body().as_ref(), b"2345");
        assert_eq!(
            part.headers()
                .get(CONTENT_RANGE)
                .and_then(|v| v.to_str().ok()),
            Some("bytes 2-5/16")
        );
        let beyond = asset.respond_with_range("iris://wallpaper/clip.mp4", Some("bytes=99-100"));
        assert_eq!(beyond.status(), StatusCode::RANGE_NOT_SATISFIABLE);
        // error answers carry the same CSP and CORS headers as normal ones
        for response in [&part, &beyond] {
            let csp = response
                .headers()
                .get(CONTENT_SECURITY_POLICY)
                .and_then(|v| v.to_str().ok())
                .expect("csp");
            assert!(csp.contains("default-src 'none'"), "{csp}");
            assert_eq!(
                response
                    .headers()
                    .get(ACCESS_CONTROL_ALLOW_ORIGIN)
                    .and_then(|v| v.to_str().ok()),
                Some("iris://wallpaper")
            );
        }
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn entry_url_rejects_a_parent_segment() {
        assert_eq!(entry_url(None), ENTRY_URL);
        assert_eq!(entry_url(Some("page.html")), "iris://wallpaper/page.html");
        assert_eq!(entry_url(Some("../etc/passwd")), ENTRY_URL);
        assert_eq!(entry_url(Some("js/app.js")), "iris://wallpaper/js/app.js");
    }
}
